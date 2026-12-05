import mongoose from 'mongoose';
import { startMongo, stopMongo } from '../../test/mongo';
import { down, PRODUCT_LESS_DRAFTS_ACTOR, up } from './0086-product-less-drafts';

/**
 * **OD-619 for the drafts step ①'s *Lanjut* made** (P19.43-T3 AC-3; ADR-0303 §4; §4.4 and §6 (2 Dec)): every live draft
 * with no product is soft-deleted and audited, once, the count reported; a draft with a product, a finished proposal, a
 * deleted one, the leads and the Financial Needs Analyses are left as they were; `down` restores exactly what it deleted.
 */
describe('0086 — no product-less draft is kept (ADR-0303 §4, OD-619)', () => {
  const db = () => mongoose.connection.db as mongoose.mongo.Db;
  const oid = () => new mongoose.Types.ObjectId();
  const NOW = new Date('2026-12-05T03:00:00Z');
  const ITEM = { itemId: 'i1', productId: 'p1', snapshot: { name: 'PRUCinta' } };

  beforeAll(startMongo);
  afterAll(stopMongo);
  beforeEach(async () => {
    for (const { name } of await db().listCollections({}, { nameOnly: true }).toArray()) await db().collection(name).drop();
  });

  it('P19.43-T3 AC-3 soft-deletes MICHAEL’s empty draft, audited, keeps a draft with a product, and runs once', async () => {
    const ids = { michael: oid(), noItems: oid(), withProduct: oid(), done: oid(), gone: oid(), fna: oid(), lead: oid() };
    const earlier = new Date('2026-12-01T03:00:00Z');
    await db().collection('proposals').insertMany([
      // Staging's `/proposal/6b0f5c86c191fadef43647bc`: *Lanjut* at ①, nothing chosen.
      { _id: ids.michael, kpmId: 'k1', ownerMembershipId: 'm1', leadId: String(ids.lead), status: 'draft', items: [], deletedAt: null },
      { _id: ids.noItems, kpmId: 'k2', ownerMembershipId: 'm2', leadId: 'l2', status: 'draft', deletedAt: null },
      { _id: ids.withProduct, kpmId: 'k1', ownerMembershipId: 'm1', leadId: String(ids.lead), status: 'draft', items: [ITEM], deletedAt: null },
      { _id: ids.done, kpmId: 'k1', ownerMembershipId: 'm1', leadId: String(ids.lead), status: 'done', items: [ITEM], deletedAt: null },
      { _id: ids.gone, kpmId: 'k1', ownerMembershipId: 'm1', leadId: String(ids.lead), status: 'draft', items: [], deletedAt: earlier, deletedBy: 'm1' },
    ]);
    // `/fna/analisa/6afec6fbda50805a52f36c19` stays: it is the agent's (OD-619).
    await db().collection('fnaAnalyses').insertOne({ _id: ids.fna, kpmId: 'k1', leadId: String(ids.lead), deletedAt: null });
    await db().collection('leads').insertOne({ _id: ids.lead, kpmId: 'k1', name: 'MICHAEL', version: 3, deletedAt: null });

    expect(await up(db(), NOW)).toEqual({ deleted: 2, kept: 1 });
    const byId = new Map((await db().collection('proposals').find({}).toArray()).map((r) => [String(r._id), r]));
    expect(byId.get(String(ids.michael))).toMatchObject({ deletedAt: NOW, deletedBy: PRODUCT_LESS_DRAFTS_ACTOR, migrated0086: true });
    expect(byId.get(String(ids.noItems))).toMatchObject({ deletedAt: NOW, migrated0086: true });
    expect(byId.get(String(ids.withProduct))!.deletedAt).toBeNull();
    expect(byId.get(String(ids.done))!.deletedAt).toBeNull();
    expect(byId.get(String(ids.gone))).toMatchObject({ deletedAt: earlier, deletedBy: 'm1' });
    expect(byId.get(String(ids.gone))!.migrated0086).toBeUndefined();
    expect(await db().collection('fnaAnalyses').findOne({ _id: ids.fna })).toMatchObject({ deletedAt: null });
    expect(await db().collection('leads').findOne({ _id: ids.lead })).toMatchObject({ version: 3, deletedAt: null });

    const audit = await db().collection('auditLog').find({}).sort({ targetId: 1 }).toArray();
    expect(audit.map((a) => a.targetId).sort()).toEqual([String(ids.michael), String(ids.noItems)].sort());
    expect(audit[0]).toMatchObject({ action: 'proposal.deleted', actorUserId: PRODUCT_LESS_DRAFTS_ACTOR, after: { reason: 'product_less' } });
    // Ids and counts only (ADR-0221 §12): never a client's name.
    expect(JSON.stringify(audit)).not.toContain('MICHAEL');

    expect(await up(db(), NOW)).toEqual({ deleted: 0, kept: 1 });
    expect(await db().collection('auditLog').countDocuments()).toBe(2);
  });

  it('P19.43-T3 AC-3 down restores exactly what it deleted; a draft a person deleted stays deleted', async () => {
    const ids = { mine: oid(), person: oid() };
    const earlier = new Date('2026-12-01T03:00:00Z');
    await db().collection('proposals').insertMany([
      { _id: ids.mine, kpmId: 'k1', status: 'draft', items: [], deletedAt: null },
      { _id: ids.person, kpmId: 'k1', status: 'draft', items: [], deletedAt: earlier, deletedBy: 'm1' },
    ]);
    await up(db(), NOW);
    expect(await down(db())).toEqual({ proposals: 1 });
    expect(await db().collection('proposals').findOne({ _id: ids.mine })).toMatchObject({ deletedAt: null, deletedBy: null });
    expect((await db().collection('proposals').findOne({ _id: ids.mine }))!.migrated0086).toBeUndefined();
    expect(await db().collection('proposals').findOne({ _id: ids.person })).toMatchObject({ deletedAt: earlier });
  });

  it('P19.43-T3 AC-3 reads nothing and creates nothing on an empty database', async () => {
    expect(await up(db(), NOW)).toEqual({ deleted: 0, kept: 0 });
    expect(await down(db())).toEqual({ proposals: 0 });
    expect(await db().listCollections({ name: 'proposals' }).toArray()).toHaveLength(0);
  });
});
