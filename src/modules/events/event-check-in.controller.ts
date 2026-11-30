import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Ctx, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { ApiErrorEnvelope } from '@/common/errors/error-envelope.dto';
import { CheckInBodyDto, ManualCheckInBodyDto, NoEventQueryDto } from './event.dto';
import { CheckInCodeDto, CheckInResultDto, OpenCheckInDto, RollCallDto } from './event.response.dto';
import { EventCheckInService } from './event-check-in.service';

const refusal = (status: number, description: string) => ({ status, description, type: ApiErrorEnvelope });

/**
 * **QR check-in, the office's side** (P19.34-T2; ADR-0293; R9; `functional/events.md`, *QR check-in*): *Tampilkan QR
 * check-in* — the KPM Owner and the KPM Admins only — and *Check-in manual* from *Daftar hadir*, the roll call's.
 */
@ApiTags('events')
@ApiBearerAuth()
@Controller('kpm/settings/events')
export class EventCheckInSettingsController {
  constructor(private readonly checkIns: EventCheckInService) {}

  @Get(':id/check-in')
  @RequirePermission('event_check_in:show')
  @ApiOperation({
    summary: '*Tampilkan QR check-in*: the code now, and who has checked in',
    description:
      'The signed code of this 30-second window (`code`, `expiresAt`) while check-in is open — from 15 minutes before '
      + 'the start to the end — and `null` outside it; the live list of check-ins, newest first; *Akan hadir* and '
      + '*Sudah check-in*. The screen draws `{origin}/events/check-in?c={code}` as the QR and reads again when the window '
      + 'ends. **The KPM Owner and the KPM Admins only** (R9) — a core leader, a leader and an agent are `403`; '
      + 'another office’s event, an archived one and nobody’s are `404`.',
  })
  @ApiResponse({ status: 200, type: CheckInCodeDto })
  async show(@Ctx() ctx: RequestContext, @Param('id') id: string, @Query() _query: NoEventQueryDto) {
    return this.checkIns.show(ctx, id);
  }

  @Post(':id/check-ins')
  @RequirePermission('event_attendance:confirm')
  @ApiOperation({
    summary: '*Check-in manual* — a steward checks somebody in by hand',
    description:
      'For somebody without a phone (R9), from when check-in opens; answers *Daftar hadir* (the roll call) as it now '
      + 'stands. Idempotent: somebody already checked in keeps their first check-in. Counts as the QR does — Activity’s '
      + '+1 and the check-in hook. Nobody checks themselves in by hand.',
  })
  @ApiResponse({ status: 201, type: RollCallDto })
  @ApiResponse(refusal(400, '`EVENT_ATTENDANCE_SELF` — the caller’s own membership.'))
  @ApiResponse(refusal(404, '`NOT_FOUND` — another office’s event, or somebody outside the event’s audience.'))
  @ApiResponse(refusal(409, '`EVENT_CHECK_IN_CLOSED` — before check-in opens.'))
  async manual(@Ctx() ctx: RequestContext, @Param('id') id: string, @Body() body: ManualCheckInBodyDto) {
    return this.checkIns.manual(ctx, id, body);
  }
}

/**
 * **QR check-in, the member's side** (P19.34-T2; R9): *Scan QR check-in*, and the Home card. Two segments, so neither
 * is read as an event's id by `GET /events/:eventId`.
 */
@ApiTags('events')
@ApiBearerAuth()
@Controller('events/check-in')
export class EventCheckInController {
  constructor(private readonly checkIns: EventCheckInService) {}

  @Post()
  @RequirePermission('event:check_in')
  @ApiOperation({
    summary: '*Scan QR check-in* — the reader checks themselves in',
    description:
      'With the code the QR carries. **Everybody the event’s audience holds checks in, whatever they answered** — '
      + '*Hadir*, *Tolak* or nothing (R9). Once per event: a second scan answers the first check-in, `already: true`. '
      + 'A check-in adds one to *Menghadiri meeting atau training…* in the reader’s Log Activity, marked *dari Calendar*.',
  })
  @ApiResponse({ status: 201, type: CheckInResultDto })
  @ApiResponse(refusal(403, '`EVENT_CHECK_IN_NOT_INVITED` — the event is not for the reader: *Event ini khusus leader*. `details.scope`.'))
  @ApiResponse(refusal(404, '`EVENT_CHECK_IN_CODE_INVALID` — altered, its event gone, or another office’s code: one answer for each.'))
  @ApiResponse(refusal(409, '`EVENT_CHECK_IN_CODE_EXPIRED` — the code’s window has passed (a forwarded screenshot); '
    + '`EVENT_CHECK_IN_CLOSED` — before check-in opens or after the event ends.'))
  async checkIn(@Ctx() ctx: RequestContext, @Body() body: CheckInBodyDto) {
    return this.checkIns.checkIn(ctx, body);
  }

  @Get('open')
  @RequirePermission('event:read_list')
  @ApiOperation({
    summary: 'The Home card: the event whose check-in is open now',
    description:
      'From 15 minutes before an event’s start to its end, in start order: `role: show` for the KPM Owner and an '
      + 'Admin (*Tampilkan QR*), `role: scan` for a member the audience holds who has not checked in (*Scan QR*); '
      + '`event: null` otherwise. Takes no parameter.',
  })
  @ApiResponse({ status: 200, type: OpenCheckInDto })
  async open(@Ctx() ctx: RequestContext, @Query() _query: NoEventQueryDto) {
    return this.checkIns.open(ctx);
  }
}
