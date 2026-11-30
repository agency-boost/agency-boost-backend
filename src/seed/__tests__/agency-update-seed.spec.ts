import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { isNew } from '@/modules/agency-updates/agency-updates.service';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { StubStorage } from '../../../test/stub-storage';
import { AGENCY_UPDATE_SEED, seedAgencyUpdateFixture } from '../agency-update-fixture';

const col = (name: string) => mongoose.connection.db!.collection(name);
const KPM = '66f0000000000000000000a1';
const PEOPLE = {
  agus: { membershipId: '66f0000000000000000000f1', userId: '66f0000000000000000000e1' },
  owner: { membershipId: '66f0000000000000000000f2', userId: '66f0000000000000000000e2' },
};

/**
 * **P19.40-T4 AC-1 — Agency Update's demo** (`agency-update-fixture.ts`): 0417 holds one recent post by Agus, a core
 * leader — new, so Home's card — and one older by the Owner, on the list only; each with its one PDF where storage is,
 * written all the same where it is not; a second run writes nothing.
 */
describe('P19.40-T4 AC-1 the Agency Update seed', () => {
  const clock = new FixedClock(new Date('2026-11-26T03:00:00Z'));

  beforeAll(startMongo);
  afterAll(stopMongo);
  beforeEach(clearCollections);

  it('writes the recent post (new: Home’s card) by Agus and the older one (the list only) by the Owner, each a PDF', async () => {
    const storage = new StubStorage();
    const seeded = await seedAgencyUpdateFixture({ clock, storage, kpmId: KPM, people: PEOPLE });
    expect(seeded.files).toBe('stored');
    const rows = await col('agencyUpdates').find({ kpmId: KPM }).sort({ postedAt: -1 }).toArray();
    expect(rows.map((r) => [r.title, r.postedByUserId, r.file.mimeType])).toEqual([
      ['Kontes Q4 · Trip Bali', PEOPLE.agus.userId, 'application/pdf'],
      ['Jadwal kantor libur Natal', PEOPLE.owner.userId, 'application/pdf'],
    ]);
    const office = { today: '2026-11-26', timezone: 'Asia/Jakarta' };
    expect(rows.map((r) => isNew(r.postedAt as Date, office))).toEqual([true, false]);
    expect(storage.puts).toHaveLength(AGENCY_UPDATE_SEED.length);
    expect(await col('assets').countDocuments({ kpmId: KPM, uploadState: 'confirmed', refCount: 1 })).toBe(2);
  });

  it('writes the posts where storage is not configured, and says the files were skipped', async () => {
    const seeded = await seedAgencyUpdateFixture({ clock, storage: null, kpmId: KPM, people: PEOPLE });
    expect(seeded.files).toBe('skipped: storage is not configured');
    expect(await col('agencyUpdates').countDocuments()).toBe(2);
  });

  it('writes nothing on a second run', async () => {
    await seedAgencyUpdateFixture({ clock, storage: null, kpmId: KPM, people: PEOPLE });
    await seedAgencyUpdateFixture({ clock, storage: null, kpmId: KPM, people: PEOPLE });
    expect(await col('agencyUpdates').countDocuments()).toBe(2);
  });
});
