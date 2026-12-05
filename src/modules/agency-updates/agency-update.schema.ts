import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { baseSchemaOptions } from '@/common/schema/base.schema';

export type AgencyUpdateDocument = HydratedDocument<AgencyUpdate>;

/** **The post's one PDF** (R9: *"exactly 1 PDF"*): what storage reported for it, never what the browser claimed (ADR-0040). */
@Schema({ _id: false })
export class AgencyUpdateFile {
  @Prop({ type: String, required: true })
  storageKey!: string;

  /** The file's own name as it was picked, for *Unduh*. */
  @Prop({ type: String, required: true })
  fileName!: string;

  @Prop({ type: String, required: true })
  mimeType!: string;

  @Prop({ type: Number, required: true })
  bytes!: number;
}

export const AgencyUpdateFileSchema = SchemaFactory.createForClass(AgencyUpdateFile);

/**
 * ***Agency Update***, **one post of a KPM to the whole KPM** (P19.40-T1; ADR-0299 §1; R9; UI-259 (26 Nov)): a title and
 * exactly one PDF — no text body, no image, no link — written by the KPM's Owner, an Admin or a core leader, read by every
 * member of that KPM and **never across KPMs** (`kpmId`, the repository, invariant §1).
 *
 * - **Who wrote it** is kept for *own posts* (⋯ *Ganti judul atau PDF* / *Hapus*) and the audit log, and **shown nowhere**
 *   (R9: *"no author, role label or date shown"*): `postedByUserId` — the Super Admin inside a KPM is nobody's member
 *   there (ADR-0268 §3) — and the membership where there is one (invariant §2).
 * - **`recipientCount`**: the people it was sent to (N4), the author left out — *"Terkirim ke n orang"*.
 * - **Soft-deleted** (invariant §6): *Hapus* writes `deletedAt` and who; the PDF's asset is released, never removed.
 */
@Schema({ ...baseSchemaOptions, collection: 'agencyUpdates' })
export class AgencyUpdate {
  @Prop({ type: String, required: true })
  kpmId!: string;

  @Prop({ type: String, required: true })
  title!: string;

  @Prop({ type: AgencyUpdateFileSchema, required: true })
  file!: AgencyUpdateFile;

  /** When it was sent: the list's order (newest first), *Baru* and the Home card's seven days (`AGENCY_UPDATE`). */
  @Prop({ type: Date, required: true })
  postedAt!: Date;

  @Prop({ type: String, required: true })
  postedByUserId!: string;

  /** The author's membership in this KPM; `null` for the Super Admin inside it (ADR-0268 §3). */
  @Prop({ type: String, default: null })
  postedByMembershipId!: string | null;

  /** How many people N4 went to when it was sent, the author left out. */
  @Prop({ type: Number, required: true })
  recipientCount!: number;

  /** The last *Ganti judul atau PDF*; `null` until then. Changing it neither moves `postedAt` nor notifies again. */
  @Prop({ type: Date, default: null })
  editedAt!: Date | null;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;

  @Prop({ type: String, default: null })
  deletedByUserId!: string | null;
}

export const AgencyUpdateSchema = SchemaFactory.createForClass(AgencyUpdate);
/** The list, newest first, and the Home card's newest one — live posts of one KPM. */
AgencyUpdateSchema.index({ kpmId: 1, deletedAt: 1, postedAt: -1 });
