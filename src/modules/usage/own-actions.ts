import { Injectable } from '@nestjs/common';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import type { LocalDate } from '@/common/time/local-day';
import { ActivityLogRepository } from '@/modules/activity/activity-log.repository';
import { CalendarEventRepository } from '@/modules/calendar/calendar-event.repository';
import { CampaignChaseRepository } from '@/modules/campaigns/campaign-chase.repository';
import { CoachingSessionRepository } from '@/modules/coaching/coaching-session.repository';
import { EventRsvpRepository } from '@/modules/events/event.repository';
import { FnaRepository } from '@/modules/fna/fna.repository';
import { GoalRepository } from '@/modules/goals/goal.repository';
import { LeadRepository } from '@/modules/leads/lead.repository';
import { ProposalRepository } from '@/modules/proposals/proposal.repository';
import { TrainingProgressRepository } from '@/modules/training/training-progress.repository';

/** The one method every source is read through: the tenant-scoped aggregate. */
interface Source {
  aggregate(ctx: RequestContext, pipeline: Record<string, unknown>[]): Promise<Record<string, unknown>[]>;
}

/** Each act's person and instant, taken from a list on the row: `[{ by, at }]`. */
const actsIn = (list: string, by: string) => ({
  $map: { input: { $ifNull: [`$${list}`, []] }, as: 'a', in: { by: `$$a.${by}`, at: '$$a.at' } },
});

/**
 * **What a person did in AgencyBoost themselves** (the owner's rule R1, 2026-12-17; UI-301) — the facts behind *Pakai*
 * and *terakhir pakai*. A day counts when the person did at least one of:
 *
 * | Action | Read from |
 * |---|---|
 * | saved an activity day, their own or somebody's for them | `activityLogs.enteredByMembershipId`, on the day logged |
 * | added or changed a lead | `leads`: who created, changed, moved, noted, committed or finished its next step |
 * | set or changed their own goal | `goals`, saved by the person it belongs to |
 * | finished a training module | `trainingProgress.completedAt` |
 * | checked in at an event by QR | `eventRsvps.checkedInAt`; one a steward ticked by hand is the steward's act |
 * | joined a campaign | `campaignChases.chasedAt` |
 * | made a Proposal PDF, finished a Financial Needs Analysis | `proposals.firstDoneAt`, `doneAt`; `fnaAnalyses.savedAt` |
 * | added a Calendar item | `calendarEvents.createdAt`, by its organiser |
 * | held or received a 1-on-1 | `coachingSessions.date`, finalized at least once |
 *
 * **Never counted**: signing in, and anything another person did for them — a leader's goal, log or lead edit counts
 * for the leader. A deleted row is not read, as everywhere.
 *
 * One aggregate per source whatever the number of people, within the office (the repositories add `kpmId`). Only the
 * latest change of a lead or a goal outside its own history is stored, so a read as of a past day can miss a plain
 * edit that a later one replaced; today's reading cannot.
 */
@Injectable()
export class OwnActions {
  constructor(
    private readonly logs: ActivityLogRepository,
    private readonly leads: LeadRepository,
    private readonly goals: GoalRepository,
    private readonly training: TrainingProgressRepository,
    private readonly rsvps: EventRsvpRepository,
    private readonly chases: CampaignChaseRepository,
    private readonly proposals: ProposalRepository,
    private readonly fna: FnaRepository,
    private readonly calendar: CalendarEventRepository,
    private readonly sessions: CoachingSessionRepository,
    private readonly clock: Clock,
  ) {}

  /**
   * Each person's latest office day with an action of their own, up to `to`; nobody without one is in the map.
   * `timezone` is the office's, which every caller has read with its today. `entered`: the log's part, for a caller whose
   * own read of the activity days holds it already, so the days are read once.
   */
  async latestOn(
    ctx: RequestContext, membershipIds: readonly string[], { to, timezone }: { to: LocalDate; timezone: string },
    entered?: Promise<Map<string, LocalDate>>,
  ): Promise<Map<string, LocalDate>> {
    const ids = [...new Set(membershipIds)];
    if (ids.length === 0) return new Map();
    const among = { $in: ids };
    const before = { $lt: this.clock.endOfLocalDay(timezone, to) };
    const upTo = { $lte: to };

    const latest = (source: Source, match: Record<string, unknown>, acts: unknown, at: Record<string, unknown>, own?: string) =>
      source.aggregate(ctx, [
        { $match: match },
        { $project: { acts, ...(own ? { owner: `$${own}` } : {}) } },
        { $unwind: '$acts' },
        { $match: { 'acts.by': among, 'acts.at': at, ...(own ? { $expr: { $eq: ['$acts.by', '$owner'] } } : {}) } },
        { $group: { _id: '$acts.by', last: { $max: '$acts.at' } } },
      ]);
    const act = (by: string, at: string) => ({ by: `$${by}`, at: `$${at}` });

    const read = await Promise.all([
      entered?.then((days) => [...days].map(([_id, last]) => ({ _id, last }))) ?? this.logs.aggregate(ctx, [
        { $match: { enteredByMembershipId: among, localDate: upTo } },
        { $group: { _id: '$enteredByMembershipId', last: { $max: '$localDate' } } },
      ]),
      // Every lead of the office: a leader's change to a downline's lead is the leader's act.
      latest(this.leads, {}, {
        $concatArrays: [
          [act('createdBy', 'createdAt'), act('updatedBy', 'updatedAt'), act('nextActionDone.byMembershipId', 'nextActionDone.at')],
          actsIn('transitions', 'byMembershipId'), actsIn('historyNotes', 'byMembershipId'), actsIn('commitments', 'byMembershipId'),
        ],
      }, before),
      latest(this.goals, { membershipId: among }, {
        $concatArrays: [
          [act('savedByMembershipId', 'savedAt'), act('updatedBy', 'updatedAt')], actsIn('revisions', 'byMembershipId'),
        ],
      }, before, 'membershipId'),
      latest(this.training, { membershipId: among, status: 'done' }, [act('membershipId', 'completedAt')], before),
      latest(this.rsvps, { membershipId: among, checkInMethod: 'qr' }, [act('membershipId', 'checkedInAt')], before),
      latest(this.chases, { membershipId: among }, [act('membershipId', 'chasedAt')], before),
      latest(this.proposals, { ownerMembershipId: among }, [act('ownerMembershipId', 'firstDoneAt'), act('ownerMembershipId', 'doneAt')], before),
      latest(this.fna, { ownerMembershipId: among }, [act('ownerMembershipId', 'savedAt')], before),
      latest(this.calendar, { organiserMembershipId: among }, [act('organiserMembershipId', 'createdAt')], before),
      latest(this.sessions, {
        $or: [{ coacheeMembershipId: among }, { coachMembershipId: among }], status: { $in: ['finalized', 'reopened'] },
      }, [act('coacheeMembershipId', 'date'), act('coachMembershipId', 'date')], upTo),
    ]);

    const out = new Map<string, LocalDate>();
    for (const row of read.flat()) {
      const id = String(row._id);
      const day = row.last instanceof Date ? this.clock.localDateFor(timezone, row.last) : row.last as LocalDate;
      const known = out.get(id);
      if (known === undefined || day > known) out.set(id, day);
    }
    return out;
  }
}
