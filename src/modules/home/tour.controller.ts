import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Ctx, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { ApiErrorEnvelope } from '@/common/errors/error-envelope.dto';
import { NoTourQueryDto, TourActionDto } from './tour.dto';
import { TourDto } from './tour.response.dto';
import { TourService } from './tour.service';

const refusal = (status: number, description: string) => ({ status, description, type: ApiErrorEnvelope });

/**
 * **The welcome tour** (P19.36-T2; ADR-0295 §5; the 24 Nov brief R10, UI-237): the reader's own, kept on the server per
 * membership. Home asks it whether to show the popup or its strip; the guide bar asks it which step it is on.
 */
@ApiTags('home')
@ApiBearerAuth()
@Controller('home/tour')
export class TourController {
  constructor(private readonly tour: TourService) {}

  @Get()
  @RequirePermission('tour:read')
  @ApiOperation({
    summary: 'Your welcome tour: whether to offer it, and which step you are on',
    description:
      '`offered` to a member placed under a leader as a new hire, within 30 days of joining, who has not answered it — '
      + 'the popup *Selamat datang di tim {leader}*; `later` after *Nanti*; `running` on a step; `skipped` or `done` once '
      + 'ended; `none` for everybody else. The steps: Goal Setting, Log Activity, Leads, Calendar, and the 90-Day '
      + 'Activation for a new agent whose activation runs.',
  })
  @ApiResponse({ status: 200, type: TourDto })
  @ApiResponse(refusal(403, '`PERM_DENIED` — a staff admin, or no field rung; `NO_MEMBERSHIP` — no office.'))
  async read(@Ctx() ctx: RequestContext, @Query() _query: NoTourQueryDto) {
    return this.tour.read(ctx);
  }

  @Post()
  @HttpCode(200)
  @RequirePermission('tour:update')
  @ApiOperation({
    summary: '*Mulai*, *Nanti*, *Lanjut ›* or *Lewati*',
    description:
      '`start` from `offered` or `later` runs it from step 1; `later` keeps it for Home’s strip; `next` moves to the next '
      + 'step, and after the last ends it `done`; `skip` ends it `skipped`. Your own, never in a support session.',
  })
  @ApiResponse({ status: 200, type: TourDto })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — not one of the four actions.'))
  @ApiResponse(refusal(409, '`TOUR_NOT_OFFERED` — the tour’s state does not allow it; `details.state` says what it is.'))
  async act(@Ctx() ctx: RequestContext, @Body() body: TourActionDto) {
    return this.tour.act(ctx, body.action);
  }
}
