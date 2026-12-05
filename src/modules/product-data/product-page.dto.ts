import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Max, MaxLength, Min,
} from 'class-validator';
import {
  KEY_BENEFITS, PREMIUM_FREQUENCIES, PREMIUM_QUOTE_STATES, PREMIUM_REPORT_RESOLUTIONS, PREMIUM_REPORT_STATUSES,
  PREMIUM_TABLE_KINDS, type PremiumFrequency, type PremiumReportResolution,
} from '@/domain/constants/premium-tables';

/**
 * **The product page's and the calculation's shapes** (P19.37; ADR-0296; `functional/proposal.md`, *The product page* and
 * *The premium calculation*). The pipe checks the shape; the services check the rest (`package-table.ts`'s answers, the
 * bullets' count, the product's company).
 */

// ------------------------------------------------------------------------------------------------ requests

/** The form field beside the file in `POST …/products/:productId/premium-tables` (multipart). */
export class UploadPremiumTableDto {
  @ApiProperty({ type: String, example: '2026-12-01', description: '*Berlaku mulai*, `YYYY-MM-DD`: in force from 00:00 Asia/Jakarta.' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  effectiveFrom?: string;
}

/** `POST …/premium-tables/:rateTableId/apply`: *Terapkan*, with the answers to the upload's questions. */
export class ApplyPremiumTableDto {
  @ApiProperty({
    type: Object,
    example: { payTerm: 10, monthly: { divideBy: 11 }, quarterly: 'none', semiannual: 'none', smokerSame: 'yes' },
    description: 'One answer per question the preview asked: `monthly`, `quarterly`, `semiannual` — `"none"`, '
      + '`{ "divideBy": 11 }` or `{ "factor": 0.27 }`; `payTerm` — years, or `"none"`; `fixedPremiumFrequency` — '
      + '`"monthly"`, `"annual"` or `"none"`; `smokerSame` and `productName` — `"yes"` or `"no"` (no: not applied).',
  })
  @IsObject()
  answers!: Record<string, unknown>;
}

/** `PUT …/products/:productId/offered`: *Aktif*. */
export class SetOfferedDto {
  @ApiProperty({ type: Boolean, description: 'On: offered in Proposal, Simulasi premi, the Financial Needs Analysis and Tanya Boost, for every KPM of the company.' })
  @IsBoolean()
  offered!: boolean;
}

/** `PUT …/products/:productId/key-benefits`: *Ilustrasi & manfaat*'s bullets. */
export class KeyBenefitsDto {
  @ApiProperty({ type: [String], description: `${KEY_BENEFITS.MIN} to ${KEY_BENEFITS.MAX} lines of at most ${KEY_BENEFITS.LENGTH_MAX} characters, or none.` })
  @IsArray()
  @IsString({ each: true })
  benefits!: string[];
}

/** `POST …/premium-reports/:reportId/resolve`: *Sudah benar* or *Perbaiki tabel*. */
export class ResolvePremiumReportDto {
  @ApiProperty({ enum: PREMIUM_REPORT_RESOLUTIONS })
  @IsIn([...PREMIUM_REPORT_RESOLUTIONS])
  resolution!: PremiumReportResolution;
}

/** **`POST /premiums/calculate`** (ADR-0296 §5): the product, the insured, the choices so far. */
export class CalculatePremiumDto {
  @ApiProperty({ type: String }) @IsString() @MaxLength(40) productId!: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'A version of this product to calculate with (a saved proposal’s); else the one in force today.' })
  @IsOptional() @IsString() @MaxLength(40) rateTableId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Syariah', description: 'The table’s variant: *Basic*, *Waiver*, *Konvensional*, *Syariah*, *Essential*.' })
  @IsOptional() @IsString() @MaxLength(100) variant?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Gold' }) @IsOptional() @IsString() @MaxLength(100) plan?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Tanpa ownrisk', description: 'The plan’s option.' })
  @IsOptional() @IsString() @MaxLength(100) option?: string | null;

  @ApiProperty({ type: Number, example: 36, description: 'The age at the next birthday.' }) @IsInt() @Min(0) @Max(120) age!: number;

  @ApiProperty({ enum: ['male', 'female'] }) @IsIn(['male', 'female']) gender!: 'male' | 'female';

  @ApiPropertyOptional({ type: Boolean, nullable: true, description: 'Ignored by a table without smoker rates.' })
  @IsOptional() @IsBoolean() smoker?: boolean | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 50_000_000_000, description: 'UP, minor units (sen): one of the table’s columns, never between two.' })
  @IsOptional() @IsInt() @Min(1) upMinor?: number | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '10', description: '*Masa bayar*: years (`"10"`) or to an age (`"to60"`).' })
  @IsOptional() @IsString() @MaxLength(10) payTerm?: string | null;

  @ApiPropertyOptional({ enum: PREMIUM_FREQUENCIES, nullable: true, description: '*Cara bayar*.' })
  @IsOptional() @IsIn([...PREMIUM_FREQUENCIES]) frequency?: PremiumFrequency | null;
}

// ------------------------------------------------------------------------------------------------ answers

class PackageSummaryDto {
  @ApiProperty({ enum: PREMIUM_TABLE_KINDS }) kind!: string;
  @ApiProperty({ type: Number }) rows!: number;
  @ApiProperty({ type: [String] }) variants!: string[];
  @ApiProperty({ type: [String] }) plans!: string[];
  @ApiProperty({ type: [String], description: 'The plans’ options (*ownrisk*).' }) options!: string[];
  @ApiProperty({ type: [Number], description: 'The UP columns, minor units.' }) ups!: number[];
  @ApiProperty({ type: Object, example: { min: 21, max: 60 } }) ages!: { min: number; max: number };
  @ApiProperty({ type: [String], example: ['5', '10', '15', 'to60', 'to99'] }) terms!: string[];
  @ApiProperty({ type: [String] }) genders!: string[];
  @ApiProperty({ type: Boolean }) smokerRated!: boolean;
  @ApiProperty({ type: [String], description: 'The *Cara bayar* the file prices itself.' }) frequencies!: string[];
  @ApiProperty({ type: Number, nullable: true, description: 'The inverted table’s one premium, minor units.' }) fixedPremiumMinor!: number | null;
}

class PackageSampleDto {
  @ApiProperty({ enum: ['male', 'female'] }) gender!: string;
  @ApiProperty({ type: Number }) age!: number;
  @ApiProperty({ type: Boolean, nullable: true }) smoker!: boolean | null;
  @ApiProperty({ type: String, nullable: true }) variant!: string | null;
  @ApiProperty({ type: String, nullable: true }) plan!: string | null;
  @ApiProperty({ type: String, nullable: true }) option!: string | null;
  @ApiProperty({ type: Number, nullable: true }) upMinor!: number | null;
  @ApiProperty({ type: String, nullable: true }) payTerm!: string | null;
  @ApiProperty({ enum: PREMIUM_FREQUENCIES, nullable: true }) frequency!: string | null;
  @ApiProperty({ type: Number, nullable: true, description: '*Lama*: the same cell in the version it replaces.' }) oldMinor!: number | null;
  @ApiProperty({ type: Number, description: '*Baru*.' }) newMinor!: number;
}

class PackageDiffDto {
  @ApiProperty({ type: Number }) same!: number;
  @ApiProperty({ type: Number }) changed!: number;
  @ApiProperty({ type: Number }) added!: number;
  @ApiProperty({ type: Number }) removed!: number;
}

class PackageQuestionDto {
  @ApiProperty({ enum: ['monthly', 'quarterly', 'semiannual', 'payTerm', 'fixedPremiumFrequency', 'smokerSame', 'productName'] }) key!: string;
  @ApiProperty({ type: Object, description: '`smokerSame`: `{ differing, compared }`; `productName`: `{ file }`.' }) facts!: Record<string, unknown>;
}

class ImportProductDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: String }) name!: string;
  @ApiProperty({ type: String, description: 'The name the file’s rows give it.' }) fileName!: string;
}

class ImportOldDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: Number }) version!: number;
  @ApiProperty({ type: String }) effectiveFrom!: string;
  @ApiProperty({ enum: ['template', 'package'] }) format!: string;
  @ApiProperty({ type: PackageSummaryDto, nullable: true }) summary!: PackageSummaryDto | null;
}

/** ***Baca file***'s answer: *lama → baru* and the questions. */
export class PremiumImportPreviewDto {
  @ApiProperty({ type: String, description: 'The draft: *Terapkan* activates it, *Batal* deletes it (`DELETE …/rate-tables/:id`).' }) rateTableId!: string;
  @ApiProperty({ type: Number }) version!: number;
  @ApiProperty({ type: String }) effectiveFrom!: string;
  @ApiProperty({ type: String }) fileName!: string;
  @ApiProperty({ type: ImportProductDto }) product!: ImportProductDto;
  @ApiProperty({ enum: PREMIUM_TABLE_KINDS }) kind!: string;
  @ApiProperty({ type: PackageSummaryDto }) summary!: PackageSummaryDto;
  @ApiProperty({ type: ImportOldDto, nullable: true }) old!: ImportOldDto | null;
  @ApiProperty({ type: [PackageSampleDto] }) samples!: PackageSampleDto[];
  @ApiProperty({ type: PackageDiffDto, nullable: true }) diff!: PackageDiffDto | null;
  @ApiProperty({ type: [PackageQuestionDto] }) questions!: PackageQuestionDto[];
}

class StringChoiceDto {
  @ApiProperty({ type: String }) value!: string;
  @ApiProperty({ type: Boolean, description: 'Priced for this person and the choices before it; else greyed.' }) available!: boolean;
}

class NumberChoiceDto {
  @ApiProperty({ type: Number }) value!: number;
  @ApiProperty({ type: Boolean }) available!: boolean;
}

class TermChoiceDto {
  @ApiProperty({ type: String, example: 'to60' }) key!: string;
  @ApiProperty({ type: Number, nullable: true }) years!: number | null;
  @ApiProperty({ type: Number, nullable: true }) toAge!: number | null;
  @ApiProperty({ type: Boolean }) available!: boolean;
}

export class QuoteChoicesDto {
  @ApiProperty({ type: [StringChoiceDto] }) variants!: StringChoiceDto[];
  @ApiProperty({ type: [StringChoiceDto] }) plans!: StringChoiceDto[];
  @ApiProperty({ type: [StringChoiceDto] }) options!: StringChoiceDto[];
  @ApiProperty({ type: [NumberChoiceDto], description: 'The UP columns, minor units.' }) ups!: NumberChoiceDto[];
  @ApiProperty({ type: [TermChoiceDto], description: 'The four buttons 5 · 10 · 15 · 20 th, then the table’s terms to an age; empty for a table with no term (the card hides the row).' }) payTerms!: TermChoiceDto[];
  @ApiProperty({ type: [StringChoiceDto], description: 'Always the four: monthly, quarterly, semiannual, annual.' }) frequencies!: StringChoiceDto[];
}

/** **The santunan estimate's facts** (P19.42-T1 AC-1; OD-575): the Financial Needs Analysis' mode, never Proposal's. */
export class QuoteEstimateDto {
  @ApiProperty({ type: Number, description: 'The santunan asked (`coverMinor`), minor units.' }) coverMinor!: number;
  @ApiProperty({ type: Number, description: 'The UP column whose premium was scaled to it: the largest at or below it, else the smallest.' }) columnMinor!: number;
  @ApiProperty({ type: Boolean, description: 'Past the table’s largest column: *± perkiraan · di atas tabel, perlu cek underwriting*.' }) aboveTable!: boolean;
}

export class QuoteTableDto {
  @ApiProperty({ type: String, description: 'Stored with every proposal: it never recalculates.' }) id!: string;
  @ApiProperty({ type: Number }) version!: number;
  @ApiProperty({ type: String, example: '2026-11-26' }) effectiveFrom!: string;
}

/** **`POST /premiums/calculate`'s answer** (ADR-0296 §5). */
export class PremiumQuoteDto {
  @ApiProperty({ enum: PREMIUM_QUOTE_STATES }) state!: string;
  @ApiProperty({ type: String }) productId!: string;
  @ApiProperty({ type: QuoteTableDto, nullable: true, description: '`null` with `state: no_table`.' }) table!: QuoteTableDto | null;
  @ApiPropertyOptional({ enum: ['none', 'template'], description: '`no_table` only: none in force, or one in the template format.' }) reason?: string;
  @ApiPropertyOptional({ enum: ['variant', 'plan', 'option', 'up', 'payTerm', 'frequency'], nullable: true }) missing?: string | null;
  @ApiPropertyOptional({ enum: PREMIUM_TABLE_KINDS }) kind?: string;
  @ApiPropertyOptional({ type: String, example: 'IDR' }) currency?: string;
  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Minor units, for `frequency`; `null` unless `ok`.' }) premiumMinor?: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) annualPremiumMinor?: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true, description: 'The UP priced; inverted, the UP the fixed premium buys.' }) upMinor?: number | null;
  @ApiPropertyOptional({ type: String, nullable: true }) variant?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) plan?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) option?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) payTerm?: string | null;
  @ApiPropertyOptional({ enum: PREMIUM_FREQUENCIES, nullable: true }) frequency?: string | null;
  @ApiPropertyOptional({ type: Object, nullable: true, description: '`{ divideBy: 11 }` or `{ factor }`: how a *Cara bayar* not in the file was worked out — rounded half up to Rp 1.000 (OD-612).' }) derivedBy?: Record<string, number> | null;
  @ApiPropertyOptional({ type: QuoteEstimateDto, nullable: true, description: 'Asked with `coverMinor`, a santunan off the table’s columns: the estimate, flagged. `null` for an exact answer.' }) estimate?: QuoteEstimateDto | null;
  @ApiPropertyOptional({ type: Boolean }) smokerRated?: boolean;
  @ApiPropertyOptional({ type: Object, example: { min: 21, max: 60 } }) ages?: { min: number; max: number };
  @ApiPropertyOptional({ type: QuoteChoicesDto }) choices?: QuoteChoicesDto;
}

export class ProductOfferedDto {
  @ApiProperty({ type: String }) productId!: string;
  @ApiProperty({ type: Boolean, description: '*Aktif*.' }) offered!: boolean;
}

export class KeyBenefitsAnswerDto {
  @ApiProperty({ type: String }) productId!: string;
  @ApiProperty({ type: [String] }) keyBenefits!: string[];
}

class IllustrationMaterialDto {
  @ApiProperty({ type: String, example: 'Ilustrasi manfaat' }) label!: string;
  @ApiProperty({ type: Number }) bytes!: number;
}

export class IllustrationUploadedDto {
  @ApiProperty({ type: String }) productId!: string;
  @ApiProperty({ type: IllustrationMaterialDto }) illustration!: IllustrationMaterialDto;
}

export class FileLinkDto {
  @ApiProperty({ type: String, description: 'A short-lived signed link.' }) url!: string;
}

class ReportInputsDto {
  @ApiProperty({ type: String, nullable: true }) variant!: string | null;
  @ApiProperty({ type: String, nullable: true }) plan!: string | null;
  @ApiProperty({ type: String, nullable: true }) option!: string | null;
  @ApiProperty({ type: Number }) age!: number;
  @ApiProperty({ enum: ['male', 'female'] }) gender!: string;
  @ApiProperty({ type: Boolean, nullable: true }) smoker!: boolean | null;
  @ApiProperty({ type: Number, nullable: true }) upMinor!: number | null;
  @ApiProperty({ type: String, nullable: true }) payTerm!: string | null;
  @ApiProperty({ type: String, nullable: true }) frequency!: string | null;
}

class ReportIdNameDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
}

class ReportTableDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: Number, nullable: true }) version!: number | null;
}

class ReportAgentDto {
  @ApiProperty({ type: String }) membershipId!: string;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
}

class ReportKpmDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: String, nullable: true }) code!: string | null;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
}

/** One *Laporan agen* row. */
export class PremiumReportDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: ReportIdNameDto }) product!: ReportIdNameDto;
  @ApiProperty({ type: ReportTableDto, nullable: true }) rateTable!: ReportTableDto | null;
  @ApiProperty({ type: ReportAgentDto }) agent!: ReportAgentDto;
  @ApiProperty({ type: ReportKpmDto }) kpm!: ReportKpmDto;
  @ApiProperty({ type: ReportInputsDto }) inputs!: ReportInputsDto;
  @ApiProperty({ type: Number, nullable: true, description: '*Di app*, minor units.' }) appPremiumMinor!: number | null;
  @ApiProperty({ type: Number, description: '*Di ilustrasi resmi*, minor units.' }) officialPremiumMinor!: number;
  @ApiProperty({ type: String }) currency!: string;
  @ApiProperty({ type: Boolean }) hasPhoto!: boolean;
  @ApiProperty({ enum: PREMIUM_REPORT_STATUSES }) status!: string;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) resolvedAt!: string | null;
  @ApiProperty({ type: ReportIdNameDto, nullable: true }) resolvedBy!: ReportIdNameDto | null;
}

export class PremiumReportListDto {
  @ApiProperty({ type: Number, description: 'The tab’s number: reports not yet answered.' }) openCount!: number;
  @ApiProperty({ type: [PremiumReportDto] }) reports!: PremiumReportDto[];
}
