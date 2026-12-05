import mongoose from 'mongoose';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { seedPushSettingsFixture } from '../push-settings-fixture';

const col = (name: string) => mongoose.connection.db!.collection(name);
const KPM = '66f0000000000000000000a1';
const PEOPLE = { rina: { membershipId: '66f0000000000000000000f1' }, agus: { membershipId: '66f0000000000000000000f2' } };

/** **P19.41-T4 AC-1 — *Profil › Notifikasi*'s demo** (`push-settings-fixture.ts`): one switch off, quiet hours off, once. */
describe('P19.41-T4 AC-1 the push settings seed', () => {
  beforeAll(startMongo);
  afterAll(stopMongo);
  beforeEach(clearCollections);

  it('writes Rina’s Kontes & streak off and Agus’s quiet hours off, and no subscription', async () => {
    expect((await seedPushSettingsFixture({ kpmId: KPM, people: PEOPLE })).written).toBe(2);
    const rows = await col('pushSettings').find({ kpmId: KPM }).sort({ membershipId: 1 }).toArray();
    expect(rows.map((r) => [r.membershipId, r.off, r.quietHours])).toEqual([
      [PEOPLE.rina.membershipId, ['contest'], true],
      [PEOPLE.agus.membershipId, [], false],
    ]);
    expect(await col('pushSubscriptions').countDocuments()).toBe(0);
  });

  it('writes nothing on a second run, and keeps a choice made since', async () => {
    await seedPushSettingsFixture({ kpmId: KPM, people: PEOPLE });
    await col('pushSettings').updateOne({ membershipId: PEOPLE.rina.membershipId }, { $set: { off: [] } });
    expect((await seedPushSettingsFixture({ kpmId: KPM, people: PEOPLE })).written).toBe(0);
    expect((await col('pushSettings').findOne({ membershipId: PEOPLE.rina.membershipId }))!.off).toEqual([]);
  });
});
