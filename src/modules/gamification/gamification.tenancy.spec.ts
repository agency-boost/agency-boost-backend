import mongoose from 'mongoose';
import { clearCollections, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import {
  buildGamificationOffice, gamificationModule, KPM_A, KPM_B, NOW, TODAY, type GamificationOffice, type GamificationWired,
} from '../../../test/gamification-office';

/**
 * **Points, the leaderboard and *Bintang KPM* across offices, on real rows** (P19.35; ADR-0294 §6, §7; invariant §1):
 * `test/gamification-office.ts`'s KPM A (0417) beside KPM B (0555, Bea alone) — *now* Thursday 26 November 2026, 15.00
 * WIB. Days filed under the other office with this office's membership ids are planted on both sides before the first
 * read, so a source read or a ledger settlement that lost its `kpmId` would move a number here. Neither office's board,
 * recognitions or streak ever names the other's people, and A's figures are exactly what the office alone earns.
 */
describe('P19.35 gamification across offices (service, tenancy)', () => {
  let wired: GamificationWired;
  let office: GamificationOffice;
  const db = () => mongoose.connection.db!;

  /** A day of activity filed in `kpmId` under `membershipId`, heavy enough that it could not hide in a total. */
  const planted = (kpmId: string, membershipId: string, localDate: string) => ({
    kpmId, membershipId, localDate, totalCount: 50,
    entries: [
      { activityTypeId: 't1', activityTypeCode: 'LEADS_CONTACTED', count: 20 },
      { activityTypeId: 't2', activityTypeCode: 'SELL_PRESENTATION', count: 20 },
      { activityTypeId: 't3', activityTypeCode: 'SELL_SUBMISSION', count: 10 },
    ],
    source: 'self', enteredByMembershipId: membershipId, version: 1, frozenAt: null, corrections: [], deletedAt: null,
  });

  beforeAll(async () => {
    await startMongo();
    wired = gamificationModule(NOW);
    await syncIndexes();
  }, 120_000);
  afterAll(stopMongo);

  beforeEach(async () => {
    wired.clock.set(NOW);
    await clearCollections();
    office = await buildGamificationOffice(wired);
    const { RINA, BUDI, BEA } = office.people;
    await db().collection('activityLogs').insertMany([
      // KPM B rows under KPM A's people — on a day they did not log in A — and a KPM A row under Bea's, on a day she
      // did not log in B.
      planted(KPM_B, RINA.id, TODAY),
      planted(KPM_B, BUDI.id, TODAY),
      planted(KPM_A, BEA.id, '2026-01-15'),
    ]);
  }, 60_000);

  it('KPM A’s board is A’s own: the office alone’s points, never Bea, never a KPM B day under A’s ids', async () => {
    const board = await wired.service.leaderboard(office.as('RINA'), { period: 'month' });
    expect(board.rows.map((r) => [r.rank, r.name, r.points])).toEqual([
      [1, 'Agus Prasetyo', 26 + 26 * 15 + 40], [2, 'Sari Puspita', 35], [3, 'Rina Wijaya', 29],
      [4, 'Budi Santoso', 21], [5, 'Wilson Tanoto', 1],
    ]);
    const recognitions = await wired.service.recognitions(office.as('AGUS'));
    expect(JSON.stringify(recognitions)).not.toContain('Bea Lestari');
    const streak = await wired.service.streak(office.as('AGUS'), {});
    expect(JSON.stringify(streak)).not.toContain('Bea Lestari');
  });

  it('KPM B reads its own office only: Bea alone, none of A’s people, and A’s KPM row under her id is not hers', async () => {
    const bea = office.as('BEA');
    const board = await wired.service.leaderboard(bea, { period: 'month' });
    expect(board.rows.map((r) => r.name)).toEqual(['Bea Lestari']);
    const before = board.rows[0].points;
    const recognitions = await wired.service.recognitions(bea);
    expect(recognitions.naikTier.people.map((p: { name: string }) => p.name)).toEqual(['Bea Lestari']);
    for (const name of ['Agus Prasetyo', 'Sari Puspita', 'Rina Wijaya', 'Budi Santoso', 'Wilson Tanoto']) {
      expect(JSON.stringify(recognitions)).not.toContain(name);
      expect(JSON.stringify(await wired.service.streak(bea, {}))).not.toContain(name);
    }
    // Reading A first settles A's ledger; B's board does not move for it.
    await wired.service.leaderboard(office.as('AGUS'), { period: 'month' });
    expect((await wired.service.leaderboard(bea, { period: 'month' })).rows[0].points).toBe(before);
  });

  it('each office’s ledger is settled from that office’s rows alone: no day of one office earns a point in the other', async () => {
    await wired.service.leaderboard(office.as('AGUS'), { period: 'month' });
    await wired.service.leaderboard(office.as('BEA'), { period: 'month' });
    const ledger = db().collection('pointLedger');
    const days = async (kpmId: string, membershipId: string) =>
      (await ledger.distinct('localDate', { kpmId, membershipId, source: { $in: ['activity_day', 'sales_meeting'] } })).sort();
    // KPM A's ledger names Bea only for the row filed in A — none of her sixty days in B.
    expect(await days(KPM_A, office.people.BEA.id)).toEqual(['2026-01-15']);
    // KPM B's names Rina and Budi only for the rows filed in B — none of their days in A …
    expect(await days(KPM_B, office.people.RINA.id)).toEqual([TODAY]);
    expect(await days(KPM_B, office.people.BUDI.id)).toEqual([TODAY]);
    // … and KPM A's holds nothing of theirs on the day only B has.
    expect(await ledger.countDocuments({ kpmId: KPM_A, membershipId: office.people.RINA.id, localDate: TODAY })).toBe(0);
    expect(await ledger.countDocuments({ kpmId: KPM_A, membershipId: office.people.BUDI.id, localDate: TODAY })).toBe(0);
  });
});
