import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { baseSchemaOptions } from '@/common/schema/base.schema';
import { POINT_SOURCES, type PointSource } from '@/domain/constants';

export type PointEntryDocument = HydratedDocument<PointEntry>;

/**
 * **One unit of points earned, once** (P19.35-T1 AC-1; ADR-0294 §1, §2; R5) — the points ledger, `pointLedger`.
 *
 * One row per unit a source earns — a day with an activity, a lead, one presentation of a day, a session, a check-in, a
 * module, one policy of a month's upload, a recruit — **keyed by its source** (`sourceKey`, unique per membership), so
 * a source is counted once however often it is read, signalled or settled.
 *
 * **Append-only** (ADR-0294 §2): a key's member, points and day are written once and never changed; a row is never
 * deleted. A source that no longer qualifies — a lead deleted, a presentation taken back with −, an import reverted — is
 * **voided** (`voidedAt`), and revived if it returns. A year's points are its rows' `points`, voided ones left out.
 *
 * - `localDate` — the office day it counts on (invariant §9): the log's day, the lead's creation, the session's first
 *   finalize, the module's completion, the event's start, the recruit's join date — and for a closing **the day the
 *   office's upload named it** (R5), never the lead's status.
 * - `refId` — what it was for (the lead, the event, the session, the module's code, the recruit's membership), so
 *   *Riwayat* names it at read time; nothing personal is copied here.
 * - `detail` — `held` / `attended` for a session, the data month `YYYY-MM` for a closing; `null` otherwise.
 *
 * By membership (invariant §2); `deletedAt` only by erasure (invariant §6).
 */
@Schema({ ...baseSchemaOptions, collection: 'pointLedger' })
export class PointEntry {
  @Prop({ type: String, required: true })
  kpmId!: string;

  @Prop({ type: String, required: true })
  membershipId!: string;

  @Prop({ type: String, required: true, enum: POINT_SOURCES })
  source!: PointSource;

  @Prop({ type: String, required: true })
  sourceKey!: string;

  @Prop({ type: Number, required: true })
  points!: number;

  /** `YYYY-MM-DD` in the office's zone: the day the points count on. */
  @Prop({ type: String, required: true })
  localDate!: string;

  /** The calendar year of `localDate` — the tier's year (R6). */
  @Prop({ type: Number, required: true })
  year!: number;

  @Prop({ type: String, default: null })
  refId!: string | null;

  @Prop({ type: String, default: null })
  detail!: string | null;

  /** The source withdrew it: left out of every sum, kept as written. */
  @Prop({ type: Date, default: null })
  voidedAt!: Date | null;

  /**
   * When it was earned: its source's own time where the source keeps one — the lead's creation, the module's completion,
   * the session's finalize, the check-in, the day's log, the upload's commit — never later than when it was written
   * (by a signal, a settle or the year's backfill). A *Final* compares this with its moment, so a source written before
   * it and settled after still counts.
   */
  @Prop({ type: Date, required: true })
  earnedAt!: Date;

  /**
   * The last time it was voided before being revived, and when it was revived: the stretch it did not count. A *Final*
   * written later leaves it out if its moment falls inside (`voidedAt` alone is `null` again after a revive).
   */
  @Prop({ type: Date, default: null })
  lastVoidedAt!: Date | null;

  @Prop({ type: Date, default: null })
  revivedAt!: Date | null;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;

  @Prop({ type: String, default: null })
  createdBy!: string | null;

  @Prop({ type: String, default: null })
  updatedBy!: string | null;
}

export const PointEntrySchema = SchemaFactory.createForClass(PointEntry);
/** Once per source and person: the ledger's idempotency. */
PointEntrySchema.index(
  { kpmId: 1, membershipId: 1, sourceKey: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);
/** A person's year, day by day: the Poin card, *Riwayat*, *Cara*. */
PointEntrySchema.index({ kpmId: 1, membershipId: 1, localDate: 1 });
/** The office's month or week: the leaderboard, *Bintang KPM*, *Naik tier*. */
PointEntrySchema.index({ kpmId: 1, localDate: 1, source: 1 });
