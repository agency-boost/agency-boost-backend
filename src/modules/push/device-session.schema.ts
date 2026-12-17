import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { baseSchemaOptions } from '@/common/schema/base.schema';
import { PUSH_PLATFORMS, type PushPlatform } from './push.schema';

/** What the browser says of notifications when the app starts (`Notification.permission`). */
export const DEVICE_PERMISSIONS = ['default', 'granted', 'denied', 'unsupported'] as const;
export type DevicePermission = (typeof DEVICE_PERMISSIONS)[number];

export type DeviceSessionDocument = HydratedDocument<DeviceSession>;

/**
 * **One device a member opens AgencyBoost on** (2026-12-17, the Compliance spec §4) — what *Home screen* and
 * *Notifikasi* on the KPM Overview read. The app reports it when it starts (`PUT /notifications/push/devices/:id/opened`).
 *
 * - `lastStandaloneAt` — the last time it was opened **from the Home Screen icon**. Kept when the app is later opened in
 *   a browser tab: the server cannot see an uninstall, so the Overview asks for one in the last 30 days.
 * - `permission`, `askedCount`, `neverAsk` — why a device has no notifications, where it has no subscription to say so.
 *
 * Tenant-scoped by membership. No personal data: a random device id, a device kind, two times and the ask's state.
 */
@Schema({ ...baseSchemaOptions, collection: 'deviceSessions' })
export class DeviceSession {
  @Prop({ type: String, required: true })
  kpmId!: string;

  @Prop({ type: String, required: true })
  membershipId!: string;

  /** The account, for the erasure that follows a person (invariant §6); never a key of anything here. */
  @Prop({ type: String, required: true })
  userId!: string;

  /** The id the device made once and keeps (`lib/push.ts`): the push subscription's own. */
  @Prop({ type: String, required: true })
  deviceId!: string;

  @Prop({ type: String, enum: PUSH_PLATFORMS, required: true })
  platform!: PushPlatform;

  @Prop({ type: Date, required: true })
  lastSeenAt!: Date;

  @Prop({ type: Date, default: null })
  lastStandaloneAt!: Date | null;

  @Prop({ type: String, enum: DEVICE_PERMISSIONS, default: 'default' })
  permission!: DevicePermission;

  @Prop({ type: Number, default: 0 })
  askedCount!: number;

  @Prop({ type: Boolean, default: false })
  neverAsk!: boolean;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

export const DeviceSessionSchema = SchemaFactory.createForClass(DeviceSession);
/** One row per device and member; the Overview reads an office's members at once. */
DeviceSessionSchema.index({ kpmId: 1, membershipId: 1, deviceId: 1 }, { unique: true });
