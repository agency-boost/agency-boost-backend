import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { configSchemaOptions } from '@/common/schema/base.schema';
import type { FnaAnalysis, FnaAnswers, FnaPlan } from './fna.formulas';

export type FnaRecordDocument = HydratedDocument<FnaRecord>;

/**
 * **A Financial Needs Analysis saved on a lead** (P19.39-T3 AC-1; ADR-0298 §6; the data model, *Tenant: the Financial Needs
 * Analysis*). *Simpan di lead* writes it; the lead's card shows *Financial Needs Analysis · <date>* and reopening it
 * restores the answers, the strategy and the Kalkulator's values.
 *
 * - **`kpmId` leads every index**, and every read and write goes through `FnaRepository` (invariant §1).
 * - **One live record per lead**, keyed `{ kpmId, leadId }`: saving again replaces it (`version` moves on), whoever saves.
 *   `ownerMembershipId` (invariant §2) is whoever saved it last; **the reader is the lead's current owner**, checked on the
 *   lead, so a lead reassigned takes its analysis to its new owner (the permission review of Phases 19.32–19.41, finding
 *   7). Another member's — a leader's downline's included — is `404`.
 * - **The answers, the plan and the result as shown** are stored as plain objects (`FnaAnswers`, `FnaPlan`,
 *   `FnaAnalysis`), with the patokan they were worked out with — the record of what the client was told. Money inside is
 *   integer minor units (invariant §9).
 * - **A third party's finances** (PDP, UU 27/2022): read by its owner alone, **soft-deleted** (invariant §6), erased with
 *   the lead's other personal data by the cascading erasure (P20-T1).
 */
@Schema({ ...configSchemaOptions, collection: 'fnaAnalyses' })
export class FnaRecord {
  @Prop({ type: String, required: true })
  kpmId!: string;

  /** The membership `_id` of whoever saved it last; the reader is the lead's current owner. */
  @Prop({ type: String, required: true })
  ownerMembershipId!: string;

  /** One of the owner's leads. Kept when the lead is deleted; the card that shows it goes with the lead. */
  @Prop({ type: String, required: true })
  leadId!: string;

  /** ② *Pertanyaan* as saved. */
  @Prop({ type: Object, required: true })
  answers!: FnaAnswers;

  /** *Strategi*'s target and boxes, and the *Kalkulator alokasi*'s values. */
  @Prop({ type: Object, required: true })
  plan!: FnaPlan;

  /** ③ *Hasil* as it was shown when saved, and the patokan it used. */
  @Prop({ type: Object, required: true })
  result!: FnaAnalysis;

  @Prop({ type: Object, required: true })
  patokan!: Record<string, number>;

  /** *Financial Needs Analysis · <date>*: the last *Simpan di lead*. */
  @Prop({ type: Date, required: true })
  savedAt!: Date;

  /** The domain's number: 1 on the first save, one more on each. */
  @Prop({ type: Number, required: true })
  version!: number;

  @Prop({ type: String, default: null })
  createdBy!: string | null;

  @Prop({ type: String, default: null })
  updatedBy!: string | null;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

export const FnaRecordSchema = SchemaFactory.createForClass(FnaRecord);
/** One live analysis per lead (saving again replaces it). */
FnaRecordSchema.index({ kpmId: 1, leadId: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });
/** By the owner who saved last (the pill reads by the lead since finding 7, under the unique index above). */
FnaRecordSchema.index({ kpmId: 1, ownerMembershipId: 1, leadId: 1, deletedAt: 1 });
