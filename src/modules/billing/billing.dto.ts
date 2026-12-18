import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import { BILLING, SUBSCRIPTION_PLANS, type SubscriptionPlan } from '@/domain/constants';
import { field } from '@/common/validation/violations';
import { BILLING_REFUSALS } from './billing.messages';

const SAY = BILLING_REFUSALS.VALIDATION_FAILED;

/** *Semua* or *Perlu tindakan* on *Langganan per KPM* (P19.23-T5 AC-4). */
export const BILLING_KPM_FILTERS = ['all', 'needs_action'] as const;
export type BillingKpmFilter = (typeof BILLING_KPM_FILTERS)[number];

/** `GET /admin/billing/kpms?filter=` (ADR-0279 §6). Anything else is refused. */
export class BillingKpmsQueryDto {
  @ApiPropertyOptional({
    enum: BILLING_KPM_FILTERS,
    description: '`all` (the default) or `needs_action` — the rows and the *Total* row; the summary always reads every KPM.',
  })
  @IsOptional()
  @IsIn(BILLING_KPM_FILTERS, { message: field(SAY.filter) })
  filter?: BillingKpmFilter;
}

/** ***Diskon***: a percent with at most one decimal, or an amount in sen for the whole period (*Pricing Simple*). */
export class OfferDiscountDto {
  @ApiProperty({ enum: ['percent', 'amount'] })
  @IsIn(['percent', 'amount'], { message: field(SAY.discountType) })
  type!: 'percent' | 'amount';

  @ApiPropertyOptional({ example: 12.2, description: 'With `percent`: from 0 to 100, at most one decimal.' })
  @ValidateIf((o: OfferDiscountDto) => o.type === 'percent')
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 1 }, { message: field(SAY.percent) })
  @Min(0, { message: field(SAY.percent) })
  @Max(BILLING.DISCOUNT_PERCENT_MAX, { message: field(SAY.percent) })
  percent?: number;

  @ApiPropertyOptional({
    example: 1_127_280_000,
    description: 'With `amount`: IDR minor units, whole rupiah, for the whole period, at most the Harga.',
  })
  @ValidateIf((o: OfferDiscountDto) => o.type === 'amount')
  @IsInt({ message: field(SAY.amount) })
  @Min(0, { message: field(SAY.amount) })
  amountMinor?: number;
}

/**
 * **The calculator's inputs** (ADR-0279 §2; *Pricing Simple*): what *Simpan ke KPM* stores and *Buat PDF* prints. **No
 * figure and no price**: the price is the server's Rp 350.000 and the server prices the rest (`price-offer.ts`), so a
 * total the browser worked out is never trusted.
 */
export class OfferInputDto {
  @ApiProperty({ example: 22, minimum: 1, description: '*Jumlah leader*: the leaders priced, and the leader limit once saved.' })
  @IsInt({ message: field(SAY.leaders) })
  @Min(1, { message: field(SAY.leaders) })
  leaders!: number;

  @ApiPropertyOptional({ example: 80, nullable: true, description: '*Jumlah agent (Opsional)*: never billed.' })
  @IsOptional()
  @IsInt({ message: field(SAY.agents) })
  @Min(0, { message: field(SAY.agents) })
  agents?: number | null;

  @ApiProperty({ enum: SUBSCRIPTION_PLANS, description: '*Tahunan* (`annual`, 5% off) or *6 bulan* (`six_months`).' })
  @IsIn(SUBSCRIPTION_PLANS, { message: field(SAY.plan) })
  plan!: SubscriptionPlan;

  @ApiPropertyOptional({ type: OfferDiscountDto, nullable: true, description: '*Diskon*; absent or null, none.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => OfferDiscountDto)
  discount?: OfferDiscountDto | null;

  @ApiProperty({ example: '2026-11-20', description: '*Mulai*, an office date, YYYY-MM-DD.' })
  @IsString({ message: field(SAY.date) })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: field(SAY.date) })
  startDate!: string;

  @ApiProperty({ example: '2027-11-19', description: '*Berakhir*, on or after the start: the last day the KPM is served.' })
  @IsString({ message: field(SAY.date) })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: field(SAY.date) })
  endDate!: string;

  @ApiPropertyOptional({ example: 'KPM baru, komitmen 1 tahun', nullable: true, description: '*Catatan (Opsional)*.' })
  @IsOptional()
  @IsString({ message: field(SAY.note) })
  @MaxLength(BILLING.NOTE_MAX, { message: field(SAY.note) })
  note?: string | null;
}

/** **`PUT /admin/billing/kpms/:kpmId/subscription`** — *Simpan ke KPM* (ADR-0279 §3). */
export class ConfirmPackageDto extends OfferInputDto {}

/**
 * **`POST /admin/billing/offer`** — *Buat PDF* (ADR-0279 §7): the calculator's inputs, and the KPM it is for — an
 * existing one by id, or a new one by the name typed.
 */
export class OfferPdfDto extends OfferInputDto {
  @ApiPropertyOptional({ description: 'An existing KPM, picked in *KPM*. Its name and company are the server’s.' })
  @IsOptional()
  @IsMongoId({ message: field(SAY.kpmName) })
  kpmId?: string;

  @ApiPropertyOptional({ example: 'Serpong Branch', description: 'A KPM that does not exist yet, as typed in *KPM*.' })
  @IsOptional()
  @IsString({ message: field(SAY.kpmName) })
  @MaxLength(BILLING.KPM_NAME_MAX, { message: field(SAY.kpmName) })
  kpmName?: string;
}
