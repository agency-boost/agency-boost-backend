import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { baseSchemaOptions } from '@/common/schema/base.schema';
import { PUSH_KINDS, PUSH_SWITCHES, type PushKind, type PushSwitch } from '@/domain/constants';

/** The device kinds the screens tell apart (R12's device table). */
export const PUSH_PLATFORMS = ['android', 'ios', 'desktop', 'other'] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

/** Why a subscription stopped: the push service said it is gone, the device replaced it, the member turned it off, or the browser blocks it. */
export const PUSH_REMOVED_REASONS = ['gone', 'replaced', 'turned_off', 'blocked'] as const;
export type PushRemovedReason = (typeof PUSH_REMOVED_REASONS)[number];

export type PushSubscriptionDocument = HydratedDocument<PushSubscription>;

/**
 * **One device's push subscription, for one membership** (P19.41-T3 AC-1; ADR-0300 §3). What the browser handed over —
 * the push service's `endpoint` and the two keys the payload is encrypted to (`p256dh`, `auth`) — with the device's own
 * id, so a phone that subscribes again replaces its row rather than adding one.
 *
 * - **Tenant-scoped by membership** (invariants §1, §2): `kpmId` leads every index; the membership `_id` is the key. A
 *   person in two KPMs has a row in each, from the KPM they were in when they allowed it.
 * - **The ask's state rides along** (R12: *"Store per device: asked_count, next_ask_at, never_ask"*): the device keeps it
 *   in its own storage and mirrors it here once a subscription exists, so it survives a cleared browser.
 * - **Soft-deleted, never removed** (invariant §6): when the push service answers 404 or 410 the row gets `deletedAt`
 *   and `removedReason: 'gone'`; a new subscription from the device replaces it (`replaced`); turning notifications off
 *   on the device ends it (`turned_off`).
 * - **No personal data**: an endpoint and two keys, a device kind and three counters.
 */
@Schema({ ...baseSchemaOptions, collection: 'pushSubscriptions' })
export class PushSubscription {
  @Prop({ type: String, required: true })
  kpmId!: string;

  @Prop({ type: String, required: true })
  membershipId!: string;

  /** The account, for the erasure that follows a person (invariant §6); never a key of anything here. */
  @Prop({ type: String, required: true })
  userId!: string;

  /** A random id the device made once and keeps (`lib/push.ts`), up to 64 characters. */
  @Prop({ type: String, required: true })
  deviceId!: string;

  @Prop({ type: String, required: true })
  endpoint!: string;

  @Prop({ type: String, required: true })
  p256dh!: string;

  @Prop({ type: String, required: true })
  auth!: string;

  @Prop({ type: String, enum: PUSH_PLATFORMS, required: true })
  platform!: PushPlatform;

  /** Opened from the Home Screen icon when it subscribed (R11). */
  @Prop({ type: Boolean, default: false })
  standalone!: boolean;

  @Prop({ type: Number, default: 0 })
  askedCount!: number;

  @Prop({ type: Date, default: null })
  nextAskAt!: Date | null;

  @Prop({ type: Boolean, default: false })
  neverAsk!: boolean;

  /** The last push the service accepted for it. */
  @Prop({ type: Date, default: null })
  lastSentAt!: Date | null;

  @Prop({ type: String, enum: [...PUSH_REMOVED_REASONS, null], default: null })
  removedReason!: PushRemovedReason | null;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

export const PushSubscriptionSchema = SchemaFactory.createForClass(PushSubscription);
/** A member's live devices: every send reads them. */
PushSubscriptionSchema.index({ kpmId: 1, membershipId: 1, deletedAt: 1 });
/** One device's row, replaced when it subscribes again. */
PushSubscriptionSchema.index({ kpmId: 1, membershipId: 1, deviceId: 1 });
/** An endpoint the push service called gone, wherever it was registered in the KPM. */
PushSubscriptionSchema.index({ kpmId: 1, endpoint: 1 });

export type PushSettingDocument = HydratedDocument<PushSetting>;

/**
 * ***Profil › Notifikasi*'s choices, for one membership** (P19.41-T2 AC-1; R12 *"Each type switchable … quiet hours"*):
 * the switches turned off (every one is on until turned off) and quiet hours, on by default. Per membership, as the
 * notifications are: a leader's *Tim belum lapor* is about a team in one KPM. A member with no row has every switch on
 * and quiet hours on.
 */
@Schema({ ...baseSchemaOptions, collection: 'pushSettings' })
export class PushSetting {
  @Prop({ type: String, required: true })
  kpmId!: string;

  @Prop({ type: String, required: true })
  membershipId!: string;

  @Prop({ type: [String], enum: PUSH_SWITCHES, default: [] })
  off!: PushSwitch[];

  @Prop({ type: Boolean, default: true })
  quietHours!: boolean;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

export const PushSettingSchema = SchemaFactory.createForClass(PushSetting);
PushSettingSchema.index({ kpmId: 1, membershipId: 1 }, { unique: true });

/** Where a notice stands. `sending` is claimed by one run; `skipped` and `failed` say why in `reason`. */
export const PUSH_NOTICE_STATUSES = ['queued', 'sending', 'sent', 'skipped', 'failed'] as const;
export type PushNoticeStatus = (typeof PUSH_NOTICE_STATUSES)[number];

/** Why a notice was not sent. */
export const PUSH_SKIP_REASONS = ['muted', 'cap', 'no_device', 'expired', 'push_off', 'refused'] as const;
export type PushSkipReason = (typeof PUSH_SKIP_REASONS)[number];

export type PushNoticeDocument = HydratedDocument<PushNotice>;

/**
 * **One push notice to one member** (P19.41-T3 AC-1; ADR-0300 §5): N1–N12, with the words it will show, where it opens,
 * when it may go, and what became of it.
 *
 * **Idempotent per notification, person and day**: the unique index is `(kpmId, membershipId, kind, ref, day)` — `ref`
 * the thing it is about (an event, a post, a survey; empty for the daily ones) and `day` the office day it belongs to —
 * so a run repeated, or two runs racing, write one row and send one push.
 *
 * **What it carries** (the security and privacy rules, *Push notifications*): a title, a line, an app path and a tag. The
 * line never names a person or a client and never repeats anything a member typed; the push service sees none of it,
 * since the payload is encrypted to the device (RFC 8291).
 */
@Schema({ ...baseSchemaOptions, collection: 'pushNotices' })
export class PushNotice {
  @Prop({ type: String, required: true })
  kpmId!: string;

  @Prop({ type: String, required: true })
  membershipId!: string;

  @Prop({ type: String, enum: PUSH_KINDS, required: true })
  kind!: PushKind;

  /** What it is about: an event, a post, a survey run, a table — `''` for the once-a-day notices. */
  @Prop({ type: String, default: '' })
  ref!: string;

  /** The office day it belongs to, `YYYY-MM-DD` (Asia/Jakarta through `kpms.timezone`). */
  @Prop({ type: String, required: true })
  day!: string;

  /** Counted toward `PUSH_RULES.DAILY_CAP` — every notice but N5 and N6. */
  @Prop({ type: Boolean, required: true })
  counted!: boolean;

  @Prop({ type: String, required: true })
  title!: string;

  @Prop({ type: String, default: '' })
  body!: string;

  /** The app path a tap opens: `/activity/log`, `/events/<id>` … */
  @Prop({ type: String, required: true })
  url!: string;

  /** When it may go: now, its scheduled time, or 07:00 after quiet hours. */
  @Prop({ type: Date, required: true })
  dueAt!: Date;

  /** After this it is not sent at all: a reminder for an event that has started. */
  @Prop({ type: Date, default: null })
  expiresAt!: Date | null;

  @Prop({ type: String, enum: PUSH_NOTICE_STATUSES, default: 'queued' })
  status!: PushNoticeStatus;

  @Prop({ type: String, enum: [...PUSH_SKIP_REASONS, null], default: null })
  reason!: PushSkipReason | null;

  @Prop({ type: Number, default: 0 })
  attempts!: number;

  @Prop({ type: Date, default: null })
  claimedAt!: Date | null;

  @Prop({ type: Date, default: null })
  sentAt!: Date | null;

  /** The office day it was sent on, which the daily cap counts. */
  @Prop({ type: String, default: null })
  sentDay!: string | null;

  /** How many of the member's devices the push service accepted it for. */
  @Prop({ type: Number, default: 0 })
  devices!: number;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

export const PushNoticeSchema = SchemaFactory.createForClass(PushNotice);
/** The idempotency key: one notice per notification, person, thing and day. */
PushNoticeSchema.index({ kpmId: 1, membershipId: 1, kind: 1, ref: 1, day: 1 }, { unique: true });
/** What is due in a KPM, oldest first. */
PushNoticeSchema.index({ kpmId: 1, status: 1, dueAt: 1 });
/** The daily cap: what a member was sent on a day. */
PushNoticeSchema.index({ kpmId: 1, membershipId: 1, sentDay: 1, status: 1 });
