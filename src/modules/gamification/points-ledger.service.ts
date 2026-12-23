import { Injectable, OnModuleInit } from '@nestjs/common';
import { isValidObjectId, type FilterQuery } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { addDays, localDayOf, type LocalDate } from '@/common/time/local-day';
import { CLOSING_COLUMN, LEADERBOARD, POINT_SOURCES, POINTS_LEDGER, type PointSource } from '@/domain/constants';
import { ActivityLogRepository } from '@/modules/activity/activity-log.repository';
import type { ActivityLogDocument } from '@/modules/activity/activity-log.schema';
import { CoachingSessionRepository } from '@/modules/coaching/coaching-session.repository';
import type { CoachingSessionDocument } from '@/modules/coaching/coaching-session.schema';
import { checkInSourceKey, EventCheckInHooks } from '@/modules/events/event-check-in.port';
import { EventRepository, EventRsvpRepository } from '@/modules/events/event.repository';
import type { EventDocument } from '@/modules/events/event.schema';
import type { EventRsvpDocument } from '@/modules/events/event-rsvp.schema';
import { LeadRepository } from '@/modules/leads/lead.repository';
import type { LeadDocument } from '@/modules/leads/lead.schema';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { recruitsJoined } from '@/modules/org/recruits';
import { DataUploadBatchRepository } from '@/modules/production/data-upload-batch.repository';
import type { DataUploadBatchDocument } from '@/modules/production/data-upload-batch.schema';
import { MonthlyAgentDataRepository } from '@/modules/production/monthly-agent-data.repository';
import type { MonthlyAgentDataDocument } from '@/modules/production/monthly-agent-data.schema';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { TrainingProgressRepository } from '@/modules/training/training-progress.repository';
import type { TrainingProgressDocument } from '@/modules/training/training-progress.schema';
import type { PointEntryDocument } from './point-entry.schema';
import { PointAccountRepository, PointLedgerRepository, PointSettlementRepository } from './point-ledger.repository';
import {
  activityEntries, checkInEntries, closingEntries, coachingEntries, leadEntries, recruitEntries, reconcile,
  trainingEntries, type ClosingCell, type DerivedEntry, type LogRow,
} from './point-sources';
import { PointsEvents, type PointsChange } from './points-events.port';

/** What to settle: whose (every member when omitted), which sources, which office days. */
export interface SettleScope {
  membershipIds?: readonly string[];
  sources?: readonly PointSource[];
  from: LocalDate;
  to: LocalDate;
}

export interface SettleResult {
  inserted: number;
  voided: number;
  revived: number;
}

const MINUTE = 60_000;

/** `YYYY-MM` months from `from`'s to `to`'s, both included. */
function monthsBetween(from: LocalDate, to: LocalDate): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const end = to.slice(0, 7);
  for (;;) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    out.push(month);
    if (month >= end) return out;
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
}

/**
 * The earliest day a settle reaches: the year's first (R6), or the first of a month still *Sementara* — December's, in the
 * first days of January — so an activity logged late still counts in the ranking it can still change (UI-301).
 */
const openFrom = (today: LocalDate) => `${addDays(today, -LEADERBOARD.GRACE_DAYS - 1).slice(0, 7)}-01`;
const floorOf = (today: LocalDate) => [`${today.slice(0, 4)}-01-01`, openFrom(today)].sort()[0];

/** The month before `month`. */
function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * **The points ledger, kept in step with its sources** (P19.35-T1 AC-1; ADR-0294 §1–§3; R5).
 *
 * **One reconcile, three ways in** — the API runs no job (ADR-0281):
 *
 * 1. **A write signals it** (`PointsEvents.changed`; a check-in through `EventCheckInHooks.listen`): those members'
 *    sources are settled at once, so the leaderboard moves with the write and the check-in's toast can say *+5 poin*.
 * 2. **A read settles what a missed signal left**: the reader's own year (`settleMine`, at most every
 *    `SELF_SETTLE_MINUTES`), and the office's month before its leaderboard or *Bintang KPM* (`settleOffice`, at most
 *    every `OFFICE_SETTLE_MINUTES`).
 * 3. **The office's whole year, once, on its first read of the year** (`settleOffice`): the backfill — every source
 *    stored before the ledger existed earns its points for the year, and every 1 January starts from nothing.
 *
 * A settle derives the rows the sources call for (`point-sources.ts`), reads the rows written, and inserts the missing
 * (an upsert on the unique key), voids the withdrawn and revives the returned. Idempotent: run twice, it writes nothing
 * the second time.
 */
@Injectable()
export class PointsLedger extends PointsEvents implements OnModuleInit {
  constructor(
    private readonly ledger: PointLedgerRepository,
    private readonly accounts: PointAccountRepository,
    private readonly settlements: PointSettlementRepository,
    private readonly logs: ActivityLogRepository,
    private readonly leads: LeadRepository,
    private readonly sessions: CoachingSessionRepository,
    private readonly progress: TrainingProgressRepository,
    private readonly agentData: MonthlyAgentDataRepository,
    private readonly batches: DataUploadBatchRepository,
    private readonly memberships: MembershipRepository,
    private readonly events: EventRepository,
    private readonly rsvps: EventRsvpRepository,
    private readonly hooks: EventCheckInHooks,
    private readonly tenantDay: TenantDay,
    private readonly clock: Clock,
  ) {
    super();
  }

  /** A check-in's +5 and its day's +1, the moment it is written (ADR-0293 §5). */
  onModuleInit(): void {
    this.hooks.listen(async (ctx, record) => {
      await this.settle(ctx, {
        membershipIds: [record.membershipId],
        sources: ['event_check_in', 'activity_day'],
        from: record.localDate,
        to: record.localDate,
      });
    });
  }

  /** `PointsEvents`: the members' sources, over the days given or their year to today. */
  async changed(ctx: RequestContext, change: PointsChange): Promise<void> {
    if (!ctx.kpmId) return;
    const { today } = await this.tenantDay.for(ctx);
    const from = change.from && change.from >= floorOf(today) ? change.from : floorOf(today);
    const to = change.to && change.to <= today ? change.to : today;
    await this.settle(ctx, { membershipIds: change.membershipIds, sources: change.sources, from, to });
  }

  /**
   * **The reader's own year, from its sources** — before a read of their points — unless it was settled in the last
   * `SELF_SETTLE_MINUTES`. A read-only support session settles nothing; it reads what is written.
   */
  async settleMine(ctx: RequestContext): Promise<void> {
    const me = ctx.membershipId;
    if (!me || !ctx.kpmId || ctx.impersonationReadOnly) return;
    const now = this.clock.now();
    const { today } = await this.tenantDay.for(ctx);
    const year = Number(today.slice(0, 4));
    const account = await this.accounts.findOne(ctx, { membershipId: me, year });
    if (account?.settledAt && now.getTime() - account.settledAt.getTime() < POINTS_LEDGER.SELF_SETTLE_MINUTES * MINUTE) return;
    await this.settle(ctx, { membershipIds: [me], from: floorOf(today), to: today });
    await this.accounts.upsertOne(ctx, { membershipId: me, year }, { $set: { settledAt: now } });
  }

  /**
   * **The office, before a read of everybody's points**: its whole year once (the backfill, ADR-0294 §3), then its month
   * at most every `OFFICE_SETTLE_MINUTES`. A read-only support session settles nothing.
   */
  async settleOffice(ctx: RequestContext): Promise<void> {
    if (!ctx.kpmId || ctx.impersonationReadOnly) return;
    const now = this.clock.now();
    const { today } = await this.tenantDay.for(ctx);
    const year = Number(today.slice(0, 4));
    const row = await this.settlements.findOne(ctx, { year });
    if (!row?.backfilledAt) {
      await this.settle(ctx, { from: floorOf(today), to: today });
      await this.settlements.upsertOne(ctx, { year }, { $set: { backfilledAt: now, settledAt: now } });
      return;
    }
    if (row.settledAt && now.getTime() - row.settledAt.getTime() < POINTS_LEDGER.OFFICE_SETTLE_MINUTES * MINUTE) return;
    await this.settle(ctx, { from: openFrom(today), to: today });
    await this.settlements.upsertOne(ctx, { year }, { $set: { settledAt: now } });
  }

  /** **The reconcile** (ADR-0294 §2): the sources' rows against the ledger's, for the scope. */
  async settle(ctx: RequestContext, scope: SettleScope): Promise<SettleResult> {
    const result: SettleResult = { inserted: 0, voided: 0, revived: 0 };
    if (!ctx.kpmId || ctx.impersonationReadOnly) return result;
    const members = scope.membershipIds ? [...new Set(scope.membershipIds)].filter((id) => isValidObjectId(id)) : undefined;
    if (members && members.length === 0) return result;
    const sources = new Set<PointSource>(scope.sources ?? POINT_SOURCES);
    if (sources.has('sales_meeting')) sources.add('activity_day');
    if (sources.has('activity_day')) sources.add('sales_meeting');
    const timezone = await this.tenantDay.timezoneOf(ctx);
    const { from, to } = scope;
    if (from > to) return result;
    const closingMonths = sources.has('closing') ? [previousMonth(from.slice(0, 7)), ...monthsBetween(from, to)] : [];

    const desired = await this.derive(ctx, members, sources, from, to, timezone, closingMonths);
    const dated = [...sources].filter((s) => s !== 'closing');
    const existingFilter: FilterQuery<PointEntryDocument> = {
      ...(members ? { membershipId: { $in: members } } : {}),
      $or: [
        ...(dated.length > 0 ? [{ source: { $in: dated }, localDate: { $gte: from, $lte: to } }] : []),
        ...(closingMonths.length > 0 ? [{ source: 'closing', detail: { $in: closingMonths } }] : []),
      ],
    } as FilterQuery<PointEntryDocument>;
    const existing = (existingFilter.$or as unknown[]).length === 0
      ? []
      : await this.ledger.find(ctx, existingFilter, { projection: { membershipId: 1, sourceKey: 1, voidedAt: 1 } });
    const voidedAtOf = new Map(existing.map((row) => [String(row._id), row.voidedAt]));
    const plan = reconcile(desired, existing.map((row) => ({
      id: String(row._id), membershipId: row.membershipId, sourceKey: row.sourceKey, voided: row.voidedAt !== null,
    })));

    const now = this.clock.now();
    // Earned at the source's own time when it keeps one, never later than now: a *Final* compares this (its moment).
    result.inserted = await this.ledger.insertMissing(ctx, plan.insert.map(({ at, ...d }) => ({
      ...d, year: Number(d.localDate.slice(0, 4)), earnedAt: at && at < now ? at : now,
    })));
    if (plan.voidIds.length > 0) {
      result.voided = await this.ledger.updateMany(ctx, { _id: { $in: plan.voidIds }, voidedAt: null }, { $set: { voidedAt: now } });
    }
    // A revive keeps when it was voided (`lastVoidedAt`, `revivedAt`), so a *Final* written later still leaves the row
    // out if its moment fell in between. One update per void time (a revived row was voided: it has one), together.
    const byVoid = new Map<number, string[]>();
    for (const id of plan.reviveIds) {
      const at = voidedAtOf.get(id)!.getTime();
      const ids = byVoid.get(at);
      if (ids) ids.push(id); else byVoid.set(at, [id]);
    }
    const revived = await Promise.all([...byVoid].map(([at, ids]) => this.ledger.updateMany(
      ctx, { _id: { $in: ids } }, { $set: { voidedAt: null, lastVoidedAt: new Date(at), revivedAt: now } },
    )));
    result.revived = revived.reduce((sum, n) => sum + n, 0);
    return result;
  }

  // ------------------------------------------------------------------ the sources

  private async derive(
    ctx: RequestContext, members: readonly string[] | undefined, sources: ReadonlySet<PointSource>,
    from: LocalDate, to: LocalDate, timezone: string, closingMonths: readonly string[],
  ): Promise<DerivedEntry[]> {
    const start = this.clock.startOfLocalDay(timezone, from);
    const end = this.clock.endOfLocalDay(timezone, to);
    const mine = (field: string) => (members ? { [field]: { $in: members } } : {});
    const inWindow = (rows: DerivedEntry[]) => rows.filter((r) => r.localDate >= from && r.localDate <= to);
    const parts = await Promise.all([
      sources.has('activity_day') || sources.has('sales_meeting')
        ? this.logs.find(ctx, {
          ...mine('membershipId'), localDate: { $gte: from, $lte: to }, totalCount: { $gte: 1 },
        } as FilterQuery<ActivityLogDocument>, { projection: { membershipId: 1, localDate: 1, totalCount: 1, entries: 1, updatedAt: 1 } })
          .then((rows) => activityEntries(rows as unknown as LogRow[])
            .filter((r) => sources.has(r.source)))
        : [],
      sources.has('lead')
        ? this.leads.find(ctx, {
          ...mine('ownerMembershipId'), createdAt: { $gte: start, $lt: end },
        } as FilterQuery<LeadDocument>, { projection: { ownerMembershipId: 1, createdAt: 1 } })
          .then((rows) => inWindow(leadEntries(rows.map((r) => ({
            id: String(r._id), ownerMembershipId: r.ownerMembershipId, createdAt: (r as unknown as { createdAt: Date }).createdAt,
          })), timezone)))
        : [],
      sources.has('coaching')
        ? this.sessions.find(ctx, {
          frozenAt: { $ne: null }, date: { $gte: from, $lte: to },
          ...(members ? { $or: [{ coachMembershipId: { $in: members } }, { coacheeMembershipId: { $in: members } }] } : {}),
        } as FilterQuery<CoachingSessionDocument>, { projection: { coachMembershipId: 1, coacheeMembershipId: 1, date: 1, frozenAt: 1 } })
          .then((rows) => coachingEntries(rows.map((r) => ({
            id: String(r._id), coachMembershipId: r.coachMembershipId, coacheeMembershipId: r.coacheeMembershipId, date: r.date!,
            at: r.frozenAt,
          }))).filter((r) => !members || members.includes(r.membershipId)))
        : [],
      sources.has('event_check_in') ? this.checkInsOf(ctx, members, from, to, timezone).then(inWindow) : [],
      sources.has('training_module')
        ? this.progress.find(ctx, {
          ...mine('membershipId'), status: 'done', completedAt: { $gte: start, $lt: end },
        } as FilterQuery<TrainingProgressDocument>, { projection: { membershipId: 1, moduleCode: 1, completedAt: 1 } })
          .then((rows) => inWindow(trainingEntries(rows.map((r) => ({
            membershipId: r.membershipId, moduleCode: r.moduleCode, completedAt: r.completedAt!,
          })), timezone)))
        : [],
      sources.has('recruit')
        ? recruitsJoined(this.memberships, ctx, { from, to }, { byJoinDate: true, ...(members ? { creditedTo: members } : {}) }).then(recruitEntries)
        : [],
      sources.has('closing') ? this.closings(ctx, members, closingMonths, timezone) : [],
    ]);
    return parts.flat();
  }

  /**
   * **Check-ins, as `EventCheckInService.checkInsBetween` reads them** (ADR-0293 §5): the `eventRsvps` rows with
   * `checkedInAt`, each on its event's start day in the office's zone, keyed as the hook hands them over. Read here from
   * the repositories rather than through the service, which would close a cycle (the check-in's own Activity credit
   * signals points).
   */
  private async checkInsOf(
    ctx: RequestContext, members: readonly string[] | undefined, from: LocalDate, to: LocalDate, timezone: string,
  ): Promise<DerivedEntry[]> {
    const rows = await this.rsvps.find(ctx, {
      ...(members ? { membershipId: { $in: members } } : {}),
      checkedInAt: {
        $gte: this.clock.startOfLocalDay(timezone, addDays(from, -1)),
        $lt: this.clock.endOfLocalDay(timezone, addDays(to, 1)),
      },
    } as FilterQuery<EventRsvpDocument>, { projection: { eventId: 1, membershipId: 1, checkedInAt: 1 } });
    if (rows.length === 0) return [];
    const events = await this.events.find(
      ctx, { _id: { $in: [...new Set(rows.map((r) => r.eventId))].filter((id) => isValidObjectId(id)) } } as FilterQuery<EventDocument>,
      { projection: { startsAt: 1 } },
    );
    const startOf = new Map(events.map((e) => [String(e._id), e.startsAt]));
    return checkInEntries(rows.filter((r) => startOf.has(r.eventId)).map((r) => ({
      membershipId: r.membershipId, eventId: r.eventId,
      localDate: localDayOf(startOf.get(r.eventId)!, timezone), sourceKey: checkInSourceKey(r.eventId, r.membershipId),
      at: r.checkedInAt,
    })));
  }

  /**
   * **The office's production file, as closings** (R5): each member's month of the `closingMonths` whose `POLICY_COUNT`
   * the office uploaded — or corrected — dated by the upload that wrote it (its commit day in the office's zone), a
   * correction by its own day. A figure a member reported themselves is not the office's file and earns nothing.
   */
  private async closings(
    ctx: RequestContext, members: readonly string[] | undefined, months: readonly string[], timezone: string,
  ): Promise<DerivedEntry[]> {
    const path = `values.${CLOSING_COLUMN}`;
    const rows = await this.agentData.find(ctx, {
      ...(members ? { membershipId: { $in: members } } : {}),
      month: { $in: [...months] },
      [`${path}.value`]: { $gt: 0 },
      [`${path}.provenance`]: { $in: ['imported', 'corrected'] },
    } as FilterQuery<MonthlyAgentDataDocument>, { projection: { membershipId: 1, month: 1, [path]: 1, updatedAt: 1 } });
    if (rows.length === 0) return [];
    const batchIds = [...new Set(rows.map((r) => r.values?.[CLOSING_COLUMN]?.sourceBatchId).filter((id): id is string => Boolean(id)))];
    const batches = batchIds.length === 0 ? [] : await this.batches.find(
      ctx, { _id: { $in: batchIds.filter((id) => isValidObjectId(id)) } } as FilterQuery<DataUploadBatchDocument>,
      { projection: { committedAt: 1, startedAt: 1 } },
    );
    const committed = new Map(batches.map((b) => [String(b._id), b.committedAt ?? b.startedAt]));
    const today = localDayOf(this.clock.now(), timezone);
    const cells: ClosingCell[] = rows.map((row) => {
      const cell = row.values[CLOSING_COLUMN]!;
      const at = cell.provenance === 'corrected' && cell.correctedAt
        ? cell.correctedAt
        : (cell.sourceBatchId ? committed.get(cell.sourceBatchId) : null) ?? (row as unknown as { updatedAt?: Date }).updatedAt ?? null;
      return {
        membershipId: row.membershipId, month: row.month, policies: Number(cell.value ?? 0),
        namedOn: at ? localDayOf(at, timezone) : today, at,
      };
    });
    return closingEntries(cells);
  }
}
