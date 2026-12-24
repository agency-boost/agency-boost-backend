import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Ctx, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { ApiErrorEnvelope } from '@/common/errors/error-envelope.dto';
import { BuyOfficeDecoDto, NoOfficeGameBodyDto, NoOfficeGameQueryDto } from './office-game.dto';
import { OfficeGameDto, OfficeTapDto } from './office-game.response.dto';
import { OfficeGameService } from './office-game.service';

const refusal = (status: number, description: string) => ({ status, description, type: ApiErrorEnvelope });
const REFUSED = refusal(409, '`OFFICE_GAME_REFUSED` — the office’s state does not allow it; `details.reason` says why.');

/**
 * ***Kantor Agency Saya*** — the office game: the reader's own office, built with Boost Coin (one per point earned this
 * year). Read by everybody with a membership; the taps are the member's own, never in a support session.
 */
@ApiTags('gamification')
@ApiBearerAuth()
@Controller('gamification/office')
export class OfficeGameController {
  constructor(private readonly game: OfficeGameService) {}

  @Get()
  @RequirePermission('gamification:read')
  @ApiOperation({
    summary: 'Your office: coins, stage, condition and decorations',
    description: 'Charges the upkeep owed since the last read first: from the third day without a log −1 coin a day, '
      + 'and every 30th day down one stage, keeping half its coins.',
  })
  @ApiResponse({ status: 200, type: OfficeGameDto })
  @ApiResponse(refusal(403, '`TENANT_NO_MEMBERSHIP` — no membership in the KPM.'))
  async read(@Ctx() ctx: RequestContext, @Query() _query: NoOfficeGameQueryDto) {
    return this.game.read(ctx);
  }

  @Post('start')
  @HttpCode(200)
  @RequirePermission('gamification:acknowledge')
  @ApiOperation({ summary: '*Ambil +10 coin & main* — start this year’s office', description: 'Once a year, with the opening gift.' })
  @ApiResponse({ status: 200, type: OfficeTapDto })
  @ApiResponse(REFUSED)
  async start(@Ctx() ctx: RequestContext, @Body() _body: NoOfficeGameBodyDto) {
    return this.game.start(ctx);
  }

  @Post('build')
  @HttpCode(200)
  @RequirePermission('gamification:acknowledge')
  @ApiOperation({ summary: '*Bangun* — lay up to five coins toward the next stage', description: 'A full stage moves the office up.' })
  @ApiResponse({ status: 200, type: OfficeTapDto })
  @ApiResponse(REFUSED)
  async build(@Ctx() ctx: RequestContext, @Body() _body: NoOfficeGameBodyDto) {
    return this.game.build(ctx);
  }

  @Post('decos')
  @HttpCode(200)
  @RequirePermission('gamification:acknowledge')
  @ApiOperation({ summary: '*Beli* — buy one decoration', description: 'Unlocked by the highest stage reached this year; kept until 1 January.' })
  @ApiResponse({ status: 200, type: OfficeTapDto })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — not a decoration.'))
  @ApiResponse(REFUSED)
  async buy(@Ctx() ctx: RequestContext, @Body() body: BuyOfficeDecoDto) {
    return this.game.buy(ctx, body.deco);
  }
}
