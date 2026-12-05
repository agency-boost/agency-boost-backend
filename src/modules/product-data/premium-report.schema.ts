import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { baseSchemaOptions } from '@/common/schema/base.schema';
import { PREMIUM_REPORT_STATUSES, type PremiumReportStatus } from '@/domain/constants/premium-tables';

export type PremiumReportDocument = HydratedDocument<PremiumReport>;

/** The card's inputs when the agent reported, as `POST /premiums/calculate` took them. */
export interface PremiumReportInputs {
  variant: string | null;
  plan: string | null;
  option: string | null;
  age: number;
  gender: 'male' | 'female';
  smoker: boolean | null;
  upMinor: number | null;
  payTerm: string | null;
  frequency: string | null;
}

/**
 * ***Premi tidak sesuai?*, one report** (P19.37-T3 AC-1; ADR-0296 §8; R6): an agent's premium in the app against the one
 * on the official illustration, with a photo of it — **stored with the product, the table version, every input, the
 * agent and the KPM** — and read on *Super Admin › Perusahaan › {company} › Produk › Laporan agen* by the Super Admin and
 * the holders of *Kelola data produk* for the company, who answer *Sudah benar* or *Perbaiki tabel*.
 *
 * **Written in the agent's KPM, read for the company** (ADR-0296 §8; the permission review of Phases 19.32–19.41,
 * finding 1): tenant-scoped — `kpmId` required and leading an index, every write through `PremiumReportRepository` — and
 * read on *Laporan agen* by `companyId` across the company's KPMs, through the repository's named cross-tenant reads
 * alone (`…ForCompanyAcrossTenants`), whose index is declared in `index-conventions.tenancy.spec.ts`. The agent's sheet
 * that writes it is Phase 19.38's (UI-255). Soft delete (invariant §6).
 */
@Schema({ ...baseSchemaOptions, collection: 'premiumReports' })
export class PremiumReport {
  @Prop({ type: String, required: true })
  companyId!: string;

  @Prop({ type: String, required: true })
  productId!: string;

  /** The version the app's premium came from, and its number — `null` where none was in force. */
  @Prop({ type: String, default: null })
  rateTableId!: string | null;

  @Prop({ type: Number, default: null })
  rateTableVersion!: number | null;

  /** The agent's office and membership (invariant §2: the membership `_id`, never a userId or a name). */
  @Prop({ type: String, required: true })
  kpmId!: string;

  @Prop({ type: String, required: true })
  membershipId!: string;

  @Prop({ type: Object, required: true })
  inputs!: PremiumReportInputs;

  /** *Di app* — read-only on the sheet — and *Di ilustrasi resmi*, minor units. */
  @Prop({ type: Number, default: null })
  appPremiumMinor!: number | null;

  @Prop({ type: Number, required: true })
  officialPremiumMinor!: number;

  @Prop({ type: String, default: 'IDR' })
  currency!: string;

  /** *Foto ilustrasi*, kept in the company's folder; `null` when none was sent. */
  @Prop({ type: String, default: null })
  photoKey!: string | null;

  @Prop({ type: String, default: null })
  photoType!: string | null;

  @Prop({ type: String, enum: PREMIUM_REPORT_STATUSES, default: 'open' })
  status!: PremiumReportStatus;

  @Prop({ type: Date, default: null })
  resolvedAt!: Date | null;

  @Prop({ type: String, default: null })
  resolvedBy!: string | null;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const PremiumReportSchema = SchemaFactory.createForClass(PremiumReport);

/** An office's own reports, its agents' — the tenant's index (invariant §1). */
PremiumReportSchema.index({ kpmId: 1, membershipId: 1, deletedAt: 1, createdAt: -1 });
/**
 * *Laporan agen*: a company's reports from every KPM, the open ones counted, newest first — the named cross-tenant reads'
 * index (ADR-0296 §8), declared in `CROSS_TENANT_INDEXES`.
 */
PremiumReportSchema.index({ companyId: 1, deletedAt: 1, status: 1, createdAt: -1 });
