import mongoose from 'mongoose';
import { startMongo, stopMongo } from '../../test/mongo';
import { down, up } from './0079-activation-follows-edits';

/** 24 November 2026, 09:00 in Jakarta. */
const NOW = new Date('2026-11-24T02:00:00Z');
const PUBLISHED_V2 = new Date('2026-11-24T01:00:00Z');

/**
 * **ADR-0292 §4 for the publishes before P19.33** (P19.33-T3; UI-226): every open activation inside its office's window
 * moves to the newest published version, its ticks kept and the new items listed as added; one past the window, expired or
 * graduated stays; a second run writes nothing; `down` puts each back.
 */
describe('0079 — the hires inside their window get the admin’s edits (ADR-0292 §4)', () => {
  const db = () => mongoose.connection.db as mongoose.mongo.Db;
  const oid = () => new mongoose.Types.ObjectId();
  const kpm = oid();
  const kpmId = String(kpm);
  const v1 = oid();
  const v2 = oid();

  beforeAll(startMongo);
  afterAll(stopMongo);
  beforeEach(async () => {
    for (const { name } of await db().listCollections({}, { nameOnly: true }).toArray()) await db().collection(name).drop();
    await db().collection('kpms').insertOne({ _id: kpm, timezone: 'Asia/Jakarta', settings: { activationWindowDays: 90 }, deletedAt: null });
    const aspect = (codes: string[]) => [{ code: 'INTRODUCTION', items: codes.map((code) => ({ code })) }];
    await db().collection('activationTemplates').insertMany([
      { _id: v1, kpmId, version: 1, status: 'published', publishedAt: new Date('2026-01-01T00:00:00Z'), aspects: aspect(['A', 'B']), deletedAt: null },
      { _id: v2, kpmId, version: 2, status: 'published', publishedAt: PUBLISHED_V2, aspects: aspect(['A', 'B', 'GROW']), deletedAt: null },
    ]);
    const row = (membershipId: string, startDate: string, over: Record<string, unknown> = {}) => ({
      kpmId, membershipId, templateId: String(v1), templateVersion: 1, startDate, graduatedAt: null, deletedAt: null,
      items: [{ code: 'A', done: true }], addedItems: [], version: 1, ...over,
    });
    await db().collection('activationProgress').insertMany([
      row('felicia', '2026-11-09'), // day 16
      row('gita', '2026-07-27'), // day 121: past the window
      row('hana', '2026-11-09', { graduatedAt: new Date('2026-11-20T00:00:00Z') }),
      row('ira', '2026-11-20', { templateId: String(v2), templateVersion: 2 }), // already current
    ]);
  });

  const of = (membershipId: string) => db().collection('activationProgress').findOne({ membershipId });

  it('P19.33-T3 AC-1 moves Felicia to version 2 with GROW added at the publish, her tick kept; keeps the rest', async () => {
    expect(await up(db(), NOW)).toEqual({ moved: 1, added: 1, kept: 1 });
    expect(await of('felicia')).toMatchObject({
      templateId: String(v2), templateVersion: 2, version: 2,
      items: [{ code: 'A', done: true }],
      addedItems: [{ code: 'GROW', addedAt: PUBLISHED_V2 }],
      migrated0079: { templateId: String(v1), templateVersion: 1, added: ['GROW'] },
    });
    expect(await of('gita')).toMatchObject({ templateVersion: 1, addedItems: [] });
    expect(await of('hana')).toMatchObject({ templateVersion: 1 });
    expect(await of('ira')).toMatchObject({ templateVersion: 2, version: 1 });
  });

  it('P19.33-T3 AC-1 is idempotent, and down puts every moved row back', async () => {
    await up(db(), NOW);
    expect(await up(db(), NOW)).toEqual({ moved: 0, added: 0, kept: 1 });
    expect(await down(db())).toEqual({ restored: 1 });
    const felicia = await of('felicia');
    expect(felicia).toMatchObject({ templateId: String(v1), templateVersion: 1, addedItems: [] });
    expect(felicia).not.toHaveProperty('migrated0079');
  });

  it('P19.33-T3 an empty database: nothing read, no collection made', async () => {
    for (const { name } of await db().listCollections({}, { nameOnly: true }).toArray()) await db().collection(name).drop();
    expect(await up(db(), NOW)).toEqual({ moved: 0, added: 0, kept: 0 });
    expect(await db().listCollections({}, { nameOnly: true }).toArray()).toEqual([]);
  });
});
