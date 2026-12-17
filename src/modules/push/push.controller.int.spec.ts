import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { PUSH_SWITCHES } from '@/domain/constants';
import { clearCollections, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import {
  AAB, AB, ADMIN, AGENT, declaredPermissions, FIXTURE_KPM, OWNER, productionPipe, session, StubAuth, SUPER_ADMIN,
} from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import { device, pushModels, pushOffice } from '../../../test/push-office';
import { PushController } from './push.controller';
import { PushService } from './push.service';

const OTHER_KPM = '66f0000000000000000000b2';
const BASE = '/notifications/push';
const at = (local: string) => new Date(`${local}+07:00`);

const member = (over: Record<string, unknown>) => ({
  membershipId: 'mem-a', kpmId: FIXTURE_KPM, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
  isKpmOwner: false, isKpmAdmin: false, directCount: 0, ...over,
});
/** A leader: somebody reports to them. */
const LEADER = new RequestContext('u-leader', 'none', member({ membershipId: 'mem-leader', hierarchyRole: 'ab', orgLevelCode: 'AB', directCount: 3 }) as never);
/** Somebody waiting to join (N6 is theirs). */
const PENDING = new RequestContext('u-pending', 'none', member({ membershipId: 'mem-pending', status: 'pending' }) as never);
/** A member of another KPM, with the same membership id string, to prove the KPM is what scopes. */
const OTHER = new RequestContext('u-other', 'none', member({ membershipId: 'mem-a', kpmId: OTHER_KPM }) as never);
/** A read-only support session as the agent. */
const SUPPORT = new RequestContext('u-agent', 'none', member({ membershipId: 'mem-a' }) as never, 'root', null, false, true);
/** A KPM's staff admin (ADR-0291 §4): an Admin who is no agent — no class's grant, sent N4, N5 and N10. */
const STAFF = new RequestContext('u-staff', 'none', member({ membershipId: 'mem-staff', isKpmAdmin: true, isStaff: true }) as never);
/** Somebody signed in who has joined no KPM. */
const NOBODY = new RequestContext('u-new', 'none', null);

/**
 * **P19.41-T2, T3 — push over HTTP** (ADR-0300 §3): the state, *Profil › Notifikasi*'s switches and quiet hours, and the
 * device's subscription — every route the reader's own, per role, never across KPMs, refused in a support session, and
 * `PUSH_OFF` without VAPID keys.
 */
describe('P19.41 push over HTTP (ADR-0300 §3)', () => {
  let app: INestApplication;
  let offApp: INestApplication;
  const clock = new FixedClock(at('2026-11-30T10:00:00'));
  let office: ReturnType<typeof pushOffice>;
  let service: PushService;

  async function boot(push: ReturnType<typeof pushOffice>) {
    const svc = new PushService(push.sender, push.delivery, push.subscriptions, push.settings, push.languages, clock, push.devices);
    const moduleRef = await Test.createTestingModule({
      controllers: [PushController],
      providers: [{ provide: PushService, useValue: svc }],
    }).compile();
    const nest = moduleRef.createNestApplication();
    nest.useGlobalPipes(productionPipe());
    nest.useGlobalFilters(new DomainExceptionFilter());
    nest.useGlobalGuards(new StubAuth(), new PermissionsGuard(nest.get(Reflector)));
    await nest.init();
    await listenOnLoopback(nest);
    return { nest, svc };
  }

  beforeAll(async () => {
    await startMongo();
    pushModels();
    await syncIndexes();
    office = pushOffice(clock);
    ({ nest: app, svc: service } = await boot(office));
    ({ nest: offApp } = await boot(pushOffice(clock, null)));
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await offApp.close();
    await stopMongo();
  });

  beforeEach(async () => {
    session.current = AGENT;
    office.service.reset();
    await clearCollections();
  });

  const http = () => request(app.getHttpServer());
  const phone = () => {
    const d = device();
    return { d, body: { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth }, platform: 'android', standalone: false } };
  };

  it('declares a permission on every route', () => {
    expect(declaredPermissions(PushController)).toEqual({
      state: 'notification:read_inbox',
      saveSettings: 'notification_preference:manage',
      subscribe: 'push_subscription:manage',
      opened: 'push_subscription:manage',
      unsubscribe: 'push_subscription:manage',
    });
  });

  describe('PUT …/opened — the app started (2026-12-17)', () => {
    const start = (over: Record<string, unknown> = {}) => ({
      platform: 'android', standalone: true, permission: 'default', askedCount: 1, neverAsk: false, ...over,
    });
    const rows = () => office.devices.find(AGENT);

    it('keeps one row per device, and the last opening from the icon when it is later opened in a tab', async () => {
      await http().put(`${BASE}/devices/device-aaaa/opened`).send(start()).expect(204);
      const fromIcon = (await rows())[0].lastStandaloneAt;
      expect(fromIcon).toEqual(clock.now());
      await http().put(`${BASE}/devices/device-aaaa/opened`).send(start({ standalone: false, askedCount: 2 })).expect(204);
      const after = await rows();
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({ membershipId: 'mem-a', askedCount: 2, lastStandaloneAt: fromIcon });
    });

    it('a blocked permission ends the device’s subscription, and no other device’s', async () => {
      for (const id of ['device-aaaa', 'device-bbbb']) await http().put(`${BASE}/devices/${id}`).send(phone().body).expect(200);
      await http().put(`${BASE}/devices/device-aaaa/opened`).send(start({ permission: 'denied' })).expect(204);
      expect((await office.subscriptions.find(AGENT)).map((s) => s.deviceId)).toEqual(['device-bbbb']);
    });

    it('refuses a support session, somebody in no KPM, and a permission the browser has no word for', async () => {
      session.current = SUPPORT;
      await http().put(`${BASE}/devices/device-aaaa/opened`).send(start()).expect(403);
      session.current = NOBODY;
      await http().put(`${BASE}/devices/device-aaaa/opened`).send(start()).expect(403);
      session.current = AGENT;
      await http().put(`${BASE}/devices/device-aaaa/opened`).send(start({ permission: 'maybe' })).expect(400);
      expect(await rows()).toEqual([]);
    });
  });

  describe('GET — the state (T2 AC-1)', () => {
    it('push on: the public key, the switches an agent can receive, quiet hours on, the times the sheet prints', async () => {
      const res = await http().get(BASE).expect(200);
      expect(res.body).toMatchObject({ push: 'on', member: true, quietHours: { on: true, from: '21:00', until: '07:00' }, device: null });
      expect(res.body.publicKey).toMatch(/^[\w-]{87}$/);
      const codes = res.body.switches.map((s: { code: string }) => s.code);
      expect(codes).toEqual(PUSH_SWITCHES.filter((c) => c !== 'team' && c !== 'data_upload'));
      expect(res.body.switches[0]).toEqual({ code: 'morning', on: true, at: '07:30', dayOfMonth: null, minutesBefore: null });
      expect(res.body.switches[1]).toMatchObject({ code: 'evening', at: '20:00' });
      expect(res.body.switches.find((s: { code: string }) => s.code === 'schedule')).toMatchObject({ minutesBefore: 30 });
    });

    it.each([
      ['a leader', LEADER, ['team'], ['data_upload']],
      ['the Owner', OWNER, ['data_upload'], ['team']],
      ['an Admin', ADMIN, ['data_upload'], ['team']],
      ['an AB who leads nobody', AB, [], ['team', 'data_upload']],
      ['an AAB', AAB, [], ['team', 'data_upload']],
    ])('%s sees the switches their role receives', async (_n, as, has, hasNot) => {
      session.current = as;
      const codes = (await http().get(BASE).expect(200)).body.switches.map((s: { code: string }) => s.code);
      for (const code of has) expect(codes).toContain(code);
      for (const code of hasNot) expect(codes).not.toContain(code);
      if (has.includes('data_upload')) {
        expect((await http().get(BASE)).body.switches.find((s: { code: string }) => s.code === 'data_upload')).toMatchObject({ at: '09:00', dayOfMonth: 5 });
      }
    });

    it('ADR-0291 §4 a staff admin is offered the switches of the notices they are sent — N4, N5, N10 — and no other', async () => {
      session.current = STAFF;
      const res = await http().get(BASE).expect(200);
      expect(res.body.member).toBe(true);
      expect(res.body.switches.map((s: { code: string }) => s.code)).toEqual(['agency_update', 'requests', 'data_upload']);
    });

    it('OD-499 push off: `off`, no key — the screens ask nothing', async () => {
      const res = await request(offApp.getHttpServer()).get(BASE).expect(200);
      expect(res.body).toMatchObject({ push: 'off', publicKey: null, member: true });
    });

    it('a person in no KPM reads push’s state with no switches', async () => {
      session.current = NOBODY;
      expect((await http().get(BASE).expect(200)).body).toMatchObject({ member: false, switches: [], device: null });
    });

    it('a support session reads the member’s state (a read)', async () => {
      session.current = SUPPORT;
      expect((await http().get(BASE).expect(200)).body.member).toBe(true);
    });
  });

  describe('PUT settings — the switches and quiet hours (T2 AC-1)', () => {
    it('turns a switch off and on again, and quiet hours off, leaving the others as they are', async () => {
      let res = await http().put(`${BASE}/settings`).send({ switches: { evening: false, contest: false } }).expect(200);
      expect(res.body.switches.filter((s: { on: boolean }) => !s.on).map((s: { code: string }) => s.code)).toEqual(['evening', 'contest']);
      res = await http().put(`${BASE}/settings`).send({ switches: { evening: true }, quietHours: false }).expect(200);
      expect(res.body.switches.filter((s: { on: boolean }) => !s.on).map((s: { code: string }) => s.code)).toEqual(['contest']);
      expect(res.body.quietHours.on).toBe(false);
      expect(await office.models.settings.countDocuments({ kpmId: FIXTURE_KPM, membershipId: 'mem-a' })).toBe(1);
    });

    it('refuses a switch that does not exist, and a value that is not true or false', async () => {
      expect((await http().put(`${BASE}/settings`).send({ switches: { birthdays: false } }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
      expect((await http().put(`${BASE}/settings`).send({ switches: { evening: 'no' } }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
      expect((await http().put(`${BASE}/settings`).send({ quietHours: 'yes' }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    });

    it('cross-tenant: the same membership id in another KPM has its own switches', async () => {
      await http().put(`${BASE}/settings`).send({ switches: { morning: false } }).expect(200);
      session.current = OTHER;
      const theirs = (await http().get(BASE).expect(200)).body.switches;
      expect(theirs.every((s: { on: boolean }) => s.on)).toBe(true);
    });

    it.each([['a staff admin', STAFF], ['the Owner', OWNER], ['an Admin', ADMIN]])(
      'the permission review of 19.32–19.41, finding 3: %s sets their own switches and quiet hours', async (_n, as) => {
        session.current = as;
        const res = await http().put(`${BASE}/settings`).send({ switches: { agency_update: false }, quietHours: false }).expect(200);
        expect(res.body.switches.find((s: { code: string }) => s.code === 'agency_update')).toMatchObject({ on: false });
        expect(res.body.quietHours.on).toBe(false);
        expect(await office.models.settings.countDocuments({ kpmId: FIXTURE_KPM, membershipId: as.membershipId })).toBe(1);
      },
    );

    it.each([['a read-only support session', SUPPORT], ['the Super Admin', SUPER_ADMIN]])('%s is refused 403', async (_n, as) => {
      session.current = as;
      await http().put(`${BASE}/settings`).send({ switches: { evening: false } }).expect(403);
      expect(await office.models.settings.countDocuments()).toBe(0);
    });
  });

  describe('PUT devices/:deviceId — this device allowed (T2, T3)', () => {
    it.each([
      ['an agent', AGENT], ['an AB', AB], ['an AAB', AAB], ['the Owner', OWNER], ['an Admin', ADMIN], ['somebody waiting to join', PENDING],
      ['a staff admin (the permission review of 19.32–19.41, finding 3)', STAFF],
    ])(
      '%s keeps the device’s subscription, with the ask’s state', async (_n, as) => {
        session.current = as;
        const { body } = phone();
        const res = await http().put(`${BASE}/devices/device-0001`).send({ ...body, askedCount: 2, neverAsk: false }).expect(200);
        expect(res.body).toEqual({ subscribed: true, askedCount: 2, nextAskAt: null, neverAsk: false });
        const state = await http().get(`${BASE}?device=device-0001`).expect(200);
        expect(state.body.device).toMatchObject({ subscribed: true, askedCount: 2 });
      },
    );

    it('R12 sends the confirmation push at once when asked', async () => {
      const { d, body } = phone();
      await http().put(`${BASE}/devices/device-0001`).send({ ...body, confirm: true }).expect(200);
      await service.drain();
      expect(office.service.shown(d)).toEqual([expect.objectContaining({ title: 'Notifikasi AgencyBoost aktif ✓' })]);
    });

    it('subscribing again replaces the device’s row; another member’s row with the same endpoint is ended (a phone handed on)', async () => {
      const { body } = phone();
      await http().put(`${BASE}/devices/device-0001`).send(body).expect(200);
      await http().put(`${BASE}/devices/device-0001`).send(body).expect(200);
      session.current = LEADER;
      await http().put(`${BASE}/devices/leader-phone`).send(body).expect(200);
      const live = await office.models.subscriptions.find({ deletedAt: null }).lean().exec();
      expect(live.map((r) => (r as { membershipId?: string }).membershipId)).toEqual(['mem-leader']);
      expect(await office.models.subscriptions.countDocuments({ removedReason: 'replaced' })).toBe(2);
    });

    it('ADR-0300 §4 refuses an endpoint that is not a browser’s push service, and keys that cannot be used', async () => {
      const { body } = phone();
      for (const endpoint of ['https://evil.example/push', 'http://fcm.googleapis.com/fcm/send/x', 'https://127.0.0.1/x']) {
        const res = await http().put(`${BASE}/devices/device-0001`).send({ ...body, endpoint }).expect(400);
        expect(res.body.error.code).toBe('VALIDATION_FAILED');
      }
      await http().put(`${BASE}/devices/device-0001`).send({ ...body, keys: { p256dh: 'AAAA', auth: body.keys.auth } }).expect(400);
      await http().put(`${BASE}/devices/device-0001`).send({ ...body, keys: { p256dh: body.keys.p256dh, auth: 'AAAA' } }).expect(400);
      await http().put(`${BASE}/devices/x`).send(body).expect(400);
      await http().put(`${BASE}/devices/device-0001`).send({ ...body, platform: 'nokia' }).expect(400);
      expect(await office.models.subscriptions.countDocuments()).toBe(0);
    });

    it('OD-499 push off: 503 PUSH_OFF, nothing kept', async () => {
      const { body } = phone();
      const res = await request(offApp.getHttpServer()).put(`${BASE}/devices/device-0001`).send(body).expect(503);
      expect(res.body.error.code).toBe('PUSH_OFF');
      expect(await office.models.subscriptions.countDocuments()).toBe(0);
    });

    it.each([
      ['a read-only support session — an operator’s browser never subscribes as the member', SUPPORT],
      ['the Super Admin', SUPER_ADMIN],
      ['somebody in no KPM', NOBODY],
    ])('%s is refused 403', async (_n, as) => {
      session.current = as;
      await http().put(`${BASE}/devices/device-0001`).send(phone().body).expect(403);
      expect(await office.models.subscriptions.countDocuments()).toBe(0);
    });

    it('cross-tenant: KPM B’s member with the same device id and membership id never touches KPM A’s row', async () => {
      await http().put(`${BASE}/devices/device-0001`).send(phone().body).expect(200);
      session.current = OTHER;
      await http().put(`${BASE}/devices/device-0001`).send(phone().body).expect(200);
      await http().delete(`${BASE}/devices/device-0001`).expect(200);
      expect(await office.models.subscriptions.countDocuments({ kpmId: FIXTURE_KPM, deletedAt: null })).toBe(1);
      session.current = AGENT;
      expect((await http().get(`${BASE}?device=device-0001`).expect(200)).body.device.subscribed).toBe(true);
    });
  });

  describe('DELETE devices/:deviceId — this device stopped', () => {
    it('ends the subscription (`turned_off`); ending it again changes nothing', async () => {
      await http().put(`${BASE}/devices/device-0001`).send(phone().body).expect(200);
      expect((await http().delete(`${BASE}/devices/device-0001`).expect(200)).body).toMatchObject({ subscribed: false });
      await http().delete(`${BASE}/devices/device-0001`).expect(200);
      expect(await office.models.subscriptions.findOne({}).lean().exec()).toMatchObject({ removedReason: 'turned_off' });
      expect((await http().get(`${BASE}?device=device-0001`).expect(200)).body.device.subscribed).toBe(false);
    });

    it('a support session is refused 403', async () => {
      session.current = SUPPORT;
      await http().delete(`${BASE}/devices/device-0001`).expect(403);
    });
  });

});
