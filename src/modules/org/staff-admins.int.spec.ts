import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { AuditLog, AuditLogSchema } from '@/modules/audit/audit-log.schema';
import { AuditService } from '@/modules/audit/audit.service';
import { PasswordService } from '@/modules/auth/password.service';
import { RateLimiter } from '@/modules/auth/rate-limiter';
import { can } from '@/modules/rbac/permissions';
import { Company, CompanySchema } from '@/modules/tenants/company.schema';
import { CompanyOrgLevel, CompanyOrgLevelSchema } from '@/modules/tenants/company-org-level.schema';
import { Kpm, KpmSchema } from '@/modules/tenants/kpm.schema';
import { OrgLevelService } from '@/modules/tenants/org-level.service';
import { User, UserSchema } from '@/modules/users/user.schema';
import { productionPipe, session, StubAuth } from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import { clearCollections, seedLadder, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import { ownersOf } from '../../../test/owners';
import { AdminDelegationService } from './admin-delegation.service';
import { ApprovalsService } from './approvals.service';
import { COUNTED_MEMBER, countedMembers, MENUNGGU } from './counted-members';
import { DirectoryService } from './directory.service';
import { HierarchyService } from './hierarchy.service';
import { MembershipHistory, MembershipHistorySchema } from './membership-history.schema';
import { MembershipRepository } from './membership.repository';
import { Membership, MembershipSchema } from './membership.schema';
import { OnboardingService } from './onboarding.service';
import { JoinRequest, JoinRequestSchema } from './join-request.schema';
import { JoinRequestRepository, MembershipHistoryRepository } from './org.repositories';
import { OrgTreeService } from './org-tree.service';
import { PeopleService } from './people.service';
import { StaffInvitationsController, StaffInviteLinkController } from './staff-admins.controller';
import { StaffAdminsService } from './staff-admins.service';
import { StaffInvitationRepository } from './staff-invitation.repository';
import { StaffInvitation, StaffInvitationSchema } from './staff-invitation.schema';
import { UserInvitationRepository } from './user-invitation.repository';
import { UserInvitation, UserInvitationSchema } from './user-invitation.schema';

/** 10:00 on Sunday 29 November 2026 in Jakarta. */
const NOW = new Date('2026-11-29T03:00:00Z');
const KPM_A = new mongoose.Types.ObjectId().toString();
const KPM_B = new mongoose.Types.ObjectId().toString();
const PASSWORD = 'staff password 1';

type Who = 'OWNER' | 'ADMIN' | 'AGENT' | 'B_OWNER';

/**
 * **A KPM's office staff as its admins** (ADR-0291 §4; P19.32-T3; UI-221 (24 Nov), R2), over HTTP and through the
 * services: *Undang via email* is the Owner's, *Menunggu* everybody who administers reads, the link makes an admin-only
 * account, and **that account is never manpower** — in no list or count of members, in no tree, never a leader to ask —
 * while *KPM admins* lists it with the *Staf* pill.
 *
 * ```
 * Office A (0417 KaiZen Family): OWNER (AB, the Owner) ─┬── ADMIN (AB, made an admin)
 *                                                      └── AGENT
 * Office B (0555):               B_OWNER (AB, its Owner)
 * ```
 */
describe('ADR-0291 §4 a KPM’s staff admins (P19.32-T3)', () => {
  let app: INestApplication;
  let clock: FixedClock;
  let hierarchy: HierarchyService;
  let staff: StaffAdminsService;
  let delegation: AdminDelegationService;
  let directory: DirectoryService;
  let tree: OrgTreeService;
  let onboarding: OnboardingService;
  let people: PeopleService;
  let approvals: ApprovalsService;
  let members: MembershipRepository;
  let companyId: string;
  let id: Record<Who, string>;
  let sent: { userId: string; templateId: string; payload: Record<string, unknown> }[];
  const passwords = new PasswordService();
  const col = (name: string) => mongoose.connection.db!.collection(name);
  const http = () => request(app.getHttpServer());
  const job = (kpmId: string) => RequestContext.forJob(kpmId, 'staff-admins-spec');
  const oid = (value: string) => new mongoose.Types.ObjectId(value);

  beforeAll(async () => {
    await startMongo();
    clock = new FixedClock(NOW);
    const users = mongoose.model(User.name, UserSchema);
    const kpms = mongoose.model(Kpm.name, KpmSchema);
    const companies = mongoose.model(Company.name, CompanySchema);
    const audit = new AuditService(mongoose.model(AuditLog.name, AuditLogSchema) as never);
    members = new MembershipRepository(mongoose.model(Membership.name, MembershipSchema) as never);
    const history = new MembershipHistoryRepository(mongoose.model(MembershipHistory.name, MembershipHistorySchema) as never);
    const requests = new JoinRequestRepository(mongoose.model(JoinRequest.name, JoinRequestSchema) as never);
    const orgLevels = new OrgLevelService(
      mongoose.model(CompanyOrgLevel.name, CompanyOrgLevelSchema) as never, companies as never, kpms as never, audit, clock,
    );
    hierarchy = new HierarchyService(members, kpms as never, users as never, history, clock, orgLevels);
    const notifications = {
      send: async (r: { userId: string; templateId: string; payload: Record<string, unknown> }) => { sent.push(r); },
    } as never;
    const invitations = new StaffInvitationRepository(mongoose.model(StaffInvitation.name, StaffInvitationSchema) as never);
    staff = new StaffAdminsService(
      invitations, members, history, hierarchy, users as never, kpms as never, passwords, audit, notifications, clock,
      new UserInvitationRepository(mongoose.model(UserInvitation.name, UserInvitationSchema) as never),
    );
    delegation = new AdminDelegationService(members, history, users as never, audit, notifications, clock);
    directory = new DirectoryService(members, users as never, kpms as never, companies as never, orgLevels);
    tree = new OrgTreeService(members, users as never);
    onboarding = new OnboardingService(
      members, hierarchy, kpms as never, companies as never, users as never, requests, audit, notifications, clock,
    );
    people = new PeopleService(members, history, users as never, kpms as never, directory, {} as never);
    approvals = new ApprovalsService(members, hierarchy, requests, history, users as never, audit, notifications, clock);

    const moduleRef = await Test.createTestingModule({
      controllers: [StaffInvitationsController, StaffInviteLinkController],
      providers: [
        { provide: StaffAdminsService, useValue: staff },
        { provide: RateLimiter, useValue: new RateLimiter(clock) },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(productionPipe());
    app.useGlobalFilters(new DomainExceptionFilter());
    app.useGlobalGuards(new StubAuth(), new PermissionsGuard(app.get(Reflector)));
    await app.init();
    await listenOnLoopback(app);
    await syncIndexes();
  });

  afterAll(async () => {
    await app?.close();
    await stopMongo();
  });

  let seq = 0;
  async function account(fullName: string): Promise<string> {
    seq += 1;
    const u = await mongoose.model(User.name).create({
      email: `sa${seq}@kpm.test`, passwordHash: 'x', fullName, status: 'active', platformRole: 'none', companyId,
      agentCode: String(30000 + seq), lastLoginAt: NOW,
    });
    return String(u._id);
  }

  async function place(kpmId: string, userId: string, role: 'ab' | 'aab' | 'agent', leaderId: string | null) {
    const m = await hierarchy.create(job(kpmId), { userId, role, leaderId, status: 'active', joining: { joinDate: '2025-01-02' } });
    return String(m._id);
  }

  /** The context a member's own token would carry, as `ContextResolver` builds it. */
  async function as(membershipId: string): Promise<RequestContext> {
    const row = (await col('memberships').findOne({ _id: oid(membershipId) }))!;
    const kpm = (await col('kpms').findOne({ _id: oid(row.kpmId) }))!;
    return new RequestContext(String(row.userId), 'none', {
      membershipId, kpmId: row.kpmId, orgLevelCode: String(row.orgLevelCode), hierarchyRole: row.role, status: row.status,
      isKpmOwner: (kpm.owners ?? []).some((o: { userId: string }) => o.userId === String(row.userId)),
      isKpmAdmin: row.adminAccess?.isKpmAdmin === true, directCount: row.directCounts?.total ?? 0,
      isStaff: row.staff === true,
    });
  }
  const signIn = async (who: Who) => { session.current = await as(id[who]); };

  beforeEach(async () => {
    clock.set(NOW);
    sent = [];
    await clearCollections();
    const company = await mongoose.model(Company.name).create({ name: 'Prudential', slug: `pru-sa-${Math.random()}` });
    companyId = String(company._id);
    await seedLadder(companyId);
    const u = {
      OWNER: await account('Stefan Kurniawan'), ADMIN: await account('Agus Setiawan'), AGENT: await account('Budi Santoso'),
      B_OWNER: await account('Bagus Wirawan'),
    };
    await mongoose.model(Kpm.name).create({
      _id: KPM_A, companyId, code: '00001', branchName: 'KaiZen Family', counters: { nextMemberSeq: 1 }, status: 'active',
      timezone: 'Asia/Jakarta', owners: ownersOf(u.OWNER),
    });
    await mongoose.model(Kpm.name).create({
      _id: KPM_B, companyId, code: '0555', branchName: 'Kelapa Gading', counters: { nextMemberSeq: 1 }, status: 'active',
      timezone: 'Asia/Jakarta', owners: ownersOf(u.B_OWNER),
    });
    const i = {} as Record<Who, string>;
    i.OWNER = await place(KPM_A, u.OWNER, 'ab', null);
    i.ADMIN = await place(KPM_A, u.ADMIN, 'ab', i.OWNER);
    i.AGENT = await place(KPM_A, u.AGENT, 'agent', i.OWNER);
    i.B_OWNER = await place(KPM_B, u.B_OWNER, 'ab', null);
    await col('memberships').updateOne({ _id: oid(i.ADMIN) }, { $set: { adminAccess: { isKpmAdmin: true, grantedAt: NOW } } });
    id = i;
  });

  const invite = (body: { fullName: string; email: string }) => http().post('/staff-invitations').send(body);
  const tokenOf = (n = sent.length - 1) => String(sent[n].payload.token);

  /** Owner invites Rina; she takes the link up. Answers her membership id. */
  async function rinaAccepted(): Promise<string> {
    await signIn('OWNER');
    await invite({ fullName: 'Rina Kartika', email: 'Rina.Admin@gmail.com' }).expect(200);
    await staff.accept(tokenOf(), { fullName: 'Rina Kartika', password: PASSWORD });
    const row = (await col('memberships').findOne({ kpmId: KPM_A, staff: true }))!;
    return String(row._id);
  }

  describe('AC-1 Undang via email: Nama + Email → Kirim undangan', () => {
    it('the Owner invites; Menunggu lists it; the email carries the link; an account with no agent code is made', async () => {
      await signIn('OWNER');
      const res = await invite({ fullName: '  Rina Kartika ', email: 'Rina.Admin@gmail.com' }).expect(200);
      expect(res.body).toEqual([expect.objectContaining({ fullName: 'Rina Kartika', email: 'rina.admin@gmail.com', status: 'pending' })]);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ templateId: 'kpm.staff_invitation', payload: { office: 'KaiZen Family', days: 14 } });
      expect(tokenOf()).toMatch(new RegExp(`^${KPM_A}\\.`));
      const user = (await col('users').findOne({ email: 'rina.admin@gmail.com' }))!;
      expect(user).toMatchObject({ fullName: 'Rina Kartika', status: 'invited' });
      expect(user.agentCode ?? null).toBeNull();
      expect(user.companyId ?? null).toBeNull();
      // Nothing in memberships until the link is taken up: a pending invitation counts in nothing.
      expect(await col('memberships').countDocuments({ userId: String(user._id) })).toBe(0);
      expect(await col('auditLog').countDocuments({ action: 'kpm_staff.invited' })).toBe(1);
      // And the Admins read it.
      await signIn('ADMIN');
      expect((await http().get('/staff-invitations').expect(200)).body).toHaveLength(1);
    });

    it('is the Owner’s alone: an Admin is told the Owner reserves it, an agent is refused, neither reads nor writes', async () => {
      await signIn('ADMIN');
      expect((await invite({ fullName: 'Rina', email: 'rina@x.test' }).expect(403)).body.error.code).toBe('PERM_OWNER_ONLY');
      await signIn('AGENT');
      // The grant is the Owner's alone, so everybody else in the KPM reads the same refusal.
      expect((await invite({ fullName: 'Rina', email: 'rina@x.test' }).expect(403)).body.error.code).toBe('PERM_OWNER_ONLY');
      await http().get('/staff-invitations').expect(403);
      expect(sent).toHaveLength(0);
    });

    it('refuses a second invitation to the same address while one waits, and an address somebody already uses', async () => {
      await signIn('OWNER');
      await invite({ fullName: 'Rina Kartika', email: 'rina.admin@gmail.com' }).expect(200);
      expect((await invite({ fullName: 'Rina', email: 'RINA.ADMIN@gmail.com' }).expect(409)).body.error.code).toBe('ORG_INVITE_PENDING');
      // An agent's own account: a member is chosen on Pilih anggota, never taken over by an email typed here.
      const agent = (await col('memberships').findOne({ _id: oid(id.AGENT) }))!;
      const agentEmail = String((await col('users').findOne({ _id: oid(String(agent.userId)) }))!.email);
      expect((await invite({ fullName: 'Budi', email: agentEmail }).expect(409)).body.error.code).toBe('AUTH_EMAIL_TAKEN');
      expect((await invite({ fullName: '', email: 'x@y.test' }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
      expect((await invite({ fullName: 'X', email: 'not an email' }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    });

    it('Kirim ulang gives a new link and the old one opens nothing; Batalkan closes it; once decided, 409', async () => {
      await signIn('OWNER');
      const [row] = (await invite({ fullName: 'Rina Kartika', email: 'rina.admin@gmail.com' }).expect(200)).body;
      const first = tokenOf();
      clock.set(new Date(NOW.getTime() + 60_000));
      await http().post(`/staff-invitations/${row.invitationId}/resend`).expect(200);
      expect(sent).toHaveLength(2);
      await http().get(`/staff-invites/${encodeURIComponent(first)}`).expect(404);
      await http().get(`/staff-invites/${encodeURIComponent(tokenOf())}`).expect(200);
      expect((await http().delete(`/staff-invitations/${row.invitationId}`).expect(200)).body).toEqual([]);
      await http().get(`/staff-invites/${encodeURIComponent(tokenOf())}`).expect(404);
      expect((await http().delete(`/staff-invitations/${row.invitationId}`).expect(409)).body.error.code).toBe('ORG_REQUEST_ALREADY_DECIDED');
      // The address may be invited again: the account nobody used is used again — its name left as it was.
      const [again] = (await invite({ fullName: 'Rina K.', email: 'rina.admin@gmail.com' }).expect(200)).body;
      expect(again.fullName).toBe('Rina K.');
      expect(await col('users').countDocuments({ email: 'rina.admin@gmail.com' })).toBe(1);
      expect((await col('users').findOne({ email: 'rina.admin@gmail.com' }))!.fullName).toBe('Rina Kartika');
    });

    describe('the permission review of Phases 19.32–19.41, finding 6: an existing account is used again only when nothing else touched it', () => {
      /** An account nobody has used, made by another flow — an import, an Owner named, a *Tambah user* — never this one. */
      async function unusedAccount(email: string, over: Record<string, unknown> = {}): Promise<string> {
        const u = await mongoose.model(User.name).create({
          email, passwordHash: 'x', fullName: 'Dewi Lestari', status: 'invited', platformRole: 'none', ...over,
        });
        return String(u._id);
      }
      const refused = async (email: string) => {
        await signIn('OWNER');
        const before = sent.length;
        const res = await invite({ fullName: 'Nama Baru', email }).expect(409);
        expect(res.body.error.code).toBe('AUTH_EMAIL_TAKEN');
        expect(sent.length).toBe(before);
        expect(await col('staffInvitations').countDocuments({ kpmId: KPM_A, email, status: 'pending' })).toBe(0);
        expect((await col('users').findOne({ email }))!.fullName).not.toBe('Nama Baru');
      };

      it('refuses an account another flow made, even one nobody ever used', async () => {
        await unusedAccount('dewi@kpm.test');
        await refused('dewi@kpm.test');
      });

      it('refuses an account with any membership, anywhere, of any status — a removed one included', async () => {
        await signIn('B_OWNER');
        await invite({ fullName: 'Dewi', email: 'dewi@kpm.test' }).expect(200);
        await staff.cancel(await as(id.B_OWNER), String((await col('staffInvitations').findOne({ email: 'dewi@kpm.test' }))!._id));
        const userId = String((await col('users').findOne({ email: 'dewi@kpm.test' }))!._id);
        await col('memberships').insertOne({
          kpmId: KPM_B, userId, status: 'removed', role: 'agent', orgLevelCode: 'AGENT', agentCode: '', deletedAt: null,
        });
        await refused('dewi@kpm.test');
      });

      it('refuses an account another KPM’s staff invitation still waits on — B’s invitee is never taken over by A', async () => {
        await signIn('B_OWNER');
        await invite({ fullName: 'Dewi Lestari', email: 'dewi@kpm.test' }).expect(200);
        await refused('dewi@kpm.test');
        expect((await col('users').findOne({ email: 'dewi@kpm.test' }))!.fullName).toBe('Dewi Lestari');
      });

      it('refuses an account a Tambah user invitation waits on, by the account or by its address', async () => {
        await signIn('B_OWNER');
        await invite({ fullName: 'Dewi', email: 'dewi@kpm.test' }).expect(200);
        await staff.cancel(await as(id.B_OWNER), String((await col('staffInvitations').findOne({ email: 'dewi@kpm.test' }))!._id));
        await col('userInvitations').insertOne({
          kpmId: KPM_B, fullName: 'Dewi', phone: '+628111', email: 'dewi@kpm.test', userId: null, status: 'pending',
          tokenHash: 'h', invitedAt: NOW, expiresAt: NOW, deletedAt: null,
        });
        await refused('dewi@kpm.test');
        // And by the account, whatever address the invitation was sent to.
        const userId = String((await col('users').findOne({ email: 'dewi@kpm.test' }))!._id);
        await col('userInvitations').updateOne({ kpmId: KPM_B }, { $set: { email: 'other@kpm.test', userId } });
        await refused('dewi@kpm.test');
      });

      it('refuses an account somebody signed in to, or whose address was proven', async () => {
        await signIn('B_OWNER');
        await invite({ fullName: 'Dewi', email: 'dewi@kpm.test' }).expect(200);
        await staff.cancel(await as(id.B_OWNER), String((await col('staffInvitations').findOne({ email: 'dewi@kpm.test' }))!._id));
        await col('users').updateOne({ email: 'dewi@kpm.test' }, { $set: { emailVerifiedAt: NOW } });
        await refused('dewi@kpm.test');
      });

      it('uses again an account another KPM’s cancelled staff invitation made, its name kept', async () => {
        await signIn('B_OWNER');
        await invite({ fullName: 'Dewi Lestari', email: 'dewi@kpm.test' }).expect(200);
        await staff.cancel(await as(id.B_OWNER), String((await col('staffInvitations').findOne({ email: 'dewi@kpm.test' }))!._id));
        await signIn('OWNER');
        const [row] = (await invite({ fullName: 'Dewi L.', email: 'dewi@kpm.test' }).expect(200)).body;
        expect(row).toMatchObject({ fullName: 'Dewi L.', email: 'dewi@kpm.test', status: 'pending' });
        expect(await col('users').countDocuments({ email: 'dewi@kpm.test' })).toBe(1);
        expect((await col('users').findOne({ email: 'dewi@kpm.test' }))!.fullName).toBe('Dewi Lestari');
      });

      it('a link never gives a new password to an account somebody made their own since it was sent: it opens nothing', async () => {
        await signIn('OWNER');
        await invite({ fullName: 'Rina Kartika', email: 'rina.admin@gmail.com' }).expect(200);
        await col('users').updateOne({ email: 'rina.admin@gmail.com' }, { $set: { lastLoginAt: NOW, passwordHash: 'theirs' } });
        await expect(staff.accept(tokenOf(), { fullName: 'Rina', password: PASSWORD })).rejects.toMatchObject({ code: 'NOT_FOUND' });
        expect((await col('users').findOne({ email: 'rina.admin@gmail.com' }))!.passwordHash).toBe('theirs');
        expect(await col('memberships').countDocuments({ staff: true })).toBe(0);
        expect(await col('staffInvitations').countDocuments({ status: 'pending' })).toBe(1);
      });
    });

    it('reads as expired past its 14 days, and Kirim ulang revives it', async () => {
      await signIn('OWNER');
      const [row] = (await invite({ fullName: 'Rina Kartika', email: 'rina.admin@gmail.com' }).expect(200)).body;
      clock.set(new Date(NOW.getTime() + 15 * 24 * 3_600_000));
      expect((await http().get('/staff-invitations').expect(200)).body[0].status).toBe('expired');
      await http().get(`/staff-invites/${encodeURIComponent(tokenOf())}`).expect(404);
      expect((await http().post(`/staff-invitations/${row.invitationId}/resend`).expect(200)).body[0].status).toBe('pending');
    });

    it('never reaches another KPM: B’s Owner reads none of A’s, and resending or cancelling one is 404', async () => {
      await signIn('OWNER');
      const [row] = (await invite({ fullName: 'Rina Kartika', email: 'rina.admin@gmail.com' }).expect(200)).body;
      await signIn('B_OWNER');
      expect((await http().get('/staff-invitations').expect(200)).body).toEqual([]);
      expect((await http().post(`/staff-invitations/${row.invitationId}/resend`).expect(404)).body.error.code).toBe('NOT_FOUND');
      await http().delete(`/staff-invitations/${row.invitationId}`).expect(404);
      await http().delete('/staff-invitations/not-an-id').expect(404);
    });
  });

  describe('AC-2 the link: an admin-only account, four fields', () => {
    it('opens signed out on the KPM, the name and the locked email; a link that opens nothing is 404', async () => {
      await signIn('OWNER');
      await invite({ fullName: 'Rina Kartika', email: 'rina.admin@gmail.com' }).expect(200);
      const banner = await http().get(`/staff-invites/${encodeURIComponent(tokenOf())}`).expect(200);
      expect(banner.body).toMatchObject({ kpmName: 'KaiZen Family', kpmCode: '00001', fullName: 'Rina Kartika', email: 'rina.admin@gmail.com' });
      await http().get(`/staff-invites/${KPM_A}.nothing`).expect(404);
      await http().get('/staff-invites/garbage').expect(404);
    });

    it('makes the password, proves the address and the staff membership — an Admin, no agent code, no leader', async () => {
      const membershipId = await rinaAccepted();
      const row = (await col('memberships').findOne({ _id: oid(membershipId) }))!;
      expect(row).toMatchObject({
        kpmId: KPM_A, staff: true, status: 'active', agentCode: '', leaderId: null, joinDate: null,
        adminAccess: expect.objectContaining({ isKpmAdmin: true }),
      });
      const user = (await col('users').findOne({ _id: oid(String(row.userId)) }))!;
      expect(user.emailVerifiedAt).toEqual(NOW);
      expect(user.status).toBe('active');
      const withHash = (await col('users').findOne({ _id: oid(String(row.userId)) }))! as unknown as { passwordHash: string };
      expect(await passwords.verify(withHash.passwordHash, PASSWORD)).toBe(true);
      expect(await col('membershipHistory').countDocuments({ membershipId, eventType: 'admin_granted' })).toBe(1);
      // Single use.
      await expect(staff.accept(tokenOf(), { fullName: 'Rina', password: PASSWORD })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('refuses a password the rules refuse, and leaves the link working', async () => {
      await signIn('OWNER');
      await invite({ fullName: 'Rina Kartika', email: 'rina.admin@gmail.com' }).expect(200);
      await expect(staff.accept(tokenOf(), { fullName: 'Rina', password: ' short' })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
      await http().get(`/staff-invites/${encodeURIComponent(tokenOf())}`).expect(200);
    });

    it('holds the KPM Admin’s grants and no agent’s — never a leader’s or a core leader’s', async () => {
      const ctx = await as(await rinaAccepted());
      expect(ctx.membership?.isStaff).toBe(true);
      expect(can(ctx, 'kpm_admin:list')).toBe(true);
      expect(can(ctx, 'kpm_admin:grant')).toBe(false);
      expect(can(ctx, 'activity_log:create')).toBe(false);
      // A hierarchy grant every member holds — withdrawing a leader request — is not theirs.
      expect(can(ctx, 'leader_request:cancel')).toBe(false);
    });
  });

  describe('AC-3 never manpower; KPM admins shows Staf', () => {
    it('is in no list or count of members, in no tree, and never a leader to ask — but is one of the KPM’s admins', async () => {
      const rina = await rinaAccepted();
      const owner = await as(id.OWNER);

      // The counted member and its named counts (19.26): 3 members, Rina not among them.
      expect(await members.count(job(KPM_A), countedMembers())).toBe(3);
      expect(await members.count(job(KPM_A), COUNTED_MEMBER)).toBe(3);
      expect(await members.count(job(KPM_A), MENUNGGU)).toBe(0);
      // All members.
      const page = await directory.list(owner);
      expect(page.members.map((m) => m.membershipId)).not.toContain(rina);
      // The KPM's Org tree — the one Pilih anggota reads.
      const kpmTree = await tree.read(owner, undefined, 'kpm');
      expect(kpmTree.nodes.map((n) => n.membershipId)).not.toContain(rina);
      // Never a leader a newcomer may ask.
      const joiner = await account('Rudi Newcomer');
      await onboarding.registerKpm(new RequestContext(joiner, 'none', null), KPM_A);
      const joinerRow = (await col('memberships').findOne({ userId: joiner }))!;
      const joinerCtx = await as(String(joinerRow._id));
      expect((await onboarding.leaders(joinerCtx, 'r')).map((l) => l.membershipId)).not.toContain(rina);

      // KPM admins: Rina with the Staf flag and her email; the admin tile counts her.
      const admins = await delegation.list(owner);
      expect(admins.find((a) => a.membershipId === rina)).toMatchObject({ staff: true, email: 'rina.admin@gmail.com', fullName: 'Rina Kartika' });
      expect(admins.find((a) => a.membershipId === id.ADMIN)).toMatchObject({ staff: false, email: null });
      expect((await people.stewards(owner)).admins).toBe(2);
    });

    /*
     * The walk of Phases 19.32–19.41, finding 2: the Owner's *Cari orang yang sudah ada di sini* (`/user-management/add`,
     * `GET /join/untagged`) offered NADIA, the KPM's staff admin, with ＋ — she has no leader, by design. The pool leaves
     * staff out, and a tag by her id is the `404` a membership that is not there gets.
     */
    it('is never offered to put in a unit: not in the untagged pool, and a tag by her id is 404 — nothing moves', async () => {
      const rina = await rinaAccepted();
      // Somebody who registered and asked nobody: in the pool, beside her.
      const waiting = String((await hierarchy.create(job(KPM_A), {
        userId: await account('Wawan Menunggu'), role: 'agent', leaderId: null, status: 'pending',
      }))._id);
      for (const who of [id.OWNER, id.ADMIN]) {
        const pool = await approvals.untagged(await as(who));
        expect(pool.map((m) => m.membershipId)).toContain(waiting);
        expect(pool.map((m) => m.membershipId)).not.toContain(rina);
        expect(await approvals.untagged(await as(who), 'rina')).toEqual([]);
      }
      await expect(approvals.tag(await as(id.OWNER), rina)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      const row = (await col('memberships').findOne({ _id: oid(rina) }))!;
      expect(row).toMatchObject({ leaderId: null, staff: true, status: 'active' });
      expect(await col('membershipHistory').countDocuments({ membershipId: rina, eventType: { $ne: 'admin_granted' } })).toBe(0);
    });

    it('Cabut ends a staff admin’s place in the KPM: removed, the row kept', async () => {
      const rina = await rinaAccepted();
      await delegation.revoke(await as(id.OWNER), rina);
      const row = (await col('memberships').findOne({ _id: oid(rina) }))!;
      expect(row).toMatchObject({ status: 'removed', staff: true, adminAccess: expect.objectContaining({ isKpmAdmin: false }) });
      expect((await delegation.list(await as(id.OWNER))).map((a) => a.membershipId)).not.toContain(rina);
    });

  });
});
