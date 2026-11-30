import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { baseSchemaOptions } from '@/common/schema/base.schema';
import { ACTIVITY_CREDIT_SOURCES, type ActivityCreditSource } from '@/domain/constants';

export type ActivityCreditDocument = HydratedDocument<ActivityCredit>;

/**
 * **One Calendar item counted in one person's activity, once** (P19.34-T3; ADR-0293 §6; R11: *"it adds 1 to Activity,
 * marked with a small grey · dari Calendar"*).
 *
 * The receipt of a `+1` the system wrote into `activityLogs` — **the idempotency record**: unique per
 * `(kpmId, membershipId, source, sourceId)`, so an item is counted once per person however often it is read, and a
 * count the member lowers with − is never put back. The day's count itself stays the member's to edit (− / +); this row
 * only says *one of them came from Calendar*, which Log Activity draws as *· dari Calendar*.
 *
 * - `source` — `event_check_in` (`sourceId` the event: written by the check-in) or `calendar_entry` (`sourceId` the
 *   entry: written lazily, after the entry's end, when its person next opens Home or Log Activity).
 * - `localDate` and `activityTypeCode` — the day and the row it was added to; **`null` on a baseline row**, which
 *   migration 0080 writes for every item that had ended before the count existed, so nothing from before is counted.
 *
 * By membership (invariant §2); soft-deleted with the person's records on erasure (P20-T1).
 */
@Schema({ ...baseSchemaOptions, collection: 'activityCredits' })
export class ActivityCredit {
  @Prop({ type: String, required: true })
  kpmId!: string;

  @Prop({ type: String, required: true })
  membershipId!: string;

  @Prop({ type: String, required: true, enum: ACTIVITY_CREDIT_SOURCES })
  source!: ActivityCreditSource;

  @Prop({ type: String, required: true })
  sourceId!: string;

  /** `YYYY-MM-DD` in the office's zone; `null` on a baseline row. */
  @Prop({ type: String, default: null })
  localDate!: string | null;

  /** The activity row it added one to, by code (invariant §4); `null` on a baseline row. */
  @Prop({ type: String, default: null })
  activityTypeCode!: string | null;

  /** Migration 0080's row for an item that ended before the count existed: counted for nothing. */
  @Prop({ type: Boolean, default: false })
  baseline!: boolean;

  @Prop({ type: Date, required: true })
  creditedAt!: Date;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;

  @Prop({ type: String, default: null })
  createdBy!: string | null;

  @Prop({ type: String, default: null })
  updatedBy!: string | null;
}

export const ActivityCreditSchema = SchemaFactory.createForClass(ActivityCredit);
/** Once per item and person: the count's idempotency. */
ActivityCreditSchema.index(
  { kpmId: 1, membershipId: 1, source: 1, sourceId: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);
/** A day's credits, for Log Activity's *· dari Calendar*. */
ActivityCreditSchema.index({ kpmId: 1, membershipId: 1, localDate: 1 });
