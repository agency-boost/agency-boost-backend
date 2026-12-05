import mongoose from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { FixedClock } from '@/common/clock/clock.port';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule, provisionOffice } from '../../../test/config-module';
import { Goal } from '@/modules/goals/goal.schema';
import { SUMMARY } from '@/domain/constants';

/** 09:00 in Jakarta on 14 September — day 14 of a 30-day month, 17 days left today included. */
const NOW = new Date('2026-09-14T02:00:00Z');
const KPM = '66f0000000000000000000a1';
const OTHER_KPM = '66f0000000000000000000b1';
const COMPANY = '66f0000000000000000000c1';
const ME = '66f000000000000000000103';
const M = 1_000_000 * 100;

const agent = (over: Record<string, unknown> = {}) => new RequestContext('u-me', 'none', {
  membershipId: ME, kpmId: KPM, orgLevelCode: 'AGENT', hierarchyRole: 'agent',
  status: 'active', isKpmOwner: false, isKpmAdmin: false, directCount: 0, ...over,
} as never);
const owner = () => agent({ membershipId: 'mem-owner', isKpmOwner: true, orgLevelCode: null, hierarchyRole: null });

/** The Personal Summary (P10-T4): the goal against the office's production and the member's log. */
describe('the Personal Summary — goal versus actual, and the gap (P10-T4)', () => {
  let wired: ReturnType<typeof configModule>;

  beforeAll(async () => {
    await startMongo();
    wired = configModule(NOW);
  });
  afterAll(stopMongo);
  const at = (instant: string) => (wired.clock as FixedClock).set(new Date(instant));
  afterEach(() => at(NOW.toISOString()));

  beforeEach(async () => {
    await clearCollections();
    await mongoose.model(Goal.name).syncIndexes();
    // Every office has its record: the insight rules read its compliance window (P10-T7).
    await (wired.kpms as { create: (d: unknown) => Promise<unknown> }).create([
      { _id: KPM, companyId: COMPANY, code: '0417', branchName: 'A', timezone: 'Asia/Jakarta' },
      { _id: OTHER_KPM, companyId: COMPANY, code: '0555', branchName: 'B', timezone: 'Asia/Jakarta' },
    ]);
  });

  const plan = (over: Record<string, unknown> = {}) => ({
    period: '2026', mode: 'direct', annualApeTargetMinor: 500 * M, savingsTargetMinor: 50 * M, commissionRatePct: 10,
    monthsLeft: 4, apeAchievedMinor: 0, caseSizeMinor: 18 * M, leadsToApptPct: 30, closingRatePct: 30, ...over,
  });
  const cell = (value: number | null, provenance: string | null = 'imported') => ({ value, provenance, sourceBatchId: null });
  /**
   * One month's row, its figures by kode (P19.5-T2; ADR-0214 §9). **A year to date is the months held, summed** (§10):
   * where a fixture here had a file's YTD column say what came before, January now holds that balance, so the year — and
   * every target taken from it — is the figure it was.
   */
  const production = (
    month: string, values: Record<string, unknown>,
    { kpmId = KPM, membershipId = ME, ytdValues = {} as Record<string, unknown> } = {},
  ) =>
    mongoose.connection.db!.collection('monthlyAgentData').insertOne({
      kpmId, membershipId, month, agentCode: 'PRU-103', deletedAt: null, templateVersion: 1, values, ytdValues,
    } as never);
  const day = (localDate: string, counts: Record<string, number>, { kpmId = KPM, membershipId = ME } = {}) =>
    mongoose.connection.db!.collection('activityLogs').insertOne({
      kpmId, membershipId, localDate,
      entries: Object.entries(counts).map(([code, count]) => ({ activityTypeId: `t-${code}`, activityTypeCode: code, count })),
      totalCount: 0, source: 'self', version: 1, frozenAt: null, corrections: [], deletedAt: null,
    } as never);

  it('AC-5: measures nobody against a plan they never saved — no goal, no attainment, no pace', async () => {
    await production('2026-01', { APE: cell(200 * M) });

    const view = await wired.summary.read(agent());

    expect(view).toMatchObject({ year: '2026', month: '2026-09', today: '2026-09-14', goal: { set: false, savedAt: null }, pace: null });
    expect(view.monthly).toMatchObject({ targetMinor: null, attainmentPct: null, gapMinor: null });
    expect(view.yearly).toMatchObject({ targetMinor: null, attainmentPct: null, actualMinor: 200 * M });
  });

  it('AC-1, AC-3, AC-4: this month and this year against the plan, the gap, and the pace', async () => {
    await wired.goals.save(agent(), plan());
    await production('2026-01', { APE: cell(200 * M) });
    await production('2026-09', { APE: cell(30 * M) });
    await day('2026-09-02', { SELL_SUBMISSION: 1 });
    await day('2026-09-10', { SELL_SUBMISSION: 1, SELL_PRESENTATION: 4 });
    await day('2026-08-31', { SELL_SUBMISSION: 9 }); // last month, but inside the last 30 days: the pace's
    await day('2026-08-15', { SELL_SUBMISSION: 50 }); // the 31st day back: nobody's pace

    const view = await wired.summary.read(agent());

    // (500 − 200 through August) over the four months left including September.
    expect(view.monthly).toMatchObject({
      targetMinor: 75 * M, actualMinor: 30 * M, attainmentPct: 40, gapMinor: 45 * M, policiesNeeded: 3,
      targetMet: false, source: { provenance: 'imported', month: '2026-09' },
    });
    expect(view.yearly).toMatchObject({
      targetMinor: 500 * M, actualMinor: 230 * M, attainmentPct: 46, gapMinor: 270 * M, policiesNeeded: 15,
      source: { provenance: 'imported', month: '2026-09' },
    });
    // P13.1-T5 (ADR-0109): a closing target of ceil(75 / 18) = 5; 11 closings from 16 August to today;
    // three weeks left today included; Rp 45 M short is ceil(45 / 18) = 3 policies, one a week.
    expect(view.pace).toEqual({
      closingTarget: 5, closingsLast30Days: 11, dayOfMonth: 14, daysInMonth: 30,
      weeksLeft: 3, policiesNeeded: 3, neededPerWeek: 1, targetMet: false,
    });
  });

  it('AC-1: says this month is not uploaded yet rather than zero, and still knows its target', async () => {
    await wired.goals.save(agent(), plan());
    await production('2026-01', { APE: cell(200 * M) });

    const view = await wired.summary.read(agent());

    expect(view.monthly).toMatchObject({ targetMinor: 75 * M, actualMinor: null, attainmentPct: null, gapMinor: null, source: null });
  });

  it('AC-1: holds this month’s target when this month’s own figure arrives (ADR-0056)', async () => {
    await wired.goals.save(agent(), plan());
    await production('2026-01', { APE: cell(200 * M) });
    const before = (await wired.summary.read(agent())).monthly.targetMinor;

    await production('2026-09', { APE: cell(60 * M) });
    const after = await wired.summary.read(agent());

    expect(after.monthly.targetMinor).toBe(before);
    expect(after.monthly.attainmentPct).toBe(80);
  });

  it('AC-1: says a figure corrected by hand is one', async () => {
    await wired.goals.save(agent(), plan());
    await production('2026-09', { APE: cell(40 * M, 'corrected') });

    const view = await wired.summary.read(agent());

    expect(view.monthly.source).toEqual({ provenance: 'corrected', month: '2026-09', correctedBy: null, correctedAt: null });
    expect(view.yearly.source).toEqual({ provenance: 'corrected', month: '2026-09', correctedBy: null, correctedAt: null });
  });

  it('P19.5-T2 AC-7 Phase 15 (OD-137, option 2): names who corrected each figure and when, from the cells it came from', async () => {
    const db = mongoose.connection.db!;
    const LEADER = '66f000000000000000000201';
    const GONE = '66f000000000000000000299';
    const userId = new mongoose.Types.ObjectId();
    await db.collection('users').insertOne({ _id: userId, email: 's@k.test', fullName: 'Sari Puspita', deletedAt: null } as never);
    await db.collection('memberships').insertOne({
      _id: new mongoose.Types.ObjectId(LEADER), kpmId: KPM, userId: String(userId), status: 'active', deletedAt: null,
    } as never);
    await wired.goals.save(agent(), plan());
    const by = (membershipId: string, at: string) => ({ correctedBy: membershipId, correctedAt: new Date(at), reason: 'From the report' });
    /*
     * P19.5-T2 AC-7 (ADR-0214 §10): the year is the months summed — January's Rp 50 M and September's Rp 40 M, the
     * Rp 90 M the file's YTD cell held — and its source is the latest correction among them. January's, by somebody the
     * office can no longer name, came after September's: the year says when, and not who.
     */
    await production('2026-09', { APE: { ...cell(40 * M, 'corrected'), ...by(LEADER, '2026-09-12T04:00:00Z') } });
    await production('2026-01', { APE: { ...cell(50 * M, 'corrected'), ...by(GONE, '2026-09-13T04:00:00Z') } });

    const view = await wired.summary.read(agent());
    expect(view.monthly.source).toEqual({
      provenance: 'corrected', month: '2026-09',
      correctedBy: { membershipId: LEADER, name: 'Sari Puspita' }, correctedAt: '2026-09-12T04:00:00.000Z',
    });
    expect(view.yearly).toMatchObject({ actualMinor: 90 * M });
    expect(view.yearly.source).toEqual({
      provenance: 'corrected', month: '2026-09', correctedBy: null, correctedAt: '2026-09-13T04:00:00.000Z',
    });
  });

  it('Phase 15: the file’s figure and the agent’s own name nobody', async () => {
    await wired.goals.save(agent(), plan({ apeAchievedMinor: 120 * M }));
    let view = await wired.summary.read(agent());
    expect(view.yearly.source).toEqual({ provenance: 'self_reported', month: null, correctedBy: null, correctedAt: null });
    await production('2026-01', { APE: cell(50 * M) });
    await production('2026-09', { APE: cell(40 * M) });
    view = await wired.summary.read(agent());
    expect([view.monthly.source, view.yearly.source]).toEqual([
      { provenance: 'imported', month: '2026-09', correctedBy: null, correctedAt: null },
      { provenance: 'imported', month: '2026-09', correctedBy: null, correctedAt: null },
    ]);
  });

  it('AC-1: measures the year against the agent’s own figure until the office holds one (P9-T6)', async () => {
    await wired.goals.save(agent(), plan({ apeAchievedMinor: 120 * M }));

    const view = await wired.summary.read(agent());

    expect(view.yearly).toMatchObject({ actualMinor: 120 * M, attainmentPct: 24, source: { provenance: 'self_reported', month: null } });
    // Nothing uploaded, so the year so far is the agent's own figure: (500 − 120) over four months.
    // Counting it as zero set a target the year had long outgrown — the review of P10-T4.
    expect(view.monthly).toMatchObject({ targetMinor: 95 * M, actualMinor: null });
  });

  it('P19.5-T2 AC-7 AC-1: when this month’s file is the office’s first, the year so far is that month — never its YTD column', async () => {
    /*
     * No file through August: September's is the first. Its YTD column said Rp 510 M, and before P19.5-T2 the year so
     * far was taken from it (480 before September, a target of 5 a month, met). A year to date is now the months held,
     * summed (ADR-0214 §10): the column is kept as a check and read by no figure, so nothing came before September.
     */
    await wired.goals.save(agent(), plan());
    await production('2026-09', { APE: cell(30 * M) }, { ytdValues: { APE: cell(510 * M) } });

    const view = await wired.summary.read(agent());

    // Nothing before September: 500 over the four months left is 125 a month, and 30 is short of it.
    expect(view.monthly).toMatchObject({ targetMinor: 125 * M, actualMinor: 30 * M, targetMet: false });
    expect(view.yearly).toMatchObject({ actualMinor: 30 * M, targetMet: false });
    expect(view.pace?.targetMet).toBe(false);
  });

  it('AC-3: a year made before this month began leaves the month met, not blank (ADR-0047)', async () => {
    await wired.goals.save(agent(), plan());
    await production('2026-01', { APE: cell(520 * M) });
    await production('2026-09', { APE: cell(30 * M) });

    const view = await wired.summary.read(agent());

    expect(view.monthly).toEqual({
      targetMinor: 0, actualMinor: 30 * M, attainmentPct: null, gapMinor: 0, overMinor: 30 * M, policiesNeeded: 0,
      targetMet: true, source: { provenance: 'imported', month: '2026-09', correctedBy: null, correctedAt: null },
      // P19.1-T4: the office's figure, so nothing to count as 0.
      production: 'official', withoutProduction: null,
      // P19.11-T4 AC-4: the upload is the month's figure — nothing typed over it.
      realised: { source: 'uploaded', uploaded: true, manual: null },
      // P19.33-T1 (R3): the one achieved number, *Diunggah*.
      achievedApe: { minor: 30 * M, source: 'uploaded', uploaded: true, edited: false },
    });
    expect(view.pace).toMatchObject({ targetMet: true, neededPerWeek: 0 });
  });

  it('AC-5: a saved goal with no APE target — zero, or a plan its inputs cannot produce — measures nothing', async () => {
    await wired.goals.save(agent(), plan({ annualApeTargetMinor: 0 }));
    await day('2026-09-10', { SELL_SUBMISSION: 3 });

    const zero = await wired.summary.read(agent());
    expect(zero.goal.set).toBe(true);
    expect(zero).toMatchObject({ pace: null });
    expect(zero.yearly.targetMinor).toBeNull();

    await mongoose.connection.db!.collection('goals').updateOne(
      { membershipId: ME }, { $set: { annualApeTargetMinor: 500 * M, closingRatePct: 0 } },
    );
    const unusable = await wired.summary.read(agent());
    expect(unusable).toMatchObject({ pace: null, monthly: { targetMinor: null }, yearly: { targetMinor: null } });

    // A case size of nothing is a plan with no policies in it: no target to divide the chips by either.
    await mongoose.connection.db!.collection('goals').updateOne(
      { membershipId: ME }, { $set: { closingRatePct: 30, caseSizeMinor: 0 } },
    );
    const noCaseSize = await wired.summary.read(agent());
    expect(noCaseSize).toMatchObject({ pace: null, yearly: { targetMinor: null } });
    expect(noCaseSize.activity.monthly.targets.map((t) => t.target)).toEqual([null, null, null]);
  });

  it('AC-3: says the year is made, needs nothing more, and the pace asks for nothing (ADR-0047)', async () => {
    await wired.goals.save(agent(), plan());
    await production('2026-01', { APE: cell(430 * M) });
    await production('2026-09', { APE: cell(90 * M) });

    const view = await wired.summary.read(agent());

    expect(view.yearly).toMatchObject({ targetMet: true, gapMinor: 0, overMinor: 20 * M, policiesNeeded: 0 });
    expect(view.pace).toMatchObject({ targetMet: true, neededPerWeek: 0 });
  });

  it('P13.1-T5 AC-1, AC-3: says reached only when the APE is — closings past their target still need the APE’s policies', async () => {
    await wired.goals.save(agent(), plan());
    await production('2026-01', { APE: cell(200 * M) });
    await production('2026-09', { APE: cell(60 * M) }); // 60 of 75
    await day('2026-09-10', { SELL_SUBMISSION: 6 }); // past a closing target of 5

    const view = await wired.summary.read(agent());
    expect(view.monthly.targetMet).toBe(false);
    // Rp 15 M short of Rp 75 M is one policy, over three weeks: one a week, whatever the closings say.
    expect(view.pace).toMatchObject({ targetMet: false, closingsLast30Days: 6, policiesNeeded: 1, neededPerWeek: 1 });

    await mongoose.connection.db!.collection('monthlyAgentData').updateOne(
      { month: '2026-09' }, { $set: { 'values.APE.value': 80 * M } },
    );
    expect((await wired.summary.read(agent())).pace?.targetMet).toBe(true);
  });

  it('P13.1-T5 AC-1, AC-2: on the 3rd the pace is there, over the last 30 days — last month’s included', async () => {
    at('2026-09-03T02:00:00Z');
    await wired.goals.save(agent(), plan());
    await production('2026-01', { APE: cell(200 * M) });
    await day('2026-09-02', { SELL_SUBMISSION: 1 });
    await day('2026-08-20', { SELL_SUBMISSION: 2 });
    await day('2026-08-04', { SELL_SUBMISSION: 5 }); // 4 August to 3 September is 31 days: outside

    // September's file has not landed: nothing counted as produced, so all ceil(75 / 18) = 5 policies are
    // needed over ceil(28 / 7) = 4 weeks.
    expect((await wired.summary.read(agent())).pace).toEqual({
      closingTarget: 5, closingsLast30Days: 3, dayOfMonth: 3, daysInMonth: 30,
      weeksLeft: 4, policiesNeeded: 5, neededPerWeek: 2, targetMet: false,
    });
  });

  it('P13.1-T5 AC-2: counts the closing code, SELL_SUBMISSION, and no other activity', async () => {
    await wired.goals.save(agent(), plan());
    await day('2026-09-10', { SELL_SUBMISSION: 2, SELL_PRESENTATION: 7, RECRUIT_AGENT_CODE: 4 });

    expect((await wired.summary.read(agent())).pace?.closingsLast30Days).toBe(2);
  });

  it('AC-1: in January there is no last month, and the target is the year over twelve', async () => {
    at('2026-01-14T02:00:00Z');
    await wired.goals.save(agent(), plan({ annualApeTargetMinor: 600 * M }));

    expect((await wired.summary.read(agent())).monthly.targetMinor).toBe(50 * M);
  });

  it('counts nobody else’s production or days, and no other office’s under the same member id', async () => {
    await wired.goals.save(agent(), plan());
    await production('2026-09', { APE: cell(10 * M) });
    await production('2026-09', { APE: cell(99 * M) }, { kpmId: OTHER_KPM });
    await day('2026-09-10', { SELL_SUBMISSION: 1 });
    await day('2026-09-10', { SELL_SUBMISSION: 40 }, { kpmId: OTHER_KPM });
    await day('2026-09-10', { SELL_SUBMISSION: 40 }, { membershipId: 'someone-else' });

    const view = await wired.summary.read(agent());

    expect(view.monthly.actualMinor).toBe(10 * M);
    expect(view.pace?.closingsLast30Days).toBe(1);
  });

  describe('P10-T5 — your sales activity targets, and the rest of your sections', () => {
    beforeEach(async () => {
      await wired.orgLevels.seedDefaultLadder(COMPANY);
      await provisionOffice(wired, KPM, COMPANY);
    });

    const chips = (view: Awaited<ReturnType<typeof wired.summary.read>>['activity']['monthly']) =>
      Object.fromEntries(view.targets.map((t) => [t.key, t]));

    it('AC-1: this month against the cascade on this month’s fixed target, the year to date against the year’s', async () => {
      await wired.goals.save(agent(), plan());
      await production('2026-01', { APE: cell(200 * M) });
      await day('2026-09-02', { LEADS_CONTACTED: 12, SELL_PRESENTATION: 4, SELL_SUBMISSION: 1 });
      await day('2026-09-10', { LEADS_CONTACTED: 8, SELL_PRESENTATION: 2, SELL_SUBMISSION: 1 });
      await day('2026-08-31', { LEADS_CONTACTED: 100, SELL_PRESENTATION: 30, SELL_SUBMISSION: 9 }); // the year's, not the month's

      const view = await wired.summary.read(agent());
      const month = chips(view.activity.monthly);
      const year = chips(view.activity.yearly);

      // 75 this month: ceil(75 / 18) = 5 closings, ceil(5 / 0.3) = 17 appointments, ceil(17 / 0.3) = 57 leads.
      expect(view.activity.monthly).toMatchObject({ from: '2026-09-01', to: '2026-09-14' });
      expect(month.leads).toEqual({ key: 'leads', code: 'LEADS_CONTACTED', codes: ['LEADS_CONTACTED'], logged: 20, target: 57, attainmentPct: 35, targetMet: false });
      expect(month.appointments).toMatchObject({ code: 'SELL_PRESENTATION', logged: 6, target: 17, attainmentPct: 35 });
      expect(month.closings).toMatchObject({ code: 'SELL_SUBMISSION', logged: 2, target: 5, attainmentPct: 40 });
      // The closings chip and the pace sentence name one number.
      expect(view.pace?.closingTarget).toBe(month.closings.target);

      // UI-052: the year is what it still needs — 500 less the 200 done, through the cascade once: ceil(300 / 18) = 17,
      // ceil(17 / 0.3) = 57, ceil(57 / 0.3) = 190. Its Submission polis target is *Polis yang dibutuhkan* itself.
      expect(view.activity.yearly).toMatchObject({ from: '2026-01-01', to: '2026-09-14' });
      expect(year.closings).toMatchObject({ logged: 11, target: 17, attainmentPct: 65 });
      expect(year.closings.target).toBe(view.yearly.policiesNeeded);
      expect(year.appointments).toMatchObject({ logged: 36, target: 57 });
      expect(year.leads).toMatchObject({ logged: 120, target: 190, attainmentPct: 63 });
      // UI-052: every count of policies on the page is the activity log's Submission polis, and the answer says so.
      expect(view.policies).toEqual({ source: 'activity_log', codes: ['SELL_SUBMISSION'] });
    });

    it('AC-1: holds this month’s chip targets when this month’s own APE arrives (ADR-0056)', async () => {
      await wired.goals.save(agent(), plan());
      await production('2026-01', { APE: cell(200 * M) });
      const before = (await wired.summary.read(agent())).activity.monthly.targets;

      await production('2026-09', { APE: cell(60 * M) });

      expect((await wired.summary.read(agent())).activity.monthly.targets).toEqual(before);
    });

    it('AC-1: no goal is no target — the counts still show, with nothing to divide them by', async () => {
      await day('2026-09-10', { LEADS_CONTACTED: 5, SELL_SUBMISSION: 1 });

      const view = await wired.summary.read(agent());

      for (const period of [view.activity.monthly, view.activity.yearly]) {
        expect(period.targets.map((t) => [t.logged, t.target, t.attainmentPct, t.targetMet]))
          .toEqual([[5, null, null, false], [0, null, null, false], [1, null, null, false]]);
      }
    });

    it('AC-1: a year made before this month began leaves the chips met at 0, not unmeasured (ADR-0047)', async () => {
      await wired.goals.save(agent(), plan());
      await production('2026-01', { APE: cell(520 * M) });
      await day('2026-09-10', { SELL_SUBMISSION: 2 });

      const month = chips((await wired.summary.read(agent())).activity.monthly);

      expect(month.closings).toMatchObject({ logged: 2, target: 0, attainmentPct: null, targetMet: true });
      expect(month.leads).toMatchObject({ logged: 0, target: 0, targetMet: true });
    });

    it('AC-1: counts a cascade code whose type the office archived since', async () => {
      await wired.goals.save(agent(), plan());
      await day('2026-09-10', { SELL_PRESENTATION: 4 });
      /*
       * An office can no longer archive one (ADR-0115 §2), but an office that did before 13.2 keeps it
       * archived — migration 0023 reports it and changes nothing — so the row is archived directly.
       */
      await mongoose.connection.db!.collection('activityTypes').updateOne(
        { code: 'SELL_PRESENTATION' }, { $set: { status: 'archived', archivedAt: new Date() } },
      );

      expect(chips((await wired.summary.read(agent())).activity.monthly).appointments.logged).toBe(4);
    });

    it('UI-052 one chip per other summary tile — the seed’s two — with its total and rows, and a total that is their sum', async () => {
      await day('2026-09-03', { RECRUIT_PRESENTATION: 3, RECRUIT_FOLLOWUP: 2, DEV_TRAINING_ATTEND: 1, SELL_SUBMISSION: 1 });
      await day('2026-09-10', { RECRUIT_AGENT_CODE: 1, DEV_TEAM_ACTIVITY: 4, LEADS_NEW_PROSPECT: 6 });

      const view = await wired.summary.read(agent());
      const sections = view.activity.monthly.sections;

      // Leads Generation and Selling hold the cascade's codes, so the three target chips stand for them.
      // Personal and Team Development share the tile DEVELOPMENT (ADR-0064): the prototype's two chips.
      expect(sections.map((s) => [s.code, s.label, s.total])).toEqual([
        ['RECRUITMENT', 'Recruitment', 6], ['DEVELOPMENT', 'Pengembangan', 5],
      ]);
      expect(sections[0].rows.map((r) => [r.code, r.count])).toEqual([
        ['RECRUIT_PRESENTATION', 3], ['RECRUIT_FOLLOWUP', 2], ['RECRUIT_AGENT_CODE', 1],
      ]);
      expect(sections[1].rows.map((r) => [r.code, r.count])).toEqual([
        ['DEV_TRAINING_ATTEND', 1], ['DEV_COACHING_RECEIVED', 0], ['DEV_TEAM_ACTIVITY', 4],
      ]);
      expect(view.activity.yearly.sections.map((s) => s.code)).toEqual(['RECRUITMENT', 'DEVELOPMENT']);
      // UI-052: the total is the breakdown's sum — Recruitment 6, Development 5 and Submission polis 1. The six new
      // prospects are in no chip the page shows, so in no total either: *n aktivitas* equals the rows beneath it.
      const shown = view.activity.monthly.targets.reduce((n, t) => n + t.logged, 0) + sections.reduce((n, c) => n + c.total, 0);
      expect(view.activity.monthly.total).toBe(12);
      expect(view.activity.monthly.total).toBe(shown);
    });

    it('P10.1-T6 AC-5: a tile counts only the sections this rung is shown, and a section left ungrouped is a chip of its own', async () => {
      await mongoose.connection.db!.collection('activityCategories').updateOne(
        { code: 'TEAM_DEVELOPMENT' }, { $set: { appliesToOrgLevelCodes: ['AB', 'AAB'] } },
      );
      await day('2026-09-03', { DEV_TRAINING_ATTEND: 2, DEV_TEAM_ACTIVITY: 4 });

      const asAgent = (await wired.summary.read(agent())).activity.monthly.sections;
      expect(asAgent.find((s) => s.code === 'DEVELOPMENT')).toMatchObject({ label: 'Pengembangan', total: 2 });

      await mongoose.connection.db!.collection('activityCategories').updateMany(
        { code: { $in: ['PERSONAL_DEVELOPMENT', 'TEAM_DEVELOPMENT'] } },
        { $set: { summaryGroupCode: null, summaryGroupLabel: null, appliesToOrgLevelCodes: [] } },
      );
      const ungrouped = (await wired.summary.read(agent())).activity.monthly.sections;
      expect(ungrouped.map((s) => [s.code, s.label, s.total])).toEqual([
        ['RECRUITMENT', 'Recruitment', 0], ['PERSONAL_DEVELOPMENT', 'Pengembangan diri', 2], ['TEAM_DEVELOPMENT', 'Pengembangan tim', 4],
      ]);
    });

    it('AC-2: shows no chip for a section the office keeps from this rung (ADR-0020)', async () => {
      await mongoose.connection.db!.collection('activityCategories').updateOne(
        { code: 'RECRUITMENT' }, { $set: { appliesToOrgLevelCodes: ['AB', 'AAB'] } },
      );
      await day('2026-09-03', { RECRUIT_PRESENTATION: 3 });

      const asAgent = await wired.summary.read(agent());
      const asLeader = await wired.summary.read(agent({ orgLevelCode: 'AB', hierarchyRole: 'ab' }));

      expect(asAgent.activity.monthly.sections.map((s) => s.code)).toEqual(['DEVELOPMENT']);
      // UI-052: the total is what the reader is shown — the hidden section's three are in no chip, so in no total.
      expect(asAgent.activity.monthly.total).toBe(0);
      expect(asLeader.activity.monthly.sections.map((s) => s.code)).toContain('RECRUITMENT');
    });

    it('AC-2: a member with no rung is shown only the sections every rung is', async () => {
      await mongoose.connection.db!.collection('activityCategories').updateOne(
        { code: 'RECRUITMENT' }, { $set: { appliesToOrgLevelCodes: ['AB', 'AAB'] } },
      );

      const sections = (await wired.summary.read(agent({ orgLevelCode: null }))).activity.monthly.sections;

      expect(sections.map((s) => s.code)).toEqual(['DEVELOPMENT']);
    });

    it('AC-2: keeps an archived type’s row while the period holds a count against it, and drops it after', async () => {
      await day('2026-09-03', { DEV_COACHING_RECEIVED: 2 });
      const type = (await wired.activity.list(owner())).flatMap((c) => c.types).find((t) => t.code === 'DEV_COACHING_RECEIVED')!;
      await wired.activity.archiveType(owner(), type.id);

      const view = await wired.summary.read(agent());
      const development = view.activity.monthly.sections.find((s) => s.code === 'DEVELOPMENT')!;
      expect(development).toMatchObject({ total: 2 });
      expect(development.rows.map((r) => r.code)).toEqual(['DEV_TRAINING_ATTEND', 'DEV_COACHING_RECEIVED', 'DEV_TEAM_ACTIVITY']);

      at('2026-10-14T02:00:00Z'); // a month on: nothing logged against it this month
      const later = (await wired.summary.read(agent())).activity.monthly.sections.find((s) => s.code === 'DEVELOPMENT')!;
      expect(later.rows.map((r) => r.code)).toEqual(['DEV_TRAINING_ATTEND', 'DEV_TEAM_ACTIVITY']);
    });

    it('reads its own office’s sections and days — another office’s names and counts do not reach it', async () => {
      await provisionOffice(wired, OTHER_KPM, COMPANY);
      await mongoose.connection.db!.collection('activityCategories').updateOne(
        { kpmId: OTHER_KPM, code: 'RECRUITMENT' }, { $set: { label: 'Office B recruiting' } },
      );
      await day('2026-09-03', { RECRUIT_PRESENTATION: 1 });
      await day('2026-09-03', { RECRUIT_PRESENTATION: 50 }, { kpmId: OTHER_KPM });

      const recruitment = (await wired.summary.read(agent())).activity.monthly.sections[0];
      const theirs = await wired.summary.read(agent({ kpmId: OTHER_KPM }));

      expect(recruitment).toMatchObject({ code: 'RECRUITMENT', label: 'Recruitment', total: 1 });
      // The same member id in office B reads office B's — the fixture is real, not a no-op.
      expect(theirs.activity.monthly.sections[0]).toMatchObject({ label: 'Office B recruiting', total: 50 });
    });
  });

  describe('P10-T6 — leads that need you', () => {
    beforeEach(async () => {
      await wired.orgLevels.seedDefaultLadder(COMPANY);
      await provisionOffice(wired, KPM, COMPANY);
    });

    let registered = 0;
    const lead = (name: string, over: Record<string, unknown> = {}) => {
      registered += 1;
      return mongoose.connection.db!.collection('leads').insertOne({
        kpmId: KPM, ownerMembershipId: ME, type: 'sales', name, statusCode: 'FOLLOW_UP', commitments: [],
        remarks: 'Hobi golf', nextActionDate: null, nextActionNote: null, outcome: null, source: null,
        contact: { phone: null, email: null }, lawfulBasis: null, consentAt: null, statusHistory: [],
        dateRegistered: new Date(Date.UTC(2026, 0, registered)), version: 1, deletedAt: null,
        createdAt: NOW, updatedAt: NOW, createdBy: ME, updatedBy: ME, ...over,
      } as never);
    };
    const names = async (ctx = agent()) => (await wired.summary.read(ctx)).leads.rows.map((r) => r.name);

    it('AC-1, P19.11-T5 AC-3: your own open leads — a dated next action first, the most overdue on top — then the undated, oldest registered first', async () => {
      await lead('Undated, registered first');
      await lead('Next week', { nextActionDate: '2026-09-20' });
      await lead('Four days late', { nextActionDate: '2026-09-10' });
      await lead('Today', { nextActionDate: '2026-09-14' });
      // A note with no date is not a dated action: it waits with the undated, by when it was registered (UXQ4).
      await lead('Undated, a note only', { nextActionNote: 'Telepon lagi' });
      await lead('Undated, registered third');
      await lead('Won, dated', { nextActionDate: '2026-09-01', outcome: 'won' });

      expect(await names()).toEqual([
        'Four days late', 'Today', 'Next week', 'Undated, registered first', 'Undated, a note only', 'Undated, registered third',
      ]);
    });

    it('AC-1: leaves out a closed lead, a deleted one, and anybody else’s — a leader’s downline included', async () => {
      await lead('Mine');
      await lead('Won', { outcome: 'won' });
      await lead('Lost', { outcome: 'lost' });
      await lead('Deleted', { deletedAt: NOW });
      await lead('My downline’s', { ownerMembershipId: 'mem-downline' });
      await lead('Another office’s', { kpmId: OTHER_KPM });

      const asLeader = await wired.summary.read(agent({ orgLevelCode: 'AB', hierarchyRole: 'ab', directCount: 1 }));

      expect(asLeader.leads).toMatchObject({ total: 1, rows: [{ name: 'Mine' }] });
    });

    /*
     * P18.5-T15 AC-4 (the client's UI review, UI-002): an AB with 71 open on Leads Management read *No active leads
     * yet* here, since the card is their own. `unitOpen` is what Leads Management lists them besides their own.
     */
    describe('P18.5-T15 AC-4 — the open leads a leader reads elsewhere', () => {
      const DOWNLINE = '66f000000000000000000199';
      const below = () => mongoose.connection.db!.collection('memberships').insertOne({
        _id: new mongoose.Types.ObjectId(DOWNLINE), kpmId: KPM, userId: 'u-below', role: 'agent', orgLevelCode: 'AGENT',
        leaderId: ME, ancestorIds: [ME], depth: 1, status: 'active', deletedAt: null, createdAt: NOW, updatedAt: NOW,
      } as never);
      const asAb = () => agent({ orgLevelCode: 'AB', hierarchyRole: 'ab', directCount: 1 });

      it('P18.5-T15 AC-4 counts the open leads of the people an AB leads, when their own card is empty', async () => {
        await below();
        await lead('Theirs, open', { ownerMembershipId: DOWNLINE });
        await lead('Theirs, open too', { ownerMembershipId: DOWNLINE });
        await lead('Theirs, won', { ownerMembershipId: DOWNLINE, outcome: 'won' });
        await lead('Theirs, deleted', { ownerMembershipId: DOWNLINE, deletedAt: NOW });

        const view = await wired.summary.read(asAb());

        expect(view.leads).toEqual({ rows: [], total: 0, shown: SUMMARY.LEADS_SHOWN, unitOpen: 2 });
      });

      it('P18.5-T15 AC-4 counts none in another office, under the same ids', async () => {
        await below();
        await lead('Another office’s', { kpmId: OTHER_KPM, ownerMembershipId: DOWNLINE });

        expect((await wired.summary.read(asAb())).leads.unitOpen).toBe(0);
      });

      it('P18.5-T15 AC-4 counts nothing while the reader has open leads of their own: the sentence never reads', async () => {
        await below();
        await lead('Mine');
        await lead('Theirs', { ownerMembershipId: DOWNLINE });

        expect((await wired.summary.read(asAb())).leads).toMatchObject({ total: 1, unitOpen: 0 });
      });

      // Was *an Agent who leads somebody reads only their own leads on Leads Management, so 0*: P19.9-T6 (ADR-0234) gave
      // the Agent `lead:read` at `own-downline`, so their downline's leads are in their reach as an AB's are.
      it('P18.5-T15 AC-4, P19.9-T6 an Agent who leads somebody counts their downline’s open leads, as an AB does', async () => {
        await below();
        await lead('Theirs', { ownerMembershipId: DOWNLINE });

        expect((await wired.summary.read(agent({ directCount: 1 }))).leads.unitOpen).toBe(1);
      });

      it('P18.5-T15 AC-4 an Agent who leads nobody counts nobody else’s', async () => {
        await lead('Somebody else’s', { ownerMembershipId: DOWNLINE });

        expect((await wired.summary.read(agent())).leads.unitOpen).toBe(0);
      });
    });

    it('AC-1, P19.11-T5 AC-4: each with its flags and the commitment as the Leads screen derives them — the commitment hiding none (I-103)', async () => {
      await lead('Late and promised', { nextActionDate: '2026-09-10', commitments: [{ month: '2026-09', at: NOW }] });
      await lead('Nothing written', { remarks: null, statusCode: null, type: null });

      const [late, blank] = (await wired.summary.read(agent())).leads.rows;

      expect(late).toMatchObject({
        name: 'Late and promised', thisMonth: true, committedMonths: ['2026-09'], flags: ['overdue'], overdueDays: 4,
        statusCode: 'FOLLOW_UP', type: 'sales', nextActionDate: '2026-09-10', outcome: null,
      });
      expect(blank).toMatchObject({
        thisMonth: false, flags: ['no-next-action', 'no-remarks'], overdueDays: null, statusCode: null, type: null,
      });
    });

    it('P19.11-T5 AC-4: every row is the one `GET /leads` answers for the same lead — the shared card draws both alike', async () => {
      await lead('Late and promised', {
        nextActionDate: '2026-09-10', nextActionNote: 'Kirim ilustrasi', commitments: [{ month: '2026-09', at: NOW }],
        contact: { phone: '+6281234567890', email: 'budi@example.com' },
      });
      await lead('Undated');

      const rows = (await wired.summary.read(agent())).leads.rows;
      const listed = (await wired.leadRecords.list(agent(), { outcome: 'open' })).rows;

      expect(rows).toHaveLength(2);
      for (const row of rows) expect(row).toEqual(listed.find((l) => l.id === row.id));
      // What the card and its sheet need, beyond the old summary row: the contact, the version, whose it is.
      expect(rows[0]).toMatchObject({
        contact: { phone: '+6281234567890', email: 'budi@example.com' }, version: 1, ownerMembershipId: ME,
        owner: { membershipId: ME }, closedThisMonth: false,
      });
    });

    it('P19.11-T5 AC-4: keeps the code of a stage the office has since archived — the card names it as `/leads` does', async () => {
      await mongoose.connection.db!.collection('leadStatuses').updateOne({ code: 'FOLLOW_UP' }, { $set: { status: 'archived' } });
      await lead('On an archived stage');

      expect((await wired.summary.read(agent())).leads.rows[0]).toMatchObject({ name: 'On an archived stage', statusCode: 'FOLLOW_UP' });
    });

    it('P19.11-T5 AC-3: answers every open lead, uncut, and says how many the section shows before *Lihat semua*', async () => {
      for (let i = 1; i <= 12; i += 1) await lead(`Lead ${i}`, { nextActionDate: `2026-09-${String(i + 14).padStart(2, '0')}` });

      const view = await wired.summary.read(agent());

      expect(view.leads.total).toBe(12);
      expect(view.leads.shown).toBe(SUMMARY.LEADS_SHOWN);
      expect(view.leads.rows.map((r) => r.name)).toEqual(Array.from({ length: 12 }, (_, i) => `Lead ${i + 1}`));
    });

    it('P19.11-T5 AC-4: the reader’s own rows carry their proposals, as `/leads`’ do', async () => {
      await lead('With a proposal');
      const [row] = (await wired.summary.read(agent())).leads.rows;
      await mongoose.connection.db!.collection('proposals').insertOne({
        // P19.43-T3 AC-2: a proposal counts once it holds a product.
        kpmId: KPM, ownerMembershipId: ME, leadId: row.id, channel: 'agency', items: [{ itemId: 'i1', snapshot: { name: 'PRUCinta' } }], status: 'draft',
        version: 1, deletedAt: null, createdAt: NOW, updatedAt: NOW,
      } as never);

      const [again] = (await wired.summary.read(agent())).leads.rows;
      const [listed] = (await wired.leadRecords.list(agent(), { outcome: 'open' })).rows;

      expect(again.proposals).toMatchObject({ count: 1 });
      expect(again.proposals).toEqual(listed.proposals);
    });

    it('P19.11-T5 AC-3: the row builder answers no row for a member with no open lead — a closed one included', async () => {
      await lead('Won', { outcome: 'won' });
      const day = { today: '2026-09-14', month: '2026-09', timezone: 'Asia/Jakarta' };

      expect(await wired.leadRecords.openRowsOf(agent(), ME, day)).toEqual([]);
    });

    it('P19.11-T5 AC-3: a Summary built without the row builder (a coaching snapshot’s) counts the leads and lists none', async () => {
      await lead('Mine');
      const held = (wired.summary as unknown as { leadRows: unknown }).leadRows;
      Object.assign(wired.summary, { leadRows: null });
      try {
        expect((await wired.summary.read(agent())).leads).toMatchObject({ rows: [], total: 1, shown: SUMMARY.LEADS_SHOWN });
      } finally {
        Object.assign(wired.summary, { leadRows: held });
      }
    });

    it('reads its own office’s leads — another office’s do not reach it (P19.11-T5 AC-4)', async () => {
      await provisionOffice(wired, OTHER_KPM, COMPANY);
      await lead('Mine');
      await lead('Theirs', { kpmId: OTHER_KPM });

      const mine = await wired.summary.read(agent());
      const theirs = await wired.summary.read(agent({ kpmId: OTHER_KPM }));

      expect(mine.leads.rows).toEqual([expect.objectContaining({ name: 'Mine', ownerMembershipId: ME })]);
      expect(mine.leads.total).toBe(1);
      // The same member id in office B reads office B's — the fixture is real, not a no-op.
      expect(theirs.leads.rows).toEqual([expect.objectContaining({ name: 'Theirs', ownerMembershipId: ME })]);
      expect(JSON.stringify(mine.leads)).not.toContain('Theirs');
    });
  });

  describe('P10-T7 — the insight cards, from the reader’s own numbers', () => {
    beforeEach(async () => {
      await wired.orgLevels.seedDefaultLadder(COMPANY);
      await provisionOffice(wired, KPM, COMPANY);
    });

    const lead = (name: string, over: Record<string, unknown> = {}) => mongoose.connection.db!.collection('leads').insertOne({
      kpmId: KPM, ownerMembershipId: ME, type: 'sales', name, statusCode: 'FOLLOW_UP', commitments: [],
      remarks: 'Hobi golf', nextActionDate: '2026-09-20', nextActionNote: null, outcome: null, source: null,
      dateRegistered: NOW, version: 1, deletedAt: null, ...over,
    } as never);
    const cards = async (ctx = agent()) => (await wired.summary.read(ctx)).insights;

    it('AC-1, AC-3: each rule that fired, from the reader’s pace, leads and ratios, in the fixed priority', async () => {
      await wired.goals.save(agent(), plan());
      await production('2026-01', { APE: cell(200 * M) });
      // One closing in the last 30 days against a target of 5 (ADR-0109). Ten presentations, one submission:
      // a selling success rate of 0.10 against 0.30, over enough of them to say so.
      await day('2026-09-10', { SELL_SUBMISSION: 1, SELL_PRESENTATION: 10 });
      await lead('Pak Heri', { nextActionDate: '2026-09-06' });
      await lead('Pak Alvin', { nextActionDate: null, remarks: null });

      const view = await cards();

      expect(view.map((c) => c.rule)).toEqual(['BEHIND_PACE', 'LEAD_OVERDUE', 'LEAD_NEGLECTED', 'RATIO_BELOW']);
      expect(view[0]).toMatchObject({ kind: 'action', facts: { closingsLast30Days: 1, closingTarget: 5, weeksLeft: 3, neededPerWeek: 2 } });
      expect(view[1]).toMatchObject({ facts: { name: 'Pak Heri', overdueDays: 8, others: 0 } });
      expect(view[3]).toMatchObject({
        kind: 'improve', facts: { code: 'SELLING_SUCCESS_RATE', label: 'Selling success rate', value: 0.1, benchmark: 0.3 },
      });
    });

    it('AC-1: nothing logged in the window leads, and says when the last day was', async () => {
      expect(await cards()).toEqual([{ rule: 'NOTHING_LOGGED', kind: 'action', facts: { windowDays: 7, lastLoggedOn: null } }]);

      await day('2026-09-01', { SELL_PRESENTATION: 0 });
      expect((await cards())[0]).toMatchObject({ rule: 'NOTHING_LOGGED', facts: { lastLoggedOn: '2026-09-01' } });

      // A day of zeroes inside the window is a statement that nothing happened, not silence (ADR-0042).
      await day('2026-09-12', { SELL_PRESENTATION: 0 });
      expect((await cards()).map((c) => c.rule)).not.toContain('NOTHING_LOGGED');
    });

    it('AC-1: a ratio that is not a question about the reader’s rung makes no card (ADR-0020)', async () => {
      await day('2026-09-10', { RECRUIT_PRESENTATION: 10 }); // a recruitment success rate of 0

      expect((await cards()).map((c) => c.rule)).not.toContain('RATIO_BELOW');
      expect(await cards(agent({ orgLevelCode: 'AB', hierarchyRole: 'ab' }))).toContainEqual(
        expect.objectContaining({ rule: 'RATIO_BELOW', facts: expect.objectContaining({ code: 'RECRUITMENT_SUCCESS_RATE', value: 0 }) }),
      );
    });

    it('AC-1: names a strength only well above its benchmark', async () => {
      // Leads per activity: 20 new prospects over 10 activities is 2.0 against 1.00 (ADR-0160 §2) — twice the benchmark.
      await day('2026-09-10', { LEADS_NEW_PROSPECT: 20, LEADS_GEN_ACTIVITY: 10 });

      expect(await cards()).toContainEqual(
        expect.objectContaining({ rule: 'RATIO_STRENGTH', kind: 'improve', facts: expect.objectContaining({ code: 'LEADS_PER_ACTIVITY', value: 2 }) }),
      );
    });

    it('reads nobody else’s leads or days — the same member id in another office included', async () => {
      await provisionOffice(wired, OTHER_KPM, COMPANY);
      await day('2026-09-12', { SELL_PRESENTATION: 1 });
      await day('2026-09-10', { SELL_PRESENTATION: 20 }, { kpmId: OTHER_KPM });
      await lead('Office B’s overdue lead', { kpmId: OTHER_KPM, nextActionDate: '2026-09-01' });

      expect(await cards()).toEqual([]);
      // The fixture is real: office B's reader gets office B's cards.
      expect((await cards(agent({ kpmId: OTHER_KPM }))).map((c) => c.rule)).toEqual(['LEAD_OVERDUE', 'RATIO_BELOW']);
    });
  });

  describe('P18.5-T11 — an earlier month or year, read whole (ADR-0161 §4)', () => {
    /** The office opened at 00:00 on 1 June 2025 in Jakarta — still 31 May in UTC. */
    beforeEach(() => mongoose.connection.db!.collection('kpms').updateOne(
      { _id: new mongoose.Types.ObjectId(KPM) }, { $set: { createdAt: new Date('2025-05-31T17:00:00Z') } },
    ));
    const closings = (activity: { targets: { key: string; logged: number }[] }) =>
      activity.targets.find((t) => t.key === 'closings')!.logged;

    it('P18.5-T11 AC-1, AC-3 a month this year: its own APE against its target as it began, the whole month, no pace', async () => {
      await wired.goals.save(agent(), plan());
      await production('2026-01', { APE: cell(170 * M) });
      await production('2026-08', { APE: cell(30 * M) });
      await production('2026-09', { APE: cell(30 * M) });
      await day('2026-08-05', { SELL_SUBMISSION: 2 });
      await day('2026-08-31', { SELL_SUBMISSION: 1 }); // the month's last day: in a month read whole
      await day('2026-09-02', { SELL_SUBMISSION: 5 }); // September's: not August's

      const view = await wired.summary.read(agent(), undefined, { month: '2026-08' });

      expect(view).toMatchObject({
        year: '2026', month: '2026-08', today: '2026-09-14', pace: null,
        period: { firstMonth: '2025-06', thisMonth: '2026-09', currentMonth: false, currentYear: true },
      });
      // (500 − 170 through July) over the five months left including August — fixed as August began.
      expect(view.monthly).toMatchObject({ targetMinor: 66 * M, actualMinor: 30 * M, source: { provenance: 'imported', month: '2026-08' } });
      expect(view.activity.monthly).toMatchObject({ from: '2026-08-01', to: '2026-08-31', total: 3 });
      expect(closings(view.activity.monthly)).toBe(3);
      // Its year is this one, to today: what *Yearly* shows for 2026.
      expect(view.yearly).toMatchObject({ targetMinor: 500 * M, actualMinor: 230 * M });
      expect(view.activity.yearly).toMatchObject({ from: '2026-01-01', to: '2026-09-14', total: 8 });
      // No pace, so not the pace's card either: the month is over.
      expect(view.insights.map((i) => i.rule)).not.toContain('BEHIND_PACE');
    });

    it('P18.5-T11 AC-1, AC-3 a year that has ended: the whole year, its December, its own goal, no pace', async () => {
      at('2025-06-10T02:00:00Z');
      await wired.goals.save(agent(), plan({ period: '2025' }));
      at(NOW.toISOString());
      await production('2025-01', { APE: cell(400 * M) });
      await production('2025-12', { APE: cell(50 * M) });
      await production('2026-01', { APE: cell(10 * M) });
      await day('2025-12-31', { SELL_SUBMISSION: 2 });
      await day('2026-01-01', { SELL_SUBMISSION: 9 }); // the next year's first day

      const view = await wired.summary.read(agent(), undefined, { year: '2025' });

      expect(view).toMatchObject({
        year: '2025', month: '2025-12', pace: null, goal: { set: true },
        period: { firstMonth: '2025-06', thisMonth: '2026-09', currentMonth: false, currentYear: false },
      });
      expect(view.yearly).toMatchObject({ targetMinor: 500 * M, actualMinor: 450 * M, attainmentPct: 90, source: { month: '2025-12' } });
      expect(view.monthly).toMatchObject({ targetMinor: 100 * M, actualMinor: 50 * M });
      expect(view.activity.yearly).toMatchObject({ from: '2025-01-01', to: '2025-12-31' });
      expect(closings(view.activity.yearly)).toBe(2);
      expect(view.activity.monthly).toMatchObject({ from: '2025-12-01', to: '2025-12-31' });
    });

    it('P18.5-T11 AC-1 this month asked by name is this month: to today, with its pace', async () => {
      await wired.goals.save(agent(), plan());
      await production('2026-01', { APE: cell(200 * M) });

      const named = await wired.summary.read(agent(), undefined, { month: '2026-09' });
      const plain = await wired.summary.read(agent());

      expect(named).toEqual(plain);
      expect(named.period).toEqual({ firstMonth: '2025-06', thisMonth: '2026-09', currentMonth: true, currentYear: true });
      expect(named.pace).not.toBeNull();
    });

    it.each([
      [{ month: '2026-10' }, 'month'],
      [{ year: '2027' }, 'year'],
      [{ month: '2025-05' }, 'month'],
      [{ year: '2024' }, 'year'],
      [{ month: '2026-08', year: '2026' }, 'year'],
    ])('P18.5-T11 AC-1 refuses %j 400, naming the field and the range there is', async (asked, field) => {
      await expect(wired.summary.read(agent(), undefined, asked)).rejects.toMatchObject({
        status: 400, code: 'VALIDATION_FAILED',
        details: { field, earliest: field === 'year' ? '2025' : '2025-06', latest: field === 'year' ? '2026' : '2026-09' },
      });
    });

    it('P18.5-T11 AC-1 reads nothing of another office’s month — the same member id there included', async () => {
      await wired.goals.save(agent(), plan());
      await production('2026-01', { APE: cell(170 * M) });
      await production('2026-08', { APE: cell(30 * M) });
      await production('2026-01', { APE: cell(900 * M) }, { kpmId: OTHER_KPM });
      await production('2026-08', { APE: cell(99 * M) }, { kpmId: OTHER_KPM });
      await day('2026-08-20', { SELL_SUBMISSION: 40 }, { kpmId: OTHER_KPM });

      const view = await wired.summary.read(agent(), undefined, { month: '2026-08' });

      expect(view.monthly.actualMinor).toBe(30 * M);
      expect(closings(view.activity.monthly)).toBe(0);
    });
  });

  describe('UI V1 (UI-054) — the day the page’s APE is valid for, the latest upload', () => {
    beforeEach(() => mongoose.connection.db!.collection('kpms').updateOne(
      { _id: new mongoose.Types.ObjectId(KPM) }, { $set: { createdAt: new Date('2025-06-01T00:00:00Z') } },
    ));
    let revision = 0;
    /** One import of a month's file, committed at an instant (or not standing at all). */
    const upload = (month: string, committedAt: string | null, { kpmId = KPM, status = 'committed' } = {}) => {
      revision += 1;
      return mongoose.connection.db!.collection('dataUploadBatches').insertOne({
        kpmId, month, status, filename: `0417-${month}.csv`, fileSha256: `sha-${revision}`, templateVersion: 1,
        encoding: 'utf-8', delimiter: ',', basedOnRevision: revision - 1, monthRevision: revision, rowCount: 1,
        writtenRowCount: 1, cellCount: 1, issueCount: 0, startedAt: committedAt ? new Date(committedAt) : new Date(),
        committedAt: committedAt ? new Date(committedAt) : null, committedBy: 'mem-owner', deletedAt: null,
      } as never);
    };

    it('UI-054 the month’s latest file standing, on the office’s day — 20:00 UTC on the 12th is the 13th in Jakarta', async () => {
      await upload('2026-09', '2026-09-02T03:00:00Z');
      await upload('2026-09', '2026-09-12T20:00:00Z');
      await upload('2026-09', '2026-09-14T01:00:00Z', { status: 'reverted' }); // stands for nothing
      await upload('2026-09', null, { status: 'pending' });
      await upload('2026-08', '2026-09-13T23:00:00Z'); // August's, uploaded later: the year's, not the month's

      const view = await wired.summary.read(agent());

      expect(view.uploadedOn).toEqual({ month: '2026-09-13', year: '2026-09-14' });
    });

    it('UI-054 none for the month yet: no date — the year still has last month’s', async () => {
      await upload('2026-08', '2026-09-03T02:00:00Z');

      const view = await wired.summary.read(agent());

      expect(view.uploadedOn).toEqual({ month: null, year: '2026-09-03' });
    });

    it('UI-054 a past month and a past year read their own files, never a later month’s', async () => {
      await upload('2025-12', '2026-01-05T02:00:00Z');
      await upload('2026-01', '2026-02-04T02:00:00Z');
      await upload('2026-08', '2026-09-03T02:00:00Z');
      await upload('2026-09', '2026-09-10T02:00:00Z');

      const august = await wired.summary.read(agent(), undefined, { month: '2026-08' });
      const lastYear = await wired.summary.read(agent(), undefined, { year: '2025' });

      expect(august.uploadedOn).toEqual({ month: '2026-09-03', year: '2026-09-03' });
      expect(lastYear.uploadedOn).toEqual({ month: '2026-01-05', year: '2026-01-05' });
    });

    it('UI-054 reads nothing of another office’s uploads', async () => {
      await upload('2026-09', '2026-09-13T02:00:00Z', { kpmId: OTHER_KPM });

      const view = await wired.summary.read(agent());

      expect(view.uploadedOn).toEqual({ month: null, year: null });
    });

    it('UI-054 a leader’s copy of a coachee’s Summary reads the office’s same date', async () => {
      await upload('2026-09', '2026-09-12T02:00:00Z');

      expect((await wired.summary.read(agent())).uploadedOn.month).toBe('2026-09-12');
      // The subject's Summary as a leader's read computes it, once `COACH` has resolved them (`of`).
      const copy = await wired.summary.of(owner(), { membershipId: ME, orgLevelCode: 'AGENT', self: false });
      expect(copy.uploadedOn.month).toBe('2026-09-12');
    });
  });

  it('refuses somebody with no membership — a Super Admin has no Summary of their own', async () => {
    await expect(wired.summary.read(RequestContext.platform('root'))).rejects.toMatchObject({ status: 403, code: 'TENANT_NO_MEMBERSHIP' });
  });
});
