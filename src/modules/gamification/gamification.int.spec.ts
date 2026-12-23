import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import request from 'supertest';
import { Clock } from '@/common/clock/clock.port';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { RequestContext } from '@/common/context/request-context';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { checkInSourceKey } from '@/modules/events/event-check-in.port';
import { clearCollections, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import { declaredPermissions, productionPipe, session, StubAuth, SUPER_ADMIN } from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import {
  back, buildGamificationOffice, gamificationModule, KPM_A, NOW, TODAY, type GamificationOffice, type GamificationWired,
  type GamWho,
} from '../../../test/gamification-office';
import { GamificationController } from './gamification.controller';
import { GamificationService } from './gamification.service';
import { LeaderboardService } from './leaderboard.service';

/**
 * **Gamification over HTTP** (P19.35-T1 to T3; ADR-0294; the 24 Nov brief R4–R8, Cases 6, 7, 10, 11, 12): who reads
 * what, the points each source earns, idempotency, the streak in the office's day, tiers and the one celebration, the
 * leaderboard, *Bintang KPM*, *Naik tier* — and that a test account, a staff admin and another KPM never show.
 * The office is `test/gamification-office.ts`'s; *now* is Thursday 26 November 2026, 15.00 WIB.
 */
describe('Gamification (P19.35)', () => {
  let app: INestApplication;
  let wired: GamificationWired;
  let office: GamificationOffice;
  const http = () => request(app.getHttpServer());
  const as = (who: GamWho) => { session.current = office.as(who); };
  const ledgerCount = () => mongoose.connection.db!.collection('pointLedger').countDocuments({ voidedAt: null });

  beforeAll(async () => {
    await startMongo();
    wired = gamificationModule(NOW);
    await syncIndexes();
    const moduleRef = await Test.createTestingModule({
      controllers: [GamificationController],
      providers: [
        { provide: GamificationService, useValue: wired.service },
        { provide: LeaderboardService, useValue: wired.leaderboard },
        { provide: Clock, useValue: wired.clock },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(productionPipe());
    app.useGlobalFilters(new DomainExceptionFilter());
    app.useGlobalGuards(new StubAuth(), new PermissionsGuard(app.get(Reflector)));
    await app.init();
    await listenOnLoopback(app);
  }, 120_000);

  afterAll(async () => {
    await app.close();
    await stopMongo();
  });

  beforeEach(async () => {
    wired.clock.set(NOW);
    await clearCollections();
    office = await buildGamificationOffice(wired);
  }, 60_000);

  it('declares a permission on every route, and the right one', () => {
    expect(declaredPermissions(GamificationController)).toEqual({
      me: 'gamification:read', acknowledge: 'gamification:acknowledge', history: 'gamification:read',
      rules: 'gamification:read', streak: 'gamification:read', leaderboard: 'gamification:read',
      recognitions: 'gamification:read', breakdown: 'gamification:read', stars: 'gamification:read',
      champions: 'gamification:export', file: 'gamification:export',
    });
  });

  describe('who reads (everybody with a membership)', () => {
    it.each(['WILSON', 'AGUS', 'SARI', 'RINA', 'STAF'] as const)('%s reads every route', async (who) => {
      as(who);
      for (const path of ['/gamification/me', '/gamification/me/history', '/gamification/me/rules', '/gamification/streak',
        '/gamification/leaderboard', '/gamification/recognitions']) {
        await http().get(path).expect(200);
      }
      await http().post('/gamification/me/celebration').send({ tier: 'BRONZE' }).expect(200);
    });

    it('the Super Admin outside a KPM has no points to read, and acknowledges nothing', async () => {
      session.current = SUPER_ADMIN;
      expect((await http().get('/gamification/me').expect(403)).body.error.code).toBe('TENANT_NO_MEMBERSHIP');
      await http().post('/gamification/me/celebration').send({ tier: 'GOLD' }).expect(403);
    });

    it('refuses what the routes do not take: a period, a month, a day, a tier, a stray parameter', async () => {
      as('RINA');
      await http().get('/gamification/leaderboard?period=day').expect(400);
      await http().get('/gamification/streak?month=2026-13').expect(400);
      await http().get('/gamification/me/history?before=26-11-2026').expect(400);
      await http().post('/gamification/me/celebration').send({ tier: 'GOLDEN' }).expect(400);
      await http().get('/gamification/me?membershipId=x').expect(400);
    });
  });

  describe('T1 AC-1 the points each source earns (R5)', () => {
    it('Rina: +1 per day, +2 per lead, +3 the 1:1 attended, +5 the module, +5 the QR check-in — not the RSVP', async () => {
      as('RINA');
      const me = (await http().get('/gamification/me').expect(200)).body;
      expect(me).toMatchObject({ year: 2026, points: 12 + 4 + 3 + 5 + 5, tier: { code: 'BRONZE' }, next: { code: 'SILVER' }, toNext: 71 });
      const rules = (await http().get('/gamification/me/rules').expect(200)).body;
      expect(rules.rules.map((r: { source: string; count: number; earned: number }) => [r.source, r.count, r.earned])).toEqual([
        ['activity_day', 12, 12], ['lead', 2, 4], ['sales_meeting', 0, 0], ['coaching', 1, 3],
        ['event_check_in', 1, 5], ['training_module', 1, 5], ['closing', 0, 0], ['recruit', 0, 0],
      ]);
      // Budi said *Hadir* and never came: an RSVP earns nothing.
      as('BUDI');
      expect((await http().get('/gamification/me/rules').expect(200)).body.rules.find((r: { source: string }) => r.source === 'event_check_in').count).toBe(0);
    });

    it('+3 per sales meeting by code, +20 per closing the office uploaded — dated by the upload — and a submission nothing', async () => {
      as('AGUS');
      const me = (await http().get('/gamification/me').expect(200)).body;
      expect(me.points).toBe(31 + 31 * 5 * 3 + 2 * 20);
      const closings = await mongoose.connection.db!.collection('pointLedger').find({ source: 'closing' }).toArray();
      expect(closings.map((c) => [c.membershipId, c.localDate, c.detail, c.points])).toEqual([
        [office.people.AGUS.id, '2026-11-05', '2026-10', 20], [office.people.AGUS.id, '2026-11-05', '2026-10', 20],
      ]);
    });

    it('a closing the member reported themselves is not the office’s file: Budi earns no closing', async () => {
      as('BUDI');
      const me = (await http().get('/gamification/me').expect(200)).body;
      expect(me.points).toBe(21 + 2);
    });

    it('+20 per recruit to whoever registered them (Sari registered Rina, a new hire)', async () => {
      as('SARI');
      const rules = (await http().get('/gamification/me/rules').expect(200)).body.rules;
      expect(rules.find((r: { source: string }) => r.source === 'recruit')).toMatchObject({ count: 1, earned: 20 });
      expect(rules.find((r: { source: string }) => r.source === 'coaching')).toMatchObject({ count: 1, earned: 3 });
    });

    it('is idempotent: a second settle, a signal and the year’s backfill write nothing twice', async () => {
      as('AGUS');
      await http().get('/gamification/leaderboard').expect(200);
      const once = await ledgerCount();
      const ctx = office.as('AGUS');
      await wired.ledger.settle(ctx, { from: '2026-01-01', to: TODAY });
      await wired.ledger.changed(ctx, { membershipIds: [office.people.AGUS.id], sources: ['activity_day', 'closing'] });
      await wired.ledger.settle(ctx, { from: '2026-01-01', to: TODAY });
      expect(await ledgerCount()).toBe(once);
    });

    it('withdraws what a source takes back — a lead deleted is voided, never deleted — and gives it back if it returns', async () => {
      as('RINA');
      const before = (await http().get('/gamification/me').expect(200)).body.points;
      const leads = mongoose.connection.db!.collection('leads');
      await leads.updateOne({ _id: new mongoose.Types.ObjectId(office.leadIds[0]) }, { $set: { deletedAt: new Date() } });
      await wired.ledger.changed(office.as('RINA'), { membershipIds: [office.people.RINA.id], sources: ['lead'] });
      expect((await http().get('/gamification/me').expect(200)).body.points).toBe(before - 2);
      const row = await mongoose.connection.db!.collection('pointLedger').findOne({ sourceKey: `lead:${office.leadIds[0]}` });
      expect(row?.voidedAt).toBeInstanceOf(Date);
      await leads.updateOne({ _id: new mongoose.Types.ObjectId(office.leadIds[0]) }, { $set: { deletedAt: null } });
      await wired.ledger.changed(office.as('RINA'), { membershipIds: [office.people.RINA.id], sources: ['lead'] });
      expect((await http().get('/gamification/me').expect(200)).body.points).toBe(before);
    });

    it('a check-in reaches the ledger through the hook the moment it is written (+5, once)', async () => {
      const ctx = office.as('BUDI');
      const record = {
        kpmId: KPM_A, eventId: '66f0000000000000000000e1', membershipId: office.people.BUDI.id, checkedInAt: NOW,
        method: 'qr' as const, byMembershipId: office.people.BUDI.id, localDate: TODAY,
        sourceKey: checkInSourceKey('66f0000000000000000000e1', office.people.BUDI.id),
      };
      await mongoose.connection.db!.collection('events').insertOne({
        _id: new mongoose.Types.ObjectId(record.eventId), kpmId: KPM_A, code: 'PELATIHAN', title: 'Pelatihan', startsAt: new Date('2026-11-26T07:00:00Z'),
        endsAt: new Date('2026-11-26T10:00:00Z'), status: 'active', deletedAt: null,
      });
      await mongoose.connection.db!.collection('eventRsvps').insertOne({
        kpmId: KPM_A, eventId: record.eventId, membershipId: record.membershipId, checkedInAt: NOW, checkInMethod: 'qr', deletedAt: null,
      });
      await wired.hooks.checkedIn(ctx, record);
      await wired.hooks.checkedIn(ctx, record);
      const rows = await mongoose.connection.db!.collection('pointLedger').find({ sourceKey: record.sourceKey }).toArray();
      expect(rows.map((r) => [r.membershipId, r.points, r.localDate])).toEqual([[office.people.BUDI.id, 5, TODAY]]);
    });
  });

  describe('T1 AC-2 the streak, in the office’s day (R4)', () => {
    it('Case 6: Rina logged nothing by 15.00 — Belum aman, sisa 9 jam', async () => {
      as('RINA');
      const { streak } = (await http().get('/gamification/me').expect(200)).body;
      expect(streak).toEqual({ state: 'at_risk', current: 12, record: 12, loggedToday: false, flame: 'yellow', hoursLeft: 9 });
    });

    it('Case 7: Budi missed yesterday — the sad blue flame, the record kept', async () => {
      as('BUDI');
      const { streak } = (await http().get('/gamification/me').expect(200)).body;
      expect(streak).toEqual({ state: 'broken', current: 0, record: 21, loggedToday: false, flame: 'blue', hoursLeft: null });
    });

    it('Agus, logged today: safe, 31 days, red; the strip says nothing about hours', async () => {
      as('AGUS');
      const { streak } = (await http().get('/gamification/me').expect(200)).body;
      expect(streak).toMatchObject({ state: 'safe', current: 31, flame: 'red', hoursLeft: null });
    });

    it('the Streak sheet: Saya’s month, Tim saya not-logged first, KPM’s longest — no test account, no staff', async () => {
      as('AGUS');
      const sheet = (await http().get('/gamification/streak').expect(200)).body;
      expect(sheet.month).toBe('2026-11');
      expect(sheet.days).toHaveLength(30);
      expect(sheet.days.slice(24, 27).map((d: { state: string }) => d.state)).toEqual(['logged', 'today', 'future'].map((s, i) => (i < 2 ? 'logged' : s)));
      expect(sheet.team).toMatchObject({ safeToday: 1, total: 3 });
      expect(sheet.team.people.map((p: { name: string; state: string }) => [p.name, p.state])).toEqual([
        ['Rina Wijaya', 'at_risk'], ['Budi Santoso', 'broken'], ['Sari Puspita', 'safe'],
      ]);
      expect(sheet.kpm.map((p: { name: string; current: number }) => [p.name, p.current])).toEqual([
        ['Agus Prasetyo', 31], ['Rina Wijaya', 12], ['Sari Puspita', 3], ['Wilson Tanoto', 1],
      ]);
      as('RINA');
      const rina = (await http().get('/gamification/streak?month=2026-11').expect(200)).body;
      expect(rina.team).toBeNull();
      expect(rina.days.find((d: { date: string }) => d.date === TODAY).state).toBe('today');
      expect(rina.days.find((d: { date: string }) => d.date === '2026-11-13').state).toBe('missed');
    });
  });

  describe('T1 AC-3 tiers and the one celebration (R6)', () => {
    it('Case 10: Agus passed 500 — the celebration once, Gold, then never again', async () => {
      as('AGUS');
      const me = (await http().get('/gamification/me').expect(200)).body;
      expect(me.tier.code).toBe('GOLD');
      expect(me.celebration).toEqual({
        tier: { code: 'GOLD', name: 'Gold', min: 500 }, points: 536, next: { code: 'PLATINUM', name: 'Platinum', min: 1500 }, toNext: 964,
      });
      expect(me.tiers.map((t: { code: string; status: string; toReach: number | null }) => [t.code, t.status, t.toReach])).toEqual([
        ['BRONZE', 'open', null], ['SILVER', 'open', null], ['GOLD', 'current', null], ['PLATINUM', 'locked', 964], ['DIAMOND', 'locked', 2464],
      ]);
      expect((await http().post('/gamification/me/celebration').send({ tier: 'GOLD' }).expect(200)).body).toEqual({ celebratedTier: 'GOLD' });
      expect((await http().get('/gamification/me').expect(200)).body.celebration).toBeNull();
      // A lower tier never lowers what was seen.
      expect((await http().post('/gamification/me/celebration').send({ tier: 'SILVER' }).expect(200)).body).toEqual({ celebratedTier: 'GOLD' });
    });

    it('Bronze is no celebration', async () => {
      as('RINA');
      expect((await http().get('/gamification/me').expect(200)).body.celebration).toBeNull();
    });

    it('Case 12: on 1 January everybody is back at Bronze 0', async () => {
      as('AGUS');
      await http().get('/gamification/me').expect(200);
      wired.clock.set(new Date('2027-01-01T09:00:00+07:00'));
      const me = (await http().get('/gamification/me').expect(200)).body;
      expect(me).toMatchObject({ year: 2027, points: 0, tier: { code: 'BRONZE' }, toNext: 100, celebration: null });
    });
  });

  describe('T1 AC-4 the leaderboard, Bintang KPM and Naik tier (R7, R8)', () => {
    it('this month, KPM-wide, best first — never a test account, a staff admin or another KPM — the reader’s row given', async () => {
      as('RINA');
      const board = (await http().get('/gamification/leaderboard').expect(200)).body;
      expect(board).toMatchObject({ period: 'month', from: '2026-11-01', to: '2026-11-30' });
      expect(board.rows.map((r: { name: string; points: number; rank: number }) => [r.rank, r.name, r.points])).toEqual([
        [1, 'Agus Prasetyo', 26 + 26 * 15 + 40], [2, 'Sari Puspita', 35], [3, 'Rina Wijaya', 29],
        [4, 'Budi Santoso', 21],
      ]);
      expect(board.me).toMatchObject({ name: 'Rina Wijaya', rank: 3, me: true });
      expect(board.around.map((r: { name: string }) => r.name)).toEqual(['Sari Puspita', 'Rina Wijaya', 'Budi Santoso']);
      expect(board.rows.find((r: { leader: boolean; name: string }) => r.name === 'Agus Prasetyo')).toMatchObject({ leader: true, rungCode: 'AB' });
    });

    it('Minggu ini: Monday 23 to Sunday 29 November', async () => {
      as('AGUS');
      const board = (await http().get('/gamification/leaderboard?period=week').expect(200)).body;
      expect(board).toMatchObject({ period: 'week', from: '2026-11-23', to: '2026-11-29' });
      expect(board.rows.map((r: { name: string; points: number }) => [r.name, r.points])).toEqual([
        ['Agus Prasetyo', 4 + 4 * 15], ['Sari Puspita', 15], ['Rina Wijaya', 10], ['Budi Santoso', 2],
      ]);
    });

    it('KPM B reads its own office only (cross-tenant): none of A’s people, and A none of B’s', async () => {
      as('BEA');
      const board = (await http().get('/gamification/leaderboard').expect(200)).body;
      expect(board.rows.map((r: { name: string }) => r.name)).toEqual(['Bea Lestari']);
      expect((await http().get('/gamification/recognitions').expect(200)).body.naikTier.people.map((p: { name: string }) => p.name)).toEqual(['Bea Lestari']);
      as('AGUS');
      const a = (await http().get('/gamification/streak').expect(200)).body;
      expect(a.kpm.map((p: { name: string }) => p.name)).not.toContain('Bea Lestari');
      const history = (await http().get('/gamification/me/history').expect(200)).body;
      expect(history.days.every((d: { rows: unknown[] }) => d.rows.length > 0)).toBe(true);
      expect(await mongoose.connection.db!.collection('pointLedger').countDocuments({ kpmId: KPM_A, membershipId: office.people.BEA.id })).toBe(0);
    });

    it('Bintang KPM: six recognitions for the running month, one winner each, counted members only', async () => {
      as('RINA');
      const { month, recognitions, naikTier } = (await http().get('/gamification/recognitions').expect(200)).body;
      expect(month).toBe('2026-11');
      expect(recognitions.map((r: { code: string; value: number; winner: { name: string } | null }) => [r.code, r.value, r.winner?.name ?? null])).toEqual([
        ['MOST_CLOSINGS', 2, 'Agus Prasetyo'],
        ['MOST_PRESENTATIONS', 26 * 5, 'Agus Prasetyo'],
        ['MOST_RECRUITS', 1, 'Sari Puspita'],
        ['MOST_RECRUIT_PRESENTATIONS', 0, null],
        ['BEST_COACH', 1, 'Sari Puspita'],
        ['LONGEST_STREAK', 26, 'Agus Prasetyo'],
      ]);
      expect(naikTier).toMatchObject({ total: 1, people: [{ name: 'Agus Prasetyo', tier: { code: 'GOLD' } }] });
    });

    it('Case 11: on 2 December Bintang KPM starts fresh; the tiers are unchanged', async () => {
      as('AGUS');
      const before = (await http().get('/gamification/me').expect(200)).body;
      wired.clock.set(new Date('2026-12-02T09:00:00+07:00'));
      const { month, recognitions, naikTier } = (await http().get('/gamification/recognitions').expect(200)).body;
      expect(month).toBe('2026-12');
      expect(recognitions.every((r: { winner: unknown }) => r.winner === null)).toBe(true);
      expect(naikTier.total).toBe(0);
      const after = (await http().get('/gamification/me').expect(200)).body;
      expect(after).toMatchObject({ points: before.points, tier: before.tier });
    });
  });

  describe('T2 Riwayat (UI-241)', () => {
    it('points per day, newest first, the day’s total, each row named by what earned it', async () => {
      as('RINA');
      const { days, nextBefore } = (await http().get('/gamification/me/history').expect(200)).body;
      expect(nextBefore).toBeNull();
      expect(days[0]).toEqual({
        date: '2026-11-25', total: 3,
        // In the order earned — each at its source's own time since 23 December 2026, so not pinned here.
        rows: expect.arrayContaining([
          { source: 'activity_day', detail: null, subject: null, count: 1, points: 1 },
          { source: 'lead', detail: null, subject: 'Pak Haji Isam', count: 1, points: 2 },
        ]),
      });
      expect(days[0].rows).toHaveLength(2);
      const kickoff = days.find((d: { date: string }) => d.date === '2026-11-20');
      expect(kickoff.rows).toContainEqual({ source: 'event_check_in', detail: null, subject: 'Kickoff 2026', count: 1, points: 5 });
      const coached = days.find((d: { date: string }) => d.date === '2026-11-23');
      expect(coached.rows).toContainEqual({ source: 'coaching', detail: 'attended', subject: 'Sari Puspita', count: 1, points: 3 });
      expect(days.find((d: { date: string }) => d.date === '2026-11-22').rows).toContainEqual({
        source: 'training_module', detail: null, subject: 'Dasar Prospecting', count: 1, points: 5,
      });
    });

    it('pages by fourteen days', async () => {
      as('AGUS');
      const first = (await http().get('/gamification/me/history').expect(200)).body;
      expect(first.days).toHaveLength(14);
      expect(first.days[0].rows).toContainEqual({ source: 'sales_meeting', detail: null, subject: null, count: 5, points: 15 });
      const second = (await http().get(`/gamification/me/history?before=${first.nextBefore}`).expect(200)).body;
      expect(second.days[0].date).toBe(back(first.nextBefore, 1));
    });
  });

  it('a read-only support session reads and settles nothing', async () => {
    const p = office.people.RINA;
    session.current = new RequestContext(p.userId, 'none', {
      membershipId: p.id, kpmId: p.kpmId, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
      isKpmOwner: false, isKpmAdmin: false, directCount: 0,
    } as never, 'root', null, false, true);
    const me = (await http().get('/gamification/me').expect(200)).body;
    expect(me.points).toBe(0);
    expect(await ledgerCount()).toBe(0);
  });
});
