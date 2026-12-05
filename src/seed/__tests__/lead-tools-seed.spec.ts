import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { up as cleanup } from '@/migrations/0086-product-less-drafts';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { seedLeadToolsFixture } from '../lead-tools-fixture';
import { seedPremiumTablesFixture } from '../premium-tables-fixture';

const col = (name: string) => mongoose.connection.db!.collection(name);
const PRU = '66f0000000000000000000c1';
const ROOT = '66f0000000000000000000e1';
const KPM = '66f0000000000000000000a1';
const RINA = 'mem-rina';

const CODES = ['PRUCINTA', 'PRUFUTURE', 'PRUHERITAGE_SYARIAH', 'PRUANUGERAH', 'PRUWELL_MEDICAL', 'PRUCRITICAL_AMANAH', 'PRUCRITICAL_BENEFIT_88'];
const NAMES: Record<string, string> = {
  PRUCINTA: 'PRUCinta', PRUFUTURE: 'PRUFuture', PRUHERITAGE_SYARIAH: 'PRUHeritage Syariah', PRUANUGERAH: 'PRUAnugerah',
  PRUWELL_MEDICAL: 'PRUWell Medical', PRUCRITICAL_AMANAH: 'PRUCritical Amanah', PRUCRITICAL_BENEFIT_88: 'PRUCritical Benefit 88',
};

/**
 * **P19.43-T4 AC-1 — the lead card's document icon and its sheet, seeded** (`lead-tools-fixture.ts`; ADR-0303): MICHAEL
 * with an analysis and five proposals (*Lihat semua (5)*), ALIF with a proposal only, JONI with an analysis only, SALIM
 * and SITI with neither; each save and send a *Riwayat* line; MICHAEL's empty draft on a fresh database, which 0086
 * removes and the seed never writes again.
 */
describe('P19.43 the lead tools, seeded', () => {
  const clock = new FixedClock(new Date('2026-12-05T03:00:00Z'));

  beforeAll(startMongo);
  afterAll(stopMongo);
  beforeEach(async () => {
    await clearCollections();
    await col('products').insertMany(CODES.map((code, i) => ({
      _id: new mongoose.Types.ObjectId(), companyId: PRU, code, name: NAMES[code], channel: 'conventional', category: 'life',
      kind: 'base', currencies: ['IDR'], calcType: 'up_premium', lifecycle: 'active', deletedAt: null, version: 1, sortOrder: i,
      offered: true, proposalFields: [], payTerms: [], frequencies: [],
    })));
    // Ibu Kartika Dewanti's seeded analysis (`fna-fixture.ts`): the record MICHAEL's and JONI's are copied from.
    const kartika = new mongoose.Types.ObjectId();
    await col('leads').insertOne({ _id: kartika, kpmId: KPM, ownerMembershipId: RINA, name: 'Ibu Kartika Dewanti', type: 'sales', deletedAt: null });
    await col('fnaAnalyses').insertOne({
      kpmId: KPM, ownerMembershipId: RINA, leadId: String(kartika), answers: { client: { age: 42, gender: 'female' } }, plan: {},
      result: { ladder: { done: [false, false, false, false, false], reached: 0, focus: 1 } }, patokan: {}, savedAt: clock.now(),
      version: 1, deletedAt: null,
    });
    await seedPremiumTablesFixture({ clock, companyId: PRU, superAdminUserId: ROOT, kpmId: KPM, rina: RINA, budi: 'mem-budi' });
  });

  const seed = () => seedLeadToolsFixture({ clock, companyId: PRU, kpm0417: KPM, rina: RINA });
  const lead = async (name: string) => (await col('leads').findOne({ kpmId: KPM, name }))!;
  const live = async (name: string) => col('proposals').find({ leadId: String((await lead(name))._id), deletedAt: null }).toArray();

  it('P19.43-T4 AC-1 writes the five leads, MICHAEL’s five proposals and analysis, ALIF’s, JONI’s — once', async () => {
    expect(await seed()).toMatchObject({ leads: 5, proposals: 6, analyses: 2 });
    const michael = await lead('MICHAEL');
    expect(michael).toMatchObject({ type: 'sales', statusCode: 'NOT_YET_APPROACHED', nextActionNote: 'Follow up', clientAnswers: { age: 36, gender: 'male', smoker: false } });
    const withProduct = (await live('MICHAEL')).filter((p) => (p.items ?? []).length > 0);
    expect(withProduct).toHaveLength(5);
    expect(withProduct.filter((p) => p.sentAt)).toHaveLength(1);
    // Priced by the table in force: PRUCinta, 36, 500 jt a year (the package's own example).
    const yearly = withProduct.find((p) => p.items[0].payFrequency === 'annual')!;
    expect(yearly.items[0]).toMatchObject({ premium: { amountMinor: 6_138_000_00 } });
    expect(await col('fnaAnalyses').countDocuments({ leadId: String(michael._id) })).toBe(1);

    expect((await live('ALIF')).map((p) => p.status)).toEqual(['done']);
    expect(await col('fnaAnalyses').countDocuments({ leadId: String((await lead('ALIF'))._id) })).toBe(0);
    expect(await live('JONI')).toHaveLength(0);
    expect(await col('fnaAnalyses').countDocuments({ leadId: String((await lead('JONI'))._id) })).toBe(1);
    for (const name of ['SALIM', 'SITI']) {
      expect(await live(name)).toHaveLength(0);
      expect(await col('fnaAnalyses').countDocuments({ leadId: String((await lead(name))._id) })).toBe(0);
    }
    expect((await lead('SITI')).type).toBe('recruitment');

    expect(await seed()).toMatchObject({ leads: 0, proposals: 0, analyses: 0 });
    expect(await col('leads').countDocuments({ kpmId: KPM, name: 'MICHAEL' })).toBe(1);
  });

  it('P19.43-T4 AC-1 writes each save and send into Riwayat — and no line twice on a second run', async () => {
    await seed();
    await seed();
    const kinds = (notes: { kind: string }[]) => notes.map((n) => n.kind).sort();
    expect(kinds((await lead('MICHAEL')).historyNotes)).toEqual([
      'fna_saved', 'proposal_made', 'proposal_made', 'proposal_made', 'proposal_made', 'proposal_made', 'proposal_sent',
    ]);
    expect(kinds((await lead('ALIF')).historyNotes)).toEqual(['proposal_made', 'proposal_sent']);
    expect(kinds((await lead('JONI')).historyNotes)).toEqual(['fna_saved']);
    expect((await lead('SALIM')).historyNotes).toEqual([]);
  });

  it('P19.43-T3 AC-3 a fresh database holds MICHAEL’s empty draft once; 0086 removes it and the seed never brings it back', async () => {
    await seed();
    const michael = String((await lead('MICHAEL'))._id);
    const productLess = async () => col('proposals').countDocuments({ leadId: michael, items: { $size: 0 }, deletedAt: null });
    expect(await productLess()).toBe(1);
    expect(await cleanup(mongoose.connection.db as mongoose.mongo.Db, clock.now())).toMatchObject({ deleted: 1 });
    await seed();
    expect(await productLess()).toBe(0);
  });
});
