import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { configSchemaOptions } from '@/common/schema/base.schema';
import { PROPOSAL_STATUSES, type ProposalStatus } from '@/domain/constants';
import type { ProposalClient } from './proposal-client';
import type { ProposalInsured } from './proposal-insured';
import type { StoredItem } from './proposal-items';

export type ProposalDocument = HydratedDocument<Proposal>;

/**
 * The client, as the proposal holds it (ADR-0221 §1; *since 2026-11-12, P19.14-T1, ADR-0254:* the name copied from the
 * lead, and the age, its day, the gender and the details entered at step 1 — `proposal-client.ts`).
 */
export type ProposalClientCopy = ProposalClient;

/**
 * **A proposal: the agent's own record of what was offered to one of their Sales leads** (P19.7-T2; ADR-0221 §1;
 * the data model, *Tenant: the proposal*). One document, its items inside it, so an autosave is one write with one version and
 * the three steps and the PDF are one read.
 *
 * - **`kpmId` leads every index**, and every read and write goes through `ProposalRepository` (invariant §1).
 * - **Owned by one membership** (`ownerMembershipId`, invariant §2) and answered to nobody else: another member's — a
 *   leader's downline's included — is `404 PROPOSAL_NOT_FOUND`.
 * - **`items` are stored as plain objects** (`StoredItem`, checked by `proposal-items.ts`), as a product's proposal fields
 *   are: an item is never read without its proposal, and its shape is the snapshot's (ADR-0225 §6).
 * - **No share token, and no field a public route could read** (decision 3). **Soft delete** (invariant §6).
 * - `version` is the domain's number, pinned by every write (`expectedVersion`); `configSchemaOptions` keeps Mongoose's
 *   own counter out of it, as the lead's is.
 * - **`minimize: false`** keeps an item's empty `fieldValues` as `{}` when the proposal is created with its first
 *   product (`POST /proposals`, the duplicate). Without it Mongoose dropped the `{}` on create only, and a product with
 *   no fields of its own and no sum assured (a plan product) made the PDF a 500. Readers still take a missing
 *   `fieldValues` as `{}`: proposals saved before this keep their shape.
 */
@Schema({ ...configSchemaOptions, collection: 'proposals', minimize: false })
export class Proposal {
  @Prop({ type: String, required: true })
  kpmId!: string;

  /** The agent's membership `_id`: the proposal's owner, and the only reader. */
  @Prop({ type: String, required: true })
  ownerMembershipId!: string;

  /** One of the owner's Sales leads. Kept when the lead is deleted: the proposal stays under the client's name. */
  @Prop({ type: String, required: true })
  leadId!: string;

  /**
   * **The client: the lead's name, and what step 1 entered** (ADR-0254 §1): `{ name, age, ageSetOn, gender, details }`.
   * Never written back to the lead.
   */
  @Prop({ type: Object, required: true })
  client!: ProposalClientCopy;

  /*
   * *Removed 2026-11-12 (P19.14-T2; ADR-0255 §1, §2; migration `0063-proposal-items-carry-cara-bayar`):* the proposal-wide
   * `channel` and `payFrequency`. Each item carries its own *Cara bayar*; a syariah product is a product of its own.
   */

  /**
   * **② *Data*: the *Tertanggung*** (P19.38-T2 AC-2; ADR-0297 §4) — *Diri sendiri*, *Pasangan*, *Anak* or *Lainnya*, the
   * age at the next birthday (with the birth date where one was typed), the gender and *Merokok* (`proposal-insured.ts`).
   * Every product of the proposal is priced for them. `null` on a draft made at ① and on a proposal made before P19.38,
   * whose insured is read from `client`. Never written to the lead.
   */
  @Prop({ type: Object, default: null })
  insured!: ProposalInsured | null;

  /** *Tampilkan total*, off by default (the result screen's switch). */
  @Prop({ type: Boolean, default: false })
  showTotal!: boolean;

  @Prop({ type: String, enum: PROPOSAL_STATUSES, default: 'draft' })
  status!: ProposalStatus;

  /** The last *Simpan PDF*. */
  @Prop({ type: Date, default: null })
  doneAt!: Date | null;

  /** The first *Simpan PDF*, written once: `PROPOSALS_MADE` counts it, and the lead's note is dated by it. */
  @Prop({ type: Date, default: null })
  firstDoneAt!: Date | null;

  /** The item names at the first *Simpan PDF*, in order, written once: the lead's *"Proposal dibuat · …"*. */
  @Prop({ type: [String], default: [] })
  firstDoneProducts!: string[];

  /**
   * **The last *Kirim*** (P19.38-T3 AC-2; ADR-0297 §7): *Terkirim* while the proposal is `done` — any change makes it a
   * *Draf* again, and the next *Kirim* sends it again. Migration `0084-proposals-sent` set it from `doneAt` on every
   * proposal finished before (OD-563).
   */
  @Prop({ type: Date, default: null })
  sentAt!: Date | null;

  /** The first *Kirim*, written once. */
  @Prop({ type: Date, default: null })
  firstSentAt!: Date | null;

  @Prop({ type: [Object], default: [] })
  items!: StoredItem[];

  /** The proposal this one was duplicated from, or `null`. */
  @Prop({ type: String, default: null })
  duplicatedFrom!: string | null;

  /** Monotonic, every write; a write pinned to an older one is `409 VERSION_CONFLICT`. Starts at 1. */
  @Prop({ type: Number, required: true, default: 1 })
  version!: number;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;

  @Prop({ type: String, default: null })
  deletedBy!: string | null;

  @Prop({ type: String, default: null })
  createdBy!: string | null;

  @Prop({ type: String, default: null })
  updatedBy!: string | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const ProposalSchema = SchemaFactory.createForClass(Proposal);

/** *Riwayat*: the owner's live proposals, newest change first (ADR-0221 §1). */
ProposalSchema.index({ kpmId: 1, ownerMembershipId: 1, deletedAt: 1, updatedAt: -1 });
/** The lead list's pill and the lead sheet's *Proposal* section. */
ProposalSchema.index({ kpmId: 1, leadId: 1, deletedAt: 1, updatedAt: -1 });
/** *Proposal saya*'s *Terkirim* tab, newest *Kirim* first (P19.38-T3 AC-1). */
ProposalSchema.index({ kpmId: 1, ownerMembershipId: 1, deletedAt: 1, sentAt: -1 });
/** The leaders' counts, `PROPOSALS_MADE` (§A.16). */
ProposalSchema.index({ kpmId: 1, ownerMembershipId: 1, firstDoneAt: 1 });
