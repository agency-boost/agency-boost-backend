import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { baseSchemaOptions } from '@/common/schema/base.schema';
import { LEADERBOARD, POINT_SOURCES, RECOGNITIONS, type LeaderboardPeriod, type PointSource, type Recognition } from '@/domain/constants';
import type { TieReason } from '@/domain/metrics/leaderboard-period';

export type LeaderboardResultDocument = HydratedDocument<LeaderboardResult>;

/** What one action earned somebody in the period. */
@Schema({ _id: false })
export class ResultSource {
  @Prop({ type: String, required: true, enum: POINT_SOURCES }) source!: PointSource;
  @Prop({ type: Number, required: true }) count!: number;
  @Prop({ type: Number, required: true }) points!: number;
}
const ResultSourceSchema = SchemaFactory.createForClass(ResultSource);

/** One place of a final ranking. Their name and photo are read when it is shown, never copied here. */
@Schema({ _id: false })
export class ResultRow {
  @Prop({ type: String, required: true }) membershipId!: string;
  @Prop({ type: Number, required: true }) rank!: number;
  @Prop({ type: Number, required: true }) points!: number;
  @Prop({ type: Number, required: true }) closings!: number;
  @Prop({ type: Number, required: true }) recruits!: number;
  @Prop({ type: String, enum: ['closings', 'recruits', 'later', null], default: null }) tie!: TieReason | null;
  @Prop({ type: [ResultSourceSchema], default: [] }) sources!: ResultSource[];
}
const ResultRowSchema = SchemaFactory.createForClass(ResultRow);

/** One *Bintang KPM* of a final month. */
@Schema({ _id: false })
export class ResultStar {
  @Prop({ type: String, required: true, enum: RECOGNITIONS }) code!: Recognition;
  @Prop({ type: Number, required: true }) value!: number;
  @Prop({ type: String, default: null }) membershipId!: string | null;
}
const ResultStarSchema = SchemaFactory.createForClass(ResultStar);

/**
 * **A period's final result** (UI-301, UI-304, 2026-12-17): the ranking, every row's breakdown and — for a month — its six
 * *Bintang KPM*, written once and never changed, so a prize can be given from it.
 *
 * One row per KPM and period (the unique index), so it is written once however often it is asked for. **As the ledger
 * stood at 00.05 on the final day**, whenever the first read after it comes (`LeaderboardService.finalOf`).
 */
@Schema({ ...baseSchemaOptions, collection: 'leaderboardResults' })
export class LeaderboardResult {
  @Prop({ type: String, required: true }) kpmId!: string;
  @Prop({ type: String, required: true, enum: LEADERBOARD.PERIODS }) period!: LeaderboardPeriod;
  /** The period's first office day. */
  @Prop({ type: String, required: true }) from!: string;
  @Prop({ type: String, required: true }) to!: string;
  /** 00.05 on the final day: what the ranking is as of. */
  @Prop({ type: Date, required: true }) finalAt!: Date;
  @Prop({ type: [ResultRowSchema], default: [] }) rows!: ResultRow[];
  @Prop({ type: [ResultStarSchema], default: [] }) stars!: ResultStar[];
  @Prop({ type: Date, default: null }) deletedAt!: Date | null;
  @Prop({ type: String, default: null }) createdBy!: string | null;
  @Prop({ type: String, default: null }) updatedBy!: string | null;
}

export const LeaderboardResultSchema = SchemaFactory.createForClass(LeaderboardResult);
LeaderboardResultSchema.index(
  { kpmId: 1, period: 1, from: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } },
);
