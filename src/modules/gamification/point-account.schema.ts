import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { baseSchemaOptions } from '@/common/schema/base.schema';
import { TIER_CODES, type TierCode } from '@/domain/constants';

export type PointAccountDocument = HydratedDocument<PointAccount>;

/**
 * **A member's year of points, as the ledger keeps up with it** (P19.35-T1 AC-3; ADR-0294 §3, §4): one row per
 * membership and calendar year.
 *
 * - `celebratedTier` — the highest tier whose full-screen celebration the member has seen this year (R6: *"shown
 *   once"*). A tier above it is celebrated on the next open, once; reaching it again after falling back is not.
 * - `settledAt` — when the member's own year was last settled from its sources (`POINTS_LEDGER.SELF_SETTLE_MINUTES`).
 *
 * By membership (invariant §2); soft-deleted with the person's records on erasure.
 */
@Schema({ ...baseSchemaOptions, collection: 'pointAccounts' })
export class PointAccount {
  @Prop({ type: String, required: true })
  kpmId!: string;

  @Prop({ type: String, required: true })
  membershipId!: string;

  @Prop({ type: Number, required: true })
  year!: number;

  @Prop({ type: String, enum: [...TIER_CODES, null], default: null })
  celebratedTier!: TierCode | null;

  @Prop({ type: Date, default: null })
  celebratedAt!: Date | null;

  @Prop({ type: Date, default: null })
  settledAt!: Date | null;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;

  @Prop({ type: String, default: null })
  createdBy!: string | null;

  @Prop({ type: String, default: null })
  updatedBy!: string | null;
}

export const PointAccountSchema = SchemaFactory.createForClass(PointAccount);
PointAccountSchema.index(
  { kpmId: 1, membershipId: 1, year: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);

export type PointSettlementDocument = HydratedDocument<PointSettlement>;

/**
 * **An office's year of points, as the ledger keeps up with it** (ADR-0294 §3): one row per KPM and calendar year.
 *
 * - `backfilledAt` — when the office's whole year was settled from its sources, once, on its first gamification read
 *   of the year: what existing data earned before the ledger existed, and every 1 January's fresh start.
 * - `settledAt` — when the office's current month was last settled (`POINTS_LEDGER.OFFICE_SETTLE_MINUTES`), so the
 *   leaderboard and *Bintang KPM* never wait on a signal somebody's write missed.
 */
@Schema({ ...baseSchemaOptions, collection: 'pointSettlements' })
export class PointSettlement {
  @Prop({ type: String, required: true })
  kpmId!: string;

  @Prop({ type: Number, required: true })
  year!: number;

  @Prop({ type: Date, default: null })
  backfilledAt!: Date | null;

  @Prop({ type: Date, default: null })
  settledAt!: Date | null;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;

  @Prop({ type: String, default: null })
  createdBy!: string | null;

  @Prop({ type: String, default: null })
  updatedBy!: string | null;
}

export const PointSettlementSchema = SchemaFactory.createForClass(PointSettlement);
PointSettlementSchema.index({ kpmId: 1, year: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });
