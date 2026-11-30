import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import type { UnitDashboardView, UnitGroup, UnitRow } from '@/modules/unit-dashboard/unit-dashboard.service';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import { seedDemo } from '../demo';

const RUN_MS = 240_000;
const M = 1_000_000 * 100;
const quiet = () => undefined;
const col = (name: string) => mongoose.connection.db!.collection(name);
const rowsOf = (g: UnitGroup): UnitRow[] => [g.head, ...g.members, ...g.units.flatMap(rowsOf)];
const everyRow = (view: UnitDashboardView): UnitRow[] => [...view.yourUnit.rows, ...view.units.flatMap(rowsOf)];
/** The seed's year: the run's, in Jakarta (10:00 on 8 October 2026). */
const thisYear = () => '2026';

/** The account's live membership in office 0417, as a signed-in context. */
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
 * **P19.1-T4 AC-15 — the member's own estimate, seeded** (UI-157; ADR-0195): Raka holds an estimate and no upload, and
 * Rina's estimate was replaced by the office's files — each read back through the services the screens call.
 */
describe('P19.1-T4 AC-15 the estimate seed — a run at 10:00 on 8 October 2026 in Jakarta', () => {
  const clock = new FixedClock(new Date('2026-10-08T03:00:00Z'));
  let wired: ReturnType<typeof configModule>;

  beforeAll(async () => {
    await startMongo();
    await clearCollections();
    await seedDemo({ clock, log: quiet });
    wired = configModule(clock.now());
    await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
  }, RUN_MS);
  afterAll(stopMongo);

  it('P19.33-T1 AC-1 Raka: his own number and no upload — his Summary and Satria’s dashboard read it, belum diunggah (R3)', async () => {
    const raka = await as('raka@kpm0417.test');
    const summary = await wired.summary.read(raka);
    expect(summary.yearly).toMatchObject({ actualMinor: 120 * M, production: 'estimate', source: { provenance: 'self_reported' } });
    // Nothing uploaded for his month either: what it shows is the month's own figure he typed (P19.11-T4, below).
    expect(summary.monthly.realised).toMatchObject({ source: 'manual', uploaded: false });

    const satria = await as('satria@kpm0417.test');
    const year = await wired.unitDashboard.read(satria, { period: 'year' });
    const row = everyRow(year).find((r) => r.membershipId === raka.membershipId)!;
    expect(row.goal).toMatchObject({ actualMinor: 120 * M, achievedApe: { minor: 120 * M, source: 'own', uploaded: false } });
  });

  it('P19.1-T4 AC-15 Rina: the office’s files replaced her estimate, and her Summary can say when', async () => {
    const rina = await as('rina@kpm0417.test');
    const summary = await wired.summary.read(rina);
    expect(summary.yearly.production).toBe('official');
    expect(summary.estimateReplaced).toEqual({ uploadedOn: summary.uploadedOn.year });
    expect(summary.uploadedOn.year).not.toBeNull();
  });

  it('P19.8-T5 AC-8 P19.33-T1 Pandu typed over his upload after the office’s latest file: every screen reads his figure (R3)', async () => {
    const pandu = await as('pandu@kpm0417.test');
    const goal = await wired.goals.readOrDefaults(pandu, thisYear());
    expect(goal.achieved).toEqual({ minor: 60 * M, provenance: 'self_reported', month: null });
    expect(goal.official).toMatchObject({ provenance: expect.stringMatching(/^(imported|corrected)$/) });
    expect(goal.official!.minor).toBeGreaterThan(0);
    const summary = await wired.summary.read(pandu);
    expect(summary.yearly).toMatchObject({ actualMinor: 60 * M, production: 'estimate' });
    expect(summary.estimateReplaced).toBeNull();

    const satria = await as('satria@kpm0417.test');
    const year = await wired.unitDashboard.read(satria, { period: 'year' });
    const row = everyRow(year).find((r) => r.membershipId === pandu.membershipId)!;
    expect(row.goal).toMatchObject({ actualMinor: 60 * M, achievedApe: { minor: 60 * M, source: 'own', uploaded: true, edited: true } });
    expect(row.goal.achievedApe).toEqual(goal.achievedApe);
  });

  it('P19.8-T5 AC-8 Rina typed before the office’s files: they replaced her figure, which stays stored', async () => {
    const rina = await as('rina@kpm0417.test');
    const goal = await wired.goals.readOrDefaults(rina, thisYear());
    expect(goal.apeAchievedMinor).toBeGreaterThan(0);
    expect(goal.achieved.provenance).not.toBe('self_reported');
    expect(goal.official).toMatchObject({ minor: goal.achieved.minor });
  });

  /*
   * **P19.11-T4 — a month's APE typed over the upload, and one with none** (UX-12; UXQ2's default): Dewi's login shows
   * *Diubah manual* over October's upload, with *Kembalikan ke data unggahan*; Raka's over nothing, *Belum diunggah*
   * underneath. Agus, the demo AB, holds no plan this year (I-406), so his Summary has no card to type on.
   */
  it('P19.11-T4 AC-5 Dewi typed this month’s APE over the upload: her Summary reads it, with the upload beneath it', async () => {
    const dewi = await as('dewi@kpm0417.test');
    const summary = await wired.summary.read(dewi);
    expect(summary.month).toBe('2026-10');
    expect(summary.monthly).toMatchObject({
      actualMinor: 72.5 * M, production: 'estimate', withoutProduction: null,
      source: { provenance: 'self_reported', month: '2026-10' },
      realised: { source: 'manual', uploaded: true, manual: { minor: 72.5 * M } },
    });
    // The gap and the policies are worked out from her figure, against the month's own target.
    expect(summary.monthly.gapMinor).toBe(summary.monthly.targetMinor! - 72.5 * M);
  });

  it('P19.11-T4 AC-5 Raka typed this month’s APE with nothing uploaded: no upload beneath it, so clearing is Belum diunggah', async () => {
    const raka = await as('raka@kpm0417.test');
    const summary = await wired.summary.read(raka);
    expect(summary.monthly).toMatchObject({
      actualMinor: 18.5 * M, realised: { source: 'manual', uploaded: false, manual: { minor: 18.5 * M } },
    });
  });

  it('P19.33-T1 AC-1 both reach Satria’s and Agus’s Unit Dashboard: the month is the member’s own number (R3)', async () => {
    const dewi = await as('dewi@kpm0417.test');
    const raka = await as('raka@kpm0417.test');
    // *Bulan ini* asked for: the dashboard opens on *Tahun ini* since ADR-0271 §1 (P19.18-T1 AC-1).
    const agusMonth = await wired.unitDashboard.read(await as('agus@kpm0417.test'), { period: 'month' });
    expect(everyRow(agusMonth).find((r) => r.membershipId === dewi.membershipId)!.goal.actualMinor).toBe(72.5 * M);
    const satriaMonth = await wired.unitDashboard.read(await as('satria@kpm0417.test'), { period: 'month' });
    expect(everyRow(satriaMonth).find((r) => r.membershipId === raka.membershipId)!.goal)
      .toMatchObject({ actualMinor: 18.5 * M, achievedApe: { uploaded: false } });
    // Two plans hold a month typed over the upload, Dewi's and Raka's — on the plan, never in the office's rows.
    expect(await col('goals').countDocuments({ 'apeByMonth.2026-10': { $exists: true } })).toBe(2);
  });

  it('P19.33-T6 AC-1 Rina’s checklist carries the admin’s Grow 1, 2, 3, 4 as Baru, and Pruprosper reads Mulai for her', async () => {
    const rina = await as('rina@kpm0417.test');
    const view = await wired.activationProgress.mine(rina) as unknown as { aspects: { items: { code: string; addedAt: string | null }[] }[] };
    const grow = view.aspects.flatMap((a) => a.items).find((i) => i.code === 'GROW_1234');
    expect(grow?.addedAt).not.toBeNull();
    const chasing = await wired.campaignAgent.chasing(rina, undefined);
    expect(chasing.campaigns.find((c) => c.code === 'PRUPROSPER')).toMatchObject({ phase: 'upcoming', runs: expect.stringMatching(/^(From|Mulai) 1 /) });
  });

  it('P19.1-T4 AC-15 a second run changes neither', async () => {
    const before = await col('goals').find({ apeAchievedTypedAt: { $ne: null } }).project({ _id: 1, apeAchievedMinor: 1, apeAchievedTypedAt: 1 }).toArray();
    // P19.11-T4: nor the months typed over the upload.
    const months = await col('goals').find({ 'apeByMonth.2026-10': { $exists: true } }).project({ _id: 1, apeByMonth: 1 }).toArray();
    await seedDemo({ clock, log: quiet });
    const after = await col('goals').find({ apeAchievedTypedAt: { $ne: null } }).project({ _id: 1, apeAchievedMinor: 1, apeAchievedTypedAt: 1 }).toArray();
    expect(after).toEqual(before);
    expect(await col('goals').find({ 'apeByMonth.2026-10': { $exists: true } }).project({ _id: 1, apeByMonth: 1 }).toArray()).toEqual(months);
  }, RUN_MS);
});
