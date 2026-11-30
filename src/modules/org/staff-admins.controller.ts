import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Ctx, Public, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { DomainException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { ApiErrorEnvelope } from '@/common/errors/error-envelope.dto';
import { JOIN_LINK_READS } from '@/domain/constants';
import { RateLimiter } from '@/modules/auth/rate-limiter';
import { ONBOARDING_REFUSALS } from './onboarding.messages';
import { InviteStaffAdminDto, StaffInvitationViewDto, StaffInviteBannerDto } from './staff-admins.dto';
import { StaffAdminsService } from './staff-admins.service';

const refusal = (status: number, description: string) => ({ status, description, type: ApiErrorEnvelope });
const OUTSIDE = '`NOT_FOUND` — an invitation that is nobody’s, or one in another office, which is answered exactly alike.';

/**
 * ***KPM admins* › *Tambah admin* › *Undang via email*** (ADR-0291 §4; P19.32-T3 AC-1, AC-3; UI-221 (24 Nov)): the KPM's
 * waiting staff invitations — *Menunggu*, read by the Owner and the Admins (`kpm_admin:list`) — and sending, resending and
 * cancelling one, the Owner's and the Super Admin's inside the KPM alone (`kpm_admin:grant`, `PERM_OWNER_ONLY` for an
 * Admin), as *Jadikan admin* is. Another KPM's invitation is `404`.
 */
@ApiTags('KPM admins')
@ApiBearerAuth()
@Controller('staff-invitations')
export class StaffInvitationsController {
  constructor(private readonly staff: StaffAdminsService) {}

  @Get()
  @RequirePermission('kpm_admin:list')
  @ApiOperation({
    summary: 'Staff admins invited, waiting',
    description:
      '*Menunggu* on *KPM admins*: each invitation not yet taken up — `expired` once past its 14 days, which *Kirim ulang* '
      + 'revives — newest first. Never a link: only the token’s hash is kept. An invitation counts in nothing.',
  })
  @ApiResponse({ status: HttpStatus.OK, description: '', type: [StaffInvitationViewDto] })
  async list(@Ctx() ctx: RequestContext) {
    return this.staff.list(ctx);
  }

  @Post()
  @RequirePermission('kpm_admin:grant')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Invite an office staff member as admin, by email',
    description:
      '*Nama* and *Email* → *Kirim undangan*. An account is made for the address with no password anybody holds, and the '
      + 'link — `/staff-invite/<token>`, 14 days — is emailed. Taken up, it makes an **admin who is not an agent**: never '
      + 'counted as a member, an agent or an active agent anywhere (ADR-0291 §4). Answers the waiting list. Audited.',
  })
  @ApiResponse({ status: HttpStatus.OK, description: '', type: [StaffInvitationViewDto] })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — no name, or not an email address.'))
  @ApiResponse(refusal(403, '`PERM_OWNER_ONLY` — an Admin; the Owner adds admins. `PERM_DENIED` — anybody else.'))
  @ApiResponse(refusal(409, '`AUTH_EMAIL_TAKEN` — the address has an account somebody uses (a member is chosen on '
    + '*Pilih anggota*). `ORG_INVITE_PENDING` — an invitation to it is already waiting.'))
  async invite(@Ctx() ctx: RequestContext, @Body() dto: InviteStaffAdminDto) {
    return this.staff.invite(ctx, dto);
  }

  @Post(':invitationId/resend')
  @RequirePermission('kpm_admin:grant')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Send a staff invitation again',
    description: '*Kirim ulang*: a new link and 14 days more; the old link opens nothing now. Answers the waiting list. Audited.',
  })
  @ApiResponse({ status: HttpStatus.OK, description: '', type: [StaffInvitationViewDto] })
  @ApiResponse(refusal(404, OUTSIDE))
  @ApiResponse(refusal(409, '`ORG_REQUEST_ALREADY_DECIDED` — taken up or cancelled already.'))
  async resend(@Ctx() ctx: RequestContext, @Param('invitationId') invitationId: string) {
    return this.staff.resend(ctx, invitationId);
  }

  @Delete(':invitationId')
  @RequirePermission('kpm_admin:grant')
  @ApiOperation({
    summary: 'Cancel a staff invitation',
    description: '*Batalkan*: its link opens nothing from now on. The row stays, cancelled. Answers the waiting list. Audited.',
  })
  @ApiResponse({ status: HttpStatus.OK, description: '', type: [StaffInvitationViewDto] })
  @ApiResponse(refusal(404, OUTSIDE))
  @ApiResponse(refusal(409, '`ORG_REQUEST_ALREADY_DECIDED` — taken up or cancelled already.'))
  async cancel(@Ctx() ctx: RequestContext, @Param('invitationId') invitationId: string) {
    return this.staff.cancel(ctx, invitationId);
  }
}

/**
 * **A staff admin's link** (`/staff-invite/<token>`; ADR-0291 §4; P19.32-T3 AC-2): what it opens on, before anybody signs
 * in. Taking it up is `POST /auth/staff-invite`, which signs the new account in. The token is a credential to administer
 * a KPM: redacted from every log line (`redact-url.ts`).
 */
@ApiTags('KPM admins')
@Controller('staff-invites')
export class StaffInviteLinkController {
  constructor(
    private readonly staff: StaffAdminsService,
    private readonly limiter: RateLimiter,
  ) {}

  @Public()
  @Get(':token')
  @ApiOperation({
    summary: 'What a staff admin’s link is for',
    description:
      'The form’s head: the KPM’s name and code, the name the owner typed and the address (locked on the form). '
      + '**Public**, rate limited per client address, sixty an hour. A link that opens nothing — unknown, used, '
      + 'cancelled, expired, or a KPM that has stopped — is `404 NOT_FOUND`, which the page reads as *Tautan tidak berlaku*.',
  })
  @ApiResponse({ status: HttpStatus.OK, description: '', type: StaffInviteBannerDto })
  @ApiResponse(refusal(404, '`NOT_FOUND` — the link opens nothing — answered as a link into another office is.'))
  @ApiResponse(refusal(429, '`AUTH_RATE_LIMITED` — too many link openings from this address.'))
  async banner(@Param('token') token: string, @Req() req: Request) {
    const retryAfter = this.limiter.check(
      `staff-invite-link:ip:${req.ip ?? 'unknown'}`,
      JOIN_LINK_READS.MAX_PER_ADDRESS,
      JOIN_LINK_READS.WINDOW_SECONDS,
    );
    if (retryAfter !== null) {
      throw new DomainException(
        ErrorCode.AUTH_RATE_LIMITED,
        ONBOARDING_REFUSALS.AUTH_RATE_LIMITED.tooMany({ minutes: Math.ceil(retryAfter / 60) }),
        HttpStatus.TOO_MANY_REQUESTS,
        { retryAfterSeconds: retryAfter },
      );
    }
    return this.staff.banner(token);
  }
}
