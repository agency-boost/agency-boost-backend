import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsMongoId, IsOptional, IsString, Matches, ValidateBy } from 'class-validator';
import { isLocalDate } from '@/common/time/local-day';
import { field } from '@/common/validation/violations';
import { LEADERBOARD, TIER_CODES } from '@/domain/constants';
import { GAMIFICATION_REFUSALS } from './gamification.messages';

const SAY = GAMIFICATION_REFUSALS.VALIDATION_FAILED;

/** A route that takes no parameter: anything sent is refused, not ignored. */
export class NoGamificationQueryDto {}

/** *Riwayat*'s next page (UI-241): the days with points before `before`. */
export class HistoryQueryDto {
  @ApiPropertyOptional({ example: '2026-11-17', description: 'The page’s days are before this one. Omitted: from today.' })
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: field(SAY.before) })
  before?: string;
}

/** The Streak sheet's month (R4): *Saya*'s calendar. */
export class StreakQueryDto {
  @ApiPropertyOptional({ example: '2026-11', description: 'The month *Saya*’s calendar draws. Omitted: the office’s month.' })
  @IsOptional() @IsString() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: field(SAY.month) })
  month?: string;
}

/** *Minggu ini · Bulan ini · Tahun ini*, and any one before it (R7; UI-242, UI-300). */
export class LeaderboardQueryDto {
  @ApiPropertyOptional({ enum: LEADERBOARD.PERIODS, description: 'Omitted: `month`.' })
  @IsOptional() @IsIn(LEADERBOARD.PERIODS, { message: field(SAY.period) })
  period?: (typeof LEADERBOARD.PERIODS)[number];

  @ApiPropertyOptional({ example: '2026-11-24', description: 'Any day of the period. Omitted: today’s.' })
  // A real calendar day (`isLocalDate`): 2026-02-30 and 2026-13-45 are 400, never a 500 or a guess.
  @IsOptional() @ValidateBy({ name: 'isOfficeDate', validator: { validate: isLocalDate, defaultMessage: () => field(SAY.on) } })
  on?: string;
}

/** Whose points to take apart (UI-302). */
export class BreakdownQueryDto extends LeaderboardQueryDto {
  @ApiProperty({ example: '66f000000000000000000101' })
  @IsMongoId({ message: field(SAY.membershipId) })
  membershipId!: string;
}

/** *Unduh* (UI-303). */
export class LeaderboardFileQueryDto extends LeaderboardQueryDto {
  @ApiProperty({ enum: ['pdf', 'xlsx'] })
  @IsIn(['pdf', 'xlsx'], { message: field(SAY.format) })
  format!: 'pdf' | 'xlsx';

  @ApiPropertyOptional({ enum: ['yes', 'no'], description: '*Sertakan Bintang KPM*, a month’s alone. Omitted: `yes`.' })
  @IsOptional() @IsIn(['yes', 'no'], { message: field(SAY.stars) })
  stars?: 'yes' | 'no';
}

/** A month’s *Bintang KPM* (UI-304). */
export class StarsQueryDto {
  @ApiProperty({ example: '2026-11' })
  @IsString() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: field(SAY.month) })
  month!: string;
}

/** The celebration seen (R6: *"shown once"*). */
export class AcknowledgeTierDto {
  @ApiProperty({ enum: TIER_CODES, example: 'GOLD', description: 'The tier whose full-screen celebration was shown.' })
  @IsIn(TIER_CODES, { message: field(SAY.tier) })
  tier!: string;
}
