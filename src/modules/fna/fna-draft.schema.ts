import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { configSchemaOptions } from '@/common/schema/base.schema';
import type { FnaAnswers, FnaPlan } from './fna.formulas';

export type FnaDraftDocument = HydratedDocument<FnaDraft>;

/** **How long a draft is kept** after its last change (owner, 16 Dec; R1's open question 1): 30 days, then erased. */
export const FNA_DRAFT_TTL_DAYS = 30;

/**
 * **A Financial Needs Analysis draft** (R1, 14 Dec; UI-271): the answers and the plan as the agent fills them in, saved
 * as they go, so leaving and coming back restores everything. **One per lead**, the lead's current owner's alone — read
 * and written only through `FnaDraftRepository`, checked on the lead like the saved analysis.
 *
 * - **A third party's finances, kept briefly** (PDP, UU 27/2022 — *mas Zul's decision before merge*): **erased**, not
 *   soft-deleted, when *Simpan di lead* writes the report, and by Mongo's TTL index `FNA_DRAFT_TTL_DAYS` after its last
 *   change (`expiresAt`).
 * - No result is stored: reopening works it out again.
 */
@Schema({ ...configSchemaOptions, collection: 'fnaDrafts' })
export class FnaDraft {
  @Prop({ type: String, required: true })
  kpmId!: string;

  @Prop({ type: String, required: true })
  ownerMembershipId!: string;

  @Prop({ type: String, required: true })
  leadId!: string;

  @Prop({ type: Object, required: true })
  answers!: FnaAnswers;

  @Prop({ type: Object, required: true })
  plan!: FnaPlan;

  /** The step the agent was on: *pertanyaan* or *hasil*. */
  @Prop({ type: String, enum: ['pertanyaan', 'hasil'], default: 'pertanyaan' })
  step!: 'pertanyaan' | 'hasil';

  /** *Tersimpan otomatis · {tanggal}, {jam}*: the last autosave. */
  @Prop({ type: Date, required: true })
  savedAt!: Date;

  /** Mongo erases the draft at this time (`savedAt` + 30 days). */
  @Prop({ type: Date, required: true })
  expiresAt!: Date;

  @Prop({ type: String, default: null })
  createdBy!: string | null;

  @Prop({ type: String, default: null })
  updatedBy!: string | null;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

export const FnaDraftSchema = SchemaFactory.createForClass(FnaDraft);
/** One draft per lead. */
FnaDraftSchema.index({ kpmId: 1, leadId: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });
/** Erased 30 days after the last change. */
FnaDraftSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
