import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { PUSH_RULES, PUSH_SWITCH_OF, type PushKind } from '@/domain/constants';
import { isLanguage, type Language } from '@/domain/constants/language';
import { User, UserDocument } from '@/modules/users/user.schema';
import { afterQuietHours, inQuietHours, officeDay } from './push-time';
import type { PushWords } from './push-words';
import { PushNoticeRepository, PushSettingRepository, PushSubscriptionRepository } from './push.repositories';
import type { PushNoticeDocument, PushSkipReason } from './push.schema';
import { WebPushSender, type PushTarget } from './web-push/web-push.sender';

/** One notice for one member, before it is written: what `queue` takes from a hook or the scheduler. */
export interface PushItem {
  kind: PushKind;
  membershipId: string;
  /** The account, for the language the words are written in (`users.locale`). */
  userId: string;
  /** What it is about; `''` for the once-a-day notices. */
  ref?: string;
  /** The office day it belongs to: its idempotency day. */
  day: string;
  /** When it may go; now when absent. */
  at?: Date;
  /** Not sent after this. */
  expiresAt?: Date | null;
  url: string;
  words: PushWords;
}

/** What one run did, for the command's report and the specs. */
export interface DeliveryReport {
  sent: number;
  skipped: number;
  failed: number;
  retried: number;
}

/** A claim older than this was taken by a run that stopped: the next run takes it again. */
const STALE_CLAIM_MS = 10 * 60 * 1000;
/** At most this many notices per KPM per run: a backlog is worked off over the next runs, never in one. */
const MAX_PER_RUN = 2000;

/**
 * **The people's languages, for the words** — `users.locale`, read for many at once. `users` is the platform's global
 * identity collection (invariant §2), read by id as `UserLanguages` reads it, never a tenant's rows.
 */
@Injectable()
export class PushLanguages {
  constructor(@InjectModel(User.name) private readonly users: Model<UserDocument>) {}

  async of(userIds: readonly string[]): Promise<Map<string, Language>> {
    const ids = [...new Set(userIds)].filter((id) => /^[0-9a-f]{24}$/i.test(id));
    if (ids.length === 0) return new Map();
    const rows = await this.users.find({ _id: { $in: ids } }).select('locale').lean().exec();
    return new Map(rows.flatMap((u) => (isLanguage(u.locale) ? [[String(u._id), u.locale as Language]] : [])));
  }
}

/**
 * **Writing and sending push notices** (P19.41-T3 AC-1; ADR-0300 §5). Every notice, scheduled or immediate, goes
 * through here, so the rules are applied in one place:
 *
 * - **Idempotent per notification, person and day** — the ledger's unique key; a repeated run writes nothing.
 * - **Quiet hours** (21.00–07.00, R12): a notice due inside waits to 07.00 — unless the member turned quiet hours off.
 * - **Each switch** in *Profil › Notifikasi*, read when it is sent, so a switch turned off after it was queued holds.
 * - **Five a day** (`PUSH_RULES.DAILY_CAP`), N5 and N6 not counted, counted on the office day it is sent.
 * - **Every live device** of the member; a device the push service calls gone (404, 410) is soft-deleted on the spot.
 * - **Push off** — no VAPID keys — writes nothing and sends nothing (OD-499).
 */
@Injectable()
export class PushDelivery {
  private readonly logger = new Logger(PushDelivery.name);

  constructor(
    private readonly sender: WebPushSender,
    private readonly notices: PushNoticeRepository,
    private readonly subscriptions: PushSubscriptionRepository,
    private readonly settings: PushSettingRepository,
    private readonly languages: PushLanguages,
    private readonly clock: Clock,
  ) {}

  get enabled(): boolean {
    return this.sender.enabled;
  }

  /**
   * **Write the notices** — once each — with their words in each person's language and the time each may go. Returns the
   * ids written now (a notice already written is not returned), so an immediate send delivers exactly those.
   */
  async queue(ctx: RequestContext, timezone: string, items: readonly PushItem[]): Promise<string[]> {
    if (!this.enabled || items.length === 0) return [];
    const now = this.clock.now();
    const members = [...new Set(items.map((i) => i.membershipId))];
    const [quiet, languages] = await Promise.all([
      this.quietHoursOf(ctx, members),
      this.languages.of(items.map((i) => i.userId)),
    ]);
    const written: string[] = [];
    for (const item of items) {
      let dueAt = item.at ?? now;
      if (quiet.get(item.membershipId) !== false && inQuietHours(dueAt, timezone)) dueAt = afterQuietHours(dueAt, timezone);
      const expired = item.expiresAt != null && dueAt.getTime() >= item.expiresAt.getTime();
      const words = item.words[languages.get(item.userId) ?? 'id'];
      const row = await this.notices.createOnce(ctx, {
        membershipId: item.membershipId,
        kind: item.kind,
        ref: item.ref ?? '',
        day: item.day,
        counted: !PUSH_RULES.UNCOUNTED.includes(item.kind),
        title: words.title,
        body: words.body,
        url: item.url,
        dueAt,
        expiresAt: item.expiresAt ?? null,
        status: expired ? 'skipped' : 'queued',
        reason: expired ? 'expired' : null,
      });
      if (row && !expired) written.push(String(row._id));
    }
    return written;
  }

  /** **Send what is due in this KPM** — or, with `ids`, only those notices — and say what happened. */
  async deliverDue(ctx: RequestContext, timezone: string, ids?: readonly string[]): Promise<DeliveryReport> {
    const report: DeliveryReport = { sent: 0, skipped: 0, failed: 0, retried: 0 };
    if (!this.enabled) return report;
    if (ids && ids.length === 0) return report;
    for (let n = 0; n < MAX_PER_RUN; n += 1) {
      const now = this.clock.now();
      const row = await this.notices.claimNext(ctx, now, new Date(now.getTime() - STALE_CLAIM_MS), ids);
      if (!row) break;
      const outcome = await this.deliverOne(ctx, timezone, row);
      report[outcome] += 1;
    }
    return report;
  }

  /** **The confirmation push** (R12): sent at once to the device that just allowed, whatever the hour; in no ledger. */
  async confirm(target: PushTarget, words: PushWords, language: Language): Promise<boolean> {
    if (!this.enabled) return false;
    const result = await this.sender.send(target, { ...words[language], url: '/home', tag: 'confirmation' });
    return result.outcome === 'sent';
  }

  private async deliverOne(
    ctx: RequestContext, timezone: string, row: PushNoticeDocument,
  ): Promise<keyof DeliveryReport> {
    const now = this.clock.now();
    const skip = async (reason: PushSkipReason) => {
      await this.notices.updateById(ctx, String(row._id), { $set: { status: 'skipped', reason } });
      return 'skipped' as const;
    };
    if (row.expiresAt && now.getTime() >= row.expiresAt.getTime()) return skip('expired');

    const setting = await this.settings.findOne(ctx, { membershipId: row.membershipId });
    if (setting?.off.includes(PUSH_SWITCH_OF[row.kind])) return skip('muted');

    const today = officeDay(now, timezone);
    if (row.counted) {
      const sentToday = await this.notices.count(ctx, {
        membershipId: row.membershipId, counted: true, status: 'sent', sentDay: today,
      });
      if (sentToday >= PUSH_RULES.DAILY_CAP) return skip('cap');
    }

    const devices = await this.subscriptions.find(ctx, { membershipId: row.membershipId });
    if (devices.length === 0) return skip('no_device');

    let accepted = 0;
    let gone = 0;
    let lastError: string | undefined;
    for (const device of devices) {
      const result = await this.sender.send(
        { endpoint: device.endpoint, p256dh: device.p256dh, auth: device.auth },
        { title: row.title, body: row.body, url: row.url, tag: `${row.kind}:${row.ref || row.day}` },
      );
      if (result.outcome === 'sent') {
        accepted += 1;
        await this.subscriptions.updateById(ctx, String(device._id), { $set: { lastSentAt: now } });
      } else if (result.outcome === 'gone') {
        // R12's subscription cleanup: a dead endpoint is ended where it was found, and never tried again.
        gone += 1;
        await this.subscriptions.updateById(ctx, String(device._id), { $set: { deletedAt: now, removedReason: 'gone' } });
      } else {
        lastError = result.error;
      }
    }

    if (accepted > 0) {
      await this.notices.updateById(ctx, String(row._id), {
        $set: { status: 'sent', sentAt: now, sentDay: today, devices: accepted, reason: null },
      });
      return 'sent';
    }
    if (gone === devices.length) return skip('no_device');

    const attempts = row.attempts + 1;
    if (attempts < PUSH_RULES.MAX_ATTEMPTS) {
      await this.notices.updateById(ctx, String(row._id), {
        $set: { status: 'queued', attempts, dueAt: new Date(now.getTime() + PUSH_RULES.TICK_MINUTES * 60_000) },
      });
      return 'retried';
    }
    this.logger.warn(`push ${row.kind} to ${row.membershipId} failed ${attempts} times: ${lastError ?? 'no answer'}`);
    await this.notices.updateById(ctx, String(row._id), { $set: { status: 'failed', attempts, reason: 'refused' } });
    return 'failed';
  }

  /** Each member's quiet-hours choice: `false` only where they turned it off. */
  private async quietHoursOf(ctx: RequestContext, members: readonly string[]): Promise<Map<string, boolean>> {
    const rows = await this.settings.find(ctx, { membershipId: { $in: members } });
    return new Map(rows.map((r) => [r.membershipId, r.quietHours]));
  }
}
