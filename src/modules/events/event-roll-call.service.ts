import { HttpStatus, Injectable } from '@nestjs/common';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import {
  DomainException, NoMembershipException, NotFoundException, PermissionDeniedException,
} from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { refuseWith, type FieldSentence } from '@/common/validation/fields';
import { VALIDATION_REFUSALS } from '@/common/validation/validation.messages';
import type { EventAttendanceStatus, EventPhase } from '@/domain/constants';
import { eventAttendanceRateShown } from '@/domain/metrics/event-attendance';
import type { NpsBucket } from '@/domain/metrics/event-nps';
import { AuditService, type AuditEntry } from '@/modules/audit/audit.service';
import { MemberNames } from '@/modules/org/member-names.service';
import { NOT_A_TEST_ACCOUNT } from '@/modules/org/counted-members';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { can, scopeFor } from '@/modules/rbac/permissions';
import { OrgLevelService } from '@/modules/tenants/org-level.service';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { EventRsvpRepository } from './event.repository';
import { NPS_CONSTANTS, type NpsConstants } from './event-guest.service';
import { EventReadings, type FeedbackAttendance } from './event-readings';
import { EVENTS_REFUSALS } from './events.messages';
import { checkInOpened } from './event-check-in.window';

export interface RollCallRow {
  membershipId: string;
  name: string;
  orgLevelCode: string;
  rung: string;
  /** *RSVP'd* / *Said they came* / —. An RSVP wins when both. */
  said: 'rsvp' | 'claimed' | null;
  attended: boolean | null;
  status: EventAttendanceStatus;
  /** The caller's own row: nobody confirms their own attendance (OD-31). */
  self: boolean;
  confirmedBy: string | null;
  confirmedAt: string | null;
  gaveFeedback: boolean;
  /** The member's answer to the invitation (*Daftar hadir*'s *Tidak datang* / *Tidak ikut*; P19.34-T2 AC-4). */
  rsvp: 'going' | 'cancelled' | null;
  /** The check-in (ADR-0293 §3): when, how, and the steward's name for a manual one; `null` while not checked in. */
  checkedInAt: string | null;
  checkInMethod: 'qr' | 'manual' | null;
  checkedInBy: string | null;
}

export interface RollCall {
  eventId: string;
  title: string;
  phase: EventPhase;
  ended: boolean;
  startsOn: string;
  people: RollCallRow[];
  counts: {
    audience: number; attended: number; noShow: number; unconfirmed: number; registered: number; notRegistered: number;
  };
  attendanceRate: number | null;
  /** `checkIn`: *Check-in manual* is open — the steward's grant, from when check-in opens (P19.34-T2 AC-4). */
  can: { confirm: boolean; checkIn: boolean };
}

export interface EventInvitee {
  membershipId: string;
  name: string;
  orgLevelCode: string;
  rung: string;
  /** Leads somebody now — the graph, never the rung (ADR-0087, F-45). *Chosen leaders* lists only these. */
  leads: boolean;
}

export interface FeedbackRow {
  membershipId: string;
  name: string;
  score: number;
  bucket: NpsBucket;
  why: string;
  improve: string;
  submittedAt: string;
  attendance: FeedbackAttendance;
  counted: boolean;
}

export interface FeedbackSummary {
  eventId: string;
  title: string;
  nps: number | null;
  counted: number;
  responses: number;
  awaitingConfirmation: number;
  promoters: number;
  passives: number;
  detractors: number;
  rows: FeedbackRow[];
  constants: NpsConstants;
}

/** The most rows one roll-call save takes: an office's whole audience, with room. */
export const ROLL_CALL_MAX_ENTRIES = 500;

/**
 * **The office's side of an event** (P18.2-T5 AC-7, AC-10; P18.2-T6 AC-5; OD-31, OD-151, D-rollcall, D-picker): the
 * roll call in the *View feedback* dialog (the KPM Owner prototype at `:1655`), the *Feedback Summary* below it
 * (the KPM Owner prototype at `:3751-3795`), and the audience picker's people.
 *
 * **Only the Owner and the Admins confirm, and nobody their own** (OD-31): an Admin confirms the Owner's attendance,
 * the Owner an Admin's. A confirmation is the one thing that makes `attended`; a claim never does. **Names are shown**
 * to the Owner and the Admins with each answer (OD-151); no leader reads either.
 */
@Injectable()
export class EventRollCallService {
  constructor(
    private readonly readings: EventReadings,
    private readonly rsvps: EventRsvpRepository,
    private readonly memberships: MembershipRepository,
    private readonly names: MemberNames,
    private readonly orgLevels: OrgLevelService,
    private readonly tenantDay: TenantDay,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** `GET /kpm/settings/events/invitees` — every active member, for *Chosen people* and *Chosen leaders*. */
  async invitees(ctx: RequestContext): Promise<{ people: EventInvitee[] }> {
    this.member(ctx);
    // A list of the office's people: never a test account (ADR-0267 §1; P19.25, ADR-0281 §1).
    const rows = await this.memberships.find(
      ctx, { status: 'active', ...NOT_A_TEST_ACCOUNT }, { projection: { orgLevelCode: 1, leaderId: 1 }, sort: { agentSeq: 1 } },
    );
    const ids = rows.map((row) => String(row._id));
    const leading = new Set(rows.map((row) => row.leaderId).filter((id): id is string => Boolean(id)));
    const [names, rungs] = await Promise.all([this.names.byMembershipId(ctx, ids), this.rungs(ctx)]);
    const people = rows.map((row): EventInvitee => ({
      membershipId: String(row._id),
      name: names.get(String(row._id)) ?? '',
      orgLevelCode: row.orgLevelCode,
      rung: rungs.get(row.orgLevelCode) ?? row.orgLevelCode,
      leads: leading.has(String(row._id)),
    }));
    return { people: people.sort((a, b) => a.name.localeCompare(b.name)) };
  }

  /** `GET /kpm/settings/events/:eventId/attendance` — the audience as at the start, and each member's standing. */
  async rollCall(ctx: RequestContext, eventId: string): Promise<RollCall> {
    const me = this.member(ctx);
    const reading = await this.readings.attendance(ctx, eventId);
    if (!reading) throw new NotFoundException('Event');
    const ids = [
      ...reading.rows.map((r) => r.membershipId),
      ...reading.rows.map((r) => r.confirmedByMembershipId).filter((id): id is string => Boolean(id)),
      ...reading.rows.map((r) => r.checkedInByMembershipId).filter((id): id is string => Boolean(id)),
    ];
    const [names, rungs] = await Promise.all([this.names.byMembershipId(ctx, ids), this.rungs(ctx)]);
    const people = reading.rows.map((row): RollCallRow => {
      const code = row.orgLevelCode;
      return {
        membershipId: row.membershipId,
        name: names.get(row.membershipId) ?? '',
        orgLevelCode: code,
        rung: rungs.get(code) ?? code,
        said: row.rsvp === 'going' ? 'rsvp' : row.claimed ? 'claimed' : null,
        attended: row.confirmed,
        status: row.status,
        self: row.membershipId === me,
        confirmedBy: row.confirmedByMembershipId ? names.get(row.confirmedByMembershipId) ?? '' : null,
        confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
        gaveFeedback: row.gaveFeedback,
        rsvp: row.rsvp,
        checkedInAt: row.checkedInAt ? row.checkedInAt.toISOString() : null,
        checkInMethod: row.checkInMethod,
        checkedInBy: row.checkInMethod === 'manual' && row.checkedInByMembershipId
          ? names.get(row.checkedInByMembershipId) ?? '' : null,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    return {
      eventId: reading.event.id,
      title: reading.event.title,
      phase: reading.event.phase,
      ended: reading.event.ended,
      startsOn: reading.event.startsOn,
      people,
      counts: {
        audience: reading.counts.audience,
        attended: reading.counts.attended,
        noShow: reading.counts.no_show,
        unconfirmed: reading.counts.unconfirmed,
        registered: reading.counts.registered,
        notRegistered: reading.counts.not_registered,
      },
      // The share as a reader is shown it, whole and rounded once from the counts (ADR-0174 §1, P18.9-T3 AC-2), never
      // `EVENT_ATTENDANCE_RATE`'s tenth for a screen to round again.
      attendanceRate: eventAttendanceRateShown(reading.rows.map((r) => r.status), reading.event.ended),
      can: {
        confirm: can(ctx, 'event_attendance:confirm') && reading.event.ended,
        checkIn: can(ctx, 'event_attendance:confirm') && checkInOpened(reading.event.startsAt, this.clock.now()),
      },
    };
  }

  /**
   * `PUT /kpm/settings/events/:eventId/attendance` — the confirmations: `true` attended, `false` marked absent,
   * `null` cleared back to unconfirmed. Only changed rows are written, each audited with before, after and the
   * confirmer. **The caller's own membership is refused whole** (`400 EVENT_ATTENDANCE_SELF`): nothing is written.
   */
  async saveRollCall(ctx: RequestContext, eventId: string, body: unknown): Promise<RollCall> {
    const me = this.member(ctx);
    const reading = await this.readings.attendance(ctx, eventId);
    if (!reading) throw new NotFoundException('Event');
    const entries = checkRollCall(body);
    if (me !== null && entries.some((entry) => entry.membershipId === me)) {
      throw new DomainException(
        ErrorCode.EVENT_ATTENDANCE_SELF,
        EVENTS_REFUSALS.EVENT_ATTENDANCE_SELF.ownAttendance,
        HttpStatus.BAD_REQUEST,
        { membershipId: me },
      );
    }
    if (!reading.event.ended) {
      throw new DomainException(
        ErrorCode.EVENT_NOT_ENDED, EVENTS_REFUSALS.EVENT_NOT_ENDED.attendanceAfterEnd, HttpStatus.CONFLICT,
      );
    }
    const byMember = new Map(reading.rows.map((row) => [row.membershipId, row]));
    // Somebody outside the audience as at the start is not on this roll call: the answer a stranger gets.
    if (entries.some((entry) => !byMember.has(entry.membershipId))) throw new NotFoundException('Membership');

    // The changed rows only, written in **one** unordered batch; each audited once written, even if another failed.
    const now = this.clock.now();
    const changes = entries.filter((entry) => byMember.get(entry.membershipId)!.confirmed !== entry.attended);
    if (changes.length > 0) {
      const result = await this.rsvps.setMany(ctx, reading.event.id, changes.map((entry) => ({
        membershipId: entry.membershipId,
        set: entry.attended === null
          ? { confirmedAttended: null, confirmedByMembershipId: null, confirmedAt: null }
          : { confirmedAttended: entry.attended, confirmedByMembershipId: me, confirmedAt: now },
      })));
      const audits = changes.flatMap((entry, i): AuditEntry[] => (result.failed.includes(i) ? [] : [{
        action: entry.attended === true ? 'event.attendance_confirmed'
          : entry.attended === false ? 'event.attendance_marked_absent' : 'event.attendance_cleared',
        targetCollection: 'eventRsvps',
        targetId: byMember.get(entry.membershipId)!.rowId ?? result.created[i] ?? null,
        targetMembershipId: entry.membershipId,
        before: { eventId: reading.event.id, attended: byMember.get(entry.membershipId)!.confirmed },
        after: { eventId: reading.event.id, attended: entry.attended, confirmedByMembershipId: me },
      }]));
      await this.audit.recordMany(ctx, audits);
      if (result.error) throw result.error;
    }
    return this.rollCall(ctx, eventId);
  }

  /**
   * `GET /kpm/settings/events/:eventId/feedback` — the *Feedback Summary* (the KPM Owner prototype at `:3751-3795`), with each
   * answer's author named (OD-151). **The office's administration's alone**: a member's own grant (`own`) reads their
   * own answer on `GET /events`, never this, and is refused `403`.
   */
  async feedbackSummary(ctx: RequestContext, eventId: string): Promise<FeedbackSummary> {
    this.member(ctx);
    const scope = scopeFor(ctx, 'event_feedback:read');
    if (scope !== 'own-kpm' && scope !== 'all') throw new PermissionDeniedException('event_feedback:read');
    const reading = await this.readings.feedbackSummary(ctx, eventId);
    if (!reading) throw new NotFoundException('Event');
    const names = await this.names.byMembershipId(ctx, reading.rows.map((r) => r.membershipId));
    const nameOf = (id: string) => names.get(id) ?? '';
    // By score, then by name (the contract): the order the Owner reads, whatever order the answers came in.
    const rows = [...reading.rows].sort((a, b) => b.score - a.score || nameOf(a.membershipId).localeCompare(nameOf(b.membershipId)));
    return {
      eventId: reading.event.id,
      title: reading.event.title,
      nps: reading.reading.nps,
      counted: reading.reading.n,
      responses: reading.responses,
      awaitingConfirmation: reading.awaitingConfirmation,
      promoters: reading.reading.promoters,
      passives: reading.reading.passives,
      detractors: reading.reading.detractors,
      rows: rows.map((row): FeedbackRow => ({
        membershipId: row.membershipId,
        name: nameOf(row.membershipId),
        score: row.score,
        bucket: row.bucket,
        why: row.why,
        improve: row.improve,
        submittedAt: row.submittedAt.toISOString(),
        attendance: row.attendance,
        counted: row.counted,
      })),
      constants: NPS_CONSTANTS,
    };
  }

  // -------------------------------------------------------------------- internals

  /**
   * The caller's membership — **`null` for the Super Admin inside the KPM** (ADR-0268 §1: the Owner in every KPM, with no
   * membership of their own, so there is no row of theirs to keep them from); anybody in no KPM `TENANT_NO_MEMBERSHIP`.
   */
  private member(ctx: RequestContext): string | null {
    if (!ctx.kpmId) throw new NoMembershipException();
    if (ctx.isSuperAdminInKpm) return null;
    if (!ctx.membershipId) throw new NoMembershipException();
    return ctx.membershipId;
  }

  /** The company ladder's labels, by rung code; an office whose row names no company labels nothing. */
  private async rungs(ctx: RequestContext): Promise<Map<string, string>> {
    const { companyId } = await this.tenantDay.office(ctx);
    if (!companyId) return new Map();
    return new Map((await this.orgLevels.list(ctx, companyId)).map((level) => [level.code, level.label]));
  }
}

/** The roll-call body: `{ entries: [{ membershipId, attended: true | false | null }] }`, 1 to 500, no repeats. */
export function checkRollCall(body: unknown): { membershipId: string; attended: boolean | null }[] {
  const SAY = EVENTS_REFUSALS.VALIDATION_FAILED;
  const FIELD = VALIDATION_REFUSALS.VALIDATION_FAILED;
  const violations: FieldSentence[] = [];
  const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!isObject(body)) refuseWith([FIELD.notAnObject]);
  for (const key of Object.keys(body)) if (key !== 'entries') violations.push(FIELD.unknownField({ key }));
  const raw = body.entries;
  if (!Array.isArray(raw)) {
    violations.push(SAY.entriesNotList);
    refuseWith(violations);
  }
  if (raw.length < 1 || raw.length > ROLL_CALL_MAX_ENTRIES) {
    violations.push(SAY.entriesCount({ max: ROLL_CALL_MAX_ENTRIES }));
  }
  const seen = new Set<string>();
  const entries: { membershipId: string; attended: boolean | null }[] = [];
  raw.forEach((item, i) => {
    if (!isObject(item)) {
      violations.push(SAY.entryNotObject({ i }));
      return;
    }
    for (const key of Object.keys(item)) {
      if (key !== 'membershipId' && key !== 'attended') violations.push(SAY.entryUnknownField({ i, key }));
    }
    const { membershipId, attended } = item;
    if (typeof membershipId !== 'string' || membershipId.trim() === '') {
      violations.push(FIELD.required({ field: `entries[${i}].membershipId` }));
      return;
    }
    if (attended !== true && attended !== false && attended !== null) {
      violations.push(SAY.entryAttended({ i }));
      return;
    }
    if (seen.has(membershipId)) violations.push(SAY.entryTwice({ i, membershipId }));
    seen.add(membershipId);
    entries.push({ membershipId, attended });
  });
  if (violations.length > 0) refuseWith(violations);
  return entries;
}
