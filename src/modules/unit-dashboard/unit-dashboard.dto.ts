import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min,
  ValidateIf, ValidateNested,
} from 'class-validator';
import { field } from '@/common/validation/violations';
import { UNIT_DASHBOARD, type UnitDashboardPeriod, type UnitView } from '@/domain/constants';
import { UNIT_DASHBOARD_REFUSALS } from './unit-dashboard.messages';
import { ACTIVITY_SPANS, type ActivitySpan } from './unit-figures';

/** The view's description, shared by the Overview's read and the *Potensi* tab's (ADR-0249 §1). */
export const SCOPE_DESCRIPTION =
  'Whose figures: `unit` (*Direct Unit*: the leader and their direct reports who lead nobody and are no AB), `direct` '
  + '(*Grup langsung*: the leader and everybody below them, never descending into an AB), '
  + '`informal` (*Grup informal*: that, and each AB below them tagged into a live group they own, with that AB’s own '
  + 'direct group — never anybody outside their downline) or `downline` (*Semua downline*: everybody below them; for the '
  + 'agency’s owner or an administrator on their own dashboard, every member of the agency). Omitted, or a view not '
  + 'offered for this leader, the reader’s default — answered in `scope`, with `scopes.offered`. Any other value is `400`.';

/**
 * **`period`, `for` and `scope`, and nothing else** (P15-T1 AC-10; ADR-0249 §1): a period or a view it does not know, or
 * a parameter of any other name, is refused by name — as the coaching roster refuses one — rather than ignored.
 */
export class UnitDashboardQueryDto {
  @ApiPropertyOptional({
    enum: UNIT_DASHBOARD.PERIODS,
    default: UNIT_DASHBOARD.DEFAULT_PERIOD,
    description:
      'What the goal and activity figures measure. `year` (the default): the year to date. `month`: this '
      + 'month. `7d`: activity over the last 7 days against this month’s targets pro-rated, and this month’s '
      + 'goal figures — nobody reports a week’s APE. *Status*, the pacing mark and the lead counts are this '
      + 'month’s whatever the period.',
  })
  @IsOptional()
  @IsIn(UNIT_DASHBOARD.PERIODS)
  period?: UnitDashboardPeriod;

  @ApiPropertyOptional({
    maxLength: 64,
    description:
      'The **membership** whose unit to read: somebody below you who leads somebody — or, for the agency’s '
      + 'owner and its administrators, any leader in the agency. Omitted, it is your own unit.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  for?: string;

  @ApiPropertyOptional({ enum: UNIT_DASHBOARD.VIEWS, description: SCOPE_DESCRIPTION })
  @IsOptional()
  @IsIn(UNIT_DASHBOARD.VIEWS)
  scope?: UnitView;
}

/**
 * **The Activities tab's read** (UI V1, UI-001): `span`, `date` and `for`, and nothing else — a parameter of any other
 * name is refused by name, as the dashboard's own read refuses one.
 */
export class UnitActivitiesQueryDto {
  @ApiPropertyOptional({
    enum: ACTIVITY_SPANS,
    default: 'week',
    description: '*Minggu | Bulan*: a week Monday to Sunday (the default), or a calendar month, on the agency’s calendar.',
  })
  @IsOptional()
  @IsIn(ACTIVITY_SPANS)
  span?: ActivitySpan;

  @ApiPropertyOptional({
    example: '2026-10-28',
    description: 'A day in the week or month to read; omitted, the agency’s today. A day after today is refused (`400`).',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: field(UNIT_DASHBOARD_REFUSALS.VALIDATION_FAILED.dateShape) })
  date?: string;

  @ApiPropertyOptional({
    maxLength: 64,
    description: 'The **membership** whose unit to read, as the dashboard’s own `for`. Omitted, it is your own unit.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  for?: string;

  @ApiPropertyOptional({
    maxLength: 64,
    description:
      'ADR-0229 §7: the **membership** whose own five ratios the ratio card shows — somebody of the *Group* '
      + 'read. Answered in `ratios.person`, the same 30 days, on their own rung. Anybody else is `404`.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  ratioFor?: string;
}

/** One person's figures from the company report, in sen. Either or both; never `null`. */
export class ProductionRowDto {
  @ApiProperty({ description: 'The **membership** whose figures these are.' })
  @IsString()
  @MaxLength(64)
  membershipId!: string;

  @ApiPropertyOptional({
    minimum: 0,
    description: 'This month’s APE, in IDR minor units (the screen sends whole rupiah × 100). Omit to leave it.',
  })
  // Absent is "leave it"; `null` is refused — a leader cannot clear a figure (ADR-0051).
  @ValidateIf((row: ProductionRowDto) => row.apeMonthlyMinor !== undefined)
  @IsInt()
  @Min(0)
  apeMonthlyMinor?: number;

  @ApiPropertyOptional({
    minimum: 0,
    description: 'The year to date’s APE, in IDR minor units. Omit to leave it.',
  })
  @ValidateIf((row: ProductionRowDto) => row.apeYtdMinor !== undefined)
  @IsInt()
  @Min(0)
  apeYtdMinor?: number;
}

/** *Save all* (the agent-app prototype at `:7542-7555`): the rows whose figures changed, pinned to the month's revision. */
export class UpdateProductionDto {
  @ApiProperty({ example: '2026-09', description: 'The agency’s current month, `YYYY-MM`. No other month is accepted.' })
  @IsString()
  @Matches(/^\d{4}-\d{2}$/, { message: field(UNIT_DASHBOARD_REFUSALS.VALIDATION_FAILED.monthShape) })
  month!: string;

  @ApiProperty({ minimum: 0, description: 'The month’s revision as the dashboard read it (`production.revision`).' })
  @IsInt()
  @Min(0)
  revision!: number;

  @ApiPropertyOptional({
    maxLength: 64,
    description:
      'The unit the dashboard was read for (its `for`), which the screen sends whenever it has one. Omitted, your own. '
      + 'The Owner and an Admin naming another leader’s unit are refused `403 PERM_DENIED`: that view is read-only '
      + '(UI-152).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  for?: string;

  @ApiProperty({ type: [ProductionRowDto], minItems: 1, maxItems: UNIT_DASHBOARD.MAX_ROWS_PER_SAVE })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(UNIT_DASHBOARD.MAX_ROWS_PER_SAVE)
  @ValidateNested({ each: true })
  @Type(() => ProductionRowDto)
  rows!: ProductionRowDto[];
}
