import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { RequestContext } from '@/common/context/request-context';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { AGENCY_UPDATE } from '@/domain/constants';
import type { NotificationService } from '@/modules/notifications/notification.service';
import { NotificationTemplate } from '@/modules/notifications/notification.types';
import { Kpm, KpmSchema } from '@/modules/tenants/kpm.schema';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { clearCollections, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import {
  AAB, AB, ADMIN, AGENT, FIXTURE_KPM, OWNER, productionPipe, session, StubAuth, SUPER_ADMIN,
} from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import { AgencyUpdateNotice } from './agency-update-notice';
import { AgencyUpdateRepository } from './agency-update.repository';
import { AgencyUpdate, AgencyUpdateSchema } from './agency-update.schema';
import { AgencyUpdatesController } from './agency-updates.controller';
import { AgencyUpdatesService } from './agency-updates.service';

const NOW = new Date('2026-11-26T03:00:00Z'); // 10:00 in Jakarta
const PRUDENTIAL = '66f0000000000000000000c1';
const OTHER_KPM = '66f0000000000000000000b2';
const BASE = '/agency-updates';

const member = (over: Record<string, unknown>) => ({
  membershipId: 'mem-a', kpmId: FIXTURE_KPM, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
  isKpmOwner: false, isKpmAdmin: false, directCount: 0, ...over,
});
/** An AB tagged core leader (ADR-0268 §1): an author (R9). */
const CORE_LEADER = new RequestContext('u-core', 'none', member({ membershipId: 'mem-core', isCoreLeader: true }) as never);
/** A second core leader, to touch somebody else's post. */
const CORE_LEADER_2 = new RequestContext('u-core2', 'none', member({ membershipId: 'mem-core2', isCoreLeader: true }) as never);
/** The Owner of another KPM. */
const OTHER_OWNER = new RequestContext('u-other', 'none', member({ membershipId: 'mem-other', kpmId: OTHER_KPM, isKpmOwner: true }) as never);
/** A read-only support session as the Owner. */
const READ_ONLY_OWNER = new RequestContext('u-owner', 'none', member({ isKpmOwner: true }) as never, 'root', null, false, true);
/** The Super Admin inside 0417 (ADR-0268 §3): its Owner. */
const SUPER_ADMIN_INSIDE = RequestContext.superAdminInKpm(SUPER_ADMIN, FIXTURE_KPM);

const id = () => new mongoose.Types.ObjectId();

/**
 * **P19.40-T1 — Agency Update over HTTP** (ADR-0299 §1–§3; R9; UI-259 (26 Nov); Case 13): a title and exactly one PDF,
 * posted by the Owner, an Admin or a core leader to the whole KPM — every member told (N4) — never across KPMs; an agent
 * has no *+* and the API answers `403`; own posts changed and deleted by their author, any deleted by the Owner and an
 * Admin; *Baru* and the Home card for seven office days, only the newest.
 */
describe('P19.40-T1 Agency Update (ADR-0299)', () => {
  let app: INestApplication;
  let wired: ReturnType<typeof configModule>;
  const sent: Record<string, unknown>[] = [];
  const db = () => mongoose.connection.db!;

  beforeAll(async () => {
    await startMongo();
    wired = configModule(NOW);
    const rows = mongoose.model(AgencyUpdate.name, AgencyUpdateSchema);
    await syncIndexes();
    const notifications = { send: async (r: Record<string, unknown>) => { sent.push(r); } } as unknown as NotificationService;
    const service = new AgencyUpdatesService(
      new AgencyUpdateRepository(rows as never), wired.memberships, wired.assets as never, wired.storage,
      new AgencyUpdateNotice(notifications), wired.audit, new TenantDay(wired.kpms as never, wired.clock), wired.clock,
      wired.kpms as never,
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [AgencyUpdatesController],
      providers: [{ provide: AgencyUpdatesService, useValue: service }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(productionPipe());
    app.useGlobalFilters(new DomainExceptionFilter());
    app.useGlobalGuards(new StubAuth(), new PermissionsGuard(app.get(Reflector)));
    await app.init();
    await listenOnLoopback(app);
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await stopMongo();
  });

  beforeEach(async () => {
    session.current = OWNER;
    sent.length = 0;
    await clearCollections();
    await (wired.companies as { create: (d: unknown) => Promise<unknown> }).create([{ _id: PRUDENTIAL, name: 'Prudential', slug: 'prudential' }]);
    await mongoose.model(Kpm.name, KpmSchema).create([
      { _id: FIXTURE_KPM, companyId: PRUDENTIAL, code: '0417', branchName: 'BSD City', timezone: 'Asia/Jakarta' },
      { _id: OTHER_KPM, companyId: PRUDENTIAL, code: '0555', branchName: 'Kelapa Gading', timezone: 'Asia/Jakarta' },
    ]);
    const m = (kpmId: string, userId: string, over: Record<string, unknown> = {}) => ({
      _id: id(), kpmId, userId, status: 'active', role: 'agent', orgLevelCode: 'AGENT', leaderCode: `LC-${userId}`, deletedAt: null, ...over,
    });
    await db().collection('memberships').insertMany([
      m(FIXTURE_KPM, 'u-owner', { isKpmOwner: true, role: 'ab' }),
      m(FIXTURE_KPM, 'u-admin', { isKpmAdmin: true, role: 'ab' }),
      m(FIXTURE_KPM, 'u-ab', { role: 'ab' }),
      m(FIXTURE_KPM, 'u-core', { role: 'ab', isCoreLeader: true }),
      m(FIXTURE_KPM, 'u-agent'),
      m(FIXTURE_KPM, 'u-staff', { staff: true, isKpmAdmin: true }),
      m(FIXTURE_KPM, 'u-test', { testAccount: true }),
      m(FIXTURE_KPM, 'u-left', { status: 'removed' }),
      m(FIXTURE_KPM, 'u-pending', { status: 'pending' }),
      m(OTHER_KPM, 'u-other', { isKpmOwner: true, role: 'ab' }),
      m(OTHER_KPM, 'u-other-agent'),
    ]);
  });

  const http = () => request(app.getHttpServer());

  async function post(as: RequestContext, title = 'Kontes Q4 · Trip Bali', filename = 'Kontes-Q4.pdf') {
    session.current = as;
    const signed = await http().post(`${BASE}/uploads`).send({ filename, mimeType: 'application/pdf', bytes: 1_258_291 }).expect(201);
    return http().post(BASE).send({ title, storageKey: signed.body.storageKey });
  }

  describe('AC-1 who posts: the Owner, an Admin, a core leader — never a field member as such (Case 13)', () => {
    it.each([
      ['the Owner', OWNER], ['an Admin', ADMIN], ['a core leader', CORE_LEADER], ['the Super Admin inside the KPM', SUPER_ADMIN_INSIDE],
    ])('%s posts a title and one PDF to the whole KPM', async (_n, as) => {
      const res = await post(as);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        title: 'Kontes Q4 · Trip Bali', isNew: true, canEdit: true, canDelete: true,
        file: { name: 'Kontes-Q4.pdf', bytes: 1024 }, postedOn: '2026-11-26',
      });
      expect(wired.storage.signedWith.at(-1)).toEqual({
        folder: AGENCY_UPDATE.UPLOAD_FOLDER, mimeType: 'application/pdf', allowedMimeTypes: ['application/pdf'],
      });
    });

    it.each([['an AB', AB], ['an AAB', AAB], ['an agent', AGENT], ['a read-only support session', READ_ONLY_OWNER]])(
      '%s has no + and is refused 403 on every author route — nothing signed, nothing posted', async (_n, as) => {
        session.current = as;
        const before = wired.storage.signedWith.length;
        expect((await http().post(`${BASE}/uploads`).send({ filename: 'a.pdf', mimeType: 'application/pdf', bytes: 10 })).status).toBe(403);
        expect((await http().post(BASE).send({ title: 'x', storageKey: 'dev/k' })).status).toBe(403);
        expect((await http().get(`${BASE}/audience`)).status).toBe(403);
        expect(wired.storage.signedWith.length).toBe(before);
        expect(await db().collection('agencyUpdates').countDocuments()).toBe(0);
      },
    );

    it('a Super Admin in no KPM is refused, never answered another KPM’s posts', async () => {
      session.current = SUPER_ADMIN;
      expect((await http().get(BASE)).status).toBe(403);
    });
  });

  describe('AC-1 always the whole KPM — N4 to every member, never across KPMs (Case 13)', () => {
    it('tells every active member but the author, staff included; never a test account, a leaver, the pending or another KPM', async () => {
      const res = await post(CORE_LEADER);
      expect(res.body.recipientCount).toBe(5);
      const users = sent.map((s) => s.userId).sort();
      expect(users).toEqual(['u-ab', 'u-admin', 'u-agent', 'u-owner', 'u-staff']);
      expect(sent.every((s) => s.kpmId === FIXTURE_KPM && s.templateId === NotificationTemplate.AGENCY_UPDATE_POSTED)).toBe(true);
      expect(sent[0].payload).toEqual({ updateId: res.body.updateId, title: 'Kontes Q4 · Trip Bali' });
    });

    it('says who it would reach — the KPM’s name, never its code — before posting', async () => {
      session.current = ADMIN;
      expect((await http().get(`${BASE}/audience`).expect(200)).body).toEqual({ kpmName: 'BSD City', recipients: 5 });
    });

    it('cross-tenant: another KPM never lists, opens, reads the file of, changes or deletes a post — 404', async () => {
      const { body } = await post(OWNER);
      session.current = OTHER_OWNER;
      expect((await http().get(BASE).expect(200)).body).toEqual([]);
      expect((await http().get(`${BASE}/latest`).expect(200)).body).toEqual({ update: null });
      expect((await http().get(`${BASE}/${body.updateId}`)).status).toBe(404);
      expect((await http().get(`${BASE}/${body.updateId}/file`)).status).toBe(404);
      expect((await http().patch(`${BASE}/${body.updateId}`).send({ title: 'Diubah' })).status).toBe(404);
      expect((await http().delete(`${BASE}/${body.updateId}`)).status).toBe(404);
      expect((await db().collection('agencyUpdates').findOne({}))!.deletedAt).toBeNull();
    });
  });

  describe('AC-1 a title and exactly one PDF', () => {
    it.each([
      ['a Word file', 'a.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      ['an image', 'a.png', 'image/png'],
      ['an HTML page', 'a.html', 'text/html'],
      ['a video', 'a.mp4', 'video/mp4'],
    ])('refuses %s before anything is signed: 415', async (_n, filename, mimeType) => {
      const before = wired.storage.signedWith.length;
      const res = await http().post(`${BASE}/uploads`).send({ filename, mimeType, bytes: 10 });
      expect(res.status).toBe(415);
      expect(res.body.error.code).toBe('ASSET_TYPE_NOT_ALLOWED');
      expect(wired.storage.signedWith.length).toBe(before);
    });

    it('refuses a file storage holds as anything but a PDF at Kirim: 415, nothing posted, nobody told', async () => {
      const signed = await http().post(`${BASE}/uploads`).send({ filename: 'a.pdf', mimeType: 'application/pdf', bytes: 10 }).expect(201);
      wired.storage.setStored(signed.body.storageKey, { storageKey: signed.body.storageKey, mimeType: 'image/png', bytes: 10 });
      const res = await http().post(BASE).send({ title: 'Foto', storageKey: signed.body.storageKey });
      expect(res.status).toBe(415);
      expect(await db().collection('agencyUpdates').countDocuments()).toBe(0);
      expect(sent).toEqual([]);
    });

    it.each([['no title', '   '], ['a title of 121 characters', 'x'.repeat(121)]])('refuses %s: 400', async (_n, title) => {
      const res = await post(OWNER, title);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(sent).toEqual([]);
    });

    it('refuses a key this KPM was never signed: 404, nothing posted', async () => {
      const res = await http().post(BASE).send({ title: 'x', storageKey: 'dev/kpm/someone-else/agency-updates/0001' });
      expect(res.status).toBe(404);
    });

    it('refuses a PDF the KPM uploaded for something else — a product document — at Kirim and at Ganti: 404, nothing kept', async () => {
      // The permission review of Phases 19.32–19.41, finding 8: the office's own key, its own PDF, but not this flow's folder.
      const elsewhere = await (wired.assets as unknown as {
        requestUpload: (c: RequestContext, p: Record<string, unknown>, allowed: readonly string[]) => Promise<{ storageKey: string }>;
      }).requestUpload(OWNER, { folder: 'products', filename: 'Brosur.pdf', mimeType: 'application/pdf', bytes: 10 }, ['application/pdf']);
      expect(elsewhere.storageKey).toContain(`/${FIXTURE_KPM}/products/`);
      session.current = OWNER;
      const res = await http().post(BASE).send({ title: 'Brosur', storageKey: elsewhere.storageKey });
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
      expect(await db().collection('agencyUpdates').countDocuments()).toBe(0);
      expect(sent).toEqual([]);

      const { body } = await post(OWNER);
      expect((await http().patch(`${BASE}/${body.updateId}`).send({ storageKey: elsewhere.storageKey })).status).toBe(404);
      expect((await db().collection('agencyUpdates').findOne({}))!.file.storageKey).toContain('/agency-updates/');
      // Nothing of the other file was taken: still unconfirmed and held by nothing.
      expect(await db().collection('assets').findOne({ storageKey: elsewhere.storageKey })).toMatchObject({ uploadState: 'pending', refCount: 0 });
    });

    it('serves the PDF itself, through the API, inline with its own name', async () => {
      const { body } = await post(OWNER);
      const key = (await db().collection('agencyUpdates').findOne({}))!.file.storageKey as string;
      wired.storage.holdBytes(key, Buffer.from('%PDF-1.4 demo'), 'application/pdf');
      session.current = AGENT;
      const res = await http().get(`${BASE}/${body.updateId}/file`).expect(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toContain('inline; filename="Kontes-Q4.pdf"');
      expect(res.headers['cache-control']).toBe('no-store, private');
    });
  });

  describe('AC-2 the list and Home’s card: newest first, Baru and the card for seven office days, only the newest', () => {
    async function at(when: string, title: string, as: RequestContext = OWNER) {
      const res = await post(as, title);
      await db().collection('agencyUpdates').updateOne(
        { _id: new mongoose.Types.ObjectId(res.body.updateId) }, { $set: { postedAt: new Date(when) } },
      );
      return res.body.updateId as string;
    }

    it('lists newest first, with no author, role or date; Baru while under seven office days', async () => {
      await at('2026-11-12T02:00:00Z', 'Jadwal kantor libur Natal');
      await at('2026-11-20T03:00:00Z', 'Tarif baru PRUWell Medical'); // the 7th office day back: new
      await at('2026-11-19T16:59:00Z', 'Hasil kontes Q3'); // 19 Nov 23:59 in Jakarta: the 8th day back, not new
      await at('2026-11-24T03:00:00Z', 'Kontes Q4 · Trip Bali', CORE_LEADER);
      session.current = AGENT;
      const { body } = await http().get(BASE).expect(200);
      expect(body.map((r: { title: string; isNew: boolean }) => [r.title, r.isNew])).toEqual([
        ['Kontes Q4 · Trip Bali', true], ['Tarif baru PRUWell Medical', true], ['Hasil kontes Q3', false],
        ['Jadwal kantor libur Natal', false],
      ]);
      expect(Object.keys(body[0]).sort()).toEqual(['canDelete', 'canEdit', 'isNew', 'title', 'updateId']);
      expect(body.every((r: { canEdit: boolean; canDelete: boolean }) => !r.canEdit && !r.canDelete)).toBe(true);
    });

    it('Home shows only the single newest post, with its day, while it is new', async () => {
      await at('2026-11-22T03:00:00Z', 'Lebih lama');
      const newest = await at('2026-11-24T03:00:00Z', 'Kontes Q4 · Trip Bali');
      session.current = AGENT;
      expect((await http().get(`${BASE}/latest`).expect(200)).body).toEqual({
        update: { updateId: newest, title: 'Kontes Q4 · Trip Bali', postedOn: '2026-11-24' },
      });
    });

    it('Home shows nothing once the newest is past seven days — an older one never takes its place', async () => {
      await at('2026-11-19T03:00:00Z', 'Delapan hari lalu');
      session.current = AGENT;
      expect((await http().get(`${BASE}/latest`).expect(200)).body).toEqual({ update: null });
    });

    it('Home shows nothing with no post at all', async () => {
      expect((await http().get(`${BASE}/latest`).expect(200)).body).toEqual({ update: null });
    });
  });

  describe('AC-2 ⋯ Ganti judul atau PDF and Hapus', () => {
    it('the author changes their own title and PDF; the post keeps its day and nobody is told again', async () => {
      const { body } = await post(CORE_LEADER);
      sent.length = 0;
      const signed = await http().post(`${BASE}/uploads`).send({ filename: 'Kontes-Q4-v2.pdf', mimeType: 'application/pdf', bytes: 10 }).expect(201);
      const res = await http().patch(`${BASE}/${body.updateId}`).send({ title: 'Kontes Q4 · Trip Bali (revisi)', storageKey: signed.body.storageKey });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ title: 'Kontes Q4 · Trip Bali (revisi)', file: { name: 'Kontes-Q4-v2.pdf' }, postedOn: '2026-11-26' });
      expect(sent).toEqual([]);
      const audit = await db().collection('auditLog').find({ action: 'agency_update.changed' }).toArray();
      expect(audit).toHaveLength(1);
    });

    it('a change that changes nothing is 400', async () => {
      const { body } = await post(OWNER);
      expect((await http().patch(`${BASE}/${body.updateId}`).send({ title: 'Kontes Q4 · Trip Bali' })).status).toBe(400);
    });

    it('nobody changes somebody else’s post — the Owner included: 404', async () => {
      const { body } = await post(CORE_LEADER);
      for (const as of [OWNER, ADMIN, CORE_LEADER_2]) {
        session.current = as;
        expect((await http().patch(`${BASE}/${body.updateId}`).send({ title: 'Bukan milik saya' })).status).toBe(404);
      }
    });

    it('a core leader deletes their own, not another’s; the Owner and an Admin delete any', async () => {
      const mine = (await post(CORE_LEADER, 'Punya core leader')).body.updateId;
      const owners = (await post(OWNER, 'Punya owner')).body.updateId;
      session.current = CORE_LEADER;
      expect((await http().delete(`${BASE}/${owners}`)).status).toBe(404);
      expect((await http().delete(`${BASE}/${mine}`).expect(200)).body).toEqual({ updateId: mine });
      const again = (await post(CORE_LEADER, 'Lagi')).body.updateId;
      session.current = ADMIN;
      expect((await http().delete(`${BASE}/${again}`)).status).toBe(200);
      session.current = OWNER;
      const { body } = await http().get(BASE).expect(200);
      expect(body.map((r: { title: string }) => r.title)).toEqual(['Punya owner']);
      // Soft: the rows stay, `deletedAt` and who.
      const deleted = await db().collection('agencyUpdates').find({ deletedAt: { $ne: null } }).toArray();
      expect(deleted.map((r) => r.deletedByUserId).sort()).toEqual(['u-admin', 'u-core']);
    });

    it.each([['an AB', AB], ['an AAB', AAB], ['an agent', AGENT]])(
      '%s who is not a core leader deletes nothing: 403 at the guard (`agency_update:post`), the post kept', async (_n, as) => {
        const { body } = await post(OWNER);
        session.current = as;
        const res = await http().delete(`${BASE}/${body.updateId}`);
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('PERM_DENIED');
        expect((await db().collection('agencyUpdates').findOne({}))!.deletedAt).toBeNull();
      },
    );

    it('audits the post, with how many people it reached', async () => {
      const { body } = await post(OWNER);
      const row = await db().collection('auditLog').findOne({ action: 'agency_update.posted' });
      expect(row).toMatchObject({ targetCollection: 'agencyUpdates', targetId: body.updateId });
      expect(row!.after).toMatchObject({ title: 'Kontes Q4 · Trip Bali', recipientCount: 5 });
    });
  });
});
