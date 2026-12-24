import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { RequestContext } from '@/common/context/request-context';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { AuditLog, AuditLogSchema } from '@/modules/audit/audit-log.schema';
import { AuditService } from '@/modules/audit/audit.service';
import { productionPipe, session, StubAuth } from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { ActivationStarter } from './activation-starter.port';
import { MemberJoinedAsController } from './member-joined-as.controller';
import { MemberJoinedAsService } from './member-joined-as.service';
import { MembershipRepository } from './membership.repository';
import { Membership, MembershipSchema } from './membership.schema';

const KPM_A = new mongoose.Types.ObjectId().toString();
const KPM_B = new mongoose.Types.ObjectId().toString();

/** Signed in as a member of office A on `rung`; `over` makes them the Owner or an Admin. */
const as = (rung: 'AB' | 'AAB' | 'AGENT', over: Record<string, unknown> = {}) => new RequestContext('u-reader', 'none', {
  membershipId: new mongoose.Types.ObjectId().toString(), kpmId: KPM_A, orgLevelCode: rung, hierarchyRole: rung.toLowerCase(),
  status: 'active', isKpmOwner: false, isKpmAdmin: false, directCount: 1, ...over,
} as never);

/** *Ubah jenis anggota* (owner, 23 Dec 2026): the Owner or an Admin corrects new hire / existing agent, with a reason. */
describe('PATCH /members/:membershipId/joined-as over HTTP', () => {
  let app: INestApplication;
  let audits: mongoose.Model<AuditLog>;
  const started: string[] = [];
  const memberships = () => mongoose.model(Membership.name, MembershipSchema);

  beforeAll(async () => {
    await startMongo();
    audits = mongoose.model(AuditLog.name, AuditLogSchema) as never;
    const moduleRef = await Test.createTestingModule({
      controllers: [MemberJoinedAsController],
      providers: [
        MemberJoinedAsService,
        { provide: MembershipRepository, useValue: new MembershipRepository(memberships() as never) },
        { provide: AuditService, useValue: new AuditService(audits as never) },
        { provide: ActivationStarter, useValue: { joined: async (_ctx: unknown, id: string) => { started.push(id); } } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(productionPipe());
    app.useGlobalFilters(new DomainExceptionFilter());
    app.useGlobalGuards(new StubAuth(), new PermissionsGuard(app.get(Reflector)));
    await app.init();
    await listenOnLoopback(app);
  });

  afterAll(async () => {
    await app.close();
    await stopMongo();
  });

  beforeEach(async () => {
    started.length = 0;
    await clearCollections();
  });

  let seq = 0;
  async function member(over: Record<string, unknown> = {}): Promise<string> {
    seq += 1;
    const row = await memberships().create({
      kpmId: KPM_A, userId: new mongoose.Types.ObjectId().toString(), orgLevelCode: 'AGENT', agentSeq: seq,
      agentCode: `8${seq}`, leaderCode: `L${seq}`, orgLevelId: new mongoose.Types.ObjectId().toString(), role: 'agent',
      status: 'active', joinDate: '2026-12-01', joinedAs: 'existing_agent', ...over,
    });
    return String(row._id);
  }
  const change = (id: string, body: Record<string, unknown>) =>
    request(app.getHttpServer()).patch(`/members/${id}/joined-as`).send(body);

  it('the Owner makes an existing agent a new hire, with the reason kept in the audit entry', async () => {
    const id = await member();
    session.current = as('AB', { isKpmOwner: true });
    const res = await change(id, { joinedAs: 'new_hire', reason: 'Kode terbit Maret 2026, salah input bulan' }).expect(200);
    expect(res.body).toEqual({ membershipId: id, joinedAs: 'new_hire' });
    expect((await memberships().findById(id).lean())?.joinedAs).toBe('new_hire');
    expect(await audits.findOne({ action: 'member.joined_as_changed' }).lean()).toMatchObject({
      targetId: id, before: { joinedAs: 'existing_agent' }, after: { joinedAs: 'new_hire', reason: 'Kode terbit Maret 2026, salah input bulan' },
    });
    // A new hire now: their activation starts.
    expect(started).toEqual([id]);
  });

  it('to a new hire, the recruiter becomes the unit leader — not the importer who registered them', async () => {
    const leader = await member({ orgLevelCode: 'AB', role: 'ab' });
    const importer = new mongoose.Types.ObjectId().toString();
    const id = await member({ leaderId: leader, registeredByMembershipId: importer });
    session.current = as('AB', { isKpmOwner: true });
    await change(id, { joinedAs: 'new_hire', reason: 'Kode terbit bulan lalu' }).expect(200);
    expect((await memberships().findById(id).lean())?.registeredByMembershipId).toBe(leader);
  });

  it('to a new hire with no leader, nobody is the recruiter, as an import', async () => {
    const importer = new mongoose.Types.ObjectId().toString();
    const id = await member({ leaderId: null, registeredByMembershipId: importer });
    session.current = as('AB', { isKpmOwner: true });
    await change(id, { joinedAs: 'new_hire', reason: 'Kode terbit bulan lalu' }).expect(200);
    expect((await memberships().findById(id).lean())?.registeredByMembershipId).toBeNull();
  });

  it('the same value again writes nothing', async () => {
    const id = await member();
    session.current = as('AB', { isKpmOwner: true });
    await change(id, { joinedAs: 'existing_agent', reason: 'tidak berubah' }).expect(200);
    expect(await audits.countDocuments({})).toBe(0);
    expect(started).toEqual([]);
  });

  it('a leader is 403 and nothing changes; an Admin may, as the Owner (ADR-0028)', async () => {
    const id = await member();
    for (const leader of [as('AB'), as('AAB')]) {
      session.current = leader;
      expect((await change(id, { joinedAs: 'new_hire', reason: 'alasan' }).expect(403)).body.error.code).toBe('PERM_DENIED');
    }
    expect((await memberships().findById(id).lean())?.joinedAs).toBe('existing_agent');
    session.current = as('AGENT', { isKpmAdmin: true });
    await change(id, { joinedAs: 'new_hire', reason: 'Kode terbit 2026' }).expect(200);
  });

  it('a reason is required, and the value is one of the two', async () => {
    const id = await member();
    session.current = as('AB', { isKpmOwner: true });
    await change(id, { joinedAs: 'new_hire' }).expect(400);
    await change(id, { joinedAs: 'veteran', reason: 'alasan' }).expect(400);
  });

  it('somebody removed, or of another office, is 404', async () => {
    const gone = await member({ status: 'removed' });
    const theirs = await member({ kpmId: KPM_B });
    session.current = as('AB', { isKpmOwner: true });
    await change(gone, { joinedAs: 'new_hire', reason: 'alasan' }).expect(404);
    await change(theirs, { joinedAs: 'new_hire', reason: 'alasan' }).expect(404);
  });
});
