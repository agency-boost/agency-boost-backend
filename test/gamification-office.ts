import mongoose, { type Model, type Schema } from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext, type HierarchyRole } from '@/common/context/request-context';
import { ActivityLog, ActivityLogSchema } from '@/modules/activity/activity-log.schema';
import { ActivityLogRepository } from '@/modules/activity/activity-log.repository';
import { CoachingSession, CoachingSessionSchema } from '@/modules/coaching/coaching-session.schema';
import { CoachingSessionRepository } from '@/modules/coaching/coaching-session.repository';
import { EventCheckInHooks } from '@/modules/events/event-check-in.port';
import { EventRepository, EventRsvpRepository } from '@/modules/events/event.repository';
import { Event, EventSchema } from '@/modules/events/event.schema';
import { EventRsvp, EventRsvpSchema } from '@/modules/events/event-rsvp.schema';
import { GamificationService } from '@/modules/gamification/gamification.service';
import { LeaderboardResult, LeaderboardResultSchema } from '@/modules/gamification/leaderboard-result.schema';
import { LeaderboardService } from '@/modules/gamification/leaderboard.service';
import {
  PointAccount, PointAccountSchema, PointSettlement, PointSettlementSchema,
} from '@/modules/gamification/point-account.schema';
import { PointEntry, PointEntrySchema } from '@/modules/gamification/point-entry.schema';
import {
  LeaderboardResultRepository, PointAccountRepository, PointLedgerRepository, PointSettlementRepository,
} from '@/modules/gamification/point-ledger.repository';
import { PointsLedger } from '@/modules/gamification/points-ledger.service';
import { Lead, LeadSchema } from '@/modules/leads/lead.schema';
import { LeadRepository } from '@/modules/leads/lead.repository';
import { MemberNames } from '@/modules/org/member-names.service';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { Membership, MembershipSchema } from '@/modules/org/membership.schema';
import { DataUploadBatch, DataUploadBatchSchema } from '@/modules/production/data-upload-batch.schema';
import { DataUploadBatchRepository } from '@/modules/production/data-upload-batch.repository';
import { MonthlyAgentData, MonthlyAgentDataSchema } from '@/modules/production/monthly-agent-data.schema';
import { MonthlyAgentDataRepository } from '@/modules/production/monthly-agent-data.repository';
import { Kpm, KpmSchema } from '@/modules/tenants/kpm.schema';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { TrainingModule, TrainingModuleSchema } from '@/modules/training/training-module.schema';
import { TrainingModuleRepository } from '@/modules/training/training.repository';
import { TrainingProgress, TrainingProgressSchema } from '@/modules/training/training-progress.schema';
import { TrainingProgressRepository } from '@/modules/training/training-progress.repository';
import { User, UserSchema } from '@/modules/users/user.schema';

/**
 * **An office for gamification's specs** (P19.35; ADR-0294): the ledger and the reads built by hand over the real
 * repositories, and the rows each source is read from written straight into their collections — what the points are
 * derived from, never the ledger itself.
 *
 * *Now* is **Thursday 26 November 2026, 15.00 in Jakarta** (Case 6). KPM A — Asia/Jakarta:
 *
 * | Who | Rung | Under | Activity |
 * |---|---|---|---|
 * | Wilson | Owner, AB | — | logs today |
 * | Agus | AB | Wilson | 31 days in a row through today, 5 presentations a day, 2 closings uploaded — Gold (536) |
 * | Sari | AAB | Agus | logs today, a 1:1 held with Rina |
 * | Rina | Agent | Sari | 12 days through yesterday, not today — Case 6 |
 * | Budi | Agent | Sari | 21 days ending the day before yesterday — Case 7 |
 * | Tes | Agent, **test account** | Agus | 40 days through today |
 * | Staf | KPM admin, **staff** | — | 40 days through today |
 *
 * KPM B has one agent, Bea, with more points than anybody in A.
 */
export const KPM_A = '66f0000000000000000000a1';
export const KPM_B = '66f0000000000000000000b2';
export const NOW = new Date('2026-11-26T15:00:00+07:00');
export const TODAY = '2026-11-26';
const TIMEZONE = 'Asia/Jakarta';

export type GamWho = 'WILSON' | 'AGUS' | 'SARI' | 'RINA' | 'BUDI' | 'TES' | 'STAF' | 'BEA';

const oid = () => new mongoose.Types.ObjectId();
const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` `n` days before `day`. */
export function back(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);
}

function model<T>(name: string, schema: Schema): Model<T> {
  return (mongoose.models[name] ?? mongoose.model(name, schema)) as unknown as Model<T>;
}

export function gamificationModule(now: Date = NOW) {
  const clock = new FixedClock(now);
  const models = {
    kpms: model<Kpm>(Kpm.name, KpmSchema),
    users: model<User>(User.name, UserSchema),
    memberships: model<Membership>(Membership.name, MembershipSchema),
    logs: model<ActivityLog>(ActivityLog.name, ActivityLogSchema),
    leads: model<Lead>(Lead.name, LeadSchema),
    sessions: model<CoachingSession>(CoachingSession.name, CoachingSessionSchema),
    progress: model<TrainingProgress>(TrainingProgress.name, TrainingProgressSchema),
    modules: model<TrainingModule>(TrainingModule.name, TrainingModuleSchema),
    agentData: model<MonthlyAgentData>(MonthlyAgentData.name, MonthlyAgentDataSchema),
    batches: model<DataUploadBatch>(DataUploadBatch.name, DataUploadBatchSchema),
    events: model<Event>(Event.name, EventSchema),
    rsvps: model<EventRsvp>(EventRsvp.name, EventRsvpSchema),
    ledger: model<PointEntry>(PointEntry.name, PointEntrySchema),
    accounts: model<PointAccount>(PointAccount.name, PointAccountSchema),
    settlements: model<PointSettlement>(PointSettlement.name, PointSettlementSchema),
    results: model<LeaderboardResult>(LeaderboardResult.name, LeaderboardResultSchema),
  };
  const repo = {
    ledger: new PointLedgerRepository(models.ledger as never),
    accounts: new PointAccountRepository(models.accounts as never),
    settlements: new PointSettlementRepository(models.settlements as never),
    results: new LeaderboardResultRepository(models.results as never),
    logs: new ActivityLogRepository(models.logs as never),
    leads: new LeadRepository(models.leads as never),
    sessions: new CoachingSessionRepository(models.sessions as never),
    progress: new TrainingProgressRepository(models.progress as never),
    modules: new TrainingModuleRepository(models.modules as never),
    agentData: new MonthlyAgentDataRepository(models.agentData as never),
    batches: new DataUploadBatchRepository(models.batches as never),
    events: new EventRepository(models.events as never),
    rsvps: new EventRsvpRepository(models.rsvps as never),
    memberships: new MembershipRepository(models.memberships as never),
  };
  const tenantDay = new TenantDay(models.kpms as never, clock);
  const hooks = new EventCheckInHooks();
  const ledger = new PointsLedger(
    repo.ledger, repo.accounts, repo.settlements, repo.logs, repo.leads, repo.sessions, repo.progress, repo.agentData,
    repo.batches, repo.memberships, repo.events, repo.rsvps, hooks, tenantDay, clock,
  );
  ledger.onModuleInit();
  const names = new MemberNames(repo.memberships, models.users as never);
  const service = new GamificationService(
    ledger, repo.ledger, repo.accounts, repo.logs, repo.memberships, names, repo.leads, repo.events, repo.modules,
    repo.sessions, models.kpms as never, tenantDay, clock,
  );
  const leaderboard = new LeaderboardService(
    ledger, repo.ledger, repo.results, repo.settlements, repo.memberships, service, models.kpms as never, tenantDay, clock,
  );
  return { clock, models, repo, hooks, ledger, service, leaderboard };
}

export type GamificationWired = ReturnType<typeof gamificationModule>;

interface Person { id: string; userId: string; kpmId: string; role: HierarchyRole; rung: string; owner?: boolean; admin?: boolean; staff?: boolean }

export interface GamificationOffice {
  people: Record<GamWho, Person>;
  as: (who: GamWho) => RequestContext;
  /** `n` days of activity ending `end` for `who`, `presentations` *Melakukan presentasi penjualan* a day. */
  logDays: (who: GamWho, end: string, n: number, presentations?: number) => Promise<void>;
  leadIds: string[];
}

export async function buildGamificationOffice(w: GamificationWired): Promise<GamificationOffice> {
  const { models } = w;
  await models.kpms.collection.insertMany([
    { _id: new mongoose.Types.ObjectId(KPM_A), code: '0417', name: 'KPM A', timezone: TIMEZONE, status: 'active', deletedAt: null, owners: [] },
    { _id: new mongoose.Types.ObjectId(KPM_B), code: '0555', name: 'KPM B', timezone: TIMEZONE, status: 'active', deletedAt: null },
  ] as never);
  const people = {} as Record<GamWho, Person>;
  const place = async (
    who: GamWho, name: string, kpmId: string, role: HierarchyRole, rung: string, leader: GamWho | null,
    extra: Partial<Person> & { testAccount?: boolean; joinDate?: string; registeredBy?: GamWho } = {},
  ) => {
    const userId = oid();
    await models.users.collection.insertOne({ _id: userId, fullName: name, email: `${who.toLowerCase()}@kpm.test`, deletedAt: null } as never);
    const id = oid();
    const up = leader ? people[leader] : null;
    const ancestors = up ? [...((await models.memberships.collection.findOne({ _id: new mongoose.Types.ObjectId(up.id) }))?.ancestorIds as string[] ?? []), up.id] : [];
    await models.memberships.collection.insertOne({
      _id: id, kpmId, userId: String(userId), role, orgLevelCode: rung, status: 'active', leaderId: up?.id ?? null,
      ancestorIds: ancestors, testAccount: extra.testAccount ?? false, staff: extra.staff ?? false,
      adminAccess: { isKpmAdmin: extra.admin ?? false }, joinedAs: extra.joinDate ? 'new_hire' : 'existing_agent',
      joinDate: extra.joinDate ?? '2025-01-01', registeredByMembershipId: extra.registeredBy ? people[extra.registeredBy].id : null,
      agentSeq: Object.keys(people).length + 1, agentCode: `AC${who}`, leaderCode: `LC${who}`, deletedAt: null,
    } as never);
    people[who] = { id: String(id), userId: String(userId), kpmId, role, rung, owner: extra.owner, admin: extra.admin, staff: extra.staff };
  };
  await place('WILSON', 'Wilson Tanoto', KPM_A, 'ab', 'AB', null, { owner: true });
  await place('AGUS', 'Agus Prasetyo', KPM_A, 'ab', 'AB', 'WILSON');
  await place('SARI', 'Sari Puspita', KPM_A, 'aab', 'AAB', 'AGUS');
  await place('RINA', 'Rina Wijaya', KPM_A, 'agent', 'AGENT', 'SARI', { joinDate: '2026-11-10', registeredBy: 'SARI' });
  await place('BUDI', 'Budi Santoso', KPM_A, 'agent', 'AGENT', 'SARI');
  await place('TES', 'Tes Impor 3', KPM_A, 'agent', 'AGENT', 'AGUS', { testAccount: true });
  await place('STAF', 'Staf Kantor', KPM_A, 'agent', 'AGENT', null, { staff: true, admin: true });
  await place('BEA', 'Bea Lestari', KPM_B, 'agent', 'AGENT', null);

  await models.kpms.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(KPM_A) } as never,
    { $set: { owners: [{ userId: people.WILSON.userId, since: new Date('2025-01-01') }] } } as never,
  );

  const as = (who: GamWho) => {
    const p = people[who];
    return new RequestContext(p.userId, 'none', {
      membershipId: p.id, kpmId: p.kpmId, orgLevelCode: p.rung, hierarchyRole: p.role, status: 'active',
      isKpmOwner: Boolean(p.owner), isKpmAdmin: Boolean(p.admin), directCount: 0, isStaff: Boolean(p.staff),
    } as never);
  };

  const logDays = async (who: GamWho, end: string, n: number, presentations = 0) => {
    const p = people[who];
    const rows = Array.from({ length: n }, (_, i) => {
      const localDate = back(end, i);
      return {
        kpmId: p.kpmId, membershipId: p.id, localDate, totalCount: 1 + presentations,
        entries: [
          { activityTypeId: 't1', activityTypeCode: 'LEADS_CONTACTED', count: 1 },
          { activityTypeId: 't2', activityTypeCode: 'SELL_PRESENTATION', count: presentations },
          { activityTypeId: 't3', activityTypeCode: 'SELL_SUBMISSION', count: 0 },
        ],
        source: 'self', enteredByMembershipId: p.id, version: 1, frozenAt: null, corrections: [], deletedAt: null,
      };
    });
    if (rows.length > 0) await models.logs.collection.insertMany(rows as never);
  };

  await logDays('WILSON', TODAY, 1);
  await logDays('AGUS', TODAY, 31, 5);
  await logDays('SARI', TODAY, 3, 1);
  await logDays('RINA', back(TODAY, 1), 12);
  await logDays('BUDI', back(TODAY, 2), 21);
  await logDays('TES', TODAY, 40, 9);
  await logDays('STAF', TODAY, 40, 9);
  await logDays('BEA', TODAY, 60, 9);

  // Two leads of Rina's made this week; one of Budi's made in March.
  const leadIds = [oid(), oid(), oid()];
  await models.leads.collection.insertMany([
    { _id: leadIds[0], kpmId: KPM_A, ownerMembershipId: people.RINA.id, type: 'sales', name: 'Ibu Sella', createdAt: new Date('2026-11-24T03:00:00Z'), deletedAt: null },
    { _id: leadIds[1], kpmId: KPM_A, ownerMembershipId: people.RINA.id, type: 'sales', name: 'Pak Haji Isam', createdAt: new Date('2026-11-25T03:00:00Z'), deletedAt: null },
    { _id: leadIds[2], kpmId: KPM_A, ownerMembershipId: people.BUDI.id, type: 'sales', name: 'Pak Joko', createdAt: new Date('2026-03-10T03:00:00Z'), deletedAt: null },
  ] as never);

  // Sari held a 1:1 with Rina on the 23rd (finalized); a draft with Budi earns nothing.
  await models.sessions.collection.insertMany([
    { kpmId: KPM_A, coachMembershipId: people.SARI.id, coacheeMembershipId: people.RINA.id, status: 'finalized', date: '2026-11-23', frozenAt: new Date('2026-11-23T09:00:00Z'), deletedAt: null },
    { kpmId: KPM_A, coachMembershipId: people.SARI.id, coacheeMembershipId: people.BUDI.id, status: 'draft', date: null, frozenAt: null, deletedAt: null },
  ] as never);

  // Rina finished a module on the 22nd.
  await models.modules.collection.insertOne({ kpmId: KPM_A, code: 'M01', skillCode: 'S01', title: 'Dasar Prospecting', deletedAt: null } as never);
  await models.progress.collection.insertOne({
    kpmId: KPM_A, membershipId: people.RINA.id, moduleCode: 'M01', status: 'done', completedAt: new Date('2026-11-22T03:00:00Z'), deletedAt: null,
  } as never);

  // The office's October file, committed on 5 November: Agus 2 policies. Budi reported 3 himself: no closing.
  const batchId = oid();
  await models.batches.collection.insertOne({
    _id: batchId, kpmId: KPM_A, month: '2026-10', status: 'committed', committedAt: new Date('2026-11-05T03:00:00Z'),
    startedAt: new Date('2026-11-05T02:55:00Z'), deletedAt: null,
  } as never);
  await models.agentData.collection.insertMany([
    { kpmId: KPM_A, membershipId: people.AGUS.id, agentCode: 'A1', month: '2026-10', values: { POLICY_COUNT: { value: 2, provenance: 'imported', sourceBatchId: String(batchId) } }, deletedAt: null },
    { kpmId: KPM_A, membershipId: people.BUDI.id, agentCode: 'B1', month: '2026-10', values: { POLICY_COUNT: { value: 3, provenance: 'self_reported', sourceBatchId: null } }, deletedAt: null },
  ] as never);

  // The Kickoff on the 20th: Rina checked in by QR; Budi said *Hadir* and never came.
  const eventId = oid();
  await models.events.collection.insertOne({
    _id: eventId, kpmId: KPM_A, code: 'KICKOFF', title: 'Kickoff 2026', startsAt: new Date('2026-11-20T02:00:00Z'), endsAt: new Date('2026-11-20T06:00:00Z'),
    status: 'active', deletedAt: null,
  } as never);
  await models.rsvps.collection.insertMany([
    { kpmId: KPM_A, eventId: String(eventId), membershipId: people.RINA.id, rsvpStatus: 'going', checkedInAt: new Date('2026-11-20T02:05:00Z'), checkInMethod: 'qr', deletedAt: null },
    { kpmId: KPM_A, eventId: String(eventId), membershipId: people.BUDI.id, rsvpStatus: 'going', checkedInAt: null, deletedAt: null },
  ] as never);

  return { people, as, logDays, leadIds: leadIds.map(String) };
}
