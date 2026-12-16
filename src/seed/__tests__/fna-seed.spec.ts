import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { seedObjectId } from '../coaching-fixture';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { FNA_PROFILES, KARTIKA_FNA_ANSWERS, seedFnaFixture } from '../fna-fixture';

const col = (name: string) => mongoose.connection.db!.collection(name);
const KPM = '66f0000000000000000000a1';
const RINA = '66f0000000000000000000f1';

/**
 * **P19.39-T4 AC-1, P19.44-T7 AC-1 — the Financial Needs Analysis' demo** (`fna-fixture.ts`): Ibu Kartika Dewanti, Rina's
 * lead in 0417, holds the 2 Dec stop motion's analysis on P0's answers, saved three days before the seed's day; the six
 * acceptance profiles and Stefan Kurniawan are Rina's leads, each with a saved analysis; a second run writes nothing.
 */
describe('P19.44-T7 AC-1 the Financial Needs Analysis seed', () => {
  const clock = new FixedClock(new Date('2026-12-05T03:00:00Z'));

  beforeAll(startMongo);
  afterAll(stopMongo);
  beforeEach(clearCollections);

  async function kartikaLead() {
    const { insertedId } = await col('leads').insertOne({ kpmId: KPM, ownerMembershipId: RINA, name: 'Ibu Kartika Dewanti', type: 'sales', deletedAt: null });
    return String(insertedId);
  }

  it('saves KARTIKA on P0’s answers (Umur 43, Karyawan, tanggungan, KPR 3 jt sisa 12 th) and the stop motion’s new numbers, three days ago', async () => {
    const leadId = await kartikaLead();
    const out = await seedFnaFixture({ clock, kpm0417: KPM, rina: RINA });
    expect(out.saved).toBe(1 + FNA_PROFILES.length);
    const row = await col('fnaAnalyses').findOne({ kpmId: KPM, leadId });
    expect(row).toMatchObject({ ownerMembershipId: RINA, version: 1, deletedAt: null, answers: KARTIKA_FNA_ANSWERS });
    expect(row?.answers.client).toMatchObject({ age: 43, job: 'employee', dependants: true });
    expect(row?.answers.cashflow.installments.mortgage).toEqual({ amountMinor: 3 * 100_000_000, debtMinor: 432 * 100_000_000 });
    expect(row?.savedAt).toEqual(new Date('2026-12-02T03:00:00Z'));
    expect(row?.result).toMatchObject({ ladder: { focus: 2 }, emergency: { gapJt: 0 }, protection: { needJt: 5.9 }, pension: { monthlyJt: 13.8 }, strategy: { target: 4, addJt: 28.9 } });
  });

  it('the six acceptance profiles and Stefan Kurniawan: a lead of Rina’s each, with a saved analysis', async () => {
    await seedFnaFixture({ clock, kpm0417: KPM, rina: RINA });
    for (const profile of FNA_PROFILES) {
      const lead = await col('leads').findOne({ _id: new mongoose.Types.ObjectId(seedObjectId('fna-fixture', 'lead', KPM, profile.key)) });
      expect([profile.key, lead?.name, lead?.ownerMembershipId]).toEqual([profile.key, profile.name, RINA]);
      expect(await col('fnaAnalyses').countDocuments({ kpmId: KPM, leadId: String(lead!._id) })).toBe(1);
    }
    const budi = await col('fnaAnalyses').findOne({ leadId: seedObjectId('fna-fixture', 'lead', KPM, 'budi') });
    expect(budi?.result.cashflow).toMatchObject({ spareJt: -1, fix: { minus: true } });
    const dewi = await col('fnaAnalyses').findOne({ leadId: seedObjectId('fna-fixture', 'lead', KPM, 'dewi') });
    expect(dewi?.result.emergency).toMatchObject({ extraJt: 111 });
    const stefan = await col('fnaAnalyses').findOne({ leadId: seedObjectId('fna-fixture', 'lead', KPM, 'stefan') });
    expect(stefan?.plan.emergencyMove).toBe('goals');
  });

  it('re-seeds the 19.39 seed’s own KARTIKA record in place on P0’s answers; keeps one a walk saved', async () => {
    const leadId = await kartikaLead();
    const id = new mongoose.Types.ObjectId(seedObjectId('fna-fixture', 'record', KPM, leadId));
    await col('fnaAnalyses').insertOne({ _id: id, kpmId: KPM, leadId, ownerMembershipId: RINA, answers: { client: { age: 42, selfEmployed: false } }, version: 1, deletedAt: null });
    await seedFnaFixture({ clock, kpm0417: KPM, rina: RINA });
    expect(await col('fnaAnalyses').findOne({ _id: id })).toMatchObject({ version: 2, answers: { client: { age: 43, job: 'employee' } } });
    // A second run: the record now has a Pekerjaan — it is kept as it is.
    await seedFnaFixture({ clock, kpm0417: KPM, rina: RINA });
    expect((await col('fnaAnalyses').findOne({ _id: id }))?.version).toBe(2);
  });

  it('writes nothing on a second run; without KARTIKA’s lead the profiles are still seeded', async () => {
    await seedFnaFixture({ clock, kpm0417: KPM, rina: RINA });
    expect(await col('fnaAnalyses').countDocuments()).toBe(FNA_PROFILES.length);
    await kartikaLead();
    await seedFnaFixture({ clock, kpm0417: KPM, rina: RINA });
    await seedFnaFixture({ clock, kpm0417: KPM, rina: RINA });
    expect(await col('fnaAnalyses').countDocuments()).toBe(FNA_PROFILES.length + 1);
    expect(await col('leads').countDocuments()).toBe(FNA_PROFILES.length + 1);
  });
});
