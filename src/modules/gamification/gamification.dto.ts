import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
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

/** *Bulan ini · Minggu ini* (R7; UI-242). */
export class LeaderboardQueryDto {
  @ApiPropertyOptional({ enum: LEADERBOARD.PERIODS, description: 'Omitted: `month`.' })
  @IsOptional() @IsIn(LEADERBOARD.PERIODS, { message: field(SAY.period) })
  period?: (typeof LEADERBOARD.PERIODS)[number];
}

/** The celebration seen (R6: *"shown once"*). */
export class AcknowledgeTierDto {
  @ApiProperty({ enum: TIER_CODES, example: 'GOLD', description: 'The tier whose full-screen celebration was shown.' })
  @IsIn(TIER_CODES, { message: field(SAY.tier) })
  tier!: string;
}
