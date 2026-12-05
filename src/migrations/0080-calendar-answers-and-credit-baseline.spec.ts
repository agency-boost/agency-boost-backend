import mongoose from 'mongoose';
import { startMongo, stopMongo } from '../../test/mongo';
import { up } from './0080-calendar-answers-and-credit-baseline';

const NOW = new Date('2026-11-29T03:00:00Z');
const BEFORE = new Date('2026-11-28T03:00:00Z');
const LATER = new Date('2026-11-30T03:00:00Z');

/** ADR-0293 §1, §6 for the entries that came before (P19.34-T1, T3). */
describe('0080 — placed members answer, and nothing before the count is counted (ADR-0293)', () => {
  const db = () => mongoose.connection.db as mongoose.mongo.Db;

  beforeAll(startMongo);
  afterAll(stopMongo);
  beforeEach(async () => {
    for (const { name } of await db().listCollections({}, { nameOnly: true }).toArray()) await db().collection(name).drop();
  });

  it('runs on an empty database, creating nothing', async () => {
    await expect(up(db(), NOW)).resolves.toEqual({ placedAnswered: 0, baselined: 0 });
    expect(await db().listCollections({}, { nameOnly: true }).toArray()).toEqual([]);
  });

  it('P19.34-T1 AC-1 gives a placed member `pending`, keeps an answer given, and runs twice the same', async () => {
    const block = new mongoose.Types.ObjectId();
    await db().collection('calendarEvents').insertMany([
      {
        _id: block, kpmId: 'k', organiserMembershipId: 'lead', type: 'coaching', startsAt: LATER, endsAt: LATER, deletedAt: null,
        attendees: [{ membershipId: 'agent', placed: true, answer: null }, { membershipId: 'other', placed: false, answer: 'accepted' }],
      },
    ]);
    await expect(up(db(), NOW)).resolves.toEqual({ placedAnswered: 1, baselined: 0 });
    const row = await db().collection('calendarEvents').findOne({ _id: block });
    expect(row!.attendees).toEqual([
      expect.objectContaining({ membershipId: 'agent', answer: 'pending' }),
      expect.objectContaining({ membershipId: 'other', answer: 'accepted' }),
    ]);
    await expect(up(db(), NOW)).resolves.toEqual({ placedAnswered: 0, baselined: 0 });
  });

  it('P19.34-T3 AC-1 baselines each ended 1:1 and client meeting for its organiser and those who answered Hadir', async () => {
    await db().collection('calendarEvents').insertMany([
      { kpmId: 'k', organiserMembershipId: 'lead', type: 'coaching', startsAt: BEFORE, endsAt: BEFORE, deletedAt: null,
        attendees: [{ membershipId: 'agent', placed: false, answer: 'accepted' }, { membershipId: 'no', placed: false, answer: 'declined' }] },
      { kpmId: 'k', organiserMembershipId: 'agent', type: 'client', startsAt: BEFORE, endsAt: BEFORE, deletedAt: null, attendees: [] },
      // Not ended, not a counted type, deleted: none of them.
      { kpmId: 'k', organiserMembershipId: 'agent', type: 'client', startsAt: LATER, endsAt: LATER, deletedAt: null, attendees: [] },
      { kpmId: 'k', organiserMembershipId: 'agent', type: 'meeting', startsAt: BEFORE, endsAt: BEFORE, deletedAt: null, attendees: [] },
      { kpmId: 'k', organiserMembershipId: 'agent', type: 'client', startsAt: BEFORE, endsAt: BEFORE, deletedAt: BEFORE, attendees: [] },
    ]);
    await expect(up(db(), NOW)).resolves.toEqual({ placedAnswered: 0, baselined: 3 });
    const rows = await db().collection('activityCredits').find({}).toArray();
    expect(rows.map((r) => r.membershipId).sort()).toEqual(['agent', 'agent', 'lead']);
    expect(rows.every((r) => r.baseline === true && r.localDate === null && r.activityTypeCode === null)).toBe(true);
    await expect(up(db(), NOW)).resolves.toEqual({ placedAnswered: 0, baselined: 0 });
  });
});
