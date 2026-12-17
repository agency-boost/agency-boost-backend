import { DeviceSession, DeviceSessionSchema } from '@/modules/push/device-session.schema';
import { createDecipheriv, createECDH, generateKeyPairSync, randomBytes } from 'node:crypto';
import mongoose, { Model, Schema } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { ActivityLogRepository } from '@/modules/activity/activity-log.repository';
import { ActivityLog, ActivityLogSchema } from '@/modules/activity/activity-log.schema';
import { CalendarEventRepository } from '@/modules/calendar/calendar-event.repository';
import { CalendarEvent, CalendarEventSchema } from '@/modules/calendar/calendar-event.schema';
import { CampaignRepository } from '@/modules/campaigns/campaign.repository';
import { Campaign, CampaignSchema } from '@/modules/campaigns/campaign.schema';
import { EventRepository, EventRsvpRepository } from '@/modules/events/event.repository';
import { EventRsvp, EventRsvpSchema } from '@/modules/events/event-rsvp.schema';
import { Event, EventSchema } from '@/modules/events/event.schema';
import { LeadRepository } from '@/modules/leads/lead.repository';
import { Lead, LeadSchema } from '@/modules/leads/lead.schema';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { Membership, MembershipSchema } from '@/modules/org/membership.schema';
import { MonthlyAgentDataRepository } from '@/modules/production/monthly-agent-data.repository';
import { MonthlyAgentData, MonthlyAgentDataSchema } from '@/modules/production/monthly-agent-data.schema';
import { RateTable, RateTableSchema } from '@/modules/product-data/rate-table.schema';
import { Product, ProductSchema } from '@/modules/products/product.schema';
import { PushDelivery, PushLanguages } from '@/modules/push/push-delivery';
import { PushNotices, PushOffices } from '@/modules/push/push-notices';
import { PushScheduler } from '@/modules/push/push-scheduler';
import {
  PushNoticeRepository, DeviceSessionRepository, PushSettingRepository, PushSubscriptionRepository,
} from '@/modules/push/push.repositories';
import {
  PushNotice, PushNoticeSchema, PushSetting, PushSettingSchema, PushSubscription, PushSubscriptionSchema,
} from '@/modules/push/push.schema';
import { hkdfExpand, hkdfExtract } from '@/modules/push/web-push/aes128gcm';
import type { VapidKeys } from '@/modules/push/web-push/vapid';
import { PushTransport, WebPushSender } from '@/modules/push/web-push/web-push.sender';
import { SurveyParticipation, SurveyParticipationSchema } from '@/modules/surveys/survey-participation.schema';
import { SurveyParticipationRepository, SurveyRunRepository } from '@/modules/surveys/survey.repositories';
import { SurveyRun, SurveyRunSchema } from '@/modules/surveys/survey-run.schema';
import { Kpm, KpmSchema } from '@/modules/tenants/kpm.schema';
import { User, UserSchema } from '@/modules/users/user.schema';

/** The model of a name on the test connection, compiled once. */
export function modelOf<T = unknown>(name: string, schema: Schema): Model<T> {
  return (mongoose.models[name] ?? mongoose.model(name, schema)) as Model<T>;
}

/** A deployment's VAPID keys, fresh. */
export function vapidKeys(): VapidKeys {
  const jwk = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' });
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, 'base64url'), Buffer.from(jwk.y!, 'base64url')]);
  return { publicKey: pub.toString('base64url'), privateKey: jwk.d!, subject: 'mailto:ops@example.test' };
}

/** A browser: its key pair and auth secret, and the subscription it would hand over. */
export interface Device {
  endpoint: string;
  p256dh: string;
  auth: string;
  privateKey: Buffer;
}

let devices = 0;
export function device(host = 'fcm.googleapis.com'): Device {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  devices += 1;
  return {
    endpoint: `https://${host}/fcm/send/device-${devices}-${randomBytes(4).toString('hex')}`,
    p256dh: ecdh.getPublicKey().toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
    privateKey: ecdh.getPrivateKey(),
  };
}

/** **The browser's side of RFC 8291**: what a device reads out of a push body. */
export function decryptPushPayload(body: Buffer, uaPrivate: Buffer, authSecret: Buffer): Buffer {
  const salt = body.subarray(0, 16);
  const idLength = body.readUInt8(20);
  const asPublic = body.subarray(21, 21 + idLength);
  const record = body.subarray(21 + idLength);
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(uaPrivate);
  const uaPublic = ecdh.getPublicKey();
  const prkKey = hkdfExtract(authSecret, ecdh.computeSecret(asPublic));
  const ikm = hkdfExpand(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32);
  const prk = hkdfExtract(salt, ikm);
  const decipher = createDecipheriv(
    'aes-128-gcm', hkdfExpand(prk, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
    hkdfExpand(prk, Buffer.from('Content-Encoding: nonce\0'), 12),
  );
  decipher.setAuthTag(record.subarray(record.length - 16));
  const padded = Buffer.concat([decipher.update(record.subarray(0, record.length - 16)), decipher.final()]);
  return padded.subarray(0, padded.lastIndexOf(0x02));
}

/** One request a push service received. */
export interface Received {
  endpoint: string;
  headers: Record<string, string>;
  body: Buffer;
}

/**
 * **A push service in a box**: records every request, answers `201` unless told otherwise for an endpoint, and reads a
 * payload back with the device's own key — what a phone would show.
 */
export class FakePushService extends PushTransport {
  readonly received: Received[] = [];
  private readonly answers = new Map<string, number>();

  answer(endpoint: string, status: number): void {
    this.answers.set(endpoint, status);
  }

  async post(endpoint: string, body: Buffer, headers: Record<string, string>): Promise<{ status: number; text: string }> {
    this.received.push({ endpoint, headers, body });
    const status = this.answers.get(endpoint) ?? 201;
    return { status, text: status >= 300 ? `status ${status}` : '' };
  }

  /** What `device` was shown, in order. */
  shown(to: Device): Array<{ title: string; body: string; url: string; tag: string }> {
    return this.received
      .filter((r) => r.endpoint === to.endpoint)
      .map((r) => JSON.parse(decryptPushPayload(r.body, to.privateKey, Buffer.from(to.auth, 'base64url')).toString('utf8')));
  }

  reset(): void {
    this.received.length = 0;
    this.answers.clear();
  }
}

/** Every model push reads and writes, on the test connection. */
export function pushModels() {
  return {
    kpms: modelOf<Kpm>(Kpm.name, KpmSchema),
    users: modelOf(User.name, UserSchema),
    memberships: modelOf(Membership.name, MembershipSchema),
    calendar: modelOf(CalendarEvent.name, CalendarEventSchema),
    leads: modelOf(Lead.name, LeadSchema),
    events: modelOf(Event.name, EventSchema),
    rsvps: modelOf(EventRsvp.name, EventRsvpSchema),
    activity: modelOf(ActivityLog.name, ActivityLogSchema),
    campaigns: modelOf(Campaign.name, CampaignSchema),
    monthly: modelOf(MonthlyAgentData.name, MonthlyAgentDataSchema),
    surveyRuns: modelOf(SurveyRun.name, SurveyRunSchema),
    surveyPeople: modelOf(SurveyParticipation.name, SurveyParticipationSchema),
    rateTables: modelOf<RateTable>(RateTable.name, RateTableSchema),
    products: modelOf<Product>(Product.name, ProductSchema),
    subscriptions: modelOf(PushSubscription.name, PushSubscriptionSchema),
    devices: modelOf(DeviceSession.name, DeviceSessionSchema),
    settings: modelOf(PushSetting.name, PushSettingSchema),
    notices: modelOf(PushNotice.name, PushNoticeSchema),
  };
}

/** Push wired as the API wires it, over the test connection: the sender on `keys` (or off), a fake push service. */
export function pushOffice(clock: Clock, keys: VapidKeys | null = vapidKeys()) {
  const m = pushModels();
  const service = new FakePushService();
  const sender = new WebPushSender(keys, service, clock);
  const repos = {
    subscriptions: new PushSubscriptionRepository(m.subscriptions as never),
    devices: new DeviceSessionRepository(m.devices as never),
    settings: new PushSettingRepository(m.settings as never),
    ledger: new PushNoticeRepository(m.notices as never),
    members: new MembershipRepository(m.memberships as never),
  };
  const languages = new PushLanguages(m.users as never);
  const delivery = new PushDelivery(sender, repos.ledger, repos.subscriptions, repos.settings, languages, clock);
  const notices = new PushNotices(delivery, new PushOffices(m.kpms as never), repos.members, clock);
  const scheduler = new PushScheduler({
    kpms: m.kpms,
    members: repos.members,
    calendar: new CalendarEventRepository(m.calendar as never),
    leads: new LeadRepository(m.leads as never),
    events: new EventRepository(m.events as never),
    rsvps: new EventRsvpRepository(m.rsvps as never),
    activity: new ActivityLogRepository(m.activity as never),
    campaigns: new CampaignRepository(m.campaigns as never),
    monthly: new MonthlyAgentDataRepository(m.monthly as never),
    surveyRuns: new SurveyRunRepository(m.surveyRuns as never),
    surveyPeople: new SurveyParticipationRepository(m.surveyPeople as never),
    rateTables: m.rateTables,
    products: m.products,
  }, delivery, clock);
  return { models: m, service, sender, delivery, notices, scheduler, languages, ...repos };
}
