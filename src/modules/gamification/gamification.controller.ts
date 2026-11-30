import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Ctx, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { ApiErrorEnvelope } from '@/common/errors/error-envelope.dto';
import { AcknowledgeTierDto, HistoryQueryDto, LeaderboardQueryDto, NoGamificationQueryDto, StreakQueryDto } from './gamification.dto';
import {
  AcknowledgedTierDto, LeaderboardDto, MyPointsDto, PointRulesDto, PointsHistoryDto, RecognitionsDto, StreakSheetDto,
} from './gamification.response.dto';
import { GamificationService } from './gamification.service';

const refusal = (status: number, description: string) => ({ status, description, type: ApiErrorEnvelope });

/**
 * **Points, the streak, tiers, the leaderboard and *Bintang KPM*** (P19.35; ADR-0294; the 24 Nov brief R4–R8;
 * `functional/gamification.md`): *Pencapaian*, *Leaderboard*, the Streak sheet and the tier celebration — and the
 * pieces Home draws (19.36). Every member of the office reads them; the lists count members only (no test account, no
 * staff admin).
 */
@ApiTags('gamification')
@ApiBearerAuth()
@Controller('gamification')
export class GamificationController {
  constructor(private readonly gamification: GamificationService) {}

  @Get('me')
  @RequirePermission('gamification:read')
  @ApiOperation({
    summary: 'The Poin card and the streak strip — *Pencapaian*’s top, Home’s card',
    description:
      'The calendar year’s points (reset each 1 January), the tier (Bronze 0 · Silver 100 · Gold 500 · Platinum 1.500 · '
      + 'Diamond 3.000), the five tier cards, the strip’s state in the office’s day, and the full-screen celebration owed '
      + '(`celebration`, once per tier). Settles the reader’s own year from its sources first.',
  })
  @ApiResponse({ status: 200, type: MyPointsDto })
  @ApiResponse(refusal(403, '`TENANT_NO_MEMBERSHIP` — no membership in the KPM.'))
  async me(@Ctx() ctx: RequestContext, @Query() _query: NoGamificationQueryDto) {
    return this.gamification.me(ctx);
  }

  @Post('me/celebration')
  @HttpCode(200)
  @RequirePermission('gamification:acknowledge')
  @ApiOperation({
    summary: 'The tier celebration was shown',
    description: 'Records the tier whose *TIER BARU* screen the reader saw, so it is shown once (R6). Never lowers it.',
  })
  @ApiResponse({ status: 200, type: AcknowledgedTierDto })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — not a tier code.'))
  async acknowledge(@Ctx() ctx: RequestContext, @Body() body: AcknowledgeTierDto) {
    return this.gamification.acknowledge(ctx, body);
  }

  @Get('me/history')
  @RequirePermission('gamification:read')
  @ApiOperation({
    summary: '*Riwayat* — the reader’s points per day',
    description: 'Fourteen days with points per page, newest first, each with its total and its rows grouped by what earned them.',
  })
  @ApiResponse({ status: 200, type: PointsHistoryDto })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — `before` is not a day.'))
  async history(@Ctx() ctx: RequestContext, @Query() query: HistoryQueryDto) {
    return this.gamification.history(ctx, query);
  }

  @Get('me/rules')
  @RequirePermission('gamification:read')
  @ApiOperation({
    summary: '*Cara* — how points are earned, and the reader’s count this year',
    description: 'The fixed table (R5) — the same for every KPM — with *{n}× tahun ini · {points} poin* per source.',
  })
  @ApiResponse({ status: 200, type: PointRulesDto })
  async rules(@Ctx() ctx: RequestContext, @Query() _query: NoGamificationQueryDto) {
    return this.gamification.rules(ctx);
  }

  @Get('streak')
  @RequirePermission('gamification:read')
  @ApiOperation({
    summary: 'The Streak sheet — *Saya · Tim saya · KPM*',
    description:
      '*Saya*: the flame, the record and the month’s calendar (logged, missed). *Tim saya*: the reader’s downline, not '
      + 'logged today first (`null` for somebody who leads nobody). *KPM*: the longest current streaks.',
  })
  @ApiResponse({ status: 200, type: StreakSheetDto })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — `month` is not `YYYY-MM`.'))
  async streak(@Ctx() ctx: RequestContext, @Query() query: StreakQueryDto) {
    return this.gamification.streak(ctx, query);
  }

  @Get('leaderboard')
  @RequirePermission('gamification:read')
  @ApiOperation({
    summary: '*Leaderboard* — the KPM’s points this month or this week',
    description:
      'KPM-wide, best first (the first three are the podium), the reader’s own row always given, and the rows around it '
      + 'for Home. Test accounts and staff admins never appear.',
  })
  @ApiResponse({ status: 200, type: LeaderboardDto })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — `period` is not `month` or `week`.'))
  async leaderboard(@Ctx() ctx: RequestContext, @Query() query: LeaderboardQueryDto) {
    return this.gamification.leaderboard(ctx, query);
  }

  @Get('recognitions')
  @RequirePermission('gamification:read')
  @ApiOperation({
    summary: '*Bintang KPM* and *Naik tier* — the running month',
    description:
      'Six recognitions, one winner each, from the 1st to today (restarting each month); everybody who moved up a tier '
      + 'this month, highest first.',
  })
  @ApiResponse({ status: 200, type: RecognitionsDto })
  async recognitions(@Ctx() ctx: RequestContext, @Query() _query: NoGamificationQueryDto) {
    return this.gamification.recognitions(ctx);
  }
}
