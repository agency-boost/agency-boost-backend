import { Inject, Injectable, Optional } from '@nestjs/common';
import type { FilterQuery } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { addDays, isFutureDay, isWithinCorrectionWindow, localDayOf, type LocalDate } from '@/common/time/local-day';
import { ACTIVITY_FROM_CALENDAR, type ActivityCreditSource } from '@/domain/constants';
import { ActivationEvents, signalActivation } from '@/modules/activation/activation-events.port';
import { PointsEvents, signalPoints } from '@/modules/gamification/points-events.port';
import { AuditService } from '@/modules/audit/audit.service';
import { CalendarEventRepository } from '@/modules/calendar/calendar-event.repository';
import type { CalendarEventDocument } from '@/modules/calendar/calendar-event.schema';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { ActivityCreditRepository } from './activity-credit.repository';
import { ActivityLogRepository } from './activity-log.repository';
import type { ActivityLogDocument } from './activity-log.schema';
import { ActivityService, type LogVocabulary } from './activity.service';

/** What one credit added: the row and its label, as the person's Log Activity names it. */
export interface CreditedActivity {
  code: string;
  label: string;
  localDate: LocalDate;
}

/** A credit to write: whose, which day, from what, and which row. */
interface CreditInput {
  membershipId: string;
  /** The person's rung, when the caller has it; read from their membership otherwise. */
  orgLevelCode?: string;
  localDate: LocalDate;
  source: ActivityCreditSource;
  sourceId: string;
  /** The rows to try, in order: the first the person's Log Activity draws is the one counted. */
  codes: readonly string[];
}

/**
 * **Activity counted from Calendar** (P19.34-T3; ADR-0293 §6; R11; UI-235): what happened in Calendar adds one to the
 * person's Log Activity, once, marked *· dari Calendar*, and the count stays theirs to change with − and +.
 *
 * | Item | When | Who | Row (`ACTIVITY_FROM_CALENDAR`) |
 * |---|---|---|---|
 * | An office event | **at the check-in** (Case 8: *"Checked in, +1 Activity"*) — RSVP never counts (R9) | the member checked in | `EVENT_CODE` |
 * | A *1:1 coaching* entry | after its end | its organiser — the leader — and each attendee who answered *Hadir* | `COACH_CODE` / `COACHED_CODE` |
 * | A *Pertemuan nasabah* entry | after its end | its organiser and each attendee who answered *Hadir* | `CLIENT_CODE` |
 *
 * - **Once per item and person** (`activityCredits`, unique): a second check-in, a second read, a count the member
 *   lowered with − — none of them adds it again.
 * - **The API runs no job** (ADR-0281): an entry that has ended is counted when its person next opens Home or Log
 *   Activity (`settle`), on the day it took place. **Only inside the correction window** (ADR-0042): a frozen day is
 *   never written by the count, and a day not yet come never is.
 * - **Only a row the person's rung is shown**, as Log Activity draws it: a coaching row the rung lacks falls back to the
 *   other; otherwise nothing is counted, and nothing is recorded.
 * - The day's row is written as a save writes it — the whole vocabulary, zeros included, when the day has none — with a
 *   targeted `$inc` where it has one, so a member's own save is never overwritten by the count.
 */
@Injectable()
export class ActivityCredits {
  constructor(
    private readonly credits: ActivityCreditRepository,
    private readonly logs: ActivityLogRepository,
    private readonly activity: ActivityService,
    private readonly entries: CalendarEventRepository,
    private readonly memberships: MembershipRepository,
    private readonly tenantDay: TenantDay,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    @Optional() @Inject(ActivationEvents) private readonly activation: ActivationEvents | null = null,
    // P19.35 (ADR-0294 §3): the day the credit landed on earns its points (+1 the day, +3 a client meeting).
    @Optional() @Inject(PointsEvents) private readonly points: PointsEvents | null = null,
  ) {}

  /** **A check-in counted** (R9, R11): `DEV_TRAINING_ATTEND` on the event's office day. */
  creditCheckIn(
    ctx: RequestContext, input: { membershipId: string; eventId: string; localDate: LocalDate },
  ): Promise<CreditedActivity | null> {
    return this.credit(ctx, {
      membershipId: input.membershipId,
      localDate: input.localDate,
      source: 'event_check_in',
      sourceId: input.eventId,
      codes: [ACTIVITY_FROM_CALENDAR.EVENT_CODE],
    });
  }

  /**
   * **The reader's ended entries, counted** — Home and Log Activity call it for the reader's own, before they read.
   * Every *1:1 coaching* and *Pertemuan nasabah* entry the reader organised or answered *Hadir* to, ended within the
   * last `SETTLE_LOOKBACK_DAYS` and not yet counted. A read-only support session writes nothing.
   */
  async settle(ctx: RequestContext): Promise<number> {
    const me = ctx.membershipId;
    if (!me || !ctx.kpmId || ctx.impersonationReadOnly) return 0;
    const office = await this.tenantDay.office(ctx);
    const now = this.clock.now();
    const since = this.clock.startOfLocalDay(office.timezone, addDays(office.today, -ACTIVITY_FROM_CALENDAR.SETTLE_LOOKBACK_DAYS));
    const ended = await this.entries.find(ctx, {
      type: { $in: [...ACTIVITY_FROM_CALENDAR.ENTRY_TYPES] },
      endsAt: { $gt: since, $lte: now },
      $or: [
        { organiserMembershipId: me },
        { attendees: { $elemMatch: { membershipId: me, answer: 'accepted' } } },
      ],
    } as FilterQuery<CalendarEventDocument>, { sort: { startsAt: 1 } });
    if (ended.length === 0) return 0;
    const done = new Set((await this.credits.find(ctx, {
      membershipId: me, source: 'calendar_entry', sourceId: { $in: ended.map((e) => String(e._id)) },
    })).map((row) => row.sourceId));
    let counted = 0;
    for (const entry of ended) {
      if (done.has(String(entry._id))) continue;
      const credited = await this.credit(ctx, {
        membershipId: me,
        orgLevelCode: ctx.membership?.orgLevelCode,
        localDate: localDayOf(entry.startsAt, office.timezone),
        source: 'calendar_entry',
        sourceId: String(entry._id),
        codes: codesFor(entry, me),
      });
      if (credited) counted += 1;
    }
    return counted;
  }

  /** One credit, once: the receipt first — its unique index is the idempotency — then the day's row. */
  private async credit(ctx: RequestContext, input: CreditInput): Promise<CreditedActivity | null> {
    if (ctx.impersonationReadOnly) return null;
    const office = await this.tenantDay.office(ctx);
    if (isFutureDay(input.localDate, office.today)) return null;
    if (!isWithinCorrectionWindow(input.localDate, office.today, office.settings.activityBackdateGraceDays)) return null;
    const rung = input.orgLevelCode ?? (await this.memberships.findById(ctx, input.membershipId))?.orgLevelCode;
    if (!rung) return null;
    const vocabulary = await this.activity.vocabularyOf(ctx, rung);
    const row = input.codes.map((code) => vocabulary.applicable.find((t) => t.code === code)).find(Boolean);
    if (!row) return null;

    try {
      await this.credits.create(ctx, {
        membershipId: input.membershipId,
        source: input.source,
        sourceId: input.sourceId,
        localDate: input.localDate,
        activityTypeCode: row.code,
        baseline: false,
        creditedAt: this.clock.now(),
      });
    } catch (err) {
      if ((err as { code?: number } | null)?.code === 11000) return null;
      throw err;
    }
    const log = await this.addOne(ctx, input.membershipId, input.localDate, row, vocabulary);
    await this.audit.record(ctx, {
      action: 'activity_log.counted_from_calendar',
      targetCollection: 'activityLogs',
      targetId: log ? String(log._id) : null,
      targetMembershipId: input.membershipId,
      after: { localDate: input.localDate, activityTypeCode: row.code, source: input.source, sourceId: input.sourceId },
    });
    await signalActivation(this.activation, ctx, input.membershipId, 'feature:activity');
    await signalPoints(this.points, ctx, {
      membershipIds: [input.membershipId], sources: ['activity_day', 'sales_meeting'], from: input.localDate, to: input.localDate,
    });
    return { code: row.code, label: row.label, localDate: input.localDate };
  }

  /** One more on `row` of the day: a targeted `$inc`, a `$push` for a row the day lacks, or the day made. */
  private async addOne(
    ctx: RequestContext, membershipId: string, localDate: LocalDate,
    row: LogVocabulary['applicable'][number], vocabulary: LogVocabulary,
  ): Promise<ActivityLogDocument | null> {
    // A steward's *Check-in manual* makes the day for the member: the steward's act, so never the member's *Pakai*
    // (UI-301). A Super Admin inside the KPM holds no membership, and is named by their account.
    const own = ctx.membershipId === membershipId;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const existing = await this.logs.findOne(ctx, { membershipId, localDate });
      if (existing) {
        if (existing.entries.some((e) => e.activityTypeCode === row.code)) {
          await this.logs.updateMany(
            ctx, { _id: existing._id, 'entries.activityTypeCode': row.code } as FilterQuery<ActivityLogDocument>,
            { $inc: { 'entries.$.count': 1, totalCount: 1, version: 1 } },
          );
        } else {
          await this.logs.updateById(ctx, String(existing._id), {
            $push: { entries: { activityTypeId: row.id, activityTypeCode: row.code, count: 1 } },
            $inc: { totalCount: 1, version: 1 },
          });
        }
        return existing;
      }
      try {
        return await this.logs.create(ctx, {
          membershipId,
          localDate,
          entries: vocabulary.applicable.map((t) => ({ activityTypeId: t.id, activityTypeCode: t.code, count: t.code === row.code ? 1 : 0 })),
          totalCount: 1,
          source: own ? 'self' : 'proxy',
          enteredByMembershipId: own ? membershipId : ctx.membershipId ?? ctx.userId,
          version: 1,
          frozenAt: null,
          corrections: [],
          createdBy: ctx.userId,
        } as never);
      } catch (err) {
        // The member's own save made the day in between: add to it instead.
        if ((err as { code?: number } | null)?.code !== 11000) throw err;
      }
    }
    return null;
  }
}

/**
 * **Which row an entry counts as, for one person** (R11): a *Pertemuan nasabah* is a sales presentation for everybody
 * on it; a *1:1 coaching* is team development for the leader who held it — its organiser — and coaching received for
 * the member coached, each falling back to the other where the rung lacks it.
 */
export function codesFor(entry: Pick<CalendarEventDocument, 'type' | 'organiserMembershipId'>, membershipId: string): string[] {
  if (entry.type === 'client') return [ACTIVITY_FROM_CALENDAR.CLIENT_CODE];
  if (entry.type !== 'coaching') return [];
  return entry.organiserMembershipId === membershipId
    ? [ACTIVITY_FROM_CALENDAR.COACH_CODE, ACTIVITY_FROM_CALENDAR.COACHED_CODE]
    : [ACTIVITY_FROM_CALENDAR.COACHED_CODE, ACTIVITY_FROM_CALENDAR.COACH_CODE];
}
