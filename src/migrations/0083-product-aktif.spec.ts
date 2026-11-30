import mongoose from 'mongoose';
import { startMongo, stopMongo } from '../../test/mongo';
import { down, up } from './0083-product-aktif';

const NOW = new Date('2026-11-29T03:00:00Z');

/**
 * **ADR-0296 §2 for the products that came before** (P19.37-T1 AC-2; OD-492; UI-252): each base product's *Aktif* from
 * today's agent view, once; a second run writes nothing; `down` takes back only what the run wrote.
 */
describe('0083 — each product’s Aktif from today’s agent view (ADR-0296 §2, OD-492)', () => {
  const db = () => mongoose.connection.db as mongoose.mongo.Db;
  const oid = () => new mongoose.Types.ObjectId();

  beforeAll(startMongo);
  afterAll(stopMongo);
  beforeEach(async () => {
    for (const { name } of await db().listCollections({}, { nameOnly: true }).toArray()) await db().collection(name).drop();
  });

  it('P19.37-T1 AC-2 writes on what agents see, off what they do not, and leaves riders alone', async () => {
    const ids = {
      sold: oid(), closed: oid(), withdrawn: oid(), draft: oid(), offByDefault: oid(), switchedOn: oid(), named: oid(),
      rider: oid(), set: oid(),
    };
    const base = { companyId: 'c1', kind: 'base', lifecycle: 'active', deletedAt: null, activeByDefault: true, releasedTo: null };
    await db().collection('products').insertMany([
      { _id: ids.sold, code: 'PRUCINTA', ...base },
      { _id: ids.closed, code: 'CLOSED', ...base, lifecycle: 'closed_to_new_business' },
      { _id: ids.withdrawn, code: 'GONE', ...base, lifecycle: 'withdrawn' },
      { _id: ids.draft, code: 'NEW', ...base, releasedTo: [], firstPublishedAt: null },
      { _id: ids.offByDefault, code: 'PRULINK_SYARIAH_GENERASI_BARU_PSGB_X', ...base, activeByDefault: false },
      { _id: ids.switchedOn, code: 'SOLD_BY_ONE', ...base, activeByDefault: false },
      { _id: ids.named, code: 'PRUSMART_PLAN', ...base },
      { _id: ids.rider, code: 'RIDER', ...base, kind: 'rider' },
      { _id: ids.set, code: 'SET', ...base, offered: false },
    ]);
    await db().collection('kpmProductConfigs').insertOne({ kpmId: 'k1', productId: String(ids.switchedOn), active: true, deletedAt: null });

    expect(await up(db(), NOW)).toEqual({ on: 2, off: 5, current: 1 });
    const offered = async (id: mongoose.Types.ObjectId) => (await db().collection('products').findOne({ _id: id }))?.offered;
    expect(await offered(ids.sold)).toBe(true);
    expect(await offered(ids.switchedOn)).toBe(true);
    for (const id of [ids.closed, ids.withdrawn, ids.draft, ids.offByDefault, ids.named, ids.set]) expect(await offered(id)).toBe(false);
    expect(await offered(ids.rider)).toBeUndefined();
    expect(await db().collection('products').findOne({ _id: ids.sold })).toMatchObject({ offeredChangedAt: NOW, offeredChangedBy: null, migrated0083: true });

    // A second run writes nothing.
    expect(await up(db(), NOW)).toEqual({ on: 0, off: 0, current: 8 });
  });

  it('down removes only what it wrote: a switch a person set since is kept', async () => {
    const [a, b] = [oid(), oid()];
    await db().collection('products').insertMany([
      { _id: a, code: 'A', kind: 'base', lifecycle: 'active', deletedAt: null },
      { _id: b, code: 'B', kind: 'base', lifecycle: 'active', deletedAt: null },
    ]);
    await up(db(), NOW);
    await db().collection('products').updateOne({ _id: b }, { $set: { offered: false, offeredChangedBy: 'u-sa' } });
    expect(await down(db())).toEqual({ products: 1 });
    expect(await db().collection('products').findOne({ _id: a })).not.toHaveProperty('offered');
    expect((await db().collection('products').findOne({ _id: b }))?.offered).toBe(false);
  });

  it('reads nothing and creates nothing on an empty database', async () => {
    expect(await up(db(), NOW)).toEqual({ on: 0, off: 0, current: 0 });
    expect(await down(db())).toEqual({ products: 0 });
    expect(await db().listCollections().toArray()).toEqual([]);
  });
});
