import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { RateLimiter } from '@/modules/auth/rate-limiter';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import {
  buildCoachingOffice, KPM_A, KPM_B, ROSTER_NOW, ROSTER_TODAY, type CoachingOffice, type Who,
} from '../../../test/coaching-office';
import { BoostFacts } from './boost-facts';
import { IntentBoostAnswerer } from './intent-answerer';
import { TanyaBoostService } from './tanya-boost.service';

/**
 * **Tanya Boost across offices, on real rows** (P19.40-T3; ADR-0299 §5; R10 *"same data access as the user's role"*;
 * invariant §1): the readers Boost answers from are the ones the screens use — the Summary, the activity log, the Unit
 * Dashboard's people — over the coaching roster's two offices (`test/coaching-office.ts`): 0417 (KPM A) and 0555 (KPM B,
 * Lina the AB over Bayu). *Today* is Monday 14 September 2026, 10:00 in Jakarta.
 *
 * Rows filed under the other office with this office's membership ids are planted on both sides, so a read that lost its
 * `kpmId` would show them. KPM B's *submission saya* and *siapa belum lapor* answer B's own numbers and people only, and no
 * KPM A member is ever named, read or recorded there — nor a KPM B member in KPM A.
 */
describe('P19.40-T3 Tanya Boost across offices (service, tenancy)', () => {
  let wired: ReturnType<typeof configModule>;
  let office: CoachingOffice;
  let facts: BoostFacts;
  let boost: TanyaBoostService;
  const db = () => mongoose.connection.db!;

  const log = (kpmId: string, membershipId: string, entries: [code: string, count: number][]) => ({
    kpmId, membershipId, localDate: ROSTER_TODAY,
    entries: entries.map(([code, count]) => ({ activityTypeId: `t-${code}`, activityTypeCode: code, count })),
    totalCount: entries.reduce((sum, [, count]) => sum + count, 0),
    source: 'self', enteredByMembershipId: membershipId, version: 1, frozenAt: null, corrections: [], deletedAt: null,
  });
  const text = (answer: { lines: string[] }) => answer.lines.join('\n').toLowerCase();
  const namesOf = (who: readonly Who[]) => who.map((w) => office.name[w]);

  beforeAll(async () => {
    await startMongo();
    wired = configModule(ROSTER_NOW);
    await clearCollections();
    office = await buildCoachingOffice(wired);
    facts = new BoostFacts(
      new TenantDay(wired.kpms as never, wired.clock),
      // The catalogue, the tables and the training tree are company- and office-partitioned reads no team or own-number
      // answer reaches; their boundaries are their own modules' (`product-data`, `training`).
      { offeredProducts: async () => [] } as never,
      {} as never,
      { inForce: async () => null } as never,
      { tree: async () => [] } as never,
      wired.activityReadings,
      wired.leadReadings,
      wired.summary,
      wired.unitDashboard,
      wired.subjectReads,
    );
    boost = new TanyaBoostService(new IntentBoostAnswerer(facts), new RateLimiter(wired.clock as FixedClock));

    await db().collection('activityLogs').insertMany([
      // KPM B's own day: Lina logged two, one of them a *Submission polis*; Bayu nothing yet.
      log(KPM_B, office.id.B_AB, [['LEADS_CONTACTED', 1], ['SELL_SUBMISSION', 1]]),
      // Planted: KPM A rows under KPM B's people, and KPM B rows under KPM A's — each is never the other office's.
      log(KPM_A, office.id.B_AB, [['SELL_SUBMISSION', 9]]),
      log(KPM_A, office.id.B_AGENT, [['LEADS_CONTACTED', 7]]),
      log(KPM_B, office.id.AGUS, [['SELL_SUBMISSION', 5]]),
      log(KPM_B, office.id.RINA, [['LEADS_CONTACTED', 4]]),
    ]);
  }, 120_000);
  afterAll(stopMongo);

  it('R10 KPM B’s “submission saya” answers B’s own numbers — never a submission filed in KPM A under the same id', async () => {
    const lina = office.as('B_AB');
    const mine = await facts.mine(lina);
    expect(mine.activity.today).toBe(2);
    expect(mine.submission.logged).toBe(1);
    const answer = await boost.ask(lina, 'Submission saya bulan ini?');
    expect(answer.kind).toBe('numbers');
    expect(answer.lines.join('\n')).toContain(`**${mine.submission.logged} submission polis**`);
    expect(answer.lines.join('\n')).not.toContain('**9 submission polis**');
    // A *Submission polis* logged is never a closing: with no Phase 19.35 wired here, the closings are not there to read.
    expect(mine.closing.uploaded).toBeNull();
    expect((await boost.ask(lina, 'Closing saya bulan ini?')).lines).toEqual(['Closing Anda belum tersedia.']);
    // Her activity alone: KPM B's day, not KPM A's row under her id.
    expect((await facts.myActivity(lina)).counts.today).toBe(2);
  });

  it('Case 14 KPM B’s AB asks “siapa belum lapor”: B’s own people only — no KPM A member named, read or recorded', async () => {
    const lina = office.as('B_AB');
    const team = await facts.team(lina);
    expect(team?.people.map((p) => p.membershipId)).toEqual([office.id.B_AGENT]);
    // Bayu's KPM A row under his id is not his day in KPM B.
    expect(team?.people[0].today).toBeNull();

    const answer = await boost.ask(lina, 'Siapa di tim yang belum lapor?');
    expect(answer.kind).toBe('team');
    expect(text(answer)).toContain(office.name.B_AGENT.toLowerCase());
    const kpmA = (Object.keys(office.id) as Who[]).filter((w) => !w.startsWith('B_'));
    for (const name of namesOf(kpmA)) expect(text(answer)).not.toContain(name.toLowerCase());

    // The read is recorded (roles §3.5): Bayu, in KPM B — and nobody of KPM A, anywhere.
    const recorded = await db().collection('auditLog').find({ targetMembershipId: { $ne: null } }).toArray();
    expect(recorded.filter((row) => row.kpmId === KPM_B).map((row) => row.targetMembershipId)).toContain(office.id.B_AGENT);
    const subjects = recorded.filter((row) => row.kpmId === KPM_B).map((row) => String(row.targetMembershipId));
    for (const w of kpmA) expect(subjects).not.toContain(office.id[w]);
  });

  it('Case 14 KPM A’s Owner asks the same: KPM A’s people — never Lina or Bayu, whose KPM B rows stay there', async () => {
    const owner = office.as('OWNER');
    const team = await facts.team(owner);
    const ids = team!.people.map((p) => p.membershipId);
    expect(ids).not.toContain(office.id.B_AB);
    expect(ids).not.toContain(office.id.B_AGENT);
    expect(ids).toContain(office.id.AGUS);
    // Agus's KPM B row under his id is not his day in KPM A.
    expect(team!.people.find((p) => p.membershipId === office.id.AGUS)?.today).toBeNull();
    const answer = await boost.ask(owner, 'Siapa di tim yang belum lapor?');
    for (const name of namesOf(['B_AB', 'B_AGENT'])) expect(text(answer)).not.toContain(name.toLowerCase());
  });

  it('an agent of KPM B is declined the team in one line, offered B’s own day, and nobody is read', async () => {
    const bayu = office.as('B_AGENT');
    expect(await facts.team(bayu)).toBeNull();
    const answer = await boost.ask(bayu, 'Siapa di tim yang belum lapor?');
    expect(answer.kind).toBe('refusal');
    expect(answer.lines.join('\n')).toContain('**0**');
  });
});
