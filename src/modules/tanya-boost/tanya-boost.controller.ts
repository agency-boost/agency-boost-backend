import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Ctx, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { ApiErrorEnvelope } from '@/common/errors/error-envelope.dto';
import { AskBoostDto } from './tanya-boost.dto';
import { BoostAnswerDto, BoostSuggestionsDto } from './tanya-boost.response.dto';
import { TanyaBoostService } from './tanya-boost.service';

const refusal = (status: number, description: string) => ({ status, description, type: ApiErrorEnvelope });

const ASKERS = 'A member of the KPM — the Owner, an Admin, an AB, an AAB, an Agent (`tanya_boost:ask`, `own`). Never the '
  + 'Super Admin inside a KPM, and never a support session (`403`).';

/**
 * ***Tanya Boost*** (P19.40-T3; ADR-0299 §5, §6; R10; UI-261 (26 Nov)): ask Boost, answered from what the app holds —
 * the guides, the catalogue and premium tables, the asker's own numbers within their role — **without a language model**
 * (OD-493). `functional/tanya-boost.md`, the Data contract.
 */
@ApiTags('tanya-boost')
@ApiBearerAuth()
@Controller('tanya')
export class TanyaBoostController {
  constructor(private readonly boost: TanyaBoostService) {}

  @Get('suggestions')
  @RequirePermission('tanya_boost:ask')
  @ApiOperation({ summary: 'The chat’s suggested questions', description: `Three, for the asker’s role. ${ASKERS}` })
  @ApiResponse({ status: 200, type: BoostSuggestionsDto })
  async suggestions(@Ctx() ctx: RequestContext) {
    return this.boost.suggestions(ctx);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission('tanya_boost:ask')
  @ApiOperation({
    summary: 'Ask Boost one question',
    description: 'Answered by intent: how to use the app (the guides), a product or a premium (the KPM’s *Aktif* catalogue '
      + 'and the premium table in force; a premium ends *cek ilustrasi resmi*), a training module, the asker’s own numbers — '
      + '**a team’s only to a leader by role**, an Agent declined in one line and offered their own (Case 14). Every answer '
      + 'carries its source line. Out of scope or no data: one line, never a guess. **Nothing is stored.** Thirty questions '
      + `per ten minutes per account. ${ASKERS}`,
  })
  @ApiResponse({ status: 200, type: BoostAnswerDto })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — no question, or one longer than 300 characters.'))
  @ApiResponse(refusal(429, '`AUTH_RATE_LIMITED` — more than 30 questions in 10 minutes; `details.retryAfterSeconds`.'))
  async ask(@Ctx() ctx: RequestContext, @Body() dto: AskBoostDto) {
    return this.boost.ask(ctx, dto.question);
  }
}
