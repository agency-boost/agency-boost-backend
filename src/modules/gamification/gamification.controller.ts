import { Body, Controller, Get, Header, HttpCode, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Ctx, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { ApiErrorEnvelope } from '@/common/errors/error-envelope.dto';
import { Clock } from '@/common/clock/clock.port';
import { dispositionOf } from '@/modules/proposals/proposal-pdf.layout';
import { renderPdf } from '@/modules/proposals/proposal-pdf.builder';
import {
  AcknowledgeTierDto, BreakdownQueryDto, HistoryQueryDto, LeaderboardFileQueryDto, LeaderboardQueryDto, NoGamificationQueryDto,
  StarsQueryDto, StreakQueryDto,
} from './gamification.dto';
import {
  AcknowledgedTierDto, ChampionsDto, LeaderboardBreakdownDto, LeaderboardDto, MonthStarsDto, MyPointsDto, PointRulesDto, PointsHistoryDto, RecognitionsDto, StreakSheetDto,
} from './gamification.response.dto';
import { GamificationService } from './gamification.service';
import { leaderboardDocument, leaderboardFileName, leaderboardWorkbook } from './leaderboard-file';
import { LeaderboardService } from './leaderboard.service';

const refusal = (status: number, description: string) => ({ status, description, type: ApiErrorEnvelope });

/**
 * **Points, the streak, tiers, the leaderboard and *Bintang KPM*** (P19.35; ADR-0294; the 24 Nov brief R4–R8;
 * the gamification spec): *Pencapaian*, *Leaderboard*, the Streak sheet and the tier celebration — and the
 * pieces Home draws (19.36). Every member of the office reads them; the lists count members only (no test account, no
 * staff admin).
 */
@ApiTags('gamification')
@ApiBearerAuth()
@Controller('gamification')
export class GamificationController {
  constructor(
    private readonly gamification: GamificationService,
    private readonly board: LeaderboardService,
    private readonly clock: Clock,
  ) {}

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
    summary: '*Leaderboard* — the KPM’s points in a week, a month or a year',
    description:
      'KPM-wide, best first (the first three are the podium), the reader’s own row (`me`, `null` while they have no point in the period) and the rows around it '
      + 'for Home. Everybody with points, somebody who has left included; never the Owner, an Admin or a test account. '
      + '*Final* from 00.05 on the fourth day after the period ends: the stored result, which nothing changes.',
  })
  @ApiResponse({ status: 200, type: LeaderboardDto })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — `period` is not `week`, `month` or `year`, or `on` is not a day.'))
  async leaderboard(@Ctx() ctx: RequestContext, @Query() query: LeaderboardQueryDto) {
    return this.board.leaderboard(ctx, query);
  }

  @Get('leaderboard/breakdown')
  @RequirePermission('gamification:read')
  @ApiOperation({
    summary: '*Rincian poin* — one person’s points in a period, by action',
    description: 'The reader’s own; anybody’s for the Owner, an Admin and the Super Admin.',
  })
  @ApiResponse({ status: 200, type: LeaderboardBreakdownDto })
  @ApiResponse(refusal(403, '`PERM_DENIED` — somebody else’s.'))
  @ApiResponse(refusal(404, '`NOT_FOUND` — nobody of this KPM with points in the period: another office’s member answers the same.'))
  async breakdown(@Ctx() ctx: RequestContext, @Query() query: BreakdownQueryDto) {
    return this.board.breakdown(ctx, query);
  }

  @Get('leaderboard/champions')
  @RequirePermission('gamification:export')
  @ApiOperation({
    summary: '*Juara bulan lalu* — the Overview’s card',
    description: 'Last month’s first three until the 10th, *Sementara* until the month is final; `null` after.',
  })
  @ApiResponse({ status: 200, type: ChampionsDto })
  async champions(@Ctx() ctx: RequestContext, @Query() _query: NoGamificationQueryDto) {
    return this.board.champions(ctx);
  }

  @Get('leaderboard/file')
  @Header('Cache-Control', 'no-store')
  @RequirePermission('gamification:export')
  @ApiOperation({
    summary: '*Unduh* — the period as a PDF or an Excel file',
    description: 'PDF: the podium, every place, *Bintang KPM*. Excel: a row per person, each action’s count and points. '
      + '`Leaderboard-{period}.pdf|xlsx`, marked SEMENTARA while the period is not final.',
  })
  @ApiResponse({ status: 200, description: 'The file.' })
  @ApiResponse(refusal(404, '`NOT_FOUND` — nobody of this KPM has points in the period; another office’s are never told.'))
  async file(@Ctx() ctx: RequestContext, @Query() query: LeaderboardFileQueryDto): Promise<StreamableFile> {
    const sheet = await this.board.sheet(ctx, { ...query, stars: query.stars !== 'no' });
    const bytes = query.format === 'pdf'
      ? (await renderPdf(leaderboardDocument(sheet, this.clock.now()))).bytes
      : await leaderboardWorkbook(sheet);
    const name = leaderboardFileName(sheet.span, query.format);
    return new StreamableFile(bytes, {
      type: query.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: dispositionOf({ name, ascii: name }),
      length: bytes.length,
    });
  }

  @Get('leaderboard/stars')
  @RequirePermission('gamification:read')
  @ApiOperation({ summary: '*Bintang KPM* of a month, frozen with its leaderboard' })
  @ApiResponse({ status: 200, type: MonthStarsDto })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — `month` is not `YYYY-MM`.'))
  async stars(@Ctx() ctx: RequestContext, @Query() query: StarsQueryDto) {
    return this.board.stars(ctx, query.month);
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
