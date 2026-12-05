import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { baseSchemaOptions } from '@/common/schema/base.schema';
import { EVENT_CHECK_IN_METHODS, type EventCheckInMethod } from '@/domain/constants';

export type EventRsvpDocument = HydratedDocument<EventRsvp>;

/** An RSVP as it stands: going, or cancelled. `null` on a row made by a claim or a confirmation alone. */
export const EVENT_RSVP_STATUSES = ['going', 'cancelled'] as const;
export type EventRsvpStatus = (typeof EVENT_RSVP_STATUSES)[number];

/**
 * **One member's standing with one event** (P18.2-T5; OD-31, D-status): the RSVP, the claim and the confirmation.
 *
 * One row per (event, membership), **keyed by the membership `_id`** (invariant §2) — a member who leaves and rejoins
 * is a new membership and starts fresh, and the first one's rows stay the office's. Three writers, each owning its
 * fields and writing them with a targeted `$set`, never the whole document:
 *
 * - **the member**: `rsvpStatus`, `rsvpAt`, `cancelledAt` and `declineReason` (until the event ends; P19.25, the answer
 *   to the invite — ADR-0281 §2), and `claimedAt` — *"I actually
 *   attended this event"*, from the end. **A claim is never attendance**;
 * - **a confirmer** — the Owner or an Admin, never for their own row: `confirmedAttended` (`true` attended, `false`
 *   marked absent, `null` not yet), `confirmedByMembershipId`, `confirmedAt`.
 *
 * Replaces the ERD's `attendedAt` / `attendanceSource` (`self | checkin | admin_confirmed`): the source is derivable
 * from which fields are set, and `checkin` is dropped — nothing in either prototype writes it.
 */
@Schema({ ...baseSchemaOptions, collection: 'eventRsvps' })
export class EventRsvp {
  @Prop({ type: String, required: true, index: true })
  kpmId!: string;

  @Prop({ type: String, required: true })
  eventId!: string;

  /** The membership `_id` — never a userId, never a name. */
  @Prop({ type: String, required: true })
  membershipId!: string;

  @Prop({ type: String, enum: EVENT_RSVP_STATUSES, default: null })
  rsvpStatus!: EventRsvpStatus | null;

  @Prop({ type: Date, default: null })
  rsvpAt!: Date | null;

  @Prop({ type: Date, default: null })
  cancelledAt!: Date | null;

  /**
   * ***Tidak ikut*'s reason** (P19.25-T1 AC-3; ADR-0281 §2): what the member typed when they said they will not come —
   * trimmed, at most `EVENT_DECLINE_REASON_MAX`, `null` when they gave none. Written with the cancellation and cleared by
   * *Ikut* and by taking the answer back. Free text under UU 27/2022: the audit log records that a reason was given,
   * never its words; on P20-T1's erasure and export cascade with the row. A row older than the field reads `null`.
   */
  @Prop({ type: String, default: null })
  declineReason!: string | null;

  /** The member said they came. Unlocks feedback; never makes `attended`. */
  @Prop({ type: Date, default: null })
  claimedAt!: Date | null;

  /** A confirmer's mark: `true` attended, `false` marked absent, `null` not marked. */
  @Prop({ type: Boolean, default: null })
  confirmedAttended!: boolean | null;

  @Prop({ type: String, default: null })
  confirmedByMembershipId!: string | null;

  @Prop({ type: Date, default: null })
  confirmedAt!: Date | null;

  /**
   * **The check-in** (P19.34-T2; ADR-0293 §3; R9: *"QR check-in = actually came"*): when the member was checked in —
   * by scanning the steward's rotating code (`qr`), or by a steward from *Daftar hadir* (`manual`) — and by whom
   * (`checkedInByMembershipId`: the member themselves for `qr`, the steward for `manual`; `null` for the Super Admin
   * inside the KPM). **Written once and never cleared**: a second scan answers the first. A check-in also writes the
   * roll call's mark (`confirmedAttended: true`) where nobody had marked the row, so every reading of *hadir* sees it;
   * **only a check-in counts** for Activity, Activation and points (R9). `null` on a row older than the fields.
   */
  @Prop({ type: Date, default: null })
  checkedInAt!: Date | null;

  @Prop({ type: String, enum: [...EVENT_CHECK_IN_METHODS, null], default: null })
  checkInMethod!: EventCheckInMethod | null;

  @Prop({ type: String, default: null })
  checkedInByMembershipId!: string | null;

  @Prop({ type: Date, default: null, index: true })
  deletedAt!: Date | null;

  @Prop({ type: String, default: null })
  createdBy!: string | null;

  @Prop({ type: String, default: null })
  updatedBy!: string | null;
}

export const EventRsvpSchema = SchemaFactory.createForClass(EventRsvp);
/** One live row per member and event; the roll call's read. */
EventRsvpSchema.index(
  { kpmId: 1, eventId: 1, membershipId: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);
/** The reader's own rows, for their list. */
EventRsvpSchema.index({ kpmId: 1, membershipId: 1, eventId: 1 });
/** An event's check-ins, newest first: the live list under the QR and *Daftar hadir* (P19.34-T2). */
EventRsvpSchema.index({ kpmId: 1, eventId: 1, checkedInAt: -1 });
