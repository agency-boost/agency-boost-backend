import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDefined, IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Max, MaxLength,
  Min, ValidateIf, ValidateNested,
} from 'class-validator';
import {
  FNA, FNA_ASSET_TYPES, FNA_CREDIT_COVER, FNA_GOAL_TYPES, FNA_JOBS, FNA_MOVE_TARGETS, FNA_PATOKAN_BOUNDS, FNA_PRIORITIES,
  type FnaAssetType, type FnaCreditCover, type FnaGoalType, type FnaJob, type FnaMoveTarget, type FnaPriority,
} from '@/domain/constants/fna';

/**
 * **The Financial Needs Analysis' request shapes** (P19.39; the Financial Needs Analysis spec, *Data contract*).
 * The pipe checks the shape — types, kinds, bounds; the service checks what needs two fields (a retirement age after the
 * client's age). **Money is integer minor units** (IDR sen; one jt = 100.000.000), as everywhere (invariant §9).
 */

const AMOUNT = { type: Number, minimum: 0, maximum: FNA.AMOUNT_MAX_MINOR, description: 'Minor units (sen).' };
const Amount = () => (target: object, key: string) => {
  IsInt()(target, key);
  Min(0)(target, key);
  Max(FNA.AMOUNT_MAX_MINOR)(target, key);
};

export class FnaClientDto {
  @ApiProperty({ type: Number, minimum: FNA.AGE_MIN, maximum: FNA.AGE_MAX, description: '*Umur* — the age at the next birthday, the tables’ age column (P0-1).' })
  @IsInt() @Min(FNA.AGE_MIN) @Max(FNA.AGE_MAX)
  age!: number;

  @ApiProperty({ enum: ['male', 'female'] })
  @IsIn(['male', 'female'])
  gender!: 'male' | 'female';

  @ApiProperty({ type: Boolean }) @IsBoolean() smoker!: boolean;
  @ApiProperty({ type: Boolean, description: '*Menikah*.' }) @IsBoolean() married!: boolean;

  @ApiProperty({ type: Number, minimum: 0, maximum: FNA.CHILDREN_MAX })
  @IsInt() @Min(0) @Max(FNA.CHILDREN_MAX)
  children!: number;

  @ApiProperty({ enum: FNA_JOBS, description: '*Pekerjaan* (P0-1): *Karyawan* · *Wiraswasta* · *Sudah pensiun*.' })
  @IsIn(FNA_JOBS as unknown as string[])
  job!: FnaJob;

  @ApiProperty({ type: Boolean, description: '*Ada tanggungan?* (P0-1): whether c Jiwa is needed.' })
  @IsBoolean()
  dependants!: boolean;
}

/** One *− Cicilan* row (R4, 14 Dec): *Per bulan* and *Sisa utang*, each empty or jt; the years left are worked out. */
export class FnaInstallmentDto {
  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: '*Per bulan*.' }) @IsOptional() @Amount() amountMinor!: number | null;
  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: '*Sisa utang*.' }) @IsOptional() @Amount() debtMinor!: number | null;
}

/** *KPR · Kendaraan · Kartu kredit & paylater* (`other`: only an analysis saved with P0's *Lainnya*). */
export class FnaInstallmentsDto {
  @ApiProperty({ type: () => FnaInstallmentDto }) @IsDefined() @ValidateNested() @Type(() => FnaInstallmentDto) mortgage!: FnaInstallmentDto;
  @ApiProperty({ type: () => FnaInstallmentDto }) @IsDefined() @ValidateNested() @Type(() => FnaInstallmentDto) vehicle!: FnaInstallmentDto;
  @ApiProperty({ type: () => FnaInstallmentDto }) @IsDefined() @ValidateNested() @Type(() => FnaInstallmentDto) card!: FnaInstallmentDto;
  @ApiPropertyOptional({ type: () => FnaInstallmentDto }) @IsOptional() @ValidateNested() @Type(() => FnaInstallmentDto) other?: FnaInstallmentDto;
}

export class FnaCashflowDto {
  @ApiProperty(AMOUNT) @Amount() incomeMinor!: number;
  @ApiProperty(AMOUNT) @Amount() livingMinor!: number;

  @ApiProperty({ type: () => FnaInstallmentsDto, description: '*− Cicilan* by type; the total is worked out (P0-10 point 1).' })
  @IsDefined() @ValidateNested() @Type(() => FnaInstallmentsDto)
  installments!: FnaInstallmentsDto;

  @ApiPropertyOptional({ enum: FNA_CREDIT_COVER, nullable: true, description: '*Ada asuransi jiwa kredit?* under the KPR row.' })
  @IsOptional() @IsIn(FNA_CREDIT_COVER as unknown as string[])
  creditCover!: FnaCreditCover | null;
}

export class FnaEmergencyDto {
  @ApiProperty(AMOUNT) @Amount() savedMinor!: number;
}

export class FnaProtectionDto {
  @ApiProperty({ type: Boolean, description: 'a Kesehatan (rumah sakit).' }) @IsBoolean() health!: boolean;
  @ApiProperty({ type: Boolean, description: 'b Penghasilan (sakit kritis).' }) @IsBoolean() income!: boolean;
  @ApiProperty({ type: Boolean, description: 'c Jiwa (santunan keluarga).' }) @IsBoolean() life!: boolean;
}

export class FnaGoalDto {
  @ApiProperty({ enum: FNA_GOAL_TYPES }) @IsIn(FNA_GOAL_TYPES as unknown as string[]) type!: FnaGoalType;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: FNA.GOAL_LABEL_MAX, description: 'The name typed for *Lainnya*.' })
  @IsOptional() @IsString() @MaxLength(FNA.GOAL_LABEL_MAX)
  label!: string | null;

  @ApiProperty(AMOUNT) @Amount() targetMinor!: number;

  @ApiProperty({ type: Number, minimum: 1, maximum: FNA.GOAL_YEARS_MAX, description: '*Kapan*: years from now.' })
  @IsInt() @Min(1) @Max(FNA.GOAL_YEARS_MAX)
  years!: number;

  @ApiProperty(AMOUNT) @Amount() savedMinor!: number;

  @ApiPropertyOptional({ type: () => FnaGoalLoanDto, nullable: true, description: '*Pakai KPR?* (P0-10 point 6).' })
  @IsOptional() @ValidateNested() @Type(() => FnaGoalLoanDto)
  loan!: FnaGoalLoanDto | null;
}

/** ***Pakai KPR?***: *Pinjaman*, *Tenor*, *bunga %* (`null` = the patokan's). */
export class FnaGoalLoanDto {
  @ApiProperty(AMOUNT) @Amount() amountMinor!: number;

  @ApiProperty({ type: Number, minimum: 1, maximum: FNA.LOAN_YEARS_MAX }) @IsInt() @Min(1) @Max(FNA.LOAN_YEARS_MAX) years!: number;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: FNA_PATOKAN_BOUNDS.mortgageRatePct.min, maximum: FNA_PATOKAN_BOUNDS.mortgageRatePct.max })
  @IsOptional() @IsNumber() @Min(FNA_PATOKAN_BOUNDS.mortgageRatePct.min) @Max(FNA_PATOKAN_BOUNDS.mortgageRatePct.max)
  ratePct!: number | null;
}

export class FnaAssetDto {
  @ApiProperty({ enum: FNA_ASSET_TYPES }) @IsIn(FNA_ASSET_TYPES as unknown as string[]) type!: FnaAssetType;

  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: '*opsional*: null when the client would rather not say.' })
  @IsOptional() @Amount()
  amountMinor!: number | null;

  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: '*Properti*’s *sisa utang* (P0-10 point 2), optional.' })
  @IsOptional() @Amount()
  debtMinor!: number | null;
}

export class FnaPensionDto {
  @ApiProperty({ type: Number, minimum: FNA.AGE_MIN, maximum: FNA.RETIRE_AGE_MAX, description: 'From the client’s *Umur*; not asked on the retired path.' })
  @IsInt() @Min(FNA.AGE_MIN) @Max(FNA.RETIRE_AGE_MAX)
  retireAge!: number;

  @ApiProperty({ ...AMOUNT, description: '*Dana pensiun saat ini* — on the retired path *Tabungan untuk hari tua*.' }) @Amount() fundMinor!: number;

  @ApiPropertyOptional({ ...AMOUNT, description: '*Penghasilan pensiun / bulan*, the retired path’s (P0-3); 0 when absent.' })
  @IsOptional() @Amount()
  incomeMinor!: number;
}

export class FnaLegacyDto {
  @ApiProperty({ type: Boolean }) @IsBoolean() prepared!: boolean;
}

/** **② Pertanyaan** — facts only. */
export class FnaAnswersDto {
  @ApiProperty({ type: () => FnaClientDto }) @IsDefined() @ValidateNested() @Type(() => FnaClientDto) client!: FnaClientDto;
  @ApiProperty({ type: () => FnaCashflowDto }) @IsDefined() @ValidateNested() @Type(() => FnaCashflowDto) cashflow!: FnaCashflowDto;
  @ApiProperty({ type: () => FnaEmergencyDto }) @IsDefined() @ValidateNested() @Type(() => FnaEmergencyDto) emergency!: FnaEmergencyDto;
  @ApiProperty({ type: () => FnaProtectionDto }) @IsDefined() @ValidateNested() @Type(() => FnaProtectionDto) protection!: FnaProtectionDto;

  @ApiProperty({ type: () => FnaGoalDto, isArray: true, maxItems: FNA.GOALS_MAX })
  @IsDefined() @IsArray() @ArrayMaxSize(FNA.GOALS_MAX) @ValidateNested({ each: true }) @Type(() => FnaGoalDto)
  goals!: FnaGoalDto[];

  @ApiProperty({ type: () => FnaAssetDto, isArray: true, maxItems: FNA_ASSET_TYPES.length, description: 'One row per kind at most.' })
  @IsDefined() @IsArray() @ArrayMaxSize(FNA_ASSET_TYPES.length) @ValidateNested({ each: true }) @Type(() => FnaAssetDto)
  assets!: FnaAssetDto[];

  @ApiProperty({ type: () => FnaPensionDto }) @IsDefined() @ValidateNested() @Type(() => FnaPensionDto) pension!: FnaPensionDto;
  @ApiProperty({ type: () => FnaLegacyDto }) @IsDefined() @ValidateNested() @Type(() => FnaLegacyDto) legacy!: FnaLegacyDto;
}

export class FnaStrategyDto {
  @ApiProperty({ enum: FNA.STRATEGY_TARGETS, nullable: true, description: '*Mau sampai tangga mana?*; null = the default (Tangga 4).' })
  @ValidateIf((_, v) => v !== null) @IsIn(FNA.STRATEGY_TARGETS as unknown as number[])
  target!: 2 | 3 | 4 | 5 | null;

  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: '*Ubah biaya hidup*; null = the answer.' })
  @IsOptional() @Amount()
  livingMinor!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, description: '*Pensiun di usia*; null = the answer.' })
  @IsOptional() @IsInt() @Min(FNA.AGE_MIN + 1) @Max(FNA.RETIRE_AGE_MAX)
  retireAge!: number | null;
}

export class FnaAllocationGoalDto {
  @ApiProperty({ enum: FNA_GOAL_TYPES }) @IsIn(FNA_GOAL_TYPES as unknown as string[]) type!: FnaGoalType;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: FNA.GOAL_LABEL_MAX })
  @IsOptional() @IsString() @MaxLength(FNA.GOAL_LABEL_MAX)
  label!: string | null;

  @ApiProperty({ ...AMOUNT, description: '*Butuh*, net of what is saved.' }) @Amount() needMinor!: number;
  @ApiProperty({ type: Number, minimum: 1, maximum: FNA.GOAL_YEARS_MAX }) @IsInt() @Min(1) @Max(FNA.GOAL_YEARS_MAX) years!: number;
}

/** **The Kalkulator alokasi's values**: each `null` reads the answers. */
export class FnaAllocationDto {
  @ApiPropertyOptional({ ...AMOUNT, nullable: true }) @IsOptional() @Amount() incomeMinor!: number | null;
  @ApiPropertyOptional({ ...AMOUNT, nullable: true }) @IsOptional() @Amount() livingMinor!: number | null;
  @ApiPropertyOptional({ ...AMOUNT, nullable: true }) @IsOptional() @Amount() installmentMinor!: number | null;

  @ApiPropertyOptional({ enum: FNA.EMERGENCY_FILL_OPTIONS, nullable: true, description: '*Penuh dalam*.' })
  @IsOptional() @IsIn(FNA.EMERGENCY_FILL_OPTIONS as unknown as number[])
  emergencyFillMonths!: number | null;

  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: 'a Kesehatan’s premium, typed.' })
  @IsOptional() @Amount()
  healthPremiumMinor!: number | null;

  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: 'b Penghasilan’s santunan.' }) @IsOptional() @Amount() incomeCoverMinor!: number | null;
  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: 'c Jiwa’s santunan.' }) @IsOptional() @Amount() lifeCoverMinor!: number | null;

  @ApiPropertyOptional({ type: () => FnaAllocationGoalDto, isArray: true, nullable: true, maxItems: FNA.GOALS_MAX })
  @IsOptional() @IsArray() @ArrayMaxSize(FNA.GOALS_MAX) @ValidateNested({ each: true }) @Type(() => FnaAllocationGoalDto)
  goals!: FnaAllocationGoalDto[] | null;

  @ApiPropertyOptional({ type: Number, nullable: true }) @IsOptional() @IsInt() @Min(FNA.AGE_MIN + 1) @Max(FNA.RETIRE_AGE_MAX) retireAge!: number | null;
  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: '*Dana dibutuhkan*; null = otomatis (biaya hidup × 12 × 25, maks 70% gaji).' }) @IsOptional() @Amount() pensionTargetMinor!: number | null;
  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: '*Sudah ada*; null = dana pensiun + aset investasi.' }) @IsOptional() @Amount() pensionFundMinor!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: FNA_PATOKAN_BOUNDS.investReturnPct.min, maximum: FNA_PATOKAN_BOUNDS.investReturnPct.max })
  @IsOptional() @IsNumber() @Min(FNA_PATOKAN_BOUNDS.investReturnPct.min) @Max(FNA_PATOKAN_BOUNDS.investReturnPct.max)
  returnPct!: number | null;

  @ApiPropertyOptional({ type: Number, isArray: true, nullable: true, minItems: 5, maxItems: 5, description: 'Typed per tangga 1–5; null = the automatic split.' })
  @IsOptional() @IsArray() @ArrayMinSize(5) @ArrayMaxSize(5) @IsInt({ each: true }) @Min(0, { each: true }) @Max(FNA.AMOUNT_MAX_MINOR, { each: true })
  amountsMinor!: number[] | null;
}

/** ***Alur uang · ideal per bulan***'s pencil amounts (R12): per tangga, minor units; null = the automatic fill. */
export class FnaOverridesDto {
  @ApiPropertyOptional({ ...AMOUNT, nullable: true }) @IsOptional() @Amount() emergency!: number | null;
  @ApiPropertyOptional({ ...AMOUNT, nullable: true }) @IsOptional() @Amount() protection!: number | null;
  @ApiPropertyOptional({ ...AMOUNT, nullable: true }) @IsOptional() @Amount() goals!: number | null;
  @ApiPropertyOptional({ ...AMOUNT, nullable: true }) @IsOptional() @Amount() pension!: number | null;
  @ApiPropertyOptional({ ...AMOUNT, nullable: true }) @IsOptional() @Amount() legacy!: number | null;
}

export class FnaPlanDto {
  @ApiPropertyOptional({ enum: FNA_PRIORITIES, isArray: true, minItems: 3, maxItems: 3, description: '*Ubah prioritas* (R11): steps 2–4 in the client’s order; absent = proteksi, tujuan, pensiun.' })
  @IsOptional() @IsArray() @ArrayMinSize(3) @ArrayMaxSize(3) @IsIn(FNA_PRIORITIES as unknown as string[], { each: true })
  priorityOrder?: FnaPriority[];

  @ApiPropertyOptional({ type: () => FnaOverridesDto, description: 'Alur uang’s pencil amounts (R12).' })
  @IsOptional() @ValidateNested() @Type(() => FnaOverridesDto)
  overrides?: FnaOverridesDto;

  @ApiPropertyOptional({ type: Boolean, description: '*+ Tambah* on c Jiwa without tanggungan (R14).' })
  @IsOptional() @IsBoolean()
  jiwaOptional?: boolean;

  @ApiPropertyOptional({
    type: () => FnaStrategyDto, nullable: true,
    description: 'Null: Tangga 4, the server’s default, on the answers’ living costs and retirement age — a new analysis’ start, so the app declares no default of its own.',
  })
  @IsOptional() @ValidateNested() @Type(() => FnaStrategyDto)
  strategy!: FnaStrategyDto | null;
  @ApiProperty({ type: () => FnaAllocationDto }) @IsDefined() @ValidateNested() @Type(() => FnaAllocationDto) allocation!: FnaAllocationDto;

  @ApiPropertyOptional({ enum: FNA_MOVE_TARGETS, nullable: true, description: '*Pakai saran ini* on *Pindahkan kelebihan dana darurat* (P0-5); null = nothing moved.' })
  @IsOptional() @IsIn(FNA_MOVE_TARGETS as unknown as string[])
  emergencyMove!: FnaMoveTarget | null;
}

/** **`POST /fna/calculate`**: the answers (none for the *Kalkulator alokasi* alone) and the plan. */
export class CalculateFnaDto {
  @ApiPropertyOptional({ type: () => FnaAnswersDto, nullable: true, description: 'Null: the Kalkulator alokasi alone.' })
  @IsOptional() @ValidateNested() @Type(() => FnaAnswersDto)
  answers!: FnaAnswersDto | null;

  @ApiPropertyOptional({ type: () => FnaPlanDto, description: 'Absent: Tangga 4 and the automatic split.' })
  @IsOptional() @ValidateNested() @Type(() => FnaPlanDto)
  plan?: FnaPlanDto;
}

/** **`PUT /fna/leads/:leadId`** — *Simpan di lead*. */
export class SaveFnaDto {
  @ApiProperty({ type: () => FnaAnswersDto }) @IsDefined() @ValidateNested() @Type(() => FnaAnswersDto) answers!: FnaAnswersDto;
  @ApiProperty({ type: () => FnaPlanDto }) @IsDefined() @ValidateNested() @Type(() => FnaPlanDto) plan!: FnaPlanDto;
}

/** **`PUT /fna/leads/:leadId/draft`** — the autosave (R1). */
export class SaveFnaDraftDto extends SaveFnaDto {
  @ApiPropertyOptional({ enum: ['pertanyaan', 'hasil'], description: 'The step the agent is on.' })
  @IsOptional() @IsIn(['pertanyaan', 'hasil'])
  step?: 'pertanyaan' | 'hasil';
}

/** **`POST /fna/pdf`** — the three pages, for one of the caller's leads. */
export class FnaPdfDto extends SaveFnaDto {
  @ApiProperty({ type: String }) @IsMongoId() leadId!: string;
}

/** **`PUT /admin/platform/fna-patokan`**: the values to change; the rest keep theirs. */
export class UpdateFnaPatokanDto {
  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'number' }, description: 'By key (`FNA_PATOKAN_KEYS`).' })
  @IsOptional()
  values!: Record<string, number>;
}
