import mongoose from 'mongoose';
import { clearCollections, startMongo, stopMongo } from '../../test/mongo';
import { down, up } from './0088-production-lock-thirty-days';

/** Owner, 24 Dec 2026: every office on the old seven days moves to thirty; one that chose its own number is kept. */
describe('0088 — a month stays open thirty days after it ends', () => {
  beforeAll(startMongo);
  afterAll(stopMongo);

  const db = () => mongoose.connection.db as mongoose.mongo.Db;
  const kpms = () => db().collection('kpms');
  const grace = async (code: string) => (await kpms().findOne({ code }))!.settings.productionLockGraceDays;

  beforeEach(async () => {
    await clearCollections();
    await kpms().deleteMany({});
  });

  it('moves an office on seven days to thirty, keeps one on another number, and writes nothing the second time', async () => {
    await kpms().insertMany([
      { code: '0417', settings: { activityBackdateGraceDays: 7, productionLockGraceDays: 7 } },
      { code: '0555', settings: { productionLockGraceDays: 12 } },
    ] as never);
    expect(await up(db())).toEqual({ updated: 1 });
    expect(await grace('0417')).toBe(30);
    expect((await kpms().findOne({ code: '0417' }))!.settings.activityBackdateGraceDays).toBe(7);
    expect(await grace('0555')).toBe(12);
    expect(await up(db())).toEqual({ updated: 0 });
  });

  it('down puts back the seven days only where this run wrote thirty', async () => {
    await kpms().insertMany([
      { code: '0417', settings: { productionLockGraceDays: 7 } },
      { code: '0600', settings: { productionLockGraceDays: 30 } },
    ] as never);
    await up(db());
    expect(await down(db())).toEqual({ updated: 1 });
    expect(await grace('0417')).toBe(7);
    expect(await grace('0600')).toBe(30);
    expect((await kpms().findOne({ code: '0417' }))!.migrated0088).toBeUndefined();
  });
});
