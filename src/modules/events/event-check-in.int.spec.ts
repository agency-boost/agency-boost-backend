import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import request from 'supertest';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { CHECK_IN_TEST_SECRET, configModule } from '../../../test/config-module';
import { declaredPermissions, productionPipe, session, StubAuth } from '../../../test/http-permissions';
import { buildEventsOffice, EVENTS_NOW, KPM_A, KPM_B, type EventKey, type EventsOffice, type EventsWho } from '../../../test/events-office';
import { IN_INDONESIAN } from '../../../test/i18n';
import { listenOnLoopback } from '../../../test/listen';
import { CheckInCodeSigner } from './event-check-in.code';
import { EventCheckInController, EventCheckInSettingsController } from './event-check-in.controller';
import { EventCheckInService } from './event-check-in.service';
import type { EventCheckInRecord } from './event-check-in.port';
import { EventController } from './event.controller';
import { EventRollCallService } from './event-roll-call.service';
import { EventService } from './event.service';

/**
 * **QR check-in over HTTP** (P19.34-T2; ADR-0293 §1–§5; the 24 Nov brief R9, Cases 8 and 9): who shows the code, who
 * scans it, what a stale or a stranger's code gets, *Check-in manual*, the live list, the Home card and the hook.
 * `RUNNING_LEADERS` started an hour before `EVENTS_NOW` and ends in two; its audience is the office's leaders.
 */
describe('QR check-in (P19.34-T2)', () => {
  let app: INestApplication;
  let wired: ReturnType<typeof configModule>;
  let office: EventsOffice;
  const db = () => mongoose.connection.db!;
  const http = () => request(app.getHttpServer());
  const idOf = (key: EventKey) => office.event[key].id;
  const signer = new CheckInCodeSigner(CHECK_IN_TEST_SECRET);
  const clock = () => wired.clock as FixedClock;
  const as = (who: EventsWho | 'B_OWNER') => { session.current = office.as(who); };
  const codeFor = (key: EventKey, kpmId = KPM_A) => signer.sign(kpmId, idOf(key), clock().now());
  const scan = (code: string) => http().post('/events/check-in').send({ code });

  beforeAll(async () => {
    await startMongo();
    wired = configModule(EVENTS_NOW);
    const moduleRef = await Test.createTestingModule({
      controllers: [EventCheckInController, EventCheckInSettingsController, EventController],
      providers: [
        { provide: EventCheckInService, useValue: wired.eventCheckIns },
        { provide: EventRollCallService, useValue: wired.eventRollCalls },
        { provide: EventService, useValue: wired.events },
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
    clock().set(EVENTS_NOW);
    await clearCollections();
    office = await buildEventsOffice(wired);
  }, 60_000);

  it('P19.34-T2 AC-1 declares a permission on every route, and the right one', () => {
    expect(declaredPermissions(EventCheckInSettingsController)).toEqual({
      show: 'event_check_in:show', manual: 'event_attendance:confirm',
    });
    expect(declaredPermissions(EventCheckInController)).toEqual({ checkIn: 'event:check_in', open: 'event:read_list' });
  });

  describe('AC-1 only the KPM Owner and the KPM Admins show the QR', () => {
    it.each(['OWNER', 'ADMIN'] as const)('%s reads the code of this window and the live list', async (who) => {
      as(who);
      const body = (await http().get(`/kpm/settings/events/${idOf('RUNNING_LEADERS')}/check-in`).expect(200)).body;
      expect(body).toMatchObject({ open: true, rotateSeconds: 15, checkIns: [], counts: { going: 0, checkedIn: 0 } });
      expect(signer.open(KPM_A, body.code, clock().now())).toEqual(expect.objectContaining({ ok: true }));
      expect(new Date(body.expiresAt).getTime()).toBe(CheckInCodeSigner.windowEndsAt(clock().now()).getTime());
    });

    it.each(['AGUS', 'SARI', 'RINA', 'LUKAS'] as const)('%s — a leader or an agent — is refused it', async (who) => {
      as(who);
      const res = await http().get(`/kpm/settings/events/${idOf('RUNNING_LEADERS')}/check-in`).expect(403);
      expect(res.body.error.code).toBe('PERM_DENIED');
    });

    it('a core leader is refused it: they attend (R9)', async () => {
      const agus = office.as('AGUS');
      session.current = new RequestContext(agus.userId, 'none', { ...agus.membership!, isCoreLeader: true });
      await http().get(`/kpm/settings/events/${idOf('RUNNING_LEADERS')}/check-in`).expect(403);
    });

    it('another office’s Owner gets 404, never the code', async () => {
      as('B_OWNER');
      const res = await http().get(`/kpm/settings/events/${idOf('RUNNING_LEADERS')}/check-in`).expect(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('outside the opening there is no code: an event in five days, and one that ended', async () => {
      as('OWNER');
      const later = (await http().get(`/kpm/settings/events/${idOf('UPCOMING')}/check-in`).expect(200)).body;
      expect(later).toMatchObject({ open: false, code: null, expiresAt: null });
      const ended = (await http().get(`/kpm/settings/events/${idOf('ENDS_NOW')}/check-in`).expect(200)).body;
      expect(ended).toMatchObject({ open: false, code: null });
    });
  });

  describe('AC-1, AC-2 everybody invited scans, whatever they answered', () => {
    it('Case 8: an invitee who never answered checks in, once; Activity gets one, marked from Calendar', async () => {
      as('AGUS');
      const first = (await scan(codeFor('RUNNING_LEADERS')).expect(201)).body;
      expect(first).toMatchObject({
        // P19.35 (ADR-0294 §1): the check-in's +5 — the toast's *Check-in berhasil · 09.05 · +5 poin* (Case 8).
        eventId: idOf('RUNNING_LEADERS'), method: 'qr', already: false, points: 5,
        activity: 'Menghadiri meeting atau training dari KPM atau perusahaan',
      });
      const again = (await scan(codeFor('RUNNING_LEADERS')).expect(201)).body;
      expect(again).toMatchObject({ already: true, checkedInAt: first.checkedInAt, activity: null, points: null });

      const row = await db().collection('eventRsvps').findOne({ eventId: idOf('RUNNING_LEADERS'), membershipId: office.id.AGUS });
      expect(row).toMatchObject({ checkInMethod: 'qr', checkedInByMembershipId: office.id.AGUS, confirmedAttended: true, rsvpStatus: null });
      const day = await wired.activityLogs.readDay(office.as('AGUS'), {});
      const counted = day.entries.find((e) => e.activityTypeCode === 'DEV_TRAINING_ATTEND');
      expect(counted).toMatchObject({ count: 1, fromCalendar: true });
      expect(day.entries.filter((e) => e.fromCalendar)).toHaveLength(1);
      expect(await db().collection('activityCredits').countDocuments({ membershipId: office.id.AGUS })).toBe(1);
    });

    it('an invitee who answered Tolak checks in all the same (R9)', async () => {
      as('SARI');
      await wired.eventGuests.cancelRsvp(office.as('SARI'), idOf('RUNNING_LEADERS'), { reason: 'Ada nasabah' });
      expect((await scan(codeFor('RUNNING_LEADERS')).expect(201)).body.already).toBe(false);
    });

    it('a member the event is not for is told it is for leaders, in Indonesian', async () => {
      as('RINA');
      const res = await scan(codeFor('RUNNING_LEADERS')).set(...IN_INDONESIAN).expect(403);
      expect(res.body.error).toMatchObject({ code: 'EVENT_CHECK_IN_NOT_INVITED', message: 'Event ini khusus leader', details: { scope: 'leaders' } });
      expect(await db().collection('eventRsvps').countDocuments({ checkedInAt: { $ne: null } })).toBe(0);
    });

    it('Case 9: a screenshot scanned two minutes later is refused; inside the next window it is taken', async () => {
      const code = codeFor('RUNNING_LEADERS');
      clock().advance(120_000);
      as('AGUS');
      expect((await scan(code).expect(409)).body.error.code).toBe('EVENT_CHECK_IN_CODE_EXPIRED');
      clock().set(EVENTS_NOW);
      const fresh = codeFor('RUNNING_LEADERS');
      clock().advance(15_000);
      await scan(fresh).expect(201);
    });

    it('an altered code, a forged one and another office’s code are invalid — 404, nothing written', async () => {
      as('AGUS');
      const code = codeFor('RUNNING_LEADERS');
      for (const bad of [
        code.slice(0, -2) + (code.endsWith('AA') ? 'BB' : 'AA'),
        new CheckInCodeSigner(`${CHECK_IN_TEST_SECRET}-x`).sign(KPM_A, idOf('RUNNING_LEADERS'), clock().now()),
        codeFor('RUNNING_LEADERS', KPM_B),
        'not a code',
      ]) expect((await scan(bad).expect(404)).body.error.code).toBe('EVENT_CHECK_IN_CODE_INVALID');
      // Office B's member with office A's code: their office's key does not open it.
      as('B_AGENT');
      expect((await scan(code).expect(404)).body.error.code).toBe('EVENT_CHECK_IN_CODE_INVALID');
      expect(await db().collection('eventRsvps').countDocuments({ checkedInAt: { $ne: null } })).toBe(0);
    });

    it('before check-in opens, and for an event that has ended, check-in is closed', async () => {
      as('OWNER');
      expect((await scan(codeFor('UPCOMING')).expect(409)).body.error.code).toBe('EVENT_CHECK_IN_CLOSED');
      expect((await scan(codeFor('ENDS_NOW')).expect(409)).body.error.code).toBe('EVENT_CHECK_IN_CLOSED');
    });

    it('opens 15 minutes before the start: 16 minutes before is closed, 15 is open', async () => {
      const startsAt = new Date(office.event.UPCOMING.startsAt).getTime();
      clock().set(new Date(startsAt - 16 * 60_000));
      as('RINA');
      expect((await scan(codeFor('UPCOMING')).expect(409)).body.error.code).toBe('EVENT_CHECK_IN_CLOSED');
      clock().set(new Date(startsAt - 15 * 60_000));
      await scan(codeFor('UPCOMING')).expect(201);
    });

    it('a support session, read-only or elevated, never checks the member in', async () => {
      for (const readOnly of [true, false]) {
        session.current = office.supported('AGUS', readOnly);
        expect((await scan(codeFor('RUNNING_LEADERS')).expect(403)).body.error.code).toBe('PERM_DENIED');
      }
    });
  });

  it('AC-2 the live list under the QR is newest first', async () => {
    as('AGUS');
    await scan(codeFor('RUNNING_LEADERS')).expect(201);
    clock().advance(60_000);
    as('SARI');
    await scan(codeFor('RUNNING_LEADERS')).expect(201);
    as('OWNER');
    const body = (await http().get(`/kpm/settings/events/${idOf('RUNNING_LEADERS')}/check-in`).expect(200)).body;
    expect(body.checkIns.map((p: { name: string }) => p.name)).toEqual(['Sari Puspita', 'Agus Salim']);
    expect(body.counts.checkedIn).toBe(2);
  });

  describe('AC-4 Daftar hadir and Check-in manual', () => {
    it('the Owner checks somebody in by hand; the roll call says when, how and by whom', async () => {
      as('OWNER');
      const call = (await http().post(`/kpm/settings/events/${idOf('RUNNING_LEADERS')}/check-ins`)
        .send({ membershipId: office.id.NINA }).expect(201)).body;
      const nina = call.people.find((p: { membershipId: string }) => p.membershipId === office.id.NINA);
      expect(nina).toMatchObject({ checkInMethod: 'manual', checkedInBy: 'Wilson Tanoto', attended: true, rsvp: null });
      expect(nina.checkedInAt).toBe(EVENTS_NOW.toISOString());
      expect(call.can).toEqual({ confirm: false, checkIn: true });
      // A manual check-in counts as the QR does: Nina's Activity, once.
      const day = await wired.activityLogs.readDay(office.as('NINA'), {});
      expect(day.entries.find((e) => e.activityTypeCode === 'DEV_TRAINING_ATTEND')).toMatchObject({ count: 1, fromCalendar: true });
      // UI-301: the Owner's act, so never Nina's *Pakai*; the day turns hers when she saves it herself.
      const row = () => db().collection('activityLogs').findOne({ membershipId: office.id.NINA });
      expect(await row()).toMatchObject({ source: 'proxy', enteredByMembershipId: office.id.OWNER });
      await wired.activityLogs.saveDay(office.as('NINA'), { date: day.localDate, counts: { DEV_TRAINING_ATTEND: 2 } });
      expect(await row()).toMatchObject({ source: 'self', enteredByMembershipId: office.id.NINA });
    });

    it('a hand check-in whose checker’s membership has gone is named by nobody, never by a placeholder', async () => {
      as('OWNER');
      await http().post(`/kpm/settings/events/${idOf('RUNNING_LEADERS')}/check-ins`).send({ membershipId: office.id.NINA }).expect(201);
      await db().collection('memberships').updateOne(
        { _id: new mongoose.Types.ObjectId(office.id.OWNER) }, { $set: { deletedAt: new Date() } },
      );
      as('ADMIN');
      const call = (await http().get(`/kpm/settings/events/${idOf('RUNNING_LEADERS')}/attendance`).expect(200)).body;
      const nina = call.people.find((p: { membershipId: string }) => p.membershipId === office.id.NINA);
      expect(nina).toMatchObject({ checkInMethod: 'manual', checkedInBy: '', attended: true });
    });

    it('nobody checks themselves in by hand; somebody outside the audience is 404; before the opening 409', async () => {
      as('OWNER');
      const path = `/kpm/settings/events/${idOf('RUNNING_LEADERS')}/check-ins`;
      expect((await http().post(path).send({ membershipId: office.id.OWNER }).expect(400)).body.error.code).toBe('EVENT_ATTENDANCE_SELF');
      await http().post(path).send({ membershipId: office.id.RINA }).expect(404);
      await http().post(`/kpm/settings/events/${idOf('UPCOMING')}/check-ins`).send({ membershipId: office.id.RINA }).expect(409);
    });

    it('a leader and an agent are refused it; another office’s event is 404', async () => {
      for (const who of ['SARI', 'RINA'] as const) {
        as(who);
        await http().post(`/kpm/settings/events/${idOf('RUNNING_LEADERS')}/check-ins`).send({ membershipId: office.id.NINA }).expect(403);
      }
      as('B_OWNER');
      await http().post(`/kpm/settings/events/${idOf('RUNNING_LEADERS')}/check-ins`).send({ membershipId: office.id.NINA }).expect(404);
    });

    it('a check-in by hand of somebody who scanned keeps the scan', async () => {
      as('AGUS');
      await scan(codeFor('RUNNING_LEADERS')).expect(201);
      as('OWNER');
      const call = (await http().post(`/kpm/settings/events/${idOf('RUNNING_LEADERS')}/check-ins`)
        .send({ membershipId: office.id.AGUS }).expect(201)).body;
      expect(call.people.find((p: { membershipId: string }) => p.membershipId === office.id.AGUS)).toMatchObject({ checkInMethod: 'qr' });
      expect(await db().collection('activityCredits').countDocuments({ membershipId: office.id.AGUS })).toBe(1);
    });
  });

  describe('AC-3 the Home card', () => {
    it('the Owner is shown the event to show its QR; an invitee to scan, until they have', async () => {
      as('OWNER');
      expect((await http().get('/events/check-in/open').expect(200)).body.event)
        .toMatchObject({ eventId: idOf('RUNNING_LEADERS'), role: 'show', startTime: '09:00', endTime: '12:00' });
      as('AGUS');
      expect((await http().get('/events/check-in/open').expect(200)).body.event).toMatchObject({ role: 'scan' });
      await scan(codeFor('RUNNING_LEADERS')).expect(201);
      expect((await http().get('/events/check-in/open').expect(200)).body.event).toBeNull();
    });

    it('a member no open event is for gets none; another office none of this one’s', async () => {
      as('RINA');
      expect((await http().get('/events/check-in/open').expect(200)).body.event).toBeNull();
      as('B_AGENT');
      expect((await http().get('/events/check-in/open').expect(200)).body.event).toBeNull();
    });
  });

  it('AC-5 the hook hears each new check-in once, with its stable key; a failing listener changes nothing', async () => {
    const heard: EventCheckInRecord[] = [];
    const stops = [
      wired.eventCheckInHooks.listen(async (_ctx, record) => { heard.push(record); }),
      wired.eventCheckInHooks.listen(async () => { throw new Error('points down'); }),
    ];
    try {
      as('AGUS');
      await scan(codeFor('RUNNING_LEADERS')).expect(201);
      await scan(codeFor('RUNNING_LEADERS')).expect(201);
    } finally {
      stops.forEach((stop) => stop());
    }
    expect(heard).toEqual([expect.objectContaining({
      kpmId: KPM_A, eventId: idOf('RUNNING_LEADERS'), membershipId: office.id.AGUS, method: 'qr',
      sourceKey: `event_check_in:${idOf('RUNNING_LEADERS')}:${office.id.AGUS}`, localDate: '2026-09-14',
    })]);
    const back = await wired.eventCheckIns.checkInsBetween(office.as('OWNER'), new Date(0), new Date('2027-01-01'));
    expect(back.map((r) => r.sourceKey)).toEqual([heard[0].sourceKey]);
  });
});
