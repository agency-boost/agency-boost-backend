import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { clearCollections, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import { pushModels, pushOffice } from '../../../test/push-office';

const JKT = 'Asia/Jakarta';
const KPM_A = '66f0000000000000000000a1';
const KPM_B = '66f0000000000000000000b2';
const KPM_OFF = '66f0000000000000000000c3';
const COMPANY = '66f0000000000000000000d4';
const PRODUCT = new mongoose.Types.ObjectId();
const HIDDEN_PRODUCT = new mongoose.Types.ObjectId();
const at = (local: string) => new Date(`${local}+07:00`);
const oid = () => new mongoose.Types.ObjectId();

/** The people of KPM A: an Owner, a leader with two agents, a staff admin; and one member of KPM B and of a suspended KPM. */
const M = { owner: oid(), leader: oid(), a1: oid(), a2: oid(), staff: oid(), b1: oid(), off1: oid() };
const S = (id: mongoose.Types.ObjectId) => String(id);

type Row = { kind: string; membershipId: string; url: string; title: string; body: string; ref: string; day: string; dueAt: Date; expiresAt: Date | null };

/**
 * **P19.41-T3 — the scheduled notices** (ADR-0300 §5, §7; R12's table) on a fixed clock in Asia/Jakarta: each one's
 * audience, time and target, idempotent per notification, person and day, and never across KPMs.
 */
describe('P19.41-T3 the push scheduler (R12 N1–N12)', () => {
  const clock = new FixedClock(at('2026-11-30T07:30:00'));
  let office: ReturnType<typeof pushOffice>;
  const db = () => mongoose.connection.db!;

  beforeAll(async () => {
    await startMongo();
    pushModels();
    await syncIndexes();
  }, 60_000);

  afterAll(async () => {
    await stopMongo();
  });

  beforeEach(async () => {
    await clearCollections();
    office = pushOffice(clock);
    await db().collection('kpms').insertMany([
      { _id: new mongoose.Types.ObjectId(KPM_A), code: '0417', companyId: COMPANY, status: 'active', timezone: JKT, owners: [{ userId: 'u-owner', since: new Date('2025-01-01') }], createdAt: new Date('2026-01-10T00:00:00Z'), deletedAt: null },
      { _id: new mongoose.Types.ObjectId(KPM_B), code: '0555', companyId: 'other-company', status: 'active', timezone: JKT, owners: [], createdAt: new Date('2026-01-10T00:00:00Z'), deletedAt: null },
      { _id: new mongoose.Types.ObjectId(KPM_OFF), code: '0999', companyId: COMPANY, status: 'suspended', timezone: JKT, owners: [], createdAt: new Date('2026-01-10T00:00:00Z'), deletedAt: null },
    ]);
    const m = (_id: mongoose.Types.ObjectId, kpmId: string, userId: string, over: Record<string, unknown> = {}) => ({
      _id, kpmId, userId, leaderCode: `LC-${userId}`, status: 'active', role: 'agent', orgLevelCode: 'AGENT', leaderId: null,
      ancestorIds: [], directCounts: { total: 0 }, deletedAt: null, ...over,
    });
    await db().collection('memberships').insertMany([
      m(M.owner, KPM_A, 'u-owner', { role: 'ab', orgLevelCode: 'AB' }),
      m(M.leader, KPM_A, 'u-leader', { role: 'ab', orgLevelCode: 'AB', directCounts: { total: 2 } }),
      m(M.a1, KPM_A, 'u-a1', { leaderId: S(M.leader), ancestorIds: [S(M.leader)] }),
      m(M.a2, KPM_A, 'u-a2', { leaderId: S(M.leader), ancestorIds: [S(M.leader)] }),
      m(M.staff, KPM_A, 'u-staff', { staff: true, adminAccess: { isKpmAdmin: true } }),
      m(M.b1, KPM_B, 'u-b1'),
      m(M.off1, KPM_OFF, 'u-off1'),
    ]);
  });

  const rows = async (filter: Record<string, unknown> = {}) =>
    (await office.models.notices.find(filter).sort({ kind: 1, membershipId: 1 }).lean().exec()) as unknown as Row[];

  it('N1 at 07.30, only to whoever has something today: “Hari ini: 1 jadwal, 1 aksi”, the first time, opening Home', async () => {
    await db().collection('calendarEvents').insertOne({
      kpmId: KPM_A, organiserMembershipId: S(M.a1), attendees: [], type: 'client', title: 'Presentasi BUDI CONTOH',
      startsAt: at('2026-11-30T10:00:00'), endsAt: at('2026-11-30T11:00:00'), deletedAt: null,
    });
    await db().collection('leads').insertOne({ kpmId: KPM_A, ownerMembershipId: S(M.a1), nextActionDate: '2026-11-30', outcome: null, deletedAt: null });
    const event = oid();
    await db().collection('events').insertOne({ _id: event, kpmId: KPM_A, title: 'Rapat bulanan', status: 'active', startsAt: at('2026-11-30T15:00:00'), endsAt: at('2026-11-30T16:00:00'), deletedAt: null });
    await db().collection('eventRsvps').insertOne({ kpmId: KPM_A, eventId: String(event), membershipId: S(M.a2), rsvpStatus: 'going', deletedAt: null });

    clock.set(at('2026-11-30T07:29:00'));
    await office.scheduler.tick();
    expect(await rows({ kind: 'N1' })).toEqual([]);

    clock.set(at('2026-11-30T07:30:00'));
    await office.scheduler.tick();
    const n1 = await rows({ kind: 'N1' });
    expect(n1.map((r) => [r.membershipId, r.title, r.body, r.url])).toEqual(expect.arrayContaining([
      [S(M.a1), 'Hari ini: 1 jadwal, 1 aksi', 'Mulai pukul 10.00', '/home'],
      [S(M.a2), 'Hari ini: 1 jadwal, 0 aksi', 'Mulai pukul 15.00', '/home'],
    ]));
    expect(n1).toHaveLength(2);
    // PDP: the client's name typed into the entry is never on a lock screen (OD-598).
    expect(JSON.stringify(n1)).not.toMatch(/BUDI/);

    // Idempotent: the runs at 07.35 and 08.25 write nothing more; 08.30 is past the hour.
    for (const t of ['07:35', '08:25', '08:30']) {
      clock.set(at(`2026-11-30T${t}:00`));
      await office.scheduler.tick();
    }
    expect(await rows({ kind: 'N1' })).toHaveLength(2);
  });

  it('N2 at 20.00 to whoever has not logged today (a zero row is a report), with the streak they would keep, opening Log', async () => {
    await db().collection('activityLogs').insertMany([
      { kpmId: KPM_A, membershipId: S(M.a1), localDate: '2026-11-30', totalCount: 0, entries: [], deletedAt: null },
      ...['2026-11-27', '2026-11-28', '2026-11-29'].map((localDate) => ({
        kpmId: KPM_A, membershipId: S(M.a2), localDate, totalCount: 2, entries: [], deletedAt: null,
      })),
    ]);
    clock.set(at('2026-11-30T20:00:00'));
    await office.scheduler.tick();
    expect((await rows({ kind: 'N2', kpmId: KPM_A })).map((r) => r.membershipId).sort()).toEqual([S(M.owner), S(M.leader), S(M.a2)].sort());
    const a2 = (await rows({ kind: 'N2', membershipId: S(M.a2) }))[0];
    expect(a2).toMatchObject({ title: 'Isi aktivitas hari ini', body: 'Belum ada aktivitas tercatat. Jaga streak 3 hari Anda.', url: '/activity/log' });
    expect((await rows({ kind: 'N2', membershipId: S(M.leader) }))[0].body).toBe('Belum ada aktivitas tercatat.');
  });

  it('N3 thirty minutes before: the entry’s people but who declined, the event’s who are going, each opening its own', async () => {
    const entry = oid();
    const event = oid();
    await db().collection('calendarEvents').insertMany([
      {
        _id: entry, kpmId: KPM_A, organiserMembershipId: S(M.a1), type: 'meeting', title: 'Rapat dengan BUDI',
        attendees: [{ membershipId: S(M.leader), answer: 'pending' }, { membershipId: S(M.a2), answer: 'declined' }],
        startsAt: at('2026-11-30T10:00:00'), endsAt: at('2026-11-30T11:00:00'), deletedAt: null,
      },
      { kpmId: KPM_A, organiserMembershipId: S(M.a1), attendees: [], type: 'meeting', startsAt: at('2026-11-30T10:30:00'), endsAt: at('2026-11-30T11:00:00'), deletedAt: null },
      { kpmId: KPM_A, organiserMembershipId: S(M.a1), attendees: [], type: 'travel', startsAt: at('2026-11-30T09:50:00'), endsAt: at('2026-11-30T23:00:00'), deletedAt: null },
    ]);
    await db().collection('events').insertOne({ _id: event, kpmId: KPM_A, title: 'Kick-off Q4', status: 'active', startsAt: at('2026-11-30T10:05:00'), endsAt: at('2026-11-30T12:00:00'), deletedAt: null });
    await db().collection('eventRsvps').insertMany([
      { kpmId: KPM_A, eventId: String(event), membershipId: S(M.a2), rsvpStatus: 'going', deletedAt: null },
      { kpmId: KPM_A, eventId: String(event), membershipId: S(M.owner), rsvpStatus: 'cancelled', deletedAt: null },
    ]);
    clock.set(at('2026-11-30T09:35:00'));
    await office.scheduler.tick();
    const n3 = await rows({ kind: 'N3' });
    expect(n3.map((r) => [r.membershipId, r.url, r.body]).sort()).toEqual([
      [S(M.a1), `/calendar?entry=${String(entry)}&date=2026-11-30`, 'Pukul 10.00'],
      [S(M.leader), `/calendar?entry=${String(entry)}&date=2026-11-30`, 'Pukul 10.00'],
      [S(M.a2), `/events/${String(event)}`, '10.05 · Kick-off Q4'],
    ].sort());
    expect(n3.every((r) => r.title === 'Jadwal 30 menit lagi')).toBe(true);
    expect(n3.find((r) => r.membershipId === S(M.a1))!.expiresAt).toEqual(at('2026-11-30T10:00:00'));
    // The 10.30 one comes on the run at 10.00; nothing is written twice.
    clock.set(at('2026-11-30T10:00:00'));
    await office.scheduler.tick();
    expect(await rows({ kind: 'N3' })).toHaveLength(4);
  });

  it('N7 at 20.30 to a leader whose team has anyone not reported — a count, opening the Unit Dashboard', async () => {
    await db().collection('activityLogs').insertOne({ kpmId: KPM_A, membershipId: S(M.a1), localDate: '2026-11-30', totalCount: 1, entries: [], deletedAt: null });
    clock.set(at('2026-11-30T20:30:00'));
    await office.scheduler.tick();
    expect(await rows({ kind: 'N7' })).toEqual([expect.objectContaining({
      membershipId: S(M.leader), title: 'Tim belum lapor', body: '1 orang belum isi aktivitas hari ini.', url: '/unit/dashboard?tab=activities',
    })]);
  });

  it('N8 at 08.00 on the day of a coaching entry: the leader opens the session, the agent their coaching', async () => {
    await db().collection('calendarEvents').insertOne({
      kpmId: KPM_A, organiserMembershipId: S(M.leader), attendees: [{ membershipId: S(M.a1), answer: 'accepted' }], type: 'coaching',
      startsAt: at('2026-11-30T14:00:00'), endsAt: at('2026-11-30T15:00:00'), deletedAt: null,
    });
    clock.set(at('2026-11-30T08:00:00'));
    await office.scheduler.tick();
    const n8 = await rows({ kind: 'N8' });
    expect(n8.map((r) => [r.membershipId, r.url, r.body]).sort()).toEqual([
      [S(M.leader), `/coaching/${S(M.a1)}/session`, 'Pukul 14.00'],
      [S(M.a1), '/coaching/me', 'Pukul 14.00'],
    ].sort());
  });

  it('N9 at 10.00 on a countdown day of a running seasonal contest, to the rungs it applies to', async () => {
    await db().collection('campaigns').insertMany([
      { kpmId: KPM_A, code: 'Q4-BALI', title: 'Kontes Q4 · Trip Bali', kind: 'seasonal', status: 'active', appliesToOrgLevelCodes: ['AGENT'], startsAt: at('2026-10-01T00:00:00'), endsAt: at('2026-12-03T23:59:59'), deletedAt: null },
      { kpmId: KPM_A, code: 'Q4-4DAYS', title: 'Empat hari', kind: 'seasonal', status: 'active', appliesToOrgLevelCodes: [], startsAt: at('2026-10-01T00:00:00'), endsAt: at('2026-12-04T23:59:59'), deletedAt: null },
      { kpmId: KPM_A, code: 'PROMO', title: 'Struktural', kind: 'structural', status: 'active', appliesToOrgLevelCodes: [], startsAt: at('2026-10-01T00:00:00'), endsAt: null, deletedAt: null },
    ]);
    clock.set(at('2026-11-30T10:00:00'));
    await office.scheduler.tick();
    const n9 = await rows({ kind: 'N9' });
    expect(n9.map((r) => r.membershipId).sort()).toEqual([S(M.a1), S(M.a2)].sort());
    expect(n9[0]).toMatchObject({ title: 'Kontes Q4 · Trip Bali: 3 hari lagi', url: '/campaigns/Q4-BALI', ref: 'Q4-BALI' });
  });

  it('N10 at 09.00 on the 5th, last month not uploaded, to the Owners and the Admins — never on the 4th, never where it is', async () => {
    await db().collection('monthlyAgentData').insertOne({ kpmId: KPM_B, membershipId: S(M.b1), month: '2026-11', values: { APE: { value: 100 } }, deletedAt: null });
    clock.set(at('2026-12-04T09:00:00'));
    await office.scheduler.tick();
    expect(await rows({ kind: 'N10' })).toEqual([]);
    clock.set(at('2026-12-05T09:00:00'));
    await office.scheduler.tick();
    const n10 = await rows({ kind: 'N10' });
    expect(n10.map((r) => r.membershipId).sort()).toEqual([S(M.owner), S(M.staff)].sort());
    expect(n10[0]).toMatchObject({ title: 'Data bulanan belum diunggah', body: 'Data Nov 2026 belum diunggah.', url: '/kpm/data-upload?month=2026-11' });
  });

  it('N11 at 08.00 on the day a premium table comes into force, to the field of the company’s active KPMs, opening Simulasi premi', async () => {
    await db().collection('products').insertMany([
      { _id: PRODUCT, companyId: COMPANY, code: 'PCI', name: 'PRUCinta', kind: 'base', offered: true, lifecycle: 'active', deletedAt: null },
      { _id: HIDDEN_PRODUCT, companyId: COMPANY, code: 'PGB', name: 'PRULink Generasi Baru', kind: 'base', offered: false, lifecycle: 'active', deletedAt: null },
    ]);
    const table = oid();
    await db().collection('rateTables').insertMany([
      { _id: table, companyId: COMPANY, productId: String(PRODUCT), version: 2, effectiveFrom: '2026-11-30', effectiveTo: null, activatedAt: new Date('2026-11-20'), turnedOffAt: null, deletedAt: null },
      { companyId: COMPANY, productId: String(PRODUCT), version: 1, effectiveFrom: '2026-04-01', effectiveTo: '2026-11-29', activatedAt: new Date('2026-03-20'), turnedOffAt: null, deletedAt: null },
      { companyId: COMPANY, productId: String(HIDDEN_PRODUCT), version: 1, effectiveFrom: '2026-11-30', effectiveTo: null, activatedAt: new Date('2026-11-20'), turnedOffAt: null, deletedAt: null },
    ]);
    clock.set(at('2026-11-30T08:00:00'));
    await office.scheduler.tick();
    const n11 = await rows({ kind: 'N11' });
    expect(n11.map((r) => r.membershipId).sort()).toEqual([S(M.owner), S(M.leader), S(M.a1), S(M.a2)].sort());
    expect(n11[0]).toMatchObject({ title: 'Tabel premi baru berlaku', body: 'PRUCinta mulai 30 Nov 2026', url: '/simulasi', ref: String(table) });
    // KPM B is another company's; the suspended KPM is not run.
    expect(n11.some((r) => r.membershipId === S(M.b1) || r.membershipId === S(M.off1))).toBe(false);
  });

  it('N12 reminder at 09.00 three days before the last day, to whoever has not sent it, opening the survey', async () => {
    const run = oid();
    await db().collection('surveyRuns').insertOne({ _id: run, kpmId: KPM_A, kind: 'nps', periodKey: '2026-Q4', opensOn: '2026-11-20', closesOn: '2026-12-03', openedAt: new Date('2026-11-20'), deletedAt: null });
    await db().collection('surveyParticipation').insertMany([
      { kpmId: KPM_A, runId: String(run), membershipId: S(M.a1), submittedAt: null, deletedAt: null },
      { kpmId: KPM_A, runId: String(run), membershipId: S(M.a2), submittedAt: new Date('2026-11-25'), deletedAt: null },
    ]);
    clock.set(at('2026-11-30T09:00:00'));
    await office.scheduler.tick();
    expect(await rows({ kind: 'N12' })).toEqual([expect.objectContaining({
      membershipId: S(M.a1), title: 'Survei belum diisi', body: 'Tinggal 3 hari, sampai 3 Des 2026.', url: `/surveys/${String(run)}`, ref: `${String(run)}:reminder`,
    })]);
  });

  it('runs every active KPM on its own: KPM B’s members get KPM B’s notices, the suspended KPM gets none', async () => {
    clock.set(at('2026-11-30T20:00:00'));
    const report = await office.scheduler.tick();
    expect(report.push).toBe('on');
    expect(report.offices.map((o) => o.kpmId).sort()).toEqual([KPM_A, KPM_B].sort());
    const n2 = await rows({ kind: 'N2' });
    expect(n2.filter((r) => r.membershipId === S(M.b1))).toHaveLength(1);
    expect(n2.some((r) => r.membershipId === S(M.off1))).toBe(false);
    const byKpm = await office.models.notices.find({ membershipId: S(M.b1) }).lean().exec();
    expect(byKpm.every((r) => (r as { kpmId?: string }).kpmId === KPM_B)).toBe(true);
    // The staff admin is office staff: no evening reminder.
    expect(n2.some((r) => r.membershipId === S(M.staff))).toBe(false);
  });

  it('OD-499 push off: the scheduler writes nothing', async () => {
    const off = pushOffice(clock, null);
    clock.set(at('2026-11-30T20:00:00'));
    expect(await off.scheduler.tick()).toEqual({ push: 'off', offices: [], errors: [] });
    expect(await rows()).toEqual([]);
  });
});
