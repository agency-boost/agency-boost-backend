import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { baseSchemaOptions } from '@/common/schema/base.schema';
import { OFFICE_DECO_CODES, type OfficeDeco } from './office-game.rules';

export type OfficeGameDocument = HydratedDocument<OfficeGame>;

/**
 * **A member's year of *Kantor Agency Saya*** (the office game; `office-game.rules.ts`): one row per membership and
 * calendar year, so every 1 January starts a new office, as the tier does. What the rules call `OfficeState`.
 *
 * - `rev` — bumped by every write, which is pinned to the `rev` read: two taps at once lay coins once.
 *
 * By membership (invariant §2); soft-deleted with the person's records on erasure.
 */
@Schema({ ...baseSchemaOptions, collection: 'officeGames' })
export class OfficeGame {
  @Prop({ type: String, required: true })
  kpmId!: string;

  @Prop({ type: String, required: true })
  membershipId!: string;

  @Prop({ type: Number, required: true })
  year!: number;

  @Prop({ type: Number, default: 0 })
  stage!: number;

  @Prop({ type: Number, default: 0 })
  best!: number;

  @Prop({ type: Number, default: 0 })
  built!: number;

  @Prop({ type: Number, default: 0 })
  spent!: number;

  @Prop({ type: Number, default: 0 })
  lost!: number;

  @Prop({ type: Number, default: 0 })
  bonus!: number;

  @Prop({ type: [String], enum: OFFICE_DECO_CODES, default: [] })
  owned!: OfficeDeco[];

  @Prop({ type: String, default: null })
  startedOn!: string | null;

  @Prop({ type: String, default: null })
  chargedThrough!: string | null;

  @Prop({ type: String, default: null })
  bonusFor!: string | null;

  /** The last drop's stage fallen from and its day, until a log comes after it. */
  @Prop({ type: Number, default: null })
  droppedFrom!: number | null;

  @Prop({ type: String, default: null })
  droppedOn!: string | null;

  @Prop({ type: Number, default: 0 })
  rev!: number;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;

  @Prop({ type: String, default: null })
  createdBy!: string | null;

  @Prop({ type: String, default: null })
  updatedBy!: string | null;
}

export const OfficeGameSchema = SchemaFactory.createForClass(OfficeGame);
/** One live office per membership and year; `kpmId` leads (invariant §1). */
OfficeGameSchema.index(
  { kpmId: 1, membershipId: 1, year: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);
