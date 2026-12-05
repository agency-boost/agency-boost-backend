import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { COUNTED_MEMBER } from '@/modules/org/counted-members';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { seedDemo } from '../demo';
import { STAFF_ADMINS_SEED } from '../staff-admins-fixture';

const RUN_MS = 240_000;
const NOW = new Date('2026-11-29T03:00:00Z');

/**
 * **P19.32-T4 AC-1 — a KPM's staff admins, seeded** (ADR-0291 §4; `staff-admins-fixture.ts`; the brief's Case 4): on
 * 0417, Nadia an accepted staff admin — *Staf*, an Admin, in no count of members — and Dewi's invitation *Menunggu*;
 * AGUS01 and SARI01 remain the leaders' links to open signed out. A second run writes nothing new.
 */
describe('P19.32-T4 AC-1 the staff admins seed', () => {
  const clock = new FixedClock(NOW);
  const db = () => mongoose.connection.db!;
  let lines: string[] = [];

  beforeAll(async () => {
    await startMongo();
    await clearCollections();
    await seedDemo({ clock, log: (text) => { lines.push(text); } });
  }, RUN_MS);
  afterAll(stopMongo);

  it('Nadia is 0417’s staff admin: an Admin, no agent code, no leader — and in no count of its members', async () => {
    const kpm = (await db().collection('kpms').findOne({ code: '0417', deletedAt: null }))!;
    const nadia = (await db().collection('users').findOne({ email: STAFF_ADMINS_SEED.accepted.email }))!;
    expect(nadia).toMatchObject({ fullName: 'Nadia Kartika', status: 'active' });
    expect(nadia.agentCode ?? null).toBeNull();
    const row = (await db().collection('memberships').findOne({ userId: String(nadia._id) }))!;
    expect(row).toMatchObject({
      kpmId: String(kpm._id), staff: true, status: 'active', agentCode: '', leaderId: null,
      adminAccess: expect.objectContaining({ isKpmAdmin: true }),
    });
    const counted = await db().collection('memberships').find({ kpmId: String(kpm._id), ...COUNTED_MEMBER }).toArray();
    expect(counted.map((m) => m.userId)).not.toContain(String(nadia._id));
    expect(await db().collection('staffInvitations').countDocuments({ kpmId: String(kpm._id), status: 'accepted' })).toBe(1);
  });

  it('Dewi’s invitation waits — Menunggu — with no membership anywhere', async () => {
    const dewi = (await db().collection('users').findOne({ email: STAFF_ADMINS_SEED.pending.email }))!;
    expect(await db().collection('staffInvitations').findOne({ userId: String(dewi._id) }))
      .toMatchObject({ status: 'pending', email: STAFF_ADMINS_SEED.pending.email });
    expect(await db().collection('memberships').countDocuments({ userId: String(dewi._id) })).toBe(0);
  });

  it('prints where to look, the leaders’ links among it, and writes nothing on a second run', async () => {
    expect(lines.join('\n')).toContain('/join?code=AGUS01');
    lines = [];
    const before = await db().collection('staffInvitations').countDocuments();
    await seedDemo({ clock, log: (text) => { lines.push(text); } });
    expect(await db().collection('staffInvitations').countDocuments()).toBe(before);
    expect(lines.join('\n')).toContain('Staff admins (0 written)');
  }, RUN_MS);
});
