import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isValidObjectId, type FilterQuery } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import {
  DomainException, NoMembershipException, NotFoundException,
} from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { localDayOf } from '@/common/time/local-day';
import { EVENT_CHECK_IN, POINTS, type EventAudienceScope, type EventCheckInMethod } from '@/domain/constants';
import { ActivityCredits } from '@/modules/activity/activity-credits';
import { AuditService } from '@/modules/audit/audit.service';
import { MemberNames } from '@/modules/org/member-names.service';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { can } from '@/modules/rbac/permissions';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { EventAudienceReader } from './event-audience';
import { CheckInCodeSigner } from './event-check-in.code';
import {
  checkInSourceKey, EventCheckInHooks, type EventCheckInRecord,
} from './event-check-in.port';
import { checkInOpen, checkInOpened, checkInOpensAt } from './event-check-in.window';
import { localTimeOf } from './event-phase';
import type { EventDocument } from './event.schema';
import type { EventRsvpDocument } from './event-rsvp.schema';
import { EventRepository, EventRsvpRepository } from './event.repository';
import { EventRollCallService, type RollCall } from './event-roll-call.service';
import { EVENTS_REFUSALS } from './events.messages';

export interface CheckInPerson {
  membershipId: string;
  name: string;
  checkedInAt: string;
  method: EventCheckInMethod;
}

/** *Tampilkan QR check-in*'s read: the code of this window, and the live list under it. */
export interface CheckInCodeView {
  eventId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  opensAt: string;
  open: boolean;
  code: string | null;
  expiresAt: string | null;
  rotateSeconds: number;
  checkIns: CheckInPerson[];
  counts: { going: number; checkedIn: number };
}

export interface CheckInResult {
  eventId: string;
  title: string;
  checkedInAt: string;
  method: EventCheckInMethod;
  already: boolean;
  /** The Activity row the check-in added one to, as the reader's Log Activity names it; `null` when none. */
  activity: string | null;
  /** The points the check-in earned (P19.35, R5: +5); `null` for a scan that changed nothing (`already`). */
  points: number | null;
}

export interface OpenCheckInEvent {
  eventId: string;
  title: string;
  location: string;
  startsAt: string;
  endsAt: string;
  startsOn: string;
  startTime: string;
  endTime: string;
  role: 'show' | 'scan';
}

/** The not-invited sentence by the event's audience (R9: *"Event ini khusus leader"*). */
const NOT_INVITED: Record<EventAudienceScope, keyof typeof EVENTS_REFUSALS.EVENT_CHECK_IN_NOT_INVITED> = {
  leaders: 'leaders',
  select_leaders: 'selectLeaders',
  select_agents: 'selectAgents',
  all_agents: 'invitees',
};

/**
 * **QR check-in** (P19.34-T2; ADR-0293 §1–§5; the 24 Nov brief R9; UI-239): *RSVP = the plan, check-in = actually came*.
 *
 * - **Show** (`event_check_in:show`, the KPM Owner and the KPM Admins only): the code of this 30-second window and the
 *   check-ins so far, newest first. Polled by the screen that draws the QR.
 * - **Scan** (`event:check_in`): the member's own check-in, by the code — **whoever the event's audience holds,
 *   whatever they answered** (Hadir, Tolak or nothing). A code another office signed, or altered, is
 *   `EVENT_CHECK_IN_CODE_INVALID`; one from a window that has passed `EVENT_CHECK_IN_CODE_EXPIRED`; outside the opening
 *   `EVENT_CHECK_IN_CLOSED`; a member outside the audience `EVENT_CHECK_IN_NOT_INVITED`, *Event ini khusus leader*.
 * - **Manual** (`event_attendance:confirm`, the roll call's): a steward checks somebody in by hand, from the opening on
 *   — never themselves.
 *
 * **A check-in is written once** (`eventRsvps.checkedInAt`, a conditional write): a second scan, two at once, or a
 * manual check-in of somebody who scanned answer the first and add nothing. It also fills the roll call's mark where
 * nobody had made one, so *hadir* reads it everywhere. Then, once: Activity's `+1` (`ActivityCredits`, which signals the
 * activation engine), and the hook (`EventCheckInHooks`) Phase 19.35's points listen on.
 */
@Injectable()
export class EventCheckInService {
  private readonly signer: CheckInCodeSigner;

  constructor(
    private readonly events: EventRepository,
    private readonly rsvps: EventRsvpRepository,
    private readonly audiences: EventAudienceReader,
    private readonly rollCalls: EventRollCallService,
    private readonly memberships: MembershipRepository,
    private readonly names: MemberNames,
    private readonly credits: ActivityCredits,
    private readonly hooks: EventCheckInHooks,
    private readonly tenantDay: TenantDay,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    config: ConfigService,
  ) {
    this.signer = new CheckInCodeSigner(config.get<string>('JWT_ACCESS_SECRET') ?? '');
  }

  /** `GET /kpm/settings/events/:id/check-in` — the code now, and the live list. Another office's event is `404`. */
  async show(ctx: RequestContext, eventId: string): Promise<CheckInCodeView> {
    if (!ctx.kpmId) throw new NoMembershipException();
    const event = await this.activeEvent(ctx, eventId);
    if (!event) throw new NotFoundException('Event');
    const now = this.clock.now();
    const open = checkInOpen(event, now);
    const rows = await this.rsvps.find(ctx, { eventId: String(event._id) });
    const counted = await this.countedPeople(ctx, rows.map((r) => r.membershipId));
    const mine = rows.filter((r) => counted.has(r.membershipId));
    const checkIns = await this.peopleOf(ctx, mine);
    return {
      eventId: String(event._id),
      title: event.title,
      startsAt: event.startsAt.toISOString(),
      endsAt: event.endsAt.toISOString(),
      opensAt: checkInOpensAt(event.startsAt).toISOString(),
      open,
      code: open ? this.signer.sign(ctx.kpmId, String(event._id), now) : null,
      expiresAt: open ? CheckInCodeSigner.windowEndsAt(now).toISOString() : null,
      rotateSeconds: EVENT_CHECK_IN.ROTATE_SECONDS,
      checkIns,
      counts: { going: mine.filter((r) => r.rsvpStatus === 'going').length, checkedIn: checkIns.length },
    };
  }

  /** `POST /events/check-in` — the reader's own check-in, by the code the QR carries. */
  async checkIn(ctx: RequestContext, body: unknown): Promise<CheckInResult> {
    if (!ctx.membershipId || !ctx.kpmId) throw new NoMembershipException();
    const me = ctx.membershipId;
    const now = this.clock.now();
    const code = (body as { code?: unknown } | null)?.code;
    const verdict = this.signer.open(ctx.kpmId, code, now);
    if (!verdict.ok && verdict.reason === 'expired') {
      throw new DomainException(
        ErrorCode.EVENT_CHECK_IN_CODE_EXPIRED, EVENTS_REFUSALS.EVENT_CHECK_IN_CODE_EXPIRED.expired, HttpStatus.CONFLICT,
      );
    }
    const event = verdict.ok ? await this.activeEvent(ctx, verdict.claims.eventId) : null;
    if (!event) {
      throw new DomainException(
        ErrorCode.EVENT_CHECK_IN_CODE_INVALID, EVENTS_REFUSALS.EVENT_CHECK_IN_CODE_INVALID.invalid, HttpStatus.NOT_FOUND,
      );
    }
    this.refuseUnlessOpen(event, now, true);
    const question = this.questionOf(event, now);
    const audience = await this.audiences.read(ctx, [question]);
    if (!audience.holds(question, me)) {
      throw new DomainException(
        ErrorCode.EVENT_CHECK_IN_NOT_INVITED,
        EVENTS_REFUSALS.EVENT_CHECK_IN_NOT_INVITED[NOT_INVITED[event.audience.scope]],
        HttpStatus.FORBIDDEN,
        { scope: event.audience.scope },
      );
    }
    return this.write(ctx, event, me, 'qr', me);
  }

  /**
   * `POST /kpm/settings/events/:id/check-ins` — *Check-in manual* for somebody without a phone (R9), from the opening
   * on; answers *Daftar hadir* as it now stands. The caller's own membership is `EVENT_ATTENDANCE_SELF`; somebody
   * outside the audience `404`.
   */
  async manual(ctx: RequestContext, eventId: string, body: unknown): Promise<RollCall> {
    if (!ctx.kpmId || (!ctx.membershipId && !ctx.isSuperAdminInKpm)) throw new NoMembershipException();
    const me = ctx.isSuperAdminInKpm ? null : ctx.membershipId;
    const membershipId = (body as { membershipId?: unknown } | null)?.membershipId;
    if (typeof membershipId !== 'string' || membershipId.trim() === '') throw new NotFoundException('Membership');
    if (me !== null && membershipId === me) {
      throw new DomainException(
        ErrorCode.EVENT_ATTENDANCE_SELF, EVENTS_REFUSALS.EVENT_ATTENDANCE_SELF.ownAttendance, HttpStatus.BAD_REQUEST,
        { membershipId: me },
      );
    }
    const event = await this.activeEvent(ctx, eventId);
    if (!event) throw new NotFoundException('Event');
    this.refuseUnlessOpen(event, this.clock.now(), false);
    const question = this.questionOf(event, this.clock.now());
    const audience = await this.audiences.read(ctx, [question]);
    if (!audience.countedAudienceOf(question).includes(membershipId)) throw new NotFoundException('Membership');
    await this.write(ctx, event, membershipId, 'manual', me);
    return this.rollCalls.rollCall(ctx, String(event._id));
  }

  /**
   * `GET /events/check-in/open` — **the Home card** (R9 §1): the soonest event whose check-in is open now — from 15
   * minutes before its start to its end — for the reader: *Tampilkan QR* for the Owner and an Admin (any of the office's
   * events), *Scan QR* for a member its audience holds **who has not checked in** (the card goes once they have).
   */
  async open(ctx: RequestContext): Promise<{ event: OpenCheckInEvent | null }> {
    if (!ctx.kpmId) throw new NoMembershipException();
    const now = this.clock.now();
    const opensBy = new Date(now.getTime() + EVENT_CHECK_IN.OPENS_BEFORE_MINUTES * 60_000);
    const candidates = await this.events.find(
      ctx, { status: 'active', startsAt: { $lte: opensBy }, endsAt: { $gt: now } } as FilterQuery<EventDocument>,
      { sort: { startsAt: 1, _id: 1 } },
    );
    if (candidates.length === 0) return { event: null };
    const shows = can(ctx, 'event_check_in:show');
    const me = ctx.membershipId;
    const scans = Boolean(me) && can(ctx, 'event:check_in');
    const questions = candidates.map((event) => this.questionOf(event, now));
    const [audience, mine, timezone] = await Promise.all([
      scans && !shows ? this.audiences.read(ctx, questions) : Promise.resolve(null),
      scans && !shows ? this.rsvps.find(ctx, { membershipId: me!, eventId: { $in: candidates.map((e) => String(e._id)) } }) : Promise.resolve([]),
      this.tenantDay.timezoneOf(ctx),
    ]);
    const checkedIn = new Set(mine.filter((r) => r.checkedInAt).map((r) => r.eventId));
    const found = candidates.find((event, i) => shows
      || (audience !== null && audience.holds(questions[i], me!) && !checkedIn.has(String(event._id))));
    if (!found) return { event: null };
    return {
      event: {
        eventId: String(found._id),
        title: found.title,
        location: found.location,
        startsAt: found.startsAt.toISOString(),
        endsAt: found.endsAt.toISOString(),
        startsOn: localDayOf(found.startsAt, timezone),
        startTime: localTimeOf(found.startsAt, timezone),
        endTime: localTimeOf(found.endsAt, timezone),
        role: shows ? 'show' : 'scan',
      },
    };
  }

  /**
   * **The office's check-ins in `[from, to)`, as records** (ADR-0293 §5) — no route: for a reader of check-ins that
   * heals what it missed (Phase 19.35's points), by `sourceKey`.
   */
  async checkInsBetween(ctx: RequestContext, from: Date, to: Date): Promise<EventCheckInRecord[]> {
    const rows = await this.rsvps.find(
      ctx, { checkedInAt: { $gte: from, $lt: to } } as FilterQuery<EventRsvpDocument>, { sort: { checkedInAt: 1 } },
    );
    if (rows.length === 0) return [];
    const [events, timezone] = await Promise.all([
      this.events.find(ctx, { _id: { $in: [...new Set(rows.map((r) => r.eventId))] } } as FilterQuery<EventDocument>),
      this.tenantDay.timezoneOf(ctx),
    ]);
    const startOf = new Map(events.map((e) => [String(e._id), e.startsAt]));
    return rows
      .filter((row) => startOf.has(row.eventId))
      .map((row) => this.recordOf(ctx.kpmId!, row.eventId, row.membershipId, row.checkedInAt!, row.checkInMethod ?? 'qr',
        row.checkedInByMembershipId, localDayOf(startOf.get(row.eventId)!, timezone)));
  }

  // -------------------------------------------------------------------- internals

  /** The check-in, once; the roll call's mark where nobody made one; then Activity, activation and the hook. */
  private async write(
    ctx: RequestContext, event: EventDocument, membershipId: string, method: EventCheckInMethod, by: string | null,
  ): Promise<CheckInResult> {
    const eventId = String(event._id);
    const now = this.clock.now();
    const changed = await this.rsvps.writeWhen(
      ctx, eventId, membershipId, { checkedInAt: null },
      { checkedInAt: now, checkInMethod: method, checkedInByMembershipId: by }, true,
    );
    if (!changed) {
      const row = await this.rsvps.findOne(ctx, { eventId, membershipId });
      return {
        eventId, title: event.title,
        checkedInAt: (row?.checkedInAt ?? now).toISOString(),
        method: row?.checkInMethod ?? method,
        already: true, activity: null, points: null,
      };
    }
    // The roll call's mark, only where nobody has made one: a steward's *absent* stays theirs to change.
    await this.rsvps.writeWhen(
      ctx, eventId, membershipId, { confirmedAttended: null },
      { confirmedAttended: true, confirmedAt: now, confirmedByMembershipId: method === 'manual' ? by : null }, false,
    );
    await this.audit.record(ctx, {
      action: 'event.checked_in',
      targetCollection: 'eventRsvps',
      targetId: changed.id,
      targetMembershipId: membershipId,
      before: { eventId, checkedIn: false },
      after: { eventId, checkedIn: true, method },
    });
    const timezone = await this.tenantDay.timezoneOf(ctx);
    const localDate = localDayOf(event.startsAt, timezone);
    // Activity's +1 — which signals the activation engine itself (`feature:activity`), so a check-in counts there too.
    const activity = await this.credits.creditCheckIn(ctx, { membershipId, eventId, localDate });
    await this.hooks.checkedIn(ctx, this.recordOf(ctx.kpmId!, eventId, membershipId, now, method, by, localDate));
    return {
      eventId, title: event.title, checkedInAt: now.toISOString(), method,
      // P19.35 (ADR-0294 §1): the check-in's +5, which the hook above has just written to the points ledger.
      already: false, activity: activity?.label ?? null, points: POINTS.EVENT_CHECK_IN,
    };
  }

  private recordOf(
    kpmId: string, eventId: string, membershipId: string, at: Date, method: EventCheckInMethod, by: string | null,
    localDate: string,
  ): EventCheckInRecord {
    return {
      kpmId, eventId, membershipId, checkedInAt: at, method, byMembershipId: by, localDate,
      sourceKey: checkInSourceKey(eventId, membershipId),
    };
  }

  /** Check-in is open: a scan from the opening to the end; a manual check-in from the opening on. */
  private refuseUnlessOpen(event: EventDocument, now: Date, scanned: boolean): void {
    if (!checkInOpened(event.startsAt, now)) {
      throw new DomainException(
        ErrorCode.EVENT_CHECK_IN_CLOSED,
        EVENTS_REFUSALS.EVENT_CHECK_IN_CLOSED.notYet({ minutes: EVENT_CHECK_IN.OPENS_BEFORE_MINUTES }),
        HttpStatus.CONFLICT,
      );
    }
    if (scanned && !checkInOpen(event, now)) {
      throw new DomainException(
        ErrorCode.EVENT_CHECK_IN_CLOSED, EVENTS_REFUSALS.EVENT_CHECK_IN_CLOSED.ended, HttpStatus.CONFLICT,
      );
    }
  }

  /** The office's active event by id, or `null` — another office's, an archived one, nobody's. */
  private async activeEvent(ctx: RequestContext, eventId: string): Promise<EventDocument | null> {
    if (!isValidObjectId(eventId)) return null;
    const event = await this.events.findById(ctx, eventId);
    return event && event.status === 'active' ? event : null;
  }

  private questionOf(event: EventDocument, now: Date) {
    return {
      scope: event.audience.scope,
      inviteeMembershipIds: event.audience.inviteeMembershipIds,
      startsAt: event.startsAt,
      upcoming: now.getTime() < event.startsAt.getTime(),
    };
  }

  /** The memberships among `ids` that count in the office's lists: never a test account (ADR-0267 §1). */
  private async countedPeople(ctx: RequestContext, ids: readonly string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const tests = await this.memberships.find(
      ctx, { _id: { $in: ids.filter((id) => isValidObjectId(id)) }, testAccount: true }, { projection: { _id: 1 } },
    );
    const excluded = new Set(tests.map((row) => String(row._id)));
    return new Set(ids.filter((id) => !excluded.has(id)));
  }

  /** The checked-in rows, newest first, with names. */
  private async peopleOf(ctx: RequestContext, rows: readonly EventRsvpDocument[]): Promise<CheckInPerson[]> {
    const checked = rows.filter((row) => row.checkedInAt)
      .sort((a, b) => b.checkedInAt!.getTime() - a.checkedInAt!.getTime() || b.membershipId.localeCompare(a.membershipId));
    const names = await this.names.byMembershipId(ctx, checked.map((row) => row.membershipId));
    return checked.map((row) => ({
      membershipId: row.membershipId,
      name: names.get(row.membershipId) ?? '',
      checkedInAt: row.checkedInAt!.toISOString(),
      method: row.checkInMethod ?? 'qr',
    }));
  }
}
