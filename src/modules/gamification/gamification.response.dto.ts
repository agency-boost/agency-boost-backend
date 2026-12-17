import { ApiProperty } from '@nestjs/swagger';
import { POINT_SOURCES, RECOGNITIONS, STREAK_STATES, TIER_CODES } from '@/domain/constants';

const FLAMES = ['grey', 'yellow', 'orange', 'red', 'purple', 'blue'];

export class TierDto {
  @ApiProperty({ enum: TIER_CODES }) code!: string;
  @ApiProperty({ type: String, example: 'Gold' }) name!: string;
  @ApiProperty({ type: Number, example: 500, description: 'Points of the calendar year that reach it (R6).' }) min!: number;
}

export class TierCardDto extends TierDto {
  @ApiProperty({ enum: ['open', 'current', 'locked'], description: '*Terbuka* · *Anda di sini* · *{n} poin lagi*.' }) status!: string;
  @ApiProperty({ type: Number, nullable: true, description: 'Points still to earn for a locked tier; `null` otherwise.' }) toReach!: number | null;
}

export class StreakStripDto {
  @ApiProperty({ enum: STREAK_STATES, description: '`none` · `at_risk` (*Belum aman*) · `safe` (*Aman hari ini*) · `broken`.' }) state!: string;
  @ApiProperty({ type: Number, description: 'Days in a row; `0` when broken or none.' }) current!: number;
  @ApiProperty({ type: Number, description: 'The longest run ever (*Rekor*).' }) record!: number;
  @ApiProperty({ type: Boolean }) loggedToday!: boolean;
  @ApiProperty({ enum: FLAMES, description: 'grey < 7 · yellow 7+ · orange 14+ · red 30+ · purple 60+ · blue when broken.' }) flame!: string;
  @ApiProperty({ type: Number, nullable: true, description: '`at_risk` only: whole hours to the office’s midnight.' }) hoursLeft!: number | null;
}

export class FlameBandDto {
  @ApiProperty({ enum: FLAMES }) band!: string;
  @ApiProperty({ type: Number }) from!: number;
}

export class CelebrationDto {
  @ApiProperty({ type: TierDto }) tier!: TierDto;
  @ApiProperty({ type: Number }) points!: number;
  @ApiProperty({ type: TierDto, nullable: true }) next!: TierDto | null;
  @ApiProperty({ type: Number, nullable: true }) toNext!: number | null;
}

export class MyPointsDto {
  @ApiProperty({ type: Number, example: 2026 }) year!: number;
  @ApiProperty({ type: Number, example: 820, description: '`POINTS_YEAR`: the calendar year’s points to today.' }) points!: number;
  @ApiProperty({ type: TierDto }) tier!: TierDto;
  @ApiProperty({ type: TierDto, nullable: true }) next!: TierDto | null;
  @ApiProperty({ type: Number, nullable: true, description: '*{n} poin lagi ke {next}*; `null` at Diamond.' }) toNext!: number | null;
  @ApiProperty({ type: Number, description: 'How far through the current tier, 0–100.' }) percent!: number;
  @ApiProperty({ type: [TierCardDto] }) tiers!: TierCardDto[];
  @ApiProperty({ type: StreakStripDto }) streak!: StreakStripDto;
  @ApiProperty({ type: CelebrationDto, nullable: true, description: 'The full-screen *TIER BARU*, once; `null` when none is owed.' })
  celebration!: CelebrationDto | null;
  @ApiProperty({ type: [FlameBandDto] }) bands!: FlameBandDto[];
}

export class AcknowledgedTierDto {
  @ApiProperty({ enum: TIER_CODES, nullable: true }) celebratedTier!: string | null;
}

export class HistoryRowDto {
  @ApiProperty({ enum: POINT_SOURCES }) source!: string;
  @ApiProperty({ type: String, nullable: true, enum: ['held', 'attended', null], description: 'A coaching session’s side.' }) detail!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'What it was for — the lead, the event, the module, the person — read now.' })
  subject!: string | null;
  @ApiProperty({ type: Number }) count!: number;
  @ApiProperty({ type: Number }) points!: number;
}

export class HistoryDayDto {
  @ApiProperty({ type: String, example: '2026-11-24' }) date!: string;
  @ApiProperty({ type: Number }) total!: number;
  @ApiProperty({ type: [HistoryRowDto] }) rows!: HistoryRowDto[];
}

export class PointsHistoryDto {
  @ApiProperty({ type: [HistoryDayDto] }) days!: HistoryDayDto[];
  @ApiProperty({ type: String, nullable: true, description: 'Pass as `before` for the next page; `null` at the end.' }) nextBefore!: string | null;
}

export class PointRuleDto {
  @ApiProperty({ enum: POINT_SOURCES }) source!: string;
  @ApiProperty({ type: Number }) points!: number;
  @ApiProperty({ type: String, example: 'day' }) per!: string;
  @ApiProperty({ type: Number, description: '*{n}× tahun ini*.' }) count!: number;
  @ApiProperty({ type: Number, description: 'Points it earned this year.' }) earned!: number;
}

export class PointRulesDto {
  @ApiProperty({ type: Number }) year!: number;
  @ApiProperty({ type: [PointRuleDto] }) rules!: PointRuleDto[];
}

export class PersonDto {
  @ApiProperty({ type: String }) membershipId!: string;
  @ApiProperty({ type: String }) name!: string;
  @ApiProperty({ type: String, description: 'The rung’s code, for the AB / AAB label.' }) rungCode!: string;
  @ApiProperty({ type: Boolean, description: 'A leader’s rung: the label is drawn.' }) leader!: boolean;
  @ApiProperty({ type: String, nullable: true }) photoUrl!: string | null;
}

export class StreakPersonDto extends PersonDto {
  @ApiProperty({ type: Number }) current!: number;
  @ApiProperty({ type: Boolean }) loggedToday!: boolean;
  @ApiProperty({ enum: STREAK_STATES }) state!: string;
  @ApiProperty({ enum: FLAMES }) flame!: string;
}

export class StreakDayDto {
  @ApiProperty({ type: String }) date!: string;
  @ApiProperty({ enum: ['logged', 'missed', 'today', 'future'] }) state!: string;
}

export class StreakTeamDto {
  @ApiProperty({ type: Number, description: '*{n} dari {total} aman hari ini*.' }) safeToday!: number;
  @ApiProperty({ type: Number }) total!: number;
  @ApiProperty({ type: [StreakPersonDto], description: 'Not logged today first, then the longest streak.' }) people!: StreakPersonDto[];
}

export class StreakSheetDto {
  @ApiProperty({ type: StreakStripDto }) me!: StreakStripDto;
  @ApiProperty({ type: String, example: '2026-11' }) month!: string;
  @ApiProperty({ type: [StreakDayDto] }) days!: StreakDayDto[];
  @ApiProperty({ type: [FlameBandDto] }) bands!: FlameBandDto[];
  @ApiProperty({ type: StreakTeamDto, nullable: true, description: '*Tim saya*: the reader’s downline; `null` for somebody who leads nobody.' })
  team!: StreakTeamDto | null;
  @ApiProperty({ type: [StreakPersonDto], description: '*KPM*: the longest current streaks.' }) kpm!: StreakPersonDto[];
}

export class LeaderboardRowDto extends PersonDto {
  @ApiProperty({ type: Number, description: '1, 2, 3…, never shared.' }) rank!: number;
  @ApiProperty({ type: Number }) points!: number;
  @ApiProperty({ type: Number }) closings!: number;
  @ApiProperty({ type: Number }) recruits!: number;
  @ApiProperty({ enum: ['closings', 'recruits', 'later'], nullable: true, description: 'Same points as the row above, and below it for this.' }) tie!: string | null;
  @ApiProperty({ type: Boolean, description: '`false`: they have left (*tidak aktif lagi*).' }) active!: boolean;
  @ApiProperty({ type: String, nullable: true, description: 'The year’s tier, on a year only.' }) tier!: string | null;
  @ApiProperty({ type: Boolean }) me!: boolean;
}

export class LeaderboardPeriodDto {
  @ApiProperty({ enum: ['week', 'month', 'year'] }) period!: string;
  @ApiProperty({ type: String }) from!: string;
  @ApiProperty({ type: String }) to!: string;
  @ApiProperty({ enum: ['running', 'provisional', 'final', 'empty'], description: '*Berjalan* · *Sementara* · *Final* · *Belum ada data*.' }) status!: string;
  @ApiProperty({ type: String, example: '2026-12-04', description: 'The day it is locked, at 00.05.' }) finalOn!: string;
}

export class LeaderboardDto extends LeaderboardPeriodDto {
  @ApiProperty({ type: String, description: 'The office’s day (*Berjalan · 1–5 Des*).' }) today!: string;
  @ApiProperty({ type: String, nullable: true, description: 'The first day points count on this KPM’s leaderboard.' }) startedOn!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'A day of the period before, as `on`; `null` at the oldest.' }) previous!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'A day of the next period; `null` at the running one.' }) next!: string | null;
  @ApiProperty({ enum: ['own', 'all'], description: 'Whose breakdown the reader may open.' }) breakdown!: string;
  @ApiProperty({ type: Boolean }) canExport!: boolean;
  @ApiProperty({ type: [LeaderboardRowDto], description: 'Best first, at most 50; the first three are the podium.' }) rows!: LeaderboardRowDto[];
  @ApiProperty({ type: LeaderboardRowDto, nullable: true, description: 'The reader’s own row, wherever it is.' }) me!: LeaderboardRowDto | null;
  @ApiProperty({ type: [LeaderboardRowDto], description: 'The row above the reader’s, theirs, and the one below (Home).' }) around!: LeaderboardRowDto[];
}

export class BreakdownLineDto {
  @ApiProperty({ enum: POINT_SOURCES }) source!: string;
  @ApiProperty({ type: Number }) count!: number;
  @ApiProperty({ type: Number, description: 'Points for one.' }) each!: number;
  @ApiProperty({ type: Number }) points!: number;
}

export class LeaderboardBreakdownDto extends LeaderboardPeriodDto {
  @ApiProperty({ type: LeaderboardRowDto }) person!: LeaderboardRowDto;
  @ApiProperty({ type: [BreakdownLineDto], description: 'They add up to the person’s points.' }) lines!: BreakdownLineDto[];
}

export class LeaderboardChampionsDto extends LeaderboardPeriodDto {
  @ApiProperty({ type: [LeaderboardRowDto], description: 'The first three.' }) rows!: LeaderboardRowDto[];
}

export class ChampionsDto {
  @ApiProperty({ type: LeaderboardChampionsDto, nullable: true }) champions!: LeaderboardChampionsDto | null;
}

export class RecognitionDto {
  @ApiProperty({ enum: RECOGNITIONS }) code!: string;
  @ApiProperty({ type: Number, description: 'Closings, presentations, recruits, sessions or days.' }) value!: number;
  @ApiProperty({ type: PersonDto, nullable: true }) winner!: PersonDto | null;
}

export class RaisedPersonDto extends PersonDto {
  @ApiProperty({ type: TierDto }) tier!: TierDto;
}

export class NaikTierDto {
  @ApiProperty({ type: Number }) total!: number;
  @ApiProperty({ type: [RaisedPersonDto], description: 'Highest new tier first.' }) people!: RaisedPersonDto[];
}

export class RecognitionsDto {
  @ApiProperty({ type: String, example: '2026-11' }) month!: string;
  @ApiProperty({ type: [RecognitionDto] }) recognitions!: RecognitionDto[];
  @ApiProperty({ type: NaikTierDto }) naikTier!: NaikTierDto;
}

export class MonthStarsDto extends LeaderboardPeriodDto {
  @ApiProperty({ type: String, example: '2026-11' }) month!: string;
  @ApiProperty({ type: [RecognitionDto] }) recognitions!: RecognitionDto[];
}
