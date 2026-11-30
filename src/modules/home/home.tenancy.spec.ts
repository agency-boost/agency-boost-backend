import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import {
  buildCoachingOffice, COMPANY, KPM_A, KPM_B, ROSTER_NOW, ROSTER_TODAY, type CoachingOffice, type Who,
} from '../../../test/coaching-office';
import { HomeService, type HomeView } from './home.service';

/**
 * **Home's read on real rows** (UI V1, Phase 18.11 T11; UI-100, UI-101; `functional/home.md`): office 0417 (KPM A) beside
 * 0555 (KPM B), the coaching roster's office (`test/coaching-office.ts`) — *today* is Monday 14 September 2026, 10:00 in
 * Jakarta. Every figure is held against the screen it must equal: the Unit Dashboard's tile, the Calendar's today, the
 * activity log's saved totals.
 *
 * ```
 * AGUS (AB) ─┬── INDAH, DIMAS                 his Unit (with him)
 *            ├── DEWI (AAB, nobody)
 *            ├── LUKAS ── TARI
 *            └── SARI (AAB) ─┬── RINA, BUDI   RINA logs every day; coached today by Sari, an item due today
 *                            └── NINA ── DODI
 * ```
 */
describe('GET /home, on real rows (Phase 18.11 T11)', () => {
  let wired: ReturnType<typeof configModule>;
  let office: CoachingOffice;
  let home: HomeService;
  const db = () => mongoose.connection.db!;
  const clock = () => wired.clock as FixedClock;

  beforeAll(async () => {
    await startMongo();
    wired = configModule(ROSTER_NOW);
    await clearCollections();
    office = await buildCoachingOffice(wired);
    home = new HomeService(
      new TenantDay(wired.kpms as never, wired.clock),
      wired.unitDashboard,
      wired.coachingReadings,
      wired.activityReadings,
      wired.memberships,
      wired.leadReadings,
      wired.calendar,
      wired.subjectReads,
      // UI-111: a stored photo is a key, signed into a link per read; here a link the test can read.
      { linksFor: async (keys: (string | null | undefined)[]) =>
        new Map(keys.filter((k): k is string => !!k).map((k) => [k, `https://signed.test/${k}`])) } as never,
      wired.clock,
      wired.users as never,
      wired.orgLevels,
      // P19.9-T3 AC-6: *New hires* is `/new-hires`' own count.
      wired.newHires,
    );

    // Indah's day: a lead whose next action is today, a meeting at 15:00 today, one tomorrow, one declined.
    const entry = (who: Who, title: string, startsAt: string, endsAt: string, over: Record<string, unknown> = {}) => ({
      kpmId: KPM_A, organiserMembershipId: office.id[who], type: 'meeting', title, notes: '',
      startsAt: new Date(startsAt), endsAt: new Date(endsAt), startsOn: null, endsOn: null, allDay: false,
      attendees: [], version: 1, deletedAt: null, ...over,
    });
    await db().collection('calendarEvents').insertMany([
      entry('INDAH', 'Weekly unit huddle', '2026-09-14T08:00:00Z', '2026-09-14T09:00:00Z'),
      entry('INDAH', 'Client review', '2026-09-15T02:00:00Z', '2026-09-15T03:00:00Z', { type: 'client' }),
      // Already over at 10:00: counted in today's meetings, not among what is next.
      entry('INDAH', 'Early stand-up', '2026-09-14T01:00:00Z', '2026-09-14T01:30:00Z'),
      // A trip is a line on the day, never a meeting.
      entry('INDAH', 'Surabaya', '2026-09-13T17:00:00Z', '2026-09-15T17:00:00Z', {
        type: 'travel', allDay: true, startsOn: '2026-09-14', endsOn: '2026-09-15',
      }),
      // Another office's entry under Indah's id: never hers.
      entry('INDAH', 'Office B meeting', '2026-09-14T06:00:00Z', '2026-09-14T07:00:00Z', { kpmId: KPM_B }),
    ]);
    const lead = (who: Who, name: string, over: Record<string, unknown> = {}) => ({
      kpmId: KPM_A, ownerMembershipId: office.id[who], type: 'sales', name, statusCode: null, outcome: null,
      commitments: [], nextActionDate: ROSTER_TODAY, nextActionNote: 'Invite BOP', version: 4, deletedAt: null,
      dateRegistered: new Date('2026-08-01T02:00:00Z'), contact: { phone: '+6281211002200', email: 'wiwik@example.test' },
      transitions: [], ...over,
    });
    await db().collection('leads').insertMany([
      lead('INDAH', 'Ibu Wiwik Setyaningsih'),
      // Tomorrow's, a closed one and a deleted one are not today's work.
      lead('INDAH', 'Pak Teddy', { nextActionDate: '2026-09-15' }),
      lead('INDAH', 'Ibu Closed', { outcome: 'won' }),
      lead('INDAH', 'Ibu Deleted', { deletedAt: new Date('2026-09-01T00:00:00Z') }),
      lead('INDAH', 'Office B lead', { kpmId: KPM_B }),
    ]);
  }, 120_000);
  afterAll(stopMongo);

  const read = (who: Who, query: Parameters<HomeService['read']>[1] = {}): Promise<HomeView> => home.read(office.as(who), query);
  const team = (view: HomeView) => view.leader!.team.map((p) => office.name[whoOf(p.membershipId)]);
  const whoOf = (id: string) => (Object.keys(office.id) as Who[]).find((w) => office.id[w] === id)!;

  describe('UI-100 the leader’s tiles', () => {
    it('P19.18-T4 AC-1 Active Agent is the Unit Dashboard’s number: the upload’s active people of the month, out of everybody in the Group', async () => {
      const [view, dashboard] = await Promise.all([read('AGUS'), wired.unitDashboard.read(office.as('AGUS'), { scope: 'direct' })]);
      const tile = dashboard.tiles.activeAgent;
      expect(view.leader!.activeAgent).toMatchObject({ count: tile.count ?? 0, held: tile.held, of: dashboard.tiles.team.total });
      // The split adds up: his Direct Unit — Dewi in it since ADR-0271 §2 — and the rest of his Grup langsung.
      const { unit, aab } = view.leader!.activeAgent;
      expect([unit.of, aab.of]).toEqual([4, 7]);
      expect(unit.count + aab.count).toBe(view.leader!.activeAgent.count);
      expect(view.month).toBe(dashboard.month);
    });

    it('P19.18-T4 AC-1 the same for an AAB’s own unit, whatever period the dashboard shows', async () => {
      const sari = await wired.unitDashboard.read(office.as('SARI'), { period: '7d' });
      expect((await read('SARI')).leader!.activeAgent).toMatchObject({
        count: sari.tiles.activeAgent.count ?? 0, held: sari.tiles.activeAgent.held, of: sari.tiles.team.total,
      });
    });

    it('UI-100 Coaching 7 hari counts members coached in the last 7 days over the same manpower, split Unit / AAB', async () => {
      const view = await read('AGUS');
      // Indah (4 days ago) in his Unit of four (Dewi in it, ADR-0271 §2); Rina (today) and Budi (2 days ago, by a coach since
      // gone) of the AAB side's seven. Sari's 1:1 was twelve days ago; Dimas's is a draft, which never counts.
      expect(view.leader!.coached7d).toEqual({ count: 3, of: 11, unit: { count: 1, of: 4 }, aab: { count: 2, of: 7 } });
      expect(view.leader!.coached7d.of).toBe(view.leader!.activeAgent.of);
    });
  });

  describe('UI-101 Laporan tim', () => {
    it('UI-101 lists everybody in the Group but the reader, empty both days first, then empty today, then the rest', async () => {
      const view = await read('AGUS');
      // Within each rank the roster's order (P19.18-T1 AC-6): Dewi in his unit after him, Sari's unit before Lukas's.
      expect(team(view)).toEqual([
        'Dewi Lestari', 'Dimas Pratama', 'Indah Permatasari', 'Sari Puspita', 'Budi Santoso', 'Nina Lestari',
        'Dodi Kurniawan', 'Lukas Hartono', 'Tari Anggraini', 'Rina Wijaya',
      ]);
      expect(view.leader!.team.some((p) => p.membershipId === office.id.AGUS)).toBe(false);
      // P19.18-T1 AC-6: his Unit is Direct Unit — Dewi, an AAB with no team, in it.
      expect(view.leader!.team.filter((p) => p.inUnit).map((p) => whoOf(p.membershipId)).sort()).toEqual(['DEWI', 'DIMAS', 'INDAH']);
      // A field leader's list is not grouped (P19.18-T4).
      expect(view.leader!.office).toBeNull();
      expect(view.leader!.team.every((p) => p.unitKey === null)).toBe(true);
    });

    it('L7 an AAB reads Laporan tim of their own unit only: a peer AAB’s and the AB’s other units’ agents are absent', async () => {
      const view = await read('SARI');
      expect([...team(view)].sort()).toEqual(['Budi Santoso', 'Dodi Kurniawan', 'Nina Lestari', 'Rina Wijaya']);
      const listed = new Set(view.leader!.team.map((p) => p.membershipId));
      for (const who of ['AGUS', 'INDAH', 'DIMAS', 'DEWI', 'LUKAS', 'TARI', 'PEER_AAB', 'PEER_AGENT', 'SARI'] as Who[]) {
        expect({ who, listed: listed.has(office.id[who]) }).toEqual({ who, listed: false });
      }
    });

    it('UI-101 counts match Activity Management per person per day, on the office’s calendar', async () => {
      const view = await read('AGUS');
      const counts = await wired.activityReadings.perPersonPerDay(
        office.as('AGUS'), view.leader!.team.map((p) => p.membershipId), ['2026-09-13', ROSTER_TODAY],
      );
      for (const person of view.leader!.team) {
        expect({ who: person.name, yesterday: person.yesterday, today: person.today }).toEqual({
          who: person.name,
          yesterday: counts.get(person.membershipId)?.get('2026-09-13') ?? null,
          today: counts.get(person.membershipId)?.get(ROSTER_TODAY) ?? null,
        });
      }
      const rina = view.leader!.team.find((p) => p.membershipId === office.id.RINA)!;
      expect([rina.yesterday, rina.today]).toEqual([54, 54]);
    });

    it('UI-101 carries each person’s WhatsApp number and a signed photo link, never the stored key', async () => {
      await db().collection('users').updateOne({ fullName: 'Dimas Pratama' }, { $set: { phone: '+6281299990000', avatarUrl: 'user/x/avatar/1.jpg' } });
      const dimas = (await read('AGUS')).leader!.team.find((p) => p.membershipId === office.id.DIMAS)!;
      expect(dimas.phone).toBe('+6281299990000');
      expect(dimas.photoUrl).toBe('https://signed.test/user/x/avatar/1.jpg');
      const indah = (await read('AGUS')).leader!.team.find((p) => p.membershipId === office.id.INDAH)!;
      expect([indah.phone, indah.photoUrl]).toEqual([null, null]);
    });

    it('P19.9-T2 AC-2 names each person’s rung, the code and the company’s own label, from the roster already read', async () => {
      const view = await read('AGUS');
      const rung = (who: Who) => view.leader!.team.find((p) => p.membershipId === office.id[who])!.rung;
      expect(rung('SARI')).toEqual({ code: 'AAB', label: 'AAB' });
      expect(rung('DEWI')).toEqual({ code: 'AAB', label: 'AAB' });
      expect(rung('RINA')).toEqual({ code: 'AGENT', label: 'Agent' });
      expect(rung('LUKAS')).toEqual({ code: 'AGENT', label: 'Agent' });
      // The company's own words: a ladder that calls its Agent rung *Business Partner* is read as it says.
      await db().collection('companyOrgLevels').updateOne({ companyId: COMPANY, code: 'AGENT' }, { $set: { label: 'Business Partner' } });
      try {
        expect((await read('AGUS')).leader!.team.find((p) => p.membershipId === office.id.RINA)!.rung)
          .toEqual({ code: 'AGENT', label: 'Business Partner' });
      } finally {
        await db().collection('companyOrgLevels').updateOne({ companyId: COMPANY, code: 'AGENT' }, { $set: { label: 'Agent' } });
      }
    });

    it('UI-101 records each person on the list as read, surface home, over yesterday and today — and nobody for an agent', async () => {
      const entries = () => db().collection('auditLog').countDocuments({ 'after.surface': 'home' });
      const before = await entries();
      await read('AGUS');
      expect(await entries()).toBe(before + 10);
      const one = await db().collection('auditLog').findOne({ 'after.surface': 'home', targetMembershipId: office.id.RINA });
      expect(one?.after).toEqual({ surface: 'home', from: '2026-09-13', to: ROSTER_TODAY });
      await read('INDAH');
      expect(await entries()).toBe(before + 10);
    });

    it('UI-101 “today” turns at the office’s midnight: at 00:30 in Jakarta Rina’s 54 is yesterday’s', async () => {
      clock().set(new Date('2026-09-14T17:30:00Z'));
      try {
        const view = await read('AGUS');
        expect(view.today).toBe('2026-09-15');
        const rina = view.leader!.team.find((p) => p.membershipId === office.id.RINA)!;
        expect([rina.yesterday, rina.today]).toEqual([54, null]);
        // Reported yesterday, not today: before the rest, after nobody — and nobody else reported either day.
        expect(team(view).at(-1)).toBe('Rina Wijaya');
      } finally {
        clock().set(ROSTER_NOW);
      }
    });
  });

  /*
   * **Home by role** (P19.8-T2 AC-10; ADR-0228 §4; OD-283, OD-284 by their defaults): *Leads* and *New hires* are every
   * reader's; the leader's block every leader's by role, a leader with nobody yet at zero. *Tim saya*'s own figures
   * (`members`, `recruitmentPipeline`) left the answer with the block (ADR-0228 §2).
   */
  describe('P19.8-T2 AC-10 Home by role', () => {
    const zero = { count: 0, of: 0 };
    const ZERO_BLOCK = {
      activeAgent: { ...zero, unit: zero, aab: zero, held: false }, coached7d: { ...zero, unit: zero, aab: zero }, team: [], office: null,
    };

    it('P19.8-T2 AC-10 an AAB who leads nobody gets the leader block at zero, not null — and nobody is recorded as read', async () => {
      const before = await db().collection('auditLog').countDocuments({ 'after.surface': 'home' });
      const view = await read('DEWI');
      expect(view.leader).toEqual(ZERO_BLOCK);
      expect(view.newHires).toBe(0);
      expect(await db().collection('auditLog').countDocuments({ 'after.surface': 'home' })).toBe(before);
    });

    /*
     * *Changed 2026-11-20 (P19.18-T4; ADR-0271 §7; the brief's part B, gap 1):* the Owner's and an Admin's team parts are the
     * whole office — Maya, who leads nobody, too. From P19.12-T6 the Owner's was his *Grup langsung*, himself alone.
     */
    it('P19.18-T4 AC-1 every leader by role gets the block; the Owner and an Admin, leading somebody or not, over the whole office; an Agent none', async () => {
      for (const who of ['AGUS', 'SARI'] as Who[]) {
        const view = await read(who);
        expect({ who, team: view.leader!.team.length > 0 }).toEqual({ who, team: true });
      }
      for (const who of ['OWNER', 'ADMIN'] as Who[]) {
        const view = await read(who);
        // Sixteen active people in office A, the reader left off the list; Fajar, who left, never.
        expect({ who, team: view.leader!.team.length, of: view.leader!.activeAgent.of, scope: view.leader!.office?.scope })
          .toEqual({ who, team: 15, of: 16, scope: 'downline' });
        expect(view.leader!.team.map((p) => p.membershipId)).not.toContain(office.id.LEFT);
      }
      for (const who of ['INDAH', 'RINA', 'DODI'] as Who[]) {
        const view = await read(who);
        expect({ who, leader: view.leader }).toEqual({ who, leader: null });
        expect({ who, newHires: view.newHires }).toEqual({ who, newHires: 0 });
      }
    });

    it('P19.9-T1 AC-5 OD-283 Leads is every open lead the reader owns, any type and any stage — what /leads opens on — not a won, a lost or a deleted one, not another member’s, not another office’s', async () => {
      const lead = (over: Record<string, unknown>) => ({
        kpmId: KPM_A, ownerMembershipId: office.id.INDAH, type: 'recruitment', name: 'Calon', statusCode: null, outcome: null,
        commitments: [], nextActionDate: null, nextActionNote: null, version: 1, deletedAt: null,
        dateRegistered: new Date('2026-09-01T02:00:00Z'), contact: { phone: null, email: null }, transitions: [], ...over,
      });
      // The office's terminal Recruit stage is the fixture's own, provisioned from the default pipeline. A second row on
      // (kpmId, code) inserted here would pass only while the unique index had not been built yet.
      expect(await db().collection('leadStatuses').findOne({
        kpmId: KPM_A, pipeline: 'recruitment', code: 'NEW_ACTIVE_AGENT', isTerminal: true, status: 'active', deletedAt: null,
      })).not.toBeNull();
      const { insertedIds } = await db().collection('leads').insertMany([
        lead({ name: 'Calon satu', statusCode: 'MEETING_SCHEDULED' }),
        lead({ name: 'Calon dua', outcome: 'lost' }),
        lead({ name: 'Calon tiga', deletedAt: new Date('2026-09-02T02:00:00Z') }),
        // On the office's terminal stage, and one of no type yet: both open leads on /leads, so both on the tile (R1).
        lead({ name: 'Calon empat', statusCode: 'NEW_ACTIVE_AGENT' }),
        lead({ name: 'Belum dipilih', type: null }),
        // Another member's, and another office's under Indah's id.
        lead({ name: 'Calon Dimas', ownerMembershipId: office.id.DIMAS }),
        lead({ name: 'Calon kantor B', kpmId: KPM_B }),
        lead({ name: 'Klien kantor B', kpmId: KPM_B, type: 'sales' }),
      ]);
      try {
        // Ibu Wiwik and Pak Teddy (sales, open), Calon satu, Calon empat and Belum dipilih: five. Ibu Closed (won), Calon
        // dua (lost), Ibu Deleted and the rest: none. P19.8-T2's Sales + Recruit read three here.
        const view = await read('INDAH');
        expect(view.leads).toBe(5);
        // Exactly what /leads opens on: *Leads milik: Saya*, *Semua* (P19.9-T1 AC-1, AC-2).
        const list = await wired.leadRecords.list(office.as('INDAH'), { scope: 'own', outcome: 'open' });
        expect(view.leads).toBe(list.total);
        // A leader's downline's leads are theirs, never the leader's (OD-286: they are *Tim*, not *Saya*).
        expect((await read('AGUS')).leads).toBe(0);
        expect((await wired.leadRecords.list(office.as('AGUS'), { scope: 'own', outcome: 'open' })).total).toBe(0);
      } finally {
        await db().collection('leads').deleteMany({ _id: { $in: Object.values(insertedIds) } });
      }
    });

    it('P19.8-T2 AC-10 an Agent has Leads too, and office B’s reader never counts office A’s', async () => {
      const view = await read('B_AB');
      expect(view.leads).toBe(0);
      expect((await read('INDAH')).leads).toBe(2);
    });

    it('P19.8-T2 AC-10 with a team, the leader block is the Unit Dashboard’s rows', async () => {
      const [view, dashboard] = await Promise.all([read('AGUS'), wired.unitDashboard.read(office.as('AGUS'))]);
      expect(view.leader!.team.length).toBe(dashboard.tiles.team.total - 1);
      expect(Object.keys(view.leader!).sort()).toEqual(['activeAgent', 'coached7d', 'office', 'team']);
    });

    it('P19.9-T3 AC-6 OD-288 New hires is what /new-hires opens on — this calendar year’s new hires in reach — not last year’s, and not the Unit Dashboard’s', async () => {
      // Dimas joined this year as a new hire, Indah last year; neither has a first sale.
      const set = (who: Who, joinDate: string | null, joinedAs: string | null) => db().collection('memberships')
        .updateOne({ _id: new mongoose.Types.ObjectId(office.id[who]) }, { $set: { joinDate, joinedAs } });
      await set('DIMAS', '2026-03-01', 'new_hire');
      await set('INDAH', '2025-11-20', 'new_hire');
      try {
        const [view, roster, last, dashboard] = await Promise.all([
          read('AGUS'), wired.newHires.roster(office.as('AGUS')), wired.newHires.roster(office.as('AGUS'), 'previous'),
          wired.unitDashboard.read(office.as('AGUS')),
        ]);
        const listed = (r: typeof roster) => Object.values(r.sections).flat().map((row) => row.hire.membershipId);
        expect(listed(roster)).toEqual([office.id.DIMAS]);
        expect(view.newHires).toBe(1);
        expect(listed(last)).toEqual([office.id.INDAH]);
        // The dashboard's *Tim Anda* keeps its own rule: every new hire before a first sale, whatever the year.
        expect(dashboard.tiles.team.newHires).toBe(2);
        // Sari coaches neither, and an Agent nobody: 0 — as `/new-hires` would answer them nobody.
        expect([(await read('SARI')).newHires, (await read('INDAH')).newHires]).toEqual([0, 0]);
        // Office B's reader never counts office A's.
        expect((await read('B_AB')).newHires).toBe(0);
      } finally {
        await set('DIMAS', null, null);
        await set('INDAH', null, null);
      }
    });

    it('P19.8-T2 AC-7 P19.11-T1 AC-3 an entry row is the Calendar’s own entry, which opens its detail, and only for its reader: another office’s read is 404', async () => {
      const view = await read('INDAH');
      const row = view.actions.find((a) => a.kind === 'entry');
      expect(row).toBeDefined();
      const id = row!.kind === 'entry' ? row!.entry.entryId : '';
      const entry = await wired.calendar.readOne(office.as('INDAH'), id);
      expect(entry.title).toBe('Weekly unit huddle');
      // The row is what the detail reads, field for field.
      expect(row!.kind === 'entry' && row!.entry).toEqual(entry);
      await expect(wired.calendar.readOne(office.as('B_AB'), id)).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('UI-100 the reader’s own blocks', () => {
    it('UI-100 an agent sees no leader tiles and no Laporan tim', async () => {
      expect((await read('INDAH')).leader).toBeNull();
      expect((await read('RINA')).leader).toBeNull();
    });

    it('UI-100 Aktivitas saya and the chart are the seven office days ending today, from the saved totals', async () => {
      const rina = await read('RINA');
      expect(rina.activity.days.map((d) => d.date)).toEqual([
        '2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13', ROSTER_TODAY,
      ]);
      expect(rina.activity.days.map((d) => d.count)).toEqual([54, 54, 54, 54, 54, 54, 54]);
      expect([rina.activity.today, rina.activity.yesterday, rina.activity.total]).toEqual([54, 54, 378]);

      // Indah logged to the 10th: three days, then four of nothing — 0 today, so the tile offers + Log.
      const indah = await read('INDAH');
      expect(indah.activity.days.map((d) => d.count)).toEqual([39, 39, 39, 0, 0, 0, 0]);
      expect(indah.activity.today).toBe(0);
    });

    it('UI-100 Jadwal hari ini is Calendar’s count of today: timed items (no trip, not another office’s) and open Tugas', async () => {
      const [view, calendar] = await Promise.all([read('INDAH'), wired.calendar.today(office.as('INDAH'))]);
      expect(view.schedule).toEqual({ meetings: calendar.meetings, tasks: calendar.tasks });
      expect(view.schedule).toEqual({ meetings: 2, tasks: 1 });
    });

    // *Rewritten 2026-11-10 (P19.11-T1 AC-3, UX-2):* today's alone, in the Calendar's own shapes — where the third row was
    // the next day's *Client review*, and the rows were Home's own.
    it('P19.11-T1 AC-3 Aksi hari ini is today’s alone: its Tugas first, then today’s timed item still to come — never the next day’s', async () => {
      const [view, calendar] = await Promise.all([read('INDAH'), wired.calendar.today(office.as('INDAH'))]);
      expect(view.actions.map((a) => a.kind)).toEqual(['task', 'entry']);
      // The Calendar's own task, as the Agenda's checklist reads it.
      expect(view.actions[0]).toEqual({ kind: 'task', task: calendar.taskItems[0] });
      expect(view.actions[0]).toMatchObject({
        kind: 'task',
        task: {
          source: 'lead', name: 'Ibu Wiwik Setyaningsih', note: 'Invite BOP', date: ROSTER_TODAY, phone: '+6281211002200',
          lead: { version: 4 }, coaching: null, done: false,
        },
      });
      expect(view.actions[1]).toMatchObject({
        kind: 'entry',
        entry: { type: 'meeting', title: 'Weekly unit huddle', date: ROSTER_TODAY, start: '15:00', end: '16:00', readerIs: 'organiser' },
      });
      // Tomorrow's entry and lead, an entry already over, a trip: none of them.
      expect(JSON.stringify(view.actions)).not.toMatch(/Client review|Pak Teddy|Early stand-up|Surabaya/);
    });

    it('P19.11-T1 AC-1 AC-2 AC-3 a task ticked today stays on Aksi hari ini in its place, done, and Jadwal hari ini no longer counts it', async () => {
      const wiwik = { kpmId: KPM_A, name: 'Ibu Wiwik Setyaningsih' };
      await db().collection('leads').updateOne(wiwik, {
        $set: {
          nextActionDate: null, nextActionNote: null,
          nextActionDone: { date: ROSTER_TODAY, note: 'Invite BOP', at: ROSTER_NOW, byMembershipId: office.id.INDAH },
        },
      });
      try {
        const view = await read('INDAH');
        expect(view.schedule).toEqual({ meetings: 2, tasks: 0 });
        expect(view.actions.map((a) => a.kind)).toEqual(['task', 'entry']);
        expect(view.actions[0]).toMatchObject({
          kind: 'task', task: { name: 'Ibu Wiwik Setyaningsih', note: 'Invite BOP', date: ROSTER_TODAY, done: true },
        });
      } finally {
        await db().collection('leads').updateOne(wiwik, { $set: { nextActionDate: ROSTER_TODAY, nextActionNote: 'Invite BOP', nextActionDone: null } });
      }
    });

    it('UI-100 P19.11-T1 AC-3 a coaching action item due today is a Tugas from the leader who coached them, with their number', async () => {
      await db().collection('users').updateOne({ fullName: 'Sari Puspita' }, { $set: { phone: '+6281277778888' } });
      const view = await read('RINA');
      expect(view.schedule.tasks).toBe(1);
      expect(view.actions[0]).toEqual({
        kind: 'task',
        task: {
          taskId: expect.stringMatching(/^coaching:.+:RINA-1$/), source: 'coaching', date: ROSTER_TODAY, ownerMembershipId: office.id.RINA,
          name: 'Sari Puspita', note: 'Book two presentations', phone: '+6281277778888', lead: null,
          coaching: { sessionId: expect.any(String), itemId: 'RINA-1', coachMembershipId: office.id.SARI }, done: false,
        },
      });
    });

    it('L1 a coach who has left keeps their name on the item and serves no number', async () => {
      const sari = new mongoose.Types.ObjectId(office.id.SARI);
      await db().collection('users').updateOne({ fullName: 'Sari Puspita' }, { $set: { phone: '+6281277778888' } });
      await db().collection('memberships').updateOne({ _id: sari }, { $set: { status: 'removed' } });
      try {
        const view = await read('RINA');
        expect(view.actions[0]).toMatchObject({
          kind: 'task',
          task: { source: 'coaching', name: 'Sari Puspita', phone: null, coaching: { itemId: 'RINA-1', coachMembershipId: office.id.SARI } },
        });
        expect(JSON.stringify(view)).not.toContain('81277778888');
      } finally {
        await db().collection('memberships').updateOne({ _id: sari }, { $set: { status: 'active' } });
      }
    });

    // *Rewritten 2026-11-10 (P19.11-T1 AC-3, UX-2):* a later day's event filled a short list; it never does now.
    it('P19.11-T1 AC-3 an event they joined today is a row in the Calendar’s shape, with its end; a later day’s and another office’s never', async () => {
      const event = (kpmId: string, title: string, startsAt: string, endsAt: string) => {
        const _id = new mongoose.Types.ObjectId();
        return {
          _id, kpmId, code: `EV-${_id.toString().slice(-6)}`, typeCode: 'BOP', title, blurb: '', description: '',
          startsAt: new Date(startsAt), endsAt: new Date(endsAt), location: 'Kantor KPM', locationUrl: null,
          audience: { issuer: 'kpm', scope: 'all' }, version: 1, status: 'active', archivedAt: null, deletedAt: null,
        };
      };
      // 15:00 to 17:00 today in Jakarta; the 16th; office B's today.
      const going = event(KPM_A, 'BOP Surabaya', '2026-09-14T08:00:00Z', '2026-09-14T10:00:00Z');
      const later = event(KPM_A, 'BOP Malang', '2026-09-16T02:00:00Z', '2026-09-16T04:00:00Z');
      const elsewhere = event(KPM_B, 'Office B BOP', '2026-09-14T06:00:00Z', '2026-09-14T07:00:00Z');
      await db().collection('eventTypes').insertOne({
        kpmId: KPM_A, code: 'BOP', label: 'Business Opportunity Presentation', displayOrder: 1, version: 1, status: 'active',
        deletedAt: null,
      });
      await db().collection('events').insertMany([going, later, elsewhere]);
      await db().collection('eventRsvps').insertMany([going, later, elsewhere].map((e) => ({
        kpmId: e.kpmId, eventId: String(e._id), membershipId: office.id.DODI, rsvpStatus: 'going', rsvpAt: null,
        cancelledAt: null, claimedAt: null, confirmedAttended: null, deletedAt: null,
      })));
      try {
        expect((await read('DODI')).actions).toEqual([{
          kind: 'event',
          event: {
            eventId: String(going._id), title: 'BOP Surabaya', type: { code: 'BOP', label: 'Business Opportunity Presentation' },
            location: 'Kantor KPM', allDay: false, date: ROSTER_TODAY, start: '15:00', end: '17:00', startsOn: null, endsOn: null,
            startsAt: '2026-09-14T08:00:00.000Z', endsAt: '2026-09-14T10:00:00.000Z',
          },
        }]);
      } finally {
        await db().collection('eventRsvps').deleteMany({ membershipId: office.id.DODI });
        await db().collection('events').deleteMany({ _id: { $in: [going._id, later._id, elsewhere._id] } });
        await db().collection('eventTypes').deleteMany({ code: 'BOP' });
      }
    });

    it('P19.11-T1 AC-4 nothing today: no rows — the screen says so', async () => {
      expect((await read('DODI')).actions).toEqual([]);
    });

    it('P19.11-T1 AC-5 now carries the instant the read was made, from which the page counts on to midnight', async () => {
      expect((await read('INDAH')).now).toEqual({ minute: 10 * 60, at: ROSTER_NOW.toISOString() });
    });

    it('UI-100 the quote and the pose of the day are the office day’s', async () => {
      // 14 September 2026 is day 20710: quote #11 (index 10), pose 20710 mod 4 = 2, *pointing*.
      expect((await read('INDAH')).quote).toEqual({
        index: 10, person: 'Thomas Edison', pose: 'pointing',
        text: 'Genius is one percent inspiration and ninety-nine percent perspiration.',
      });
      expect((await read('INDAH')).now.minute).toBe(10 * 60);
    });
  });

  describe('cross-tenant', () => {
    it('another office’s rows filed under this office’s ids reach nobody here', async () => {
      await db().collection('activityLogs').insertOne({
        kpmId: KPM_B, membershipId: office.id.AGUS, localDate: ROSTER_TODAY, entries: [], totalCount: 99,
        source: 'self', enteredByMembershipId: office.id.AGUS, version: 1, frozenAt: null, corrections: [], deletedAt: null,
      });
      const agus = await read('AGUS');
      expect(agus.activity.today).toBe(0);
      expect(JSON.stringify(agus)).not.toContain(office.id.B_AGENT);
    });

    it('P19.18-T4 cross-tenant: office B’s Owner reads office B’s whole office alone, and nothing of office A', async () => {
      const b = office.as('B_AB');
      const owner = new RequestContext(b.userId, 'none', { ...b.membership!, isKpmOwner: true });
      const view = await home.read(owner);
      expect(view.leader!.team.map((p) => p.membershipId)).toEqual([office.id.B_AGENT]);
      expect(view.leader!.office?.scope).toBe('downline');
      expect(JSON.stringify(view)).not.toContain(office.id.AGUS);
    });

    it('office B’s leader reads office B’s team alone, and nothing of office A', async () => {
      const view = await read('B_AB');
      expect(view.leader!.team.map((p) => p.membershipId)).toEqual([office.id.B_AGENT]);
      expect(view.leader!.activeAgent.of).toBe(2);
      const body = JSON.stringify(view);
      for (const who of ['AGUS', 'INDAH', 'RINA', 'SARI'] as Who[]) expect(body).not.toContain(office.id[who]);
      expect(body).not.toContain('Office B meeting');
      expect(view.actions).toEqual([]);
    });
  });

  /**
   * **P19.18-T4 — Home for the KPM Owner and an Admin: the whole office** (ADR-0271 §7; the brief's part B, gap 1): *Active
   * Agent* and *Coaching 7 hari* over everybody, *Laporan aktivitas tim* grouped by unit in the roster's order, and the view
   * the reader narrows it to (`?scope=`).
   */
  describe('P19.18-T4 the whole office for its Owner and an Admin', () => {
    it('P19.18-T4 AC-2 the Owner’s list is grouped by unit — Agus’s, Hendra’s, Maya’s — each in the roster’s order, AB → AAB → agents', async () => {
      const view = await read('OWNER');
      const lines = view.leader!.office!.units;
      expect(lines.map((l) => [l.leader?.name ?? null, l.count, l.isReader])).toEqual([
        ['Agus Salim', 11, false], ['Hendra Gunawan', 3, false], ['Maya Kusuma', 1, false],
      ]);
      // Every person names their line, and the list runs line by line.
      const keys = view.leader!.team.map((p) => p.unitKey);
      expect(keys.every((k) => k !== null)).toBe(true);
      expect(keys.filter((k, i) => i === 0 || keys[i - 1] !== k)).toEqual(lines.map((l) => l.key));
      // Inside Agus's: Agus first, then Dewi (an AAB with no team), then his agents; Sari's team after them.
      const agus = view.leader!.team.filter((p) => p.unitKey === office.id.AGUS).map((p) => whoOf(p.membershipId));
      expect(agus.slice(0, 4)).toEqual(['AGUS', 'DEWI', 'DIMAS', 'INDAH']);
      expect(agus).toEqual(expect.arrayContaining(['SARI', 'NINA', 'DODI', 'LUKAS', 'TARI']));
      // An AB is never his AAB: Hendra heads his own line.
      expect(view.leader!.team.find((p) => p.membershipId === office.id.PEER_AB)!.unitKey).toBe(office.id.PEER_AB);
    });

    it('P19.18-T4 AC-1 the Owner’s tiles over the whole office — no AB stops them — and the same numbers as the Unit Dashboard’s', async () => {
      const [view, dashboard] = await Promise.all([read('OWNER'), wired.unitDashboard.read(office.as('OWNER'))]);
      expect(dashboard.scope).toBe('downline');
      expect(view.leader!.activeAgent).toMatchObject({ count: dashboard.tiles.activeAgent.count ?? 0, of: dashboard.tiles.team.total });
      expect(view.leader!.coached7d.of).toBe(dashboard.tiles.team.total);
    });

    it('P19.18-T4 AC-2 the Owner narrows it like an AB: Direct Unit is himself alone, Grup informal his group’s', async () => {
      const unit = await read('OWNER', { scope: 'unit' });
      expect(unit.leader!.office).toMatchObject({ scope: 'unit', scopes: { offered: ['unit', 'direct', 'informal', 'downline'], default: 'downline' } });
      expect(unit.leader!.team).toEqual([]);
      expect(unit.leader!.activeAgent.of).toBe(1);
      // A view not offered falls back to the default, never a refusal.
      expect((await read('ADMIN', { scope: 'unit' })).leader!.office!.scope).toBe('downline');
    });

    it('P19.18-T4 test accounts are never on the list nor in the tiles (ADR-0267 §1)', async () => {
      await db().collection('memberships').updateOne({ _id: new mongoose.Types.ObjectId(office.id.TARI) }, { $set: { testAccount: true } });
      try {
        const view = await read('OWNER');
        expect(view.leader!.team.map((p) => p.membershipId)).not.toContain(office.id.TARI);
        expect(view.leader!.activeAgent.of).toBe(15);
        expect(view.leader!.coached7d.of).toBe(15);
      } finally {
        await db().collection('memberships').updateOne({ _id: new mongoose.Types.ObjectId(office.id.TARI) }, { $set: { testAccount: false } });
      }
    });

    /*
     * The browser walk of Phases 19.32–19.41 (2026-11-30), finding A: Nadia, 0417's staff admin, read *Active Agent 24 dari
     * 32* where the Owner and the Admin read 31 — the head of her own read is herself, put in by id, past the clause that
     * leaves every staff admin out of every count (ADR-0291 §4; P19.32-T3 AC-3: *"never … in any dashboard denominator"*).
     */
    it('P19.32-T3 AC-3 OD-600 a staff admin is in no figure of her own Home: the office’s denominators are the Owner’s, her Unit nobody', async () => {
      const staffId = new mongoose.Types.ObjectId();
      const userId = new mongoose.Types.ObjectId();
      await db().collection('users').insertOne({
        _id: userId, email: 'staf@coaching.test', passwordHash: 'x', fullName: 'Nadia Kartika', status: 'active',
        platformRole: 'none', deletedAt: null,
      });
      // As `HierarchyService.createStaff` writes it: an Admin on the entry rung, no code, no leader, nobody under her.
      await db().collection('memberships').insertOne({
        _id: staffId, kpmId: KPM_A, userId: String(userId), staff: true, agentCode: '', agentSeq: 0, leaderCode: 'STAF0001',
        orgLevelId: new mongoose.Types.ObjectId().toString(), orgLevelCode: 'AGENT', role: 'agent', leaderId: null,
        ancestorIds: [], depth: 0, directCounts: { total: 0 }, subtreeCount: 0, status: 'active',
        joinedAt: new Date('2026-09-01T02:00:00Z'), adminAccess: { isKpmAdmin: true }, testAccount: false, deletedAt: null,
      });
      const staff = new RequestContext('u-STAF', 'none', {
        membershipId: String(staffId), kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
        isKpmOwner: false, isKpmAdmin: true, directCount: 0, isStaff: true,
      } as never);
      try {
        const [mine, owner, admin] = await Promise.all([home.read(staff), read('OWNER'), read('ADMIN')]);
        // The Owner's and the Admin's own Home are unchanged by her: sixteen people, never her.
        for (const view of [owner, admin]) {
          expect(view.leader!.activeAgent.of).toBe(16);
          expect(view.leader!.team.map((p) => p.membershipId)).not.toContain(String(staffId));
        }
        // Hers: the same sixteen — every one of them on her list, the Owner too, herself nowhere.
        expect(mine.leader!.activeAgent).toMatchObject({ of: owner.leader!.activeAgent.of, count: owner.leader!.activeAgent.count });
        expect(mine.leader!.coached7d).toMatchObject({ of: owner.leader!.coached7d.of, count: owner.leader!.coached7d.count });
        expect(mine.leader!.activeAgent.unit).toEqual({ count: 0, of: 0 });
        expect(mine.leader!.coached7d.unit).toEqual({ count: 0, of: 0 });
        expect(new Set(mine.leader!.team.map((p) => p.membershipId)))
          .toEqual(new Set([office.id.OWNER, ...owner.leader!.team.map((p) => p.membershipId)]));
        expect(mine.leader!.office!.units.some((line) => line.isReader)).toBe(false);
        // *New hires* is a rung's grant (`new_hires:read_roster`), and she holds none: nothing to count.
        expect(mine.newHires).toBe(0);
      } finally {
        await db().collection('memberships').deleteOne({ _id: staffId });
        await db().collection('users').deleteOne({ _id: userId });
      }
    });

    it('P19.18-T4 a field leader’s scope is ignored: Agus reads his Grup langsung whatever he asks', async () => {
      const asked = await read('AGUS', { scope: 'downline' });
      expect(asked.leader!.office).toBeNull();
      expect(asked.leader!.team.length).toBe((await read('AGUS')).leader!.team.length);
    });
  });

  /*
   * P19.36-T1 (UI-240, UI-244 (24 Nov); ADR-0295): the quote card's list, the chart's average, and the agent's fourth
   * tile — *90 hari* for a new agent with an activation running, *Goal tahun ini* otherwise.
   */
  describe('P19.36-T1 the quotes, the 7-day average and the agent’s fourth tile', () => {
    const withTile = (activations: unknown) => new HomeService(
      new TenantDay(wired.kpms as never, wired.clock),
      wired.unitDashboard, wired.coachingReadings, wired.activityReadings, wired.memberships, wired.leadReadings,
      wired.calendar, wired.subjectReads,
      { linksFor: async () => new Map<string, string>() } as never,
      wired.clock, wired.users as never, wired.orgLevels, wired.newHires,
      activations as never, wired.summary,
    );
    const userOf = async (who: Who) =>
      String((await db().collection('memberships').findOne({ _id: new mongoose.Types.ObjectId(office.id[who]) }))!.userId);
    const joinMonth = async (who: Who, month: string | null) =>
      db().collection('users').updateOne({ _id: new mongoose.Types.ObjectId(await userOf(who)) }, { $set: { companyJoinMonth: month } });
    afterEach(async () => {
      for (const who of ['INDAH', 'DIMAS', 'BUDI'] as const) await joinMonth(who, null);
    });

    it('P19.36-T1 AC-1 UI-244 the 20 approved quotes, in order, the day’s at its index', async () => {
      const view = await read('INDAH');
      expect(view.quotes).toHaveLength(20);
      expect(view.quotes[view.quote.index]).toEqual({ text: view.quote.text, person: view.quote.person });
      expect(view.quotes[0]).toEqual({ text: 'Well done is better than well said.', person: 'Benjamin Franklin' });
    });

    it('P19.36-T1 AC-3 the average is the seven saved totals over seven, one decimal', async () => {
      const { activity } = await read('RINA');
      expect(activity.days).toHaveLength(7);
      const sum = activity.days.reduce((n, d) => n + d.count, 0);
      expect(activity.average).toBe(Math.round((sum / 7) * 10) / 10);
      expect(activity.total).toBe(sum);
    });

    it('P19.36-T1 AC-2 a leader has no agent tile: their six are the AB’s', async () => {
      expect((await read('AGUS')).agentTile).toBeNull();
      expect((await read('DEWI')).agentTile).toBeNull();
    });

    it('P19.36-T1 AC-2 a new agent whose activation runs reads 90 hari: its done / total', async () => {
      await joinMonth('INDAH', '2026-06');
      const home = withTile({ runningOf: async () => ({ done: 14, total: 15 }) });
      expect((await home.read(office.as('INDAH'))).agentTile).toEqual({ kind: 'activation', done: 14, total: 15, percent: null, senior: false });
    });

    it('P19.36-T1 AC-2 a senior agent (≥ 1 year at the insurer) reads Goal tahun ini, the Summary’s Tahunan percent, an activation or not', async () => {
      await joinMonth('DIMAS', '2024-02');
      const home = withTile({ runningOf: async () => ({ done: 1, total: 15 }) });
      const [tile, summary] = await Promise.all([
        home.read(office.as('DIMAS')).then((v) => v.agentTile),
        wired.summary.read(office.as('DIMAS')),
      ]);
      expect(tile).toEqual({ kind: 'goal', done: 0, total: 0, percent: summary.yearly.attainmentPct, senior: true });
    });

    it('P19.36-T1 AC-2 OD-542 a new agent with no activation running reads Goal tahun ini too', async () => {
      await joinMonth('INDAH', '2026-06');
      const home = withTile({ runningOf: async () => null });
      expect((await home.read(office.as('INDAH'))).agentTile).toMatchObject({ kind: 'goal', senior: false });
    });

    it('P19.36-T1 AC-2 with no goal saved Goal tahun ini reads – (null), never 0%', async () => {
      await joinMonth('BUDI', '2020-01');
      const home = withTile(null);
      expect((await home.read(office.as('BUDI'))).agentTile).toEqual({ kind: 'goal', done: 0, total: 0, percent: null, senior: true });
    });
  });
});
