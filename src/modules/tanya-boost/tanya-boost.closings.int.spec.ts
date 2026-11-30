import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { RateLimiter } from '@/modules/auth/rate-limiter';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { clearCollections, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import {
  buildGamificationOffice, gamificationModule, KPM_A, KPM_B, NOW, TODAY, type GamificationOffice, type GamificationWired,
  type GamWho,
} from '../../../test/gamification-office';
import { BoostFacts } from './boost-facts';
import { GamificationBoostPoints } from './boost-points';
import { IntentBoostAnswerer } from './intent-answerer';
import { TanyaBoostService } from './tanya-boost.service';

/** What the Summary would say this month: 7 *Submission polis* logged against 3 policies to close, APE Rp 34 Jt. */
const SUMMARY = {
  activity: { monthly: { targets: [{ key: 'closings', logged: 7, target: 3 }] } },
  monthly: { achievedApe: { minor: 34_000_000_00 }, targetMinor: null },
  yearly: { achievedApe: { minor: 120_000_000_00 }, targetMinor: 240_000_000_00 },
  goal: { set: true },
};

/**
 * **Tanya Boost's *closing* is the app's closing** (the browser walk of Phases 19.32–19.41, finding 1; R5, R8; OD-533;
 * invariant §8). Agus asked *"Closing saya bulan ini?"* and was told *0 closing* — the *Submission polis* he had logged —
 * while *Pencapaian* listed *Closing (dari unggahan KPM) ×3*. Boost now reads the closings Phase 19.35 counts: the
 * policies the office's production upload named, dated by the upload.
 *
 * On `test/gamification-office.ts`'s office (*now* Thursday 26 November 2026, 15.00 WIB): the October file, committed on
 * 5 November, gives Agus 2 policies; Budi reported 3 himself (no closing). The Summary is doubled to say 7 submissions
 * logged, so a closing read from it would show. The gamification reads are the real ones.
 */
describe('Tanya Boost’s closing and Pencapaian agree (walk 19.41, finding 1)', () => {
  let wired: GamificationWired;
  let office: GamificationOffice;
  let facts: BoostFacts;
  let boost: TanyaBoostService;
  const as = (who: GamWho): RequestContext => office.as(who);

  beforeAll(async () => {
    await startMongo();
    wired = gamificationModule(NOW);
    await syncIndexes();
    await clearCollections();
    office = await buildGamificationOffice(wired);
    facts = new BoostFacts(
      new TenantDay(wired.models.kpms as never, wired.clock),
      { offeredProducts: async () => [] } as never,
      {} as never,
      { inForce: async () => null } as never,
      { tree: async () => [] } as never,
      { perPersonPerDay: async () => new Map() } as never,
      { ownOpenOf: async () => 0 } as never,
      { read: async () => SUMMARY } as never,
      {} as never,
      { recordMany: async () => undefined } as never,
      new GamificationBoostPoints(wired.service),
    );
    boost = new TanyaBoostService(new IntentBoostAnswerer(facts), new RateLimiter(wired.clock as FixedClock));
  }, 120_000);

  afterAll(stopMongo);

  /** *Riwayat*'s closings dated this month: what *Pencapaian* lists as *Closing (dari unggahan KPM) ×n*. */
  const pencapaianClosings = async (who: GamWho): Promise<number> => {
    const month = TODAY.slice(0, 7);
    let total = 0;
    let before: string | undefined;
    // *Hari sebelumnya*, page by page, back past the month's 1st.
    for (;;) {
      const page = await wired.service.history(as(who), before ? { before } : {});
      total += page.days
        .filter((d) => d.date.slice(0, 7) === month)
        .flatMap((d) => d.rows)
        .filter((r) => r.source === 'closing')
        .reduce((n, r) => n + r.count, 0);
      if (!page.nextBefore || page.nextBefore < `${month}-01`) return total;
      before = page.nextBefore;
    }
  };

  it('Agus: Tanya says the closings Pencapaian lists — 2, from the office’s upload — never the 7 submissions logged', async () => {
    const shown = await pencapaianClosings('AGUS');
    expect(shown).toBe(2);
    const answer = await boost.ask(as('AGUS'), 'Closing saya bulan ini?');
    expect(answer).toEqual({
      kind: 'numbers',
      lines: [`**${shown} closing** bulan ini · APE **Rp 34 Jt**.`, 'Target 3. Kurang **1**.'],
      source: 'Data Anda · Unggahan KPM · 26 Nov 2026',
      link: { href: '/summary', label: 'Buka Summary' },
    });
  });

  it('and Bintang KPM’s Closing terbanyak counts the same rows for him', async () => {
    const { recognitions } = await wired.service.recognitions(as('AGUS'));
    const most = recognitions.find((r) => r.code === 'MOST_CLOSINGS')!;
    expect(most.winner?.membershipId).toBe(office.people.AGUS.id);
    expect(most.value).toBe((await wired.service.closingsThisMonth(as('AGUS'))).count);
  });

  it('Budi reported 3 policies himself: no closing in Pencapaian, none in Tanya — his submissions stay submissions', async () => {
    expect(await pencapaianClosings('BUDI')).toBe(0);
    expect((await boost.ask(as('BUDI'), 'closing saya bulan ini')).lines[0]).toBe('**0 closing** bulan ini · APE **Rp 34 Jt**.');
    expect((await boost.ask(as('BUDI'), 'submission saya bulan ini')).lines[0]).toBe('**7 submission polis** bulan ini.');
  });

  it('counts KPM A’s closings only: a closing row filed in KPM B under Agus’s id is never his in KPM A', async () => {
    await mongoose.connection.db!.collection('pointLedger').insertOne({
      kpmId: KPM_B, membershipId: office.people.AGUS.id, source: 'closing', sourceKey: 'closing:2026-10:9', points: 20,
      localDate: TODAY, year: 2026, refId: null, detail: '2026-10', earnedAt: NOW, voidedAt: null, deletedAt: null,
    });
    expect((await wired.service.closingsThisMonth(as('AGUS'))).count).toBe(2);
    expect((await boost.ask(as('AGUS'), 'Closing saya bulan ini?')).lines[0]).toContain('**2 closing**');
    // And nothing of KPM A's file is KPM B's: Bea there has none.
    expect(as('BEA').kpmId).toBe(KPM_B);
    expect(as('AGUS').kpmId).toBe(KPM_A);
    expect((await wired.service.closingsThisMonth(as('BEA'))).count).toBe(0);
  });
});
