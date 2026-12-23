import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { DomainException, NoMembershipException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import {
  isPushServiceEndpoint, PUSH_RULES, PUSH_STAFF_SWITCHES, PUSH_SWITCHES, PUSH_TIMES, type PushSwitch,
} from '@/domain/constants';
import { PushDelivery, PushLanguages } from './push-delivery';
import { PUSH_WORDS } from './push-words';
import { PUSH_REFUSALS as SAY } from './push.messages';
import { DeviceSessionRepository, DUPLICATE_KEY, PushSettingRepository, PushSubscriptionRepository } from './push.repositories';
import type { DeviceOpenedDto, PushSubscribeDto } from './push.dto';
import { WebPushSender } from './web-push/web-push.sender';

/** One switch in *Profil › Notifikasi*: whether it is on, and the facts its line prints. */
export interface PushSwitchView {
  code: PushSwitch;
  on: boolean;
  /** The office time it is sent, `HH:MM`, where it has one. */
  at: string | null;
  /** The day of the month, where it has one (N10: the 5th). */
  dayOfMonth: number | null;
  /** How long before the thing it reminds of (N3: 30). */
  minutesBefore: number | null;
}

/** This device's subscription, as the server holds it. */
export interface PushDeviceView {
  subscribed: boolean;
  askedCount: number;
  nextAskAt: string | null;
  neverAsk: boolean;
}

/** `GET /notifications/push`: everything the ask sheet, the Home cards and *Profil › Notifikasi* read. */
export interface PushStateView {
  /** `off` when the deployment has no VAPID keys (OD-499): nothing is asked and nothing is sent. */
  push: 'on' | 'off';
  /** The key a browser subscribes with, or `null` when push is off. */
  publicKey: string | null;
  /** In a KPM: a person in none has no notices to switch. */
  member: boolean;
  switches: PushSwitchView[];
  quietHours: { on: boolean; from: string; until: string };
  /** This device, when `?device=` named it; `null` otherwise. */
  device: PushDeviceView | null;
}

/** The facts each switch's line prints (R12's table; `PUSH_TIMES`, `PUSH_RULES`). */
const FACTS: Readonly<Record<PushSwitch, Omit<PushSwitchView, 'code' | 'on'>>> = {
  morning: { at: PUSH_TIMES.MORNING, dayOfMonth: null, minutesBefore: null },
  evening: { at: PUSH_TIMES.EVENING, dayOfMonth: null, minutesBefore: null },
  schedule: { at: null, dayOfMonth: null, minutesBefore: PUSH_RULES.SCHEDULE_LEAD_MINUTES },
  agency_update: { at: null, dayOfMonth: null, minutesBefore: null },
  requests: { at: null, dayOfMonth: null, minutesBefore: null },
  contest: { at: PUSH_TIMES.CONTEST, dayOfMonth: null, minutesBefore: null },
  team: { at: PUSH_TIMES.TEAM, dayOfMonth: null, minutesBefore: null },
  coaching: { at: PUSH_TIMES.COACHING, dayOfMonth: null, minutesBefore: null },
  survey: { at: null, dayOfMonth: null, minutesBefore: null },
  premium_table: { at: PUSH_TIMES.PREMIUM_TABLE, dayOfMonth: null, minutesBefore: null },
  data_upload: { at: PUSH_TIMES.DATA_UPLOAD, dayOfMonth: PUSH_RULES.DATA_UPLOAD_DAY, minutesBefore: null },
};

/**
 * **The switches this member can receive** (R12's *Who* column; OD-591): *Tim belum lapor* for a leader (somebody
 * reports to them), *Data bulanan* for the Owner and an Admin, every other one for everybody — **but a KPM's staff
 * admin**, who is sent only N4, N5 and N10 (ADR-0291 §4; the permission review of Phases 19.32–19.41, finding 3), is
 * offered those three switches alone (`PUSH_STAFF_SWITCHES`).
 */
export function switchesFor(ctx: RequestContext): PushSwitch[] {
  if (ctx.membership?.isStaff === true) return PUSH_SWITCHES.filter((code) => PUSH_STAFF_SWITCHES.includes(code));
  const steward = ctx.membership?.isKpmOwner === true || ctx.membership?.isKpmAdmin === true;
  return PUSH_SWITCHES.filter((code) => {
    if (code === 'team') return ctx.isLeader;
    if (code === 'data_upload') return steward;
    return true;
  });
}

/** base64url that decodes to exactly `length` octets (and, for a public key, starts 0x04). */
function octets(value: string, length: number, first?: number): boolean {
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(value)) return false;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.length === length && (first === undefined || bytes[0] === first);
}

/**
 * ***Profil › Notifikasi*, the ask and the device** (P19.41-T2, T3; ADR-0300 §3): read the state, save the switches and
 * quiet hours, and keep this device's subscription. Every route is the person's own — `ctx.membershipId`, never an id
 * from the request — so there is no door to another member's devices or switches, in this KPM or another.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly inFlight = new Set<Promise<unknown>>();

  constructor(
    private readonly sender: WebPushSender,
    private readonly delivery: PushDelivery,
    private readonly subscriptions: PushSubscriptionRepository,
    private readonly settings: PushSettingRepository,
    private readonly languages: PushLanguages,
    private readonly clock: Clock,
    private readonly devices: DeviceSessionRepository,
  ) {}

  /** `GET /notifications/push`. */
  async state(ctx: RequestContext, deviceId?: string): Promise<PushStateView> {
    const base = {
      push: this.sender.enabled ? 'on' as const : 'off' as const,
      publicKey: this.sender.publicKey,
    };
    const me = ctx.membershipId;
    if (!me || !ctx.kpmId) {
      return {
        ...base, member: false, switches: [], device: null,
        quietHours: { on: true, from: PUSH_RULES.QUIET_FROM, until: PUSH_RULES.QUIET_UNTIL },
      };
    }
    const [setting, device] = await Promise.all([
      this.settings.findOne(ctx, { membershipId: me }),
      deviceId ? this.subscriptions.findOne(ctx, { membershipId: me, deviceId }) : Promise.resolve(null),
    ]);
    const off = new Set(setting?.off ?? []);
    return {
      ...base,
      member: true,
      switches: switchesFor(ctx).map((code) => ({ code, on: !off.has(code), ...FACTS[code] })),
      quietHours: { on: setting?.quietHours ?? true, from: PUSH_RULES.QUIET_FROM, until: PUSH_RULES.QUIET_UNTIL },
      device: deviceId
        ? {
          subscribed: device !== null,
          askedCount: device?.askedCount ?? 0,
          nextAskAt: device?.nextAskAt?.toISOString() ?? null,
          neverAsk: device?.neverAsk ?? false,
        }
        : null,
    };
  }

  /** `PUT /notifications/push/settings`: the switches named, and quiet hours. Answers the state. */
  async saveSettings(ctx: RequestContext, body: { switches?: Record<string, unknown>; quietHours?: boolean }): Promise<PushStateView> {
    const me = this.requireMember(ctx);
    const turnOff: PushSwitch[] = [];
    const turnOn: PushSwitch[] = [];
    for (const [code, on] of Object.entries(body.switches ?? {})) {
      if (!(PUSH_SWITCHES as readonly string[]).includes(code) || typeof on !== 'boolean') {
        throw new DomainException(ErrorCode.VALIDATION_FAILED, SAY.VALIDATION_FAILED.switch({ code }), HttpStatus.BAD_REQUEST);
      }
      (on ? turnOn : turnOff).push(code as PushSwitch);
    }
    // Two writes, each atomic on its own: a switch turned off is added once, one turned on is taken out.
    await this.settings.upsertOne(ctx, { membershipId: me }, {
      $setOnInsert: { membershipId: me, ...(body.quietHours === undefined ? { quietHours: true } : {}) },
      ...(body.quietHours === undefined ? {} : { $set: { quietHours: body.quietHours } }),
      ...(turnOff.length > 0 ? { $addToSet: { off: { $each: turnOff } } } : {}),
    });
    if (turnOn.length > 0) await this.settings.updateMany(ctx, { membershipId: me }, { $pull: { off: { $in: turnOn } } });
    return this.state(ctx);
  }

  /**
   * `PUT /notifications/push/devices/:deviceId` — **this device allowed**: its subscription replaces any it had before,
   * and any other row with the same endpoint in this KPM (a phone handed to someone else); with `confirm`, the
   * confirmation push goes at once (R12). The push service is a browser's own (`PUSH_SERVICE_HOSTS`), or it is refused.
   */
  async subscribe(ctx: RequestContext, deviceId: string, body: PushSubscribeDto): Promise<PushDeviceView> {
    if (!this.sender.enabled) throw new DomainException(ErrorCode.PUSH_OFF, SAY.PUSH_OFF.notSwitchedOn, HttpStatus.SERVICE_UNAVAILABLE);
    const me = this.requireMember(ctx);
    if (!isPushServiceEndpoint(body.endpoint)) {
      throw new DomainException(ErrorCode.VALIDATION_FAILED, SAY.VALIDATION_FAILED.endpoint, HttpStatus.BAD_REQUEST);
    }
    if (!octets(body.keys.p256dh, 65, 0x04) || !octets(body.keys.auth, 16)) {
      throw new DomainException(ErrorCode.VALIDATION_FAILED, SAY.VALIDATION_FAILED.keys, HttpStatus.BAD_REQUEST);
    }
    const now = this.clock.now();
    await this.subscriptions.updateMany(
      ctx,
      { $or: [{ membershipId: me, deviceId }, { endpoint: body.endpoint }] },
      { $set: { deletedAt: now, removedReason: 'replaced' } },
    );
    const row = await this.subscriptions.create(ctx, {
      membershipId: me,
      userId: ctx.userId,
      deviceId,
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      platform: body.platform,
      standalone: body.standalone,
      askedCount: body.askedCount ?? 0,
      nextAskAt: body.nextAskAt ? new Date(body.nextAskAt) : null,
      neverAsk: body.neverAsk ?? false,
    });
    if (body.confirm) this.confirmLater(ctx.userId, { endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth });
    return { subscribed: true, askedCount: row.askedCount, nextAskAt: row.nextAskAt?.toISOString() ?? null, neverAsk: row.neverAsk };
  }

  /** `DELETE /notifications/push/devices/:deviceId` — this device stopped: its subscription ends (`turned_off`). */
  async unsubscribe(ctx: RequestContext, deviceId: string): Promise<PushDeviceView> {
    const me = this.requireMember(ctx);
    await this.subscriptions.updateMany(
      ctx, { membershipId: me, deviceId }, { $set: { deletedAt: this.clock.now(), removedReason: 'turned_off' } },
    );
    return { subscribed: false, askedCount: 0, nextAskAt: null, neverAsk: false };
  }

  /**
   * `PUT /notifications/push/devices/:deviceId/opened` — **the app started here**: one row per device, moved on. The day
   * it was last opened from the Home Screen icon is kept when it is later opened in a tab. A permission the person has
   * since blocked ends this device's subscription, which could no longer show anything.
   */
  async opened(ctx: RequestContext, deviceId: string, body: DeviceOpenedDto): Promise<void> {
    const me = this.requireMember(ctx);
    const now = this.clock.now();
    const write = () => this.devices.upsertOne(ctx, { membershipId: me, deviceId }, {
      $setOnInsert: { membershipId: me, deviceId, userId: ctx.userId },
      $set: {
        platform: body.platform, permission: body.permission, askedCount: body.askedCount, neverAsk: body.neverAsk,
        lastSeenAt: now, ...(body.standalone ? { lastStandaloneAt: now } : {}),
      },
    });
    // Two tabs opening at once both try to insert the device: the loser's duplicate key means the row is there now, so
    // writing again updates it.
    await write().catch((err: { code?: number }) => {
      if (err?.code !== DUPLICATE_KEY) throw err;
      return write();
    });
    if (body.permission === 'denied') {
      await this.subscriptions.updateMany(
        ctx, { membershipId: me, deviceId }, { $set: { deletedAt: now, removedReason: 'blocked' } },
      );
    }
  }

  /** Wait for a confirmation push still in flight: the specs. */
  async drain(): Promise<void> {
    await Promise.allSettled([...this.inFlight]);
  }

  private confirmLater(userId: string, target: { endpoint: string; p256dh: string; auth: string }): void {
    const sending: Promise<unknown> = this.languages.of([userId])
      .then((languages) => this.delivery.confirm(target, PUSH_WORDS.confirmation(), languages.get(userId) ?? 'id'))
      .catch((err: unknown) => this.logger.warn(`the confirmation push failed: ${String(err)}`))
      .finally(() => this.inFlight.delete(sending));
    this.inFlight.add(sending);
  }

  private requireMember(ctx: RequestContext): string {
    const me = ctx.membershipId;
    if (!me || !ctx.kpmId) throw new NoMembershipException();
    return me;
  }
}
