import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { KARTIKA_FNA_ANSWERS, seedFnaFixture } from '../fna-fixture';

const col = (name: string) => mongoose.connection.db!.collection(name);
const KPM = '66f0000000000000000000a1';
const RINA = '66f0000000000000000000f1';

/**
 * **P19.39-T4 AC-1 — the Financial Needs Analysis' demo** (`fna-fixture.ts`): Ibu Kartika Dewanti, Rina's lead in 0417,
 * holds the stop motion's analysis, saved three days before the seed's day — the card's pill and the result to reopen;
 * a second run writes nothing; no lead, nothing.
 */
describe('P19.39-T4 AC-1 the Financial Needs Analysis seed', () => {
  const clock = new FixedClock(new Date('2026-11-30T03:00:00Z'));

  beforeAll(startMongo);
  afterAll(stopMongo);
  beforeEach(clearCollections);

  async function lead() {
    const { insertedId } = await col('leads').insertOne({ kpmId: KPM, ownerMembershipId: RINA, name: 'Ibu Kartika Dewanti', type: 'sales', deletedAt: null });
    return String(insertedId);
  }

  it('saves the stop motion’s answers and result on Rina’s Ibu Kartika Dewanti, three days ago', async () => {
    const leadId = await lead();
    expect((await seedFnaFixture({ clock, kpm0417: KPM, rina: RINA })).saved).toBe(1);
    const row = await col('fnaAnalyses').findOne({ kpmId: KPM, leadId });
    expect(row).toMatchObject({ ownerMembershipId: RINA, version: 1, deletedAt: null, answers: KARTIKA_FNA_ANSWERS });
    expect(row?.savedAt).toEqual(new Date('2026-11-27T03:00:00Z'));
    expect(row?.result).toMatchObject({ ladder: { focus: 1 }, emergency: { gapJt: 38 }, strategy: { addJt: 2.7 } });
  });

  it('writes nothing on a second run, nor without the lead', async () => {
    await seedFnaFixture({ clock, kpm0417: KPM, rina: RINA });
    expect(await col('fnaAnalyses').countDocuments()).toBe(0);
    await lead();
    await seedFnaFixture({ clock, kpm0417: KPM, rina: RINA });
    await seedFnaFixture({ clock, kpm0417: KPM, rina: RINA });
    expect(await col('fnaAnalyses').countDocuments()).toBe(1);
  });
});
