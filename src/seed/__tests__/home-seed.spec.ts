import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { HomeService, type HomeView } from '@/modules/home/home.service';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import { seedDemo } from '../demo';
import { HOME_TICKED_LEAD, HOME_TODAY_LEAD } from '../home-fixture';
import { MemberNames } from '@/modules/org/member-names.service';
import { MemberTour, MemberTourSchema } from '@/modules/home/member-tour.schema';
import { MemberTourRepository } from '@/modules/home/member-tour.repository';
import { TourService } from '@/modules/home/tour.service';
import { MembershipHistory, MembershipHistorySchema } from '@/modules/org/membership-history.schema';
import { MembershipHistoryRepository } from '@/modules/org/org.repositories';

const RUN_MS = 240_000;
const quiet = () => undefined;
const col = (name: string) => mongoose.connection.db!.collection(name);

async function as(email: string): Promise<RequestContext> {
  const kpm = await col('kpms').findOne({ code: '0417' });
  const account = await col('users').findOne({ email });
  const member = (await col('memberships').findOne({ kpmId: String(kpm!._id), userId: String(account!._id), status: 'active' }))!;
  const direct = await col('memberships').countDocuments({ leaderId: String(member._id), status: 'active' });
  return new RequestContext(String(member.userId), 'none', {
    membershipId: String(member._id), kpmId: member.kpmId, orgLevelCode: member.orgLevelCode,
    hierarchyRole: member.role, status: 'active', isKpmOwner: false, isKpmAdmin: false, directCount: direct,
  } as never);
}

/**
 * **P19.8-T2 AC-11 — Home's demo, seeded** (`home-fixture.ts`): a run at 10:00 on Saturday 7 November 2026 in Jakarta,
 * read back through `HomeService` itself — the AB's lead due today and an entry of his ahead, with an end time; his team
 * report with orange counts and grey ✕ rows, and, the day after the run, a day reported yesterday only; the AAB who leads
 * nobody at zero; an Agent with no leader block.
 */
describe('P19.8-T2 AC-11 the Home seed — a run at 10:00 on Saturday 7 November 2026 in Jakarta', () => {
  const clock = new FixedClock(new Date('2026-11-07T03:00:00Z'));
  let wired: ReturnType<typeof configModule>;
  let home: HomeService;

  beforeAll(async () => {
    await startMongo();
    await clearCollections();
    await seedDemo({ clock, log: quiet });
    wired = configModule(clock.now());
    await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
    home = new HomeService(
      new TenantDay(wired.kpms as never, wired.clock),
      wired.unitDashboard,
      wired.coachingReadings,
      wired.activityReadings,
      wired.memberships,
      wired.leadReadings,
      wired.calendar,
      wired.subjectReads,
      { linksFor: async () => new Map() } as never,
      wired.clock,
      wired.users as never,
      wired.orgLevels,
      wired.newHires,
    );
  }, RUN_MS);
  afterAll(stopMongo);

  const read = async (email: string): Promise<HomeView> => home.read(await as(email));

  // *Rewritten 2026-11-10 (P19.11-T1 AC-1, AC-3):* today's alone, in the Calendar's shapes, a ticked task among them.
  it('P19.8-T2 AC-11 P19.11-T1 AC-1 AC-3 Agus: today’s alone — Ratna’s next action, Yusuf’s already ticked, then today’s first timed thing still to come', async () => {
    const agus = await as('agus@kpm0417.test');
    const view = await home.read(agus);
    expect(view.today).toBe('2026-11-07');
    expect(view.actions[0]).toMatchObject({
      kind: 'task', task: { source: 'lead', name: HOME_TODAY_LEAD.name, note: HOME_TODAY_LEAD.note, done: false },
    });
    expect(view.actions).toContainEqual({
      kind: 'task',
      task: expect.objectContaining({ source: 'lead', name: HOME_TICKED_LEAD.name, note: HOME_TICKED_LEAD.note, date: '2026-11-07', done: true }),
    });
    // The ticked one is listed and not counted.
    const calendar = await wired.calendar.today(agus);
    expect(view.schedule.tasks).toBe(calendar.taskItems.filter((t) => !t.done).length);
    // Nothing of another day: every row is today's, or a timed thing running into today.
    for (const action of view.actions) {
      if (action.kind === 'task') expect(action.task.date).toBe('2026-11-07');
      else {
        const item = action.kind === 'entry' ? action.entry : action.event;
        const [first, last] = [item.startsOn ?? item.date ?? '', item.endsOn ?? item.date ?? ''];
        expect([first <= '2026-11-07', last >= '2026-11-07']).toEqual([true, true]);
      }
    }
    // Two tasks, then the first of today's timed things still to come — a joined event (`events-fixture.ts`) or an entry.
    expect(view.actions.map((a) => a.kind)).toEqual(['task', 'task', expect.stringMatching(/^(entry|event)$/)]);
    expect(view.actions[2]).toEqual(calendar.upcoming[0]);
    // His 1:1 with Indah today is on Calendar's today, and its entry opens the Calendar's detail.
    const oneToOne = calendar.upcoming.find((u) => u.kind === 'entry');
    expect(oneToOne).toBeDefined();
    const entry = await wired.calendar.readOne(agus, oneToOne!.kind === 'entry' ? oneToOne!.entry.entryId : '');
    expect(entry.readerIs).toBe('organiser');
    expect(entry.end).toEqual(expect.stringMatching(/^\d\d:\d\d$/));
    expect(view.leads).toBeGreaterThan(0);
  });

  it('P19.11-T1 AC-1 this week’s Calendar holds Yusuf’s ticked task on its day, done, beside the open ones', async () => {
    const agus = await as('agus@kpm0417.test');
    const week = await wired.calendar.read(agus, { view: 'week' });
    const tasks = week.tasks.filter((t): t is Extract<typeof t, { taskId: string }> => 'taskId' in t);
    expect(tasks).toContainEqual(expect.objectContaining({ name: HOME_TICKED_LEAD.name, date: '2026-11-07', done: true }));
    expect(tasks.some((t) => !t.done)).toBe(true);
  });

  it('P19.8-T2 AC-11 Agus’s team report: orange counts and grey ✕ rows on the run’s day, more than five people', async () => {
    const team = (await read('agus@kpm0417.test')).leader!.team;
    expect(team.length).toBeGreaterThan(5);
    const named = (name: string) => team.find((p) => p.name === name)!;
    // Budi last logged nine days ago: a ✕ both days. Dewi saved a day of zeroes yesterday (✕), and today the Owner
    // checked her in to the Kickoff by hand, which counted one activity *dari Calendar* (check-in-fixture.ts; ADR-0293
    // §6). *Amended 2026-11-30*: Dewi read ✕ both days before the check-in fixture.
    const budi = named('Budi Santoso');
    expect({ yesterday: (budi.yesterday ?? 0) > 0, today: (budi.today ?? 0) > 0 }).toEqual({ yesterday: false, today: false });
    const dewi = named('Dewi Lestari');
    expect({ yesterday: (dewi.yesterday ?? 0) > 0, today: dewi.today ?? 0 }).toEqual({ yesterday: false, today: 1 });
    expect(team.some((p) => (p.today ?? 0) > 0 && (p.yesterday ?? 0) > 0)).toBe(true);
  });

  it('P19.9-T1 AC-5 P19.9-T2 AC-2 Agus’s Leads is his own open list’s total, and his Group names AABs and Agents', async () => {
    const view = await read('agus@kpm0417.test');
    const own = await wired.leadRecords.list(await as('agus@kpm0417.test'), { scope: 'own', outcome: 'open' });
    expect(view.leads).toBeGreaterThan(0);
    expect(view.leads).toBe(own.total);
    // *Tim* holds his downline's leads, more of them than his own: the filter has something to show.
    const team = await wired.leadRecords.list(await as('agus@kpm0417.test'), { scope: 'team', outcome: 'open' });
    expect(team.total).toBeGreaterThan(own.total);
    expect(new Set(view.leader!.team.map((p) => p.rung.code))).toEqual(new Set(['AAB', 'AGENT']));
  });

  it('P19.8-T2 AC-11 the day after the run, somebody reported yesterday only', async () => {
    (wired.clock as FixedClock).set(new Date('2026-11-08T03:00:00Z'));
    try {
      const team = (await read('agus@kpm0417.test')).leader!.team;
      expect(team.some((p) => (p.yesterday ?? 0) > 0 && !((p.today ?? 0) > 0))).toBe(true);
    } finally {
      (wired.clock as FixedClock).set(clock.now());
    }
  });

  it('P19.8-T2 AC-11 Dewi, an AAB who leads nobody, gets the leader block at zero; Rina, an Agent, none', async () => {
    const dewi = await read('dewi@kpm0417.test');
    expect(dewi.leader).toEqual({
      activeAgent: { count: 0, of: 0, unit: { count: 0, of: 0 }, aab: { count: 0, of: 0 }, held: false },
      coached7d: { count: 0, of: 0, unit: { count: 0, of: 0 }, aab: { count: 0, of: 0 } },
      team: [],
      office: null,
    });
    expect(dewi.newHires).toBe(0);
    const rina = await read('rina@kpm0417.test');
    expect(rina.leader).toBeNull();
    expect(rina.newHires).toBe(0);
  });

  it('a second run writes nothing', async () => {
    const before = await col('leads').countDocuments({});
    await seedDemo({ clock, log: quiet });
    expect(await col('leads').countDocuments({})).toBe(before);
  }, RUN_MS);

  /*
   * P19.36-T3 AC-1 (`home-tour-fixture.ts`; ADR-0295): every Home variant has somebody behind it — Case 1 offered the tour
   * with five steps and the *90 hari* tile, Case 2 mid-tour on four with *Goal tahun ini*, a chart with a day of nothing,
   * and the AB's six tiles.
   */
  describe('P19.36-T3 AC-1 Home’s variants and the welcome tour, seeded', () => {
    const tiled = () => new HomeService(
      new TenantDay(wired.kpms as never, wired.clock), wired.unitDashboard, wired.coachingReadings, wired.activityReadings,
      wired.memberships, wired.leadReadings, wired.calendar, wired.subjectReads, { linksFor: async () => new Map() } as never,
      wired.clock, wired.users as never, wired.orgLevels, wired.newHires, wired.activationProgress, wired.summary,
    );
    const tour = () => new TourService(
      new MemberTourRepository(mongoose.model(MemberTour.name, MemberTourSchema) as never), wired.memberships,
      new MembershipHistoryRepository(mongoose.model(MembershipHistory.name, MembershipHistorySchema) as never),
      new MemberNames(wired.memberships, wired.users as never), new TenantDay(wired.kpms as never, wired.clock),
      wired.clock, wired.users as never, wired.activationProgress,
    );

    it('P19.36-T3 AC-1 Case 1 Hilmy, a new agent: offered the tour with five steps, and the 90 hari tile', async () => {
      const hilmy = await as('hilmy@kpm0417.test');
      expect(await tour().read(hilmy)).toMatchObject({
        state: 'offered', step: null, steps: ['goal', 'activity', 'leads', 'calendar', 'activation'],
      });
      expect((await tiled().read(hilmy)).agentTile).toMatchObject({ kind: 'activation', senior: false });
    });

    it('P19.36-T3 AC-1 Zahra, a new agent mid-tour: step 3 of 5, and 90 hari', async () => {
      const zahra = await as('zahra@kpm0417.test');
      expect(await tour().read(zahra)).toMatchObject({ state: 'running', step: 3, steps: ['goal', 'activity', 'leads', 'calendar', 'activation'] });
      expect((await tiled().read(zahra)).agentTile).toMatchObject({ kind: 'activation', senior: false });
    });

    it('P19.36-T3 AC-1 a senior agent reads Goal tahun ini (Arini joined the insurer 13 months back); Siti, her activation over, too; a new hire with an activation 90 hari', async () => {
      expect((await tiled().read(await as('arini@kpm0417.test'))).agentTile).toMatchObject({ kind: 'goal', senior: true });
      expect((await tiled().read(await as('siti@kpm0417.test'))).agentTile).toMatchObject({ kind: 'goal', senior: false });
      expect((await tiled().read(await as('dimas@kpm0417.test'))).agentTile).toMatchObject({ kind: 'activation', senior: false });
    });

    it('P19.36-T3 AC-1 Dimas’s chart has a day of nothing among logged days, and its average', async () => {
      const { activity } = await read('dimas@kpm0417.test');
      expect(activity.days.some((d) => d.count === 0)).toBe(true);
      expect(activity.days.some((d) => d.count > 0)).toBe(true);
      expect(activity.average).toBeGreaterThan(0);
    });

    it('P19.36-T3 AC-1 an existing agent and the AB are not offered the tour; the AB has no agent tile', async () => {
      expect((await tour().read(await as('rina@kpm0417.test'))).state).toBe('none');
      expect((await tour().read(await as('agus@kpm0417.test'))).state).toBe('none');
      expect((await read('agus@kpm0417.test')).agentTile).toBeNull();
    });
  });
});
