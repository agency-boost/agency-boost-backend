import mongoose from 'mongoose';
import { startMongo, stopMongo } from '../../test/mongo';
import { down, up } from './0084-proposals-sent';

/**
 * **OD-563 for the proposals that came before *Kirim*** (P19.38-T3 AC-1; ADR-0297 §7): every finished proposal reads as
 * *Terkirim* from its last *Simpan PDF*, once; a draft stays a draft; `down` takes back only what the run wrote.
 */
describe('0084 — finished proposals are Terkirim (ADR-0297 §7, OD-563)', () => {
  const db = () => mongoose.connection.db as mongoose.mongo.Db;
  const oid = () => new mongoose.Types.ObjectId();

  beforeAll(startMongo);
  afterAll(stopMongo);
  beforeEach(async () => {
    for (const { name } of await db().listCollections({}, { nameOnly: true }).toArray()) await db().collection(name).drop();
  });

  it('P19.38-T3 AC-1 writes sentAt from doneAt on finished proposals only, once', async () => {
    const done = new Date('2026-11-20T03:00:00Z');
    const first = new Date('2026-11-10T03:00:00Z');
    const sent = new Date('2026-11-29T03:00:00Z');
    const ids = { done: oid(), draft: oid(), sent: oid() };
    await db().collection('proposals').insertMany([
      { _id: ids.done, kpmId: 'k1', status: 'done', doneAt: done, firstDoneAt: first },
      { _id: ids.draft, kpmId: 'k1', status: 'draft', doneAt: null, firstDoneAt: first },
      { _id: ids.sent, kpmId: 'k1', status: 'done', doneAt: done, firstDoneAt: first, sentAt: sent, firstSentAt: sent },
    ]);

    expect(await up(db())).toEqual({ sent: 1, current: 1 });
    const rows = await db().collection('proposals').find({}).toArray();
    const byId = new Map(rows.map((r) => [String(r._id), r]));
    expect(byId.get(String(ids.done))).toMatchObject({ sentAt: done, firstSentAt: first, migrated0084: true });
    expect(byId.get(String(ids.draft))!.sentAt).toBeUndefined();
    expect(byId.get(String(ids.sent))).toMatchObject({ sentAt: sent });
    expect(await up(db())).toEqual({ sent: 0, current: 2 });

    expect(await down(db())).toEqual({ proposals: 1 });
    expect((await db().collection('proposals').findOne({ _id: ids.done }))!.sentAt).toBeNull();
    expect((await db().collection('proposals').findOne({ _id: ids.sent }))!.sentAt).toEqual(sent);
  });

  it('P19.38-T3 AC-1 reads nothing and creates nothing on an empty database', async () => {
    expect(await up(db())).toEqual({ sent: 0, current: 0 });
    expect(await db().listCollections({ name: 'proposals' }).toArray()).toHaveLength(0);
  });
});
