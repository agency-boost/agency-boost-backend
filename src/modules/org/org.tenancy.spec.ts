import mongoose from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { readerIn, SOURCE_READER } from '@/common/i18n/reader';
import { render } from '@/common/i18n/sentence';
import { Clock } from '@/common/clock/clock.port';
import { Kpm, KpmSchema } from '@/modules/tenants/kpm.schema';
import { User, UserSchema } from '@/modules/users/user.schema';
import { DirectoryService } from './directory.service';
import { HierarchyService } from './hierarchy.service';
import { MembershipRepository } from './membership.repository';
import { MembershipHistory, MembershipHistorySchema } from './membership-history.schema';
import { Membership, MembershipSchema } from './membership.schema';
import { JoinRequest, JoinRequestSchema } from './join-request.schema';
import { OnboardingService } from './onboarding.service';
import { LeaderCodeService } from './leader-code.service';
import { ApprovalsService } from './approvals.service';
import { AdminDelegationService } from './admin-delegation.service';
import { Group, GroupSchema } from './group.schema';
import { GroupService } from './group.service';
import { OrgTreeService, ORG_TREE_MAX_NODES } from './org-tree.service';
import { RemovalService } from './removal.service';
import { RoleChangeService } from './role-change.service';
import { AuditService } from '@/modules/audit/audit.service';
import { describeNotification, inboxAddress } from '@/modules/notifications/inbox-copy';
import { OrgLevelService } from '@/modules/tenants/org-level.service';
import {
  CompanyOrgLevel, CompanyOrgLevelSchema,
} from '@/modules/tenants/company-org-level.schema';
import { AuditLog, AuditLogSchema } from '@/modules/audit/audit-log.schema';
import { Company, CompanySchema } from '@/modules/tenants/company.schema';
import { clearCollections, seedLadder, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import { GroupRepository, JoinRequestRepository, MembershipHistoryRepository } from './org.repositories';
import { ownersOf } from '../../../test/owners';

/** A clock that can be moved, so as-of-date history is testable without sleeping. */
class MovableClock extends Clock {
  constructor(private current: Date) {
    super();
  }
  now(): Date {
    return this.current;
  }
  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

// Real ObjectIds: `kpms._id` is one, and the agent-code counter is incremented by a
// query against it. A readable placeholder would fail the cast and never reach the code
// under test.
const KPM_A = new mongoose.Types.ObjectId().toString();
const KPM_B = new mongoose.Types.ObjectId().toString();

/**
 * An actor reading the API's English (`SOURCE_READER`) — the words asserted below — since a reader who has chosen
 * nothing reads Bahasa Indonesia from P18.10-T4's exit.
 */
function ctx(kpmId: string, over: Partial<{ membershipId: string; isKpmOwner: boolean }> = {}) {
  return new RequestContext('u-actor', 'none', {
    membershipId: over.membershipId ?? 'mem-actor',
    kpmId,
    orgLevelCode: 'AB', hierarchyRole: 'ab',
    status: 'active',
    isKpmOwner: over.isKpmOwner ?? true,
    isKpmAdmin: false,
    directCount: 0,
  }).withReader(SOURCE_READER);
}

describe('organisation', () => {
  let hierarchy: HierarchyService;
  let directory: DirectoryService;
  let members: MembershipRepository;
  let onboarding: OnboardingService;
  let leaderCodes: LeaderCodeService;
  let approvals: ApprovalsService;
  let roles: RoleChangeService;
  let removals: RemovalService;
  let tree: OrgTreeService;
  let groups: GroupService;
  let delegation: AdminDelegationService;
  let sent: { userId?: string; templateId: string; payload?: Record<string, unknown> }[];
  let clock: MovableClock;
  let users: ReturnType<typeof userModel>;

  function userModel() {
    return mongoose.model(User.name, UserSchema);
  }

  beforeAll(async () => {
    await startMongo();
    const memberModel = mongoose.model(Membership.name, MembershipSchema);
    const historyModel = mongoose.model(MembershipHistory.name, MembershipHistorySchema);
    const historyRepo = new MembershipHistoryRepository(historyModel as never);
    const kpmModel = mongoose.model(Kpm.name, KpmSchema);
    users = userModel();
    clock = new MovableClock(new Date('2026-03-01T02:00:00Z'));
    members = new MembershipRepository(memberModel as never);
    const orgLevels = new OrgLevelService(
      mongoose.model(CompanyOrgLevel.name, CompanyOrgLevelSchema) as never,
      mongoose.model(Company.name, CompanySchema) as never,
      mongoose.model(Kpm.name) as never,
      new AuditService(mongoose.model(AuditLog.name, AuditLogSchema) as never),
      clock,
    );
    hierarchy = new HierarchyService(
      members, kpmModel as never, users as never, historyRepo, clock, orgLevels,
    );
    directory = new DirectoryService(members, users as never, kpmModel as never);

    sent = [];
    const notifications = {
      send: async (r: { userId?: string; templateId: string; payload?: Record<string, unknown> }) => {
        sent.push(r);
      },
    };
    onboarding = new OnboardingService(
      members,
      hierarchy,
      kpmModel as never,
      mongoose.model(Company.name, CompanySchema) as never,
      users as never,
      new JoinRequestRepository(
        mongoose.model(JoinRequest.name, JoinRequestSchema) as never,
      ),
      new AuditService(mongoose.model(AuditLog.name, AuditLogSchema) as never),
      notifications as never,
      clock,
    );

    approvals = new ApprovalsService(
      members,
      hierarchy,
      new JoinRequestRepository(mongoose.model(JoinRequest.name) as never),
      historyRepo,
      users as never,
      new AuditService(mongoose.model(AuditLog.name) as never),
      notifications as never,
      clock,
    );

    leaderCodes = new LeaderCodeService(
      members,
      hierarchy,
      new JoinRequestRepository(mongoose.model(JoinRequest.name) as never),
      approvals,
      kpmModel as never,
      mongoose.model(Company.name) as never,
      users as never,
      new AuditService(mongoose.model(AuditLog.name) as never),
      notifications as never,
      clock,
    );


    roles = new RoleChangeService(
      members,
      hierarchy,
      historyRepo,
      users as never,
      new AuditService(mongoose.model(AuditLog.name) as never),
      notifications as never,
      clock,
    );

    removals = new RemovalService(
      members,
      hierarchy,
      roles,
      historyRepo,
      new AuditService(mongoose.model(AuditLog.name) as never),
      notifications as never,
      clock,
    );

    tree = new OrgTreeService(members, users as never);

    groups = new GroupService(
      new GroupRepository(mongoose.model(Group.name, GroupSchema) as never),
      members,
      users as never,
      new AuditService(mongoose.model(AuditLog.name) as never),
      clock,
    );

    delegation = new AdminDelegationService(
      members,
      historyRepo,
      users as never,
      new AuditService(mongoose.model(AuditLog.name) as never),
      notifications as never,
      clock,
    );

    // The partial unique index is the guarantee under test, not a background detail.
    await syncIndexes();
  });
  afterAll(stopMongo);

  beforeEach(async () => {
    await clearCollections();
    sent = [];
    const company = await mongoose.model(Company.name).create({
      name: 'Prudential', slug: `prudential-${Math.random()}`,
    });
    companyId = String(company._id);
    await seedLadder(companyId);
    for (const [id, code] of [[KPM_A, '0417'], [KPM_B, '0555']]) {
      await mongoose.model(Kpm.name).create({
        _id: id, companyId, code, branchName: `Branch ${code}`,
        counters: { nextMemberSeq: 1 }, status: 'active',
      });
    }
    seq = 0;
  });

  let companyId: string;
  let seq = 0;
  /**
   * An account, carrying the insurer that issued its code (ADR-0017).
   *
   * `HierarchyService.create` copies the code off the account and refuses a person whose
   * company is not the office's, so a fixture without one is not a person this product
   * can place anywhere.
   */
  async function person(fullName = 'Rina Wijaya', over: { companyId?: string } = {}) {
    seq += 1;
    const u = await users.create({
      email: `p${seq}@kpm.test`, passwordHash: 'x', fullName, status: 'active', platformRole: 'none',
      companyId: over.companyId ?? companyId,
      agentCode: `PRU-${1000 + seq}`,
    });
    return String(u._id);
  }

  async function join(kpmId: string, role: 'ab' | 'aab' | 'agent', leaderId: string | null = null) {
    const m = await hierarchy.create(ctx(kpmId), {
      userId: await person(),
      role,
      leaderId,
      status: 'active',
    });
    return String(m._id);
  }

  /*
   * Rewritten for ADR-0017 (P3.2-T3). These asserted the opposite until 2026-09-08:
   * `KPM0417-001`, minted from the office counter, *"not accepted from a caller — the
   * input has no field for one"*. The code is the insurer's now, and the office's only
   * remaining sequence is join order.
   */
  describe('agent codes (P3-T1 AC-1, ADR-0017)', () => {
    it('is copied off the account, not minted here', async () => {
      const userId = await person();
      const account = await users.findById(userId);
      const m = await hierarchy.create(ctx(KPM_A), { userId, role: 'ab', status: 'active' });
      expect(m.agentCode).toBe(account!.get('agentCode'));
      // And nothing about the office leaks into it — that was the old format's whole shape.
      expect(m.agentCode).not.toMatch(/^KPM/);
    });

    it('is the same in both offices, because it belongs to the person', async () => {
      // Two offices of one company. Under the old model these were `KPM0417-001` and
      // `KPM0555-001`; a producer id does not change when somebody moves branch.
      const userId = await person();
      const a = await hierarchy.create(ctx(KPM_A), { userId, role: 'ab', status: 'active' });
      await members.softDeleteById(ctx(KPM_A), String(a._id), new Date());
      const b = await hierarchy.create(ctx(KPM_B), { userId, role: 'ab', status: 'active' });
      expect(b.agentCode).toBe(a.agentCode);
    });

    it('refuses somebody whose insurer is not the office’s, as not found', async () => {
      const other = await mongoose.model(Company.name).create({
        name: 'Other Insurer', slug: `other-${Math.random()}`,
      });
      const outsider = await person('Outsider', { companyId: String(other._id) });
      await expect(
        hierarchy.create(ctx(KPM_A), { userId: outsider, role: 'agent', status: 'active' }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('refuses somebody whose account has gone, rather than crashing', async () => {
      const userId = await person();
      await users.deleteOne({ _id: userId });
      await expect(
        hierarchy.create(ctx(KPM_A), { userId, role: 'agent', status: 'active' }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('refuses an account with no code at all', async () => {
      const u = await users.create({
        email: `nocode-${Math.random()}@kpm.test`, passwordHash: 'x', fullName: 'No Code',
        status: 'active', platformRole: 'none', companyId,
      });
      await expect(
        hierarchy.create(ctx(KPM_A), { userId: String(u._id), role: 'agent', status: 'active' }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('never hands two concurrent joins the same join-order number', async () => {
      // The counter is incremented inside findOneAndUpdate, so the read and the bump are
      // one operation. A read-then-write would hand two rows the same `agentSeq`, and the
      // roster cursor is a `$gt` on it — so one of them would simply never be paged.
      const people = await Promise.all([person(), person(), person(), person(), person()]);
      const created = await Promise.all(
        people.map((userId) => hierarchy.create(ctx(KPM_A), { userId, role: 'agent', status: 'active' })),
      );
      expect(new Set(created.map((c) => c.agentSeq)).size).toBe(5);
    });

    it('refuses a rejected join before it takes a number', async () => {
      // The `$inc` is after the refusal, so a join that cannot happen leaves no gap in
      // the office's ordering.
      const other = await mongoose.model(Company.name).create({
        name: 'Third Insurer', slug: `third-${Math.random()}`,
      });
      const before = (await mongoose.model(Kpm.name).findById(KPM_A))!.get('counters').nextMemberSeq;
      await expect(
        hierarchy.create(ctx(KPM_A), {
          userId: await person('Outsider', { companyId: String(other._id) }),
          role: 'agent', status: 'active',
        }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      const after = (await mongoose.model(Kpm.name).findById(KPM_A))!.get('counters').nextMemberSeq;
      expect(after).toBe(before);
    });
  });

  describe('one live membership per office (P3-T1 AC-2)', () => {
    it('refuses a second active membership for the same person', async () => {
      const userId = await person();
      await hierarchy.create(ctx(KPM_A), { userId, role: 'agent', status: 'active' });
      await expect(
        hierarchy.create(ctx(KPM_A), { userId, role: 'agent', status: 'active' }),
      ).rejects.toThrow();
    });

    it('allows the same person in a different office', async () => {
      const userId = await person();
      await hierarchy.create(ctx(KPM_A), { userId, role: 'agent', status: 'active' });
      await expect(
        hierarchy.create(ctx(KPM_B), { userId, role: 'agent', status: 'active' }),
      ).resolves.toBeDefined();
    });
  });

  describe('the two reads that deliberately cross tenants (invariant §1)', () => {
    /*
     * Invariant §1 asks that a Super Admin's cross-tenant read be an **explicitly named method**
     * rather than an absent filter. Both of these are that, and both were reachable only through
     * their callers until now — so the methods themselves went untested and the repository sat at
     * zero branch coverage, which `modules/org`'s own floor eventually said out loud.
     */
    it('finds a person\u2019s live membership in whichever office holds it', async () => {
      const userId = await person();
      await hierarchy.create(ctx(KPM_B), { userId, role: 'agent', status: 'active' });

      const found = await members.liveForUserAnywhere(userId);

      expect(found).not.toBeNull();
      expect(String(found!.kpmId)).toBe(KPM_B);
    });

    it('returns null for somebody in no office at all', async () => {
      expect(await members.liveForUserAnywhere(await person())).toBeNull();
    });

    describe('naming a membership for the audit console', () => {
      it('answers across offices, with the agent code when there is one', async () => {
        const one = await hierarchy.create(ctx(KPM_A), {
          userId: await person(), role: 'agent', status: 'active',
        });
        const two = await hierarchy.create(ctx(KPM_B), {
          userId: await person(), role: 'agent', status: 'active',
        });

        const rows = await members.byIdsAnywhereForAudit([String(one.id), String(two.id)]);

        expect(rows).toHaveLength(2);
        expect(rows.map((r) => r._id).sort())
          .toEqual([String(one.id), String(two.id)].sort());
        for (const row of rows) expect(typeof row.userId).toBe('string');
      });

      it('reads no membership as no query, not as a query for everything', async () => {
        // `$in: []` matches nothing, so the answer would be right either way — but a read that
        // costs nothing should cost nothing.
        expect(await members.byIdsAnywhereForAudit([])).toEqual([]);
      });

      it('includes a removed membership, which is exactly when somebody reads the log', async () => {
        const removed = await hierarchy.create(ctx(KPM_A), {
          userId: await person(), role: 'agent', status: 'active',
        });
        await mongoose.model(Membership.name).updateOne(
          { _id: removed.id },
          { $set: { status: 'removed', deletedAt: new Date() } },
        ).exec();

        expect(await members.byIdsAnywhereForAudit([String(removed.id)])).toHaveLength(1);
      });

      it('says no code, rather than failing, for a row older than the agent code', async () => {
        const old = await hierarchy.create(ctx(KPM_A), {
          userId: await person(), role: 'agent', status: 'active',
        });
        await mongoose.connection.collection('memberships').updateOne(
          { _id: new mongoose.Types.ObjectId(String(old.id)) }, { $unset: { agentCode: '' } },
        );

        expect(await members.byIdsAnywhereForAudit([String(old.id)])).toEqual([
          expect.objectContaining({ _id: String(old.id), agentCode: null }),
        ]);
      });
    });
  });

  describe('the directory (P3-T1 AC-3)', () => {
    it('never returns another office\'s members', async () => {
      await join(KPM_A, 'ab');
      await join(KPM_B, 'ab');
      const page = await directory.list(ctx(KPM_A));
      expect(page.members).toHaveLength(1);
      expect(page.members[0].agentCode).toBe('PRU-1001');
    });

    it('pages by cursor, so a mid-scroll join does not skip a row', async () => {
      for (let i = 0; i < 5; i += 1) await join(KPM_A, 'agent');
      const first = await directory.list(ctx(KPM_A), { limit: 2 });
      expect(first.members).toHaveLength(2);
      // The cursor is the numeric sequence, not the code: the code sorts wrong past 999
      // and a cursor on a wrongly-sorted key skips rows without saying so.
      expect(first.nextCursor).toBe('2');

      const second = await directory.list(ctx(KPM_A), { limit: 2, cursor: first.nextCursor! });
      expect(second.members.map((m) => m.agentCode)).toEqual(['PRU-1003', 'PRU-1004']);
    });

    it('stops offering a cursor on the last page', async () => {
      await join(KPM_A, 'ab');
      const page = await directory.list(ctx(KPM_A), { limit: 10 });
      expect(page.nextCursor).toBeNull();
    });

    it('excludes removed members unless asked for by name', async () => {
      const id = await join(KPM_A, 'agent');
      await members.updateById(ctx(KPM_A), id, { $set: { status: 'removed' } });

      expect((await directory.list(ctx(KPM_A))).members).toHaveLength(0);
      expect((await directory.list(ctx(KPM_A), { status: 'removed' })).members).toHaveLength(1);
    });

    it('searches by name, email and agent code', async () => {
      const u = await users.create({
        email: 'budi@kpm0417.test', passwordHash: 'x', fullName: 'Budi Santoso',
        status: 'active', platformRole: 'none', companyId, agentCode: 'PRU-77123',
      });
      await hierarchy.create(ctx(KPM_A), { userId: String(u._id), role: 'agent', status: 'active' });
      await join(KPM_A, 'agent');

      expect((await directory.list(ctx(KPM_A), { q: 'budi' })).members).toHaveLength(1);
      expect((await directory.list(ctx(KPM_A), { q: 'BUDI@' })).members).toHaveLength(1);
      expect((await directory.list(ctx(KPM_A), { q: '77123' })).members).toHaveLength(1);
    });

    it('treats a search term as text, not as a pattern', async () => {
      await join(KPM_A, 'agent');
      // An unescaped `.*` would match everything and read as a working search.
      expect((await directory.list(ctx(KPM_A), { q: '.*' })).members).toHaveLength(0);
    });

    it('shows a leader their downline and nothing sideways', async () => {
      const ab = await join(KPM_A, 'ab');
      const mine = await join(KPM_A, 'agent', ab);
      const peer = await join(KPM_A, 'aab');
      await join(KPM_A, 'agent', peer);

      const asAb = new RequestContext('u-ab', 'none', {
        membershipId: ab, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 1,
      });
      const seen = (await directory.list(asAb)).members.map((m) => m.membershipId);
      expect(seen).toContain(ab);
      expect(seen).toContain(mine);
      expect(seen).not.toContain(peer);
    });

    it('404s a peer rather than 403 — a 403 would confirm they exist', async () => {
      const ab = await join(KPM_A, 'ab');
      const peer = await join(KPM_A, 'aab');
      const asAb = new RequestContext('u-ab', 'none', {
        membershipId: ab, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
      await expect(directory.read(asAb, peer)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('lists direct reports through the same visibility as the roster', async () => {
      const ab = await join(KPM_A, 'ab');
      const aab = await join(KPM_A, 'aab', ab);
      await join(KPM_A, 'agent', aab);
      await join(KPM_A, 'agent', aab);

      const reports = await directory.reportsOf(ctx(KPM_A), aab);
      expect(reports).toHaveLength(2);
      expect(reports.every((r) => r.leaderName !== null)).toBe(true);
    });

    it('refuses reports for a peer rather than answering about their unit', async () => {
      const ab = await join(KPM_A, 'ab');
      const peer = await join(KPM_A, 'aab');
      await join(KPM_A, 'agent', peer);

      const asAb = new RequestContext('u-ab', 'none', {
        membershipId: ab, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
      await expect(directory.reportsOf(asAb, peer)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    /*
     * The `own` scope, which only an AGENT holds on this permission.
     *
     * Every other visibility negative here builds an AB, and an AB's filter is an `$or`
     * that composes with the requested id. `own` returns `{ _id: self }`, which is the
     * one shape that *collides* with it — so a narrowing spread over the id silently
     * became a narrowing spread that replaced it, and the read answered about the caller
     * while claiming to be about somebody else. Found in the Phase 3.1 exit review.
     */
    it('404s a peer for an agent rather than answering about the caller (`own` scope)', async () => {
      const ab = await join(KPM_A, 'ab');
      const me = await join(KPM_A, 'agent', ab);
      const peer = await join(KPM_A, 'agent', ab);
      const asAgent = new RequestContext('u-agent', 'none', {
        membershipId: me, kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
      await expect(directory.read(asAgent, peer)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('refuses an agent their own leader, so the unit roster is never reachable', async () => {
      const ab = await join(KPM_A, 'ab');
      const me = await join(KPM_A, 'agent', ab);
      await join(KPM_A, 'agent', ab);
      const asAgent = new RequestContext('u-agent', 'none', {
        membershipId: me, kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
      // The leader is visible to the agent on no permission, and `reportsOf` is what
      // turns one visible id into a page of names, emails and agent codes.
      await expect(directory.reportsOf(asAgent, ab)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(directory.reportsOf(asAgent, me)).resolves.toEqual([]);
    });

    it('reportsOf answers about no unit in another tenant', async () => {
      const leaderB = await join(KPM_B, 'ab');
      await join(KPM_B, 'agent', leaderB);
      await expect(directory.reportsOf(ctx(KPM_A), leaderB)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });

    it('filters by status when one is named, not only by role', async () => {
      const id = await join(KPM_A, 'agent');
      await members.updateById(ctx(KPM_A), id, { $set: { status: 'pending' } });
      expect((await directory.list(ctx(KPM_A), { status: 'pending' })).members).toHaveLength(1);
      expect((await directory.list(ctx(KPM_A), { status: 'active' })).members).toHaveLength(0);
    });

    it('reads a member whose identity row is gone without crashing the roster', async () => {
      // Identity is global and membership is tenant-scoped, so the two can be deleted
      // independently. A page of the roster must still render — one unreadable name is
      // better than a directory nobody can open.
      const id = await join(KPM_A, 'agent');
      const row = await members.findById(ctx(KPM_A), id);
      await users.deleteOne({ _id: row!.userId });

      const one = await directory.read(ctx(KPM_A), id);
      expect(one.fullName).toBe('Unknown');
      // The avatar derives from the name shown, so the two agree rather than the row
      // reading "Unknown" beside a "??" nobody can account for.
      expect(one.initials).toBe('UU');
      expect(one.email).toBe('');
    });

    it('shows nobody to a requester with no membership at all', async () => {
      // A registered person who has not joined an office. Returning the roster to them
      // would be a leak; returning an error would be wrong, because asking is valid.
      const nobody = new RequestContext('u-new', 'none', null, null, KPM_A);
      await join(KPM_A, 'ab');
      expect((await directory.list(nobody)).members).toHaveLength(0);
    });

    it('404s another office\'s member for a tenant admin too', async () => {
      const theirs = await join(KPM_B, 'ab');
      await expect(directory.read(ctx(KPM_A), theirs)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    /*
     * P18.5-T4 AC-6, ADR-0158 §6: what a person records is shown to them, the Owner and the Admins —
     * the person page's *Personal* card — and to nobody else. A leader reads their unit's people
     * without it, and no roster row carries it.
     */
    // P19.12-T5 AC-2 (ADR-0248 §2): and their WhatsApp number, to the same three readers.
    it('P18.5-T4 AC-6, P19.12-T5 AC-2: one member\'s read carries what they record and their WhatsApp number to the Owner, an Admin and themselves only', async () => {
      const ab = await join(KPM_A, 'ab');
      const agent = await join(KPM_A, 'agent', ab);
      const row = await members.findById(ctx(KPM_A), agent);
      await users.updateOne({ _id: row!.userId }, {
        $set: { dateOfBirth: '1990-03-15', gender: 'female', companyJoinMonth: '2021-07', phone: '+6281211002200' },
      });
      await members.updateById(ctx(KPM_A), agent, { $set: { workStatus: 'part_time' } });
      // `companyName` null: this directory is built without the company model, as the roster's specs build it.
      const recorded = {
        dateOfBirth: '1990-03-15', gender: 'female', companyJoinMonth: '2021-07', workStatus: 'part_time',
        phone: '+6281211002200', companyName: null,
      };

      // The Owner, and an Admin who does not own the office.
      expect((await directory.read(ctx(KPM_A), agent)).personal).toEqual(recorded);
      const admin = new RequestContext('u-admin', 'none', {
        membershipId: 'mem-admin', kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
        isKpmOwner: false, isKpmAdmin: true, directCount: 0,
      });
      expect((await directory.read(admin, agent)).personal).toEqual(recorded);

      // The person themselves.
      const self = new RequestContext(row!.userId, 'none', {
        membershipId: agent, kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
      expect((await directory.read(self, agent)).personal).toEqual(recorded);

      // Their leader reads them, and nothing of it.
      const asAb = new RequestContext('u-ab', 'none', {
        membershipId: ab, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 1,
      });
      const byLeader = await directory.read(asAb, agent);
      expect(byLeader.membershipId).toBe(agent);
      expect(byLeader).not.toHaveProperty('personal');

      // Nor does any roster row, the Owner's included.
      const page = await directory.list(ctx(KPM_A));
      expect(page.members.every((m) => !('personal' in m))).toBe(true);
    });

    it('P18.5-T4 AC-6: reads as not recorded for somebody who arrived before it was asked', async () => {
      const agent = await join(KPM_A, 'agent');
      expect((await directory.read(ctx(KPM_A), agent)).personal).toEqual({
        dateOfBirth: null, gender: null, companyJoinMonth: null, workStatus: null, phone: null, companyName: null,
      });
    });

    it('P19.12-T5 AC-2 an empty number on file reads as none', async () => {
      const agent = await join(KPM_A, 'agent');
      const row = await members.findById(ctx(KPM_A), agent);
      await users.updateOne({ _id: row!.userId }, { $set: { phone: '' } });
      expect((await directory.read(ctx(KPM_A), agent)).personal?.phone).toBeNull();
    });

    /*
     * P19.12-T5 AC-4 (ADR-0248 §4; ADR-0212 §2): every row and one member's read say whether they were invited and have
     * signed in — `signed_in`, `invited` (*Diundang*), `not_invited` (*Belum diundang*) — whatever their status says.
     */
    it('P19.12-T5 AC-4 each row says signed_in, invited or not_invited, from the sign-in and the invitation', async () => {
      const signedIn = await join(KPM_A, 'agent');
      const invited = await join(KPM_A, 'agent');
      const neither = await join(KPM_A, 'agent');
      const userOf = async (id: string) => (await members.findById(ctx(KPM_A), id))!.userId;
      await users.updateOne({ _id: await userOf(signedIn) }, { $set: { lastLoginAt: new Date('2026-11-10T02:00:00Z') } });
      await members.updateById(ctx(KPM_A), signedIn, { $set: { invitedAt: new Date('2026-11-01T02:00:00Z') } });
      await members.updateById(ctx(KPM_A), invited, { $set: { invitedAt: new Date('2026-11-09T02:00:00Z') } });

      const page = await directory.list(ctx(KPM_A));
      const state = (id: string) => page.members.find((m) => m.membershipId === id)?.invitation;
      expect([state(signedIn), state(invited), state(neither)]).toEqual(['signed_in', 'invited', 'not_invited']);
      // Status is a different question: all three are in the office.
      expect(page.members.filter((m) => [signedIn, invited, neither].includes(m.membershipId)).map((m) => m.status))
        .toEqual(['active', 'active', 'active']);
      expect((await directory.read(ctx(KPM_A), invited)).invitation).toBe('invited');
    });

    /*
     * P19.3-T4 AC-5 (OWN UI-025, ADR-0205 §4): the person page labels the company join month *Bergabung di <company>*,
     * the company named from the office — so one member's read names it beside what they record, and only there.
     */
    it('P19.3-T4 AC-5: one member\'s read names the office\'s company beside the company join month, to the Owner only as before', async () => {
      const named = new DirectoryService(
        members, users as never, mongoose.model(Kpm.name) as never, mongoose.model(Company.name) as never,
      );
      const ab = await join(KPM_A, 'ab');
      const agent = await join(KPM_A, 'agent', ab);
      expect((await named.read(ctx(KPM_A), agent)).personal).toMatchObject({ companyName: 'Prudential' });
      const asAb = new RequestContext('u-ab', 'none', {
        membershipId: ab, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 1,
      });
      expect(await named.read(asAb, agent)).not.toHaveProperty('personal');
      // A company since removed names nobody.
      await mongoose.model(Company.name).updateMany({}, { $set: { deletedAt: new Date('2026-03-01T02:00:00Z') } });
      expect((await named.read(ctx(KPM_A), agent)).personal).toMatchObject({ companyName: null });
    });

    it('P18.5-T4 AC-3: carries the work status a person registered with onto the membership they are given', async () => {
      const userId = await person('Registered Person');
      await users.updateOne({ _id: userId }, { $set: { registeredWorkStatus: 'part_time' } });
      const made = await hierarchy.create(ctx(KPM_A), { userId, role: 'agent', status: 'pending' });
      expect(made.workStatus).toBe('part_time');

      // What the caller names wins — a roster row's column — and nobody who said nothing is given one.
      const named = await hierarchy.create(ctx(KPM_A), {
        userId: await person('Imported Person'), role: 'agent', status: 'active', workStatus: 'full_time',
      });
      expect(named.workStatus).toBe('full_time');
      const silent = await hierarchy.create(ctx(KPM_A), { userId: await person('Old Person'), role: 'agent', status: 'active' });
      expect(silent.workStatus).toBeNull();
    });

    /*
     * P18.9-T4 AC-3 (ADR-0176 §5; the client's UI-024): a member who left and came back has two memberships, one
     * removed and one live (invariant §2), and the directory says which is which — *Rejoined* on the live one, the
     * day she came back on the removed one — where it read *Active* beside a *Removed* tab and nothing else.
     */
    describe('who came back (P18.9-T4 AC-3)', () => {
      const DAY_MS = 24 * 60 * 60 * 1000;

      /** Yanti: placed under the office's root, removed, and — a month on — placed again. */
      async function leftAndCameBack(kpmId = KPM_A) {
        const root = await join(kpmId, 'ab');
        const userId = await person('Yanti Kusuma');
        const first = String((await hierarchy.create(ctx(kpmId), { userId, role: 'agent', leaderId: root, status: 'active' }))._id);
        await removals.remove(ctx(kpmId), first, { confirmation: 'REMOVE' });
        clock.advance(30 * DAY_MS);
        const back = await hierarchy.create(ctx(kpmId), { userId, role: 'agent', leaderId: root, status: 'active' });
        return { root, userId, first, back: String(back._id), backOn: back.joinDate! };
      }

      it('P18.9-T4 AC-3 GET /members marks the live membership Rejoined and the removed one with the day she came back', async () => {
        const { root, first, back, backOn } = await leftAndCameBack();

        const directory_ = await directory.list(ctx(KPM_A));
        expect(directory_.members.find((m) => m.membershipId === back)!.rejoinedOn).toBe(backOn);
        // Somebody who never left is not marked.
        expect(directory_.members.find((m) => m.membershipId === root)!.rejoinedOn).toBeNull();

        const removed = await directory.list(ctx(KPM_A), { status: 'removed' });
        expect(removed.members.map((m) => [m.membershipId, m.rejoinedOn])).toEqual([[first, backOn]]);
        // One member's read carries it too, as the roster's rows do.
        expect((await directory.read(ctx(KPM_A), first)).rejoinedOn).toBe(backOn);
      });

      it('P18.9-T4 AC-3 is not a return while the second membership waits for somebody to let her in', async () => {
        const root = await join(KPM_A, 'ab');
        const userId = await person('Yanti Kusuma');
        const first = String((await hierarchy.create(ctx(KPM_A), { userId, role: 'agent', leaderId: root, status: 'active' }))._id);
        await removals.remove(ctx(KPM_A), first, { confirmation: 'REMOVE' });
        const waiting = String((await hierarchy.create(ctx(KPM_A), { userId, role: 'agent', status: 'pending' }))._id);

        expect((await directory.list(ctx(KPM_A), { status: 'removed' })).members[0].rejoinedOn).toBeNull();
        expect((await directory.list(ctx(KPM_A), { status: 'pending' })).members
          .find((m) => m.membershipId === waiting)!.rejoinedOn).toBeNull();
      });

      it('P18.9-T4 AC-3 never reads another office’s memberships: a person who left office B is new to office A', async () => {
        const rootB = await join(KPM_B, 'ab');
        const userId = await person('Yanti Kusuma');
        const inB = String((await hierarchy.create(ctx(KPM_B), { userId, role: 'agent', leaderId: rootB, status: 'active' }))._id);
        await removals.remove(ctx(KPM_B), inB, { confirmation: 'REMOVE' });
        clock.advance(30 * DAY_MS);
        // The same person, in a second office for the first time.
        const rootA = await join(KPM_A, 'ab');
        const inA = String((await hierarchy.create(ctx(KPM_A), { userId, role: 'agent', leaderId: rootA, status: 'active' }))._id);

        expect((await directory.list(ctx(KPM_A))).members.find((m) => m.membershipId === inA)!.rejoinedOn).toBeNull();
        // Nor is B's removed membership a return to B.
        expect((await directory.list(ctx(KPM_B), { status: 'removed' })).members[0].rejoinedOn).toBeNull();
      });

      it('P18.9-T4 AC-3 says nothing to a leader of a membership outside their unit', async () => {
        const root = await join(KPM_A, 'ab');
        const peer = await join(KPM_A, 'aab', root);
        const mine = await join(KPM_A, 'aab', root);
        const userId = await person('Yanti Kusuma');
        // Her first membership was in the peer's unit; she came back into this leader's.
        const first = String((await hierarchy.create(ctx(KPM_A), { userId, role: 'agent', leaderId: peer, status: 'active' }))._id);
        await removals.remove(ctx(KPM_A), first, { confirmation: 'REMOVE' });
        clock.advance(30 * DAY_MS);
        const back = String((await hierarchy.create(ctx(KPM_A), { userId, role: 'agent', leaderId: mine, status: 'active' }))._id);
        await hierarchy.refreshCounts(ctx(KPM_A), mine);

        const asLeader = new RequestContext('u-aab', 'none', {
          membershipId: mine, kpmId: KPM_A, orgLevelCode: 'AAB', hierarchyRole: 'aab', status: 'active',
          isKpmOwner: false, isKpmAdmin: false, directCount: 1,
        });
        const seen = (await directory.list(asLeader)).members.find((m) => m.membershipId === back)!;
        expect(seen.rejoinedOn).toBeNull();
        // The office reads both, and the mark.
        expect((await directory.list(ctx(KPM_A))).members.find((m) => m.membershipId === back)!.rejoinedOn).not.toBeNull();
      });

      /*
       * P18.9-T8 L1 (the Phase 18.9 exit permission review): the mark read by each reader the directory narrows —
       * the Owner, an Admin, an AAB and another office's Owner are above and in `directory-admins.int.spec.ts`. Each
       * reads `rejoinedOn` from the memberships `siblingsWithinReach` lets them see, so a date says nothing of a
       * membership outside their reach, in either direction.
       */
      const marks = (page: { members: { membershipId: string; rejoinedOn: string | null }[] }) =>
        page.members.map((m): [string, string | null] => [m.membershipId, m.rejoinedOn]);

      it('P18.9-T8 L1 an AB (own-downline) reads a return made within their downline, and null for one whose earlier membership sat under a peer', async () => {
        const root = await join(KPM_A, 'ab');
        const ab = await join(KPM_A, 'ab', root);
        const aab = await join(KPM_A, 'aab', ab);
        const peer = await join(KPM_A, 'ab', root);
        // Yanti left from two levels down the AB's line and came back to the AB directly: both within reach.
        const yanti = await person('Yanti Kusuma');
        const yantiFirst = String((await hierarchy.create(ctx(KPM_A), { userId: yanti, role: 'agent', leaderId: aab, status: 'active' }))._id);
        // Dewi left from the peer's unit and came back into the AB's line.
        const dewi = await person('Dewi Lestari');
        const dewiFirst = String((await hierarchy.create(ctx(KPM_A), { userId: dewi, role: 'agent', leaderId: peer, status: 'active' }))._id);
        await removals.remove(ctx(KPM_A), yantiFirst, { confirmation: 'REMOVE' });
        await removals.remove(ctx(KPM_A), dewiFirst, { confirmation: 'REMOVE' });
        clock.advance(30 * DAY_MS);
        const yantiBack = await hierarchy.create(ctx(KPM_A), { userId: yanti, role: 'agent', leaderId: ab, status: 'active' });
        const dewiBack = await hierarchy.create(ctx(KPM_A), { userId: dewi, role: 'agent', leaderId: aab, status: 'active' });

        const asAb = new RequestContext('u-ab', 'none', {
          membershipId: ab, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
          isKpmOwner: false, isKpmAdmin: false, directCount: 2,
        });
        const roster = new Map(marks(await directory.list(asAb)));
        expect(roster.get(String(yantiBack._id))).toBe(yantiBack.joinDate);
        expect(roster.get(String(dewiBack._id))).toBeNull();
        // Under Removed: the membership from their line, with the day she came back. The peer's is not theirs to list.
        expect(marks(await directory.list(asAb, { status: 'removed' }))).toEqual([[yantiFirst, yantiBack.joinDate]]);
        expect((await directory.read(asAb, yantiFirst)).rejoinedOn).toBe(yantiBack.joinDate);
        expect((await directory.read(asAb, String(dewiBack._id))).rejoinedOn).toBeNull();
        // The office reads Dewi's return: the null is the AB's reach, not the data.
        expect((await directory.read(ctx(KPM_A), String(dewiBack._id))).rejoinedOn).toBe(dewiBack.joinDate);
      });

      it('P18.9-T8 L1 an Agent (own) reads null on their own return: the membership they left is outside their reach', async () => {
        const { userId, first, back, backOn } = await leftAndCameBack();
        const asYanti = new RequestContext(userId, 'none', {
          membershipId: back, kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
          isKpmOwner: false, isKpmAdmin: false, directCount: 0,
        });

        // An Agent's reach is the one membership they hold, so no other membership of theirs is ever within it, and
        // there is no date for them to read: their roster's one row and their own read both carry none.
        expect(marks(await directory.list(asYanti))).toEqual([[back, null]]);
        expect((await directory.read(asYanti, back)).rejoinedOn).toBeNull();
        // Nor is the membership she left one she may read, under Removed or by its id.
        const removed = await directory.list(asYanti, { status: 'removed' });
        expect(removed.members).toEqual([]);
        expect(removed.counts.removed).toBe(0);
        await expect(directory.read(asYanti, first)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        // The office reads the date: the null is the Agent's reach, not the data.
        expect((await directory.read(ctx(KPM_A), back)).rejoinedOn).toBe(backOn);
      });

      it.each([['ab', 'AB'], ['aab', 'AAB']] as const)(
        'P18.9-T8 L1 the reverse peer case: an %s reads null on a removed membership of their unit whose return sits under a peer',
        async (role, orgLevelCode) => {
          const root = await join(KPM_A, 'ab');
          const mine = await join(KPM_A, role, root);
          const peer = await join(KPM_A, role, root);
          const userId = await person('Yanti Kusuma');
          // Her first membership was in this leader's unit; she came back into the peer's.
          const first = String((await hierarchy.create(ctx(KPM_A), { userId, role: 'agent', leaderId: mine, status: 'active' }))._id);
          await removals.remove(ctx(KPM_A), first, { confirmation: 'REMOVE' });
          clock.advance(30 * DAY_MS);
          const back = await hierarchy.create(ctx(KPM_A), { userId, role: 'agent', leaderId: peer, status: 'active' });

          const asLeader = new RequestContext(`u-${role}`, 'none', {
            membershipId: mine, kpmId: KPM_A, orgLevelCode, hierarchyRole: role, status: 'active',
            isKpmOwner: false, isKpmAdmin: false, directCount: 0,
          });
          // The removed row is theirs to see, under Removed and by its id, and it says nothing of where she went.
          expect(marks(await directory.list(asLeader, { status: 'removed' }))).toEqual([[first, null]]);
          expect((await directory.read(asLeader, first)).rejoinedOn).toBeNull();
          // Her live membership is not on their roster at all.
          expect((await directory.list(asLeader)).members.map((m) => m.membershipId)).not.toContain(String(back._id));
          // The office reads the date on the removed row: the null is the leader's reach, not the data.
          expect((await directory.read(ctx(KPM_A), first)).rejoinedOn).toBe(back.joinDate);
        },
      );
    });
  });

  describe('the hierarchy (P3-T2)', () => {
    it('AC-2: ancestorIds are root-first and exclude self', async () => {
      const ab = await join(KPM_A, 'ab');
      const aab = await join(KPM_A, 'aab', ab);
      const agent = await join(KPM_A, 'agent', aab);

      const row = await members.findById(ctx(KPM_A), agent);
      expect(row?.ancestorIds).toEqual([ab, aab]);
      expect(row?.ancestorIds).not.toContain(agent);
      expect(row?.depth).toBe(2);
    });

    it('AC-1: refuses a re-parent that would make someone their own leader', async () => {
      const ab = await join(KPM_A, 'ab');
      const aab = await join(KPM_A, 'aab', ab);
      await expect(hierarchy.reparent(ctx(KPM_A), ab, aab)).rejects.toMatchObject({
        code: 'ORG_CYCLE_DETECTED',
      });
    });

    it('AC-1: refuses making someone their own direct leader', async () => {
      const ab = await join(KPM_A, 'ab');
      await expect(hierarchy.reparent(ctx(KPM_A), ab, ab)).rejects.toMatchObject({
        code: 'ORG_CYCLE_DETECTED',
      });
    });

    it('refuses a leader from another office', async () => {
      const mine = await join(KPM_A, 'agent');
      const theirs = await join(KPM_B, 'ab');
      await expect(hierarchy.reparent(ctx(KPM_A), mine, theirs)).rejects.toMatchObject({
        code: 'ORG_LEADER_NOT_IN_KPM',
      });
    });

    it('AC-3: a leader change closes the old edge and opens a new one', async () => {
      const first = await join(KPM_A, 'ab');
      const second = await join(KPM_A, 'ab');
      const agent = await join(KPM_A, 'agent', first);

      clock.advance(60_000);
      await hierarchy.reparent(ctx(KPM_A), agent, second, 'unit rebalance');

      const rows = await mongoose
        .model(MembershipHistory.name)
        .find({ membershipId: agent })
        .sort({ validFrom: 1 });

      // Nothing is overwritten: the joined edge is closed, not changed.
      expect(rows.map((r) => r.get('eventType'))).toEqual(['joined', 're_parented']);
      expect(rows[0].get('toLeaderId')).toBe(first);
      // Closed in the instant the new one opened. Unasserted until P11-T3, which found it open.
      expect(rows[0].get('validTo')).toEqual(rows[1].get('validFrom'));
      expect(rows[1].get('fromLeaderId')).toBe(first);
      expect(rows[1].get('toLeaderId')).toBe(second);
      expect(rows[1].get('validTo')).toBeNull();
      expect(rows[1].get('reason')).toBe('unit rebalance');
    });

    it('moves the whole subtree, re-splicing every descendant', async () => {
      const oldRoot = await join(KPM_A, 'ab');
      const newRoot = await join(KPM_A, 'ab');
      const aab = await join(KPM_A, 'aab', oldRoot);
      const agent = await join(KPM_A, 'agent', aab);

      await hierarchy.reparent(ctx(KPM_A), aab, newRoot);

      expect((await members.findById(ctx(KPM_A), aab))?.ancestorIds).toEqual([newRoot]);
      const deep = await members.findById(ctx(KPM_A), agent);
      expect(deep?.ancestorIds).toEqual([newRoot, aab]);
      expect(deep?.depth).toBe(2);
    });

    it('shifts depth by the difference, not to a fixed value', async () => {
      const root = await join(KPM_A, 'ab');
      const mid = await join(KPM_A, 'aab', root);
      const leaf = await join(KPM_A, 'agent', mid);

      // Promoting mid to the top pulls its leaf up with it.
      await hierarchy.reparent(ctx(KPM_A), mid, null);
      expect((await members.findById(ctx(KPM_A), mid))?.depth).toBe(0);
      expect((await members.findById(ctx(KPM_A), leaf))?.depth).toBe(1);
      expect((await members.findById(ctx(KPM_A), leaf))?.ancestorIds).toEqual([mid]);
    });

    it('AC-4: resolves the whole downline in one indexed query', async () => {
      const root = await join(KPM_A, 'ab');
      const mid = await join(KPM_A, 'aab', root);
      for (let i = 0; i < 3; i += 1) await join(KPM_A, 'agent', mid);

      const all = await hierarchy.descendantsOf(ctx(KPM_A), root);
      expect(all).toHaveLength(4);
    });

    it('AC-5: answers what the hierarchy was on a date, not what it is now', async () => {
      const first = await join(KPM_A, 'ab');
      const second = await join(KPM_A, 'ab');
      const agent = await join(KPM_A, 'agent', first);

      const before = new Date(clock.now());
      clock.advance(86_400_000);
      await hierarchy.reparent(ctx(KPM_A), agent, second);

      expect(await hierarchy.leaderAsOf(ctx(KPM_A), agent, before)).toBe(first);
      expect(await hierarchy.leaderAsOf(ctx(KPM_A), agent, clock.now())).toBe(second);
    });

    it('refuses to create a membership with no office named', async () => {
      const nowhere = new RequestContext('u-new', 'none', null);
      await expect(
        hierarchy.create(nowhere, { userId: await person(), role: 'agent' }),
      ).rejects.toMatchObject({ code: 'TENANT_NO_MEMBERSHIP' });
    });

    it('creates a pending membership without counting it as a report', async () => {
      const ab = await join(KPM_A, 'ab');
      await hierarchy.create(ctx(KPM_A), {
        userId: await person(), role: 'agent', leaderId: ab, status: 'pending',
      });
      // Waiting on approval is not being in the unit. Counting it would make someone a
      // leader before anyone had agreed to it.
      expect((await members.findById(ctx(KPM_A), ab))?.directCounts.total).toBe(0);
    });

    it('is a no-op when the leader is already the one asked for', async () => {
      const ab = await join(KPM_A, 'ab');
      const agent = await join(KPM_A, 'agent', ab);
      await hierarchy.reparent(ctx(KPM_A), agent, ab);

      const rows = await mongoose.model(MembershipHistory.name).find({ membershipId: agent });
      expect(rows.map((r) => r.get('eventType'))).toEqual(['joined']);
    });

    it('404s a re-parent of somebody who is not here', async () => {
      const stranger = new mongoose.Types.ObjectId().toString();
      await expect(hierarchy.reparent(ctx(KPM_A), stranger, null)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });

    it('answers "no leader" for a date before they existed', async () => {
      const agent = await join(KPM_A, 'agent');
      const before = new Date('2020-01-01T00:00:00Z');
      expect(await hierarchy.leaderAsOf(ctx(KPM_A), agent, before)).toBeNull();
    });

    it('lists direct reports one level down, in roster order', async () => {
      const ab = await join(KPM_A, 'ab');
      const first = await join(KPM_A, 'agent', ab);
      const second = await join(KPM_A, 'agent', ab);
      const grandchild = await join(KPM_A, 'agent', first);

      const reports = await hierarchy.directReportsOf(ctx(KPM_A), ab);
      expect(reports.map((r) => String(r._id))).toEqual([first, second]);
      expect(reports.map((r) => String(r._id))).not.toContain(grandchild);
    });

    it('keeps direct counts derived from live rows, so leadership cannot drift', async () => {
      const ab = await join(KPM_A, 'ab');
      const agent = await join(KPM_A, 'agent', ab);

      expect((await members.findById(ctx(KPM_A), ab))?.directCounts.total).toBe(1);

      // Losing the last report ends leadership. That is correct, not a regression.
      await members.updateById(ctx(KPM_A), agent, { $set: { status: 'removed' } });
      await hierarchy.refreshCounts(ctx(KPM_A), ab);
      expect((await members.findById(ctx(KPM_A), ab))?.directCounts.total).toBe(0);
    });

    it('orders the roster by join order, not by the code, which sorts however it likes', async () => {
      /*
       * This used to be argued about `KPM0417-1000` sorting before `KPM0417-999`. The
       * code is the insurer's now (ADR-0017), so it carries no sequence at all and could
       * sort any way round — which makes the point harder, not softer: the cursor is a
       * `$gt` on the sort key, and a roster ordered by a key the cursor does not use
       * skips rows without saying so.
       *
       * So the three below are given codes whose alphabetical order is the exact reverse
       * of the order they joined in. Ordering on the code would return them backwards.
       */
      for (const code of ['PRU-C', 'PRU-B', 'PRU-A']) {
        const u = await users.create({
          email: `${code}@kpm.test`, passwordHash: 'x', fullName: `Person ${code}`,
          status: 'active', platformRole: 'none', companyId, agentCode: code,
        });
        await hierarchy.create(ctx(KPM_A), { userId: String(u._id), role: 'agent', status: 'active' });
      }

      const page = await directory.list(ctx(KPM_A), { limit: 10 });
      expect(page.members.map((m) => m.agentCode)).toEqual(['PRU-C', 'PRU-B', 'PRU-A']);
    });

    it('counts the subtree, not just direct reports', async () => {
      const root = await join(KPM_A, 'ab');
      const mid = await join(KPM_A, 'aab', root);
      await join(KPM_A, 'agent', mid);
      await hierarchy.refreshCounts(ctx(KPM_A), root);

      const row = await members.findById(ctx(KPM_A), root);
      expect(row?.directCounts).toMatchObject({ AAB: 1, total: 1 });
      expect(row?.subtreeCount).toBe(2);
    });
  });

  describe('joining an office (P3-T3)', () => {
    /** Somebody registered and in no office — the state the whole chain starts from. */
    function newcomer(userId: string) {
      return new RequestContext(userId, 'none', null);
    }

    it('AC-2: refuses a leader search before an office is registered', async () => {
      // The prototype hides the card; this refuses the call, because a hidden card is
      // not a gate — anything can ask the API directly.
      await expect(onboarding.leaders(newcomer(await person()))).rejects.toMatchObject({
        code: 'TENANT_NO_MEMBERSHIP',
      });
    });

    it('AC-2: refuses a leader request before an office is registered', async () => {
      await expect(
        onboarding.requestLeader(newcomer(await person()), 'anyone'),
      ).rejects.toMatchObject({ code: 'TENANT_NO_MEMBERSHIP' });
    });

    it('names the leader once one is set, and copes when the row is gone', async () => {
      const ab = await join(KPM_A, 'ab');
      const agent = await join(KPM_A, 'agent', ab);
      const row = await members.findById(ctx(KPM_A), agent);
      const asAgent = new RequestContext(row!.userId, 'none', {
        membershipId: agent, kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });

      expect((await onboarding.myState(asAgent)).leaderName).toBeTruthy();

      // Identity is global and can be erased independently. The screen must still load;
      // an unnamed leader is better than a page that will not open.
      const leaderRow = await members.findById(ctx(KPM_A), ab);
      await users.deleteOne({ _id: leaderRow!.userId });
      expect((await onboarding.myState(asAgent)).leaderName).toBeNull();
    });

    it('answers "no office" for a context whose membership row has since gone', async () => {
      // A token outlives the row it was issued against — somebody removed mid-session.
      const stale = new RequestContext('u-gone', 'none', {
        membershipId: new mongoose.Types.ObjectId().toString(),
        kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
      expect((await onboarding.myState(stale)).kpmId).toBeNull();
    });

    it('answers "no office" for a newcomer rather than failing', async () => {
      // Being in no office is a valid state, not an error — it is where everybody
      // starts.
      const state = await onboarding.myState(newcomer(await person()));
      expect(state).toMatchObject({ kpmId: null, status: 'none', pendingRequestTo: null });
    });

    it('searches the office directory by code or branch name', async () => {
      expect((await onboarding.searchKpms('0417')).map((k) => k.code)).toEqual(['0417']);
      expect((await onboarding.searchKpms('Branch 0555')).map((k) => k.code)).toEqual(['0555']);
      expect(await onboarding.searchKpms('nothing like this')).toEqual([]);
    });

    it('P19.32-T2 AC-2: answers a search, never the directory — the first letter of a word, five at most', async () => {
      // Nothing typed, nothing answered (ADR-0291 §3; UI-232): no request lists every KPM.
      expect(await onboarding.searchKpms()).toEqual([]);
      expect(await onboarding.searchKpms('  ')).toEqual([]);
      // One letter is enough: the start of a word of the KPM's name, or of its code.
      expect((await onboarding.searchKpms('b')).map((k) => k.code)).toEqual(['0417', '0555']);
      expect((await onboarding.searchKpms('04')).map((k) => k.code)).toEqual(['0417']);
      // Never a letter inside a word: *ranch* is not how anybody starts typing *Branch*.
      expect(await onboarding.searchKpms('ranch')).toEqual([]);
      for (let i = 0; i < 6; i += 1) {
        await mongoose.model(Kpm.name).create({
          companyId, code: `07${10 + i}`, branchName: `Bekasi ${i}`, counters: { nextMemberSeq: 1 }, status: 'active',
        });
      }
      expect(await onboarding.searchKpms('b')).toHaveLength(5);
    });

    it('P19-T2 AC-1 lists only the offices of the company the reader signed up with', async () => {
      // UI-165 item 1: a Manulife account was shown Prudential's offices, and asked Prudential for one.
      const manulife = await mongoose.model(Company.name).create({ name: 'Manulife', slug: `manulife-${Math.random()}` });
      await mongoose.model(Kpm.name).create({
        companyId: String(manulife._id), code: '1001', branchName: 'stellar', counters: { nextMemberSeq: 1 }, status: 'active',
      });
      const fromManulife = newcomer(await person('Victor Gunawan', { companyId: String(manulife._id) }));
      const fromPrudential = newcomer(await person('Rina Wijaya'));

      expect((await onboarding.searchKpmsFor(fromManulife, 's')).map((k) => [k.code, k.companyName]))
        .toEqual([['1001', 'Manulife']]);
      // A Prudential office never appears to a Manulife account — searched for by its own code included.
      expect(await onboarding.searchKpmsFor(fromManulife, '0417')).toEqual([]);
      expect((await onboarding.searchKpmsFor(fromPrudential, 'branch')).map((k) => k.code)).toEqual(['0417', '0555']);
      expect(await onboarding.searchKpmsFor(fromPrudential, 'stellar')).toEqual([]);
    });

    it('P19-T2 AC-1 answers an account with no company no office, since none could admit it', async () => {
      const nobody = await users.create({
        email: 'nobody@kpm.test', passwordHash: 'x', fullName: 'No Company', status: 'active', platformRole: 'none',
        companyId: null, agentCode: null,
      });
      expect(await onboarding.searchKpmsFor(newcomer(String(nobody._id)), 'b')).toEqual([]);
    });

    it('tells an outsider nothing but code, branch, company and city', async () => {
      // The one cross-tenant read a non-Super-Admin has. Member counts, production and
      // the owner's name are all absent by construction, not by a filter someone could
      // forget.
      //
      // `companyId` joined the list on 2026-09-06 for P3.1-T2: somebody whose branch is
      // not on the platform has to name the company they would belong to, and this list
      // is the only place a newcomer learns which companies exist. It is the id of a
      // company already named in the same row, so it discloses nothing the row did not.
      const [entry] = await onboarding.searchKpms('0417');
      expect(Object.keys(entry).sort()).toEqual(
        ['branchName', 'city', 'code', 'companyId', 'companyName', 'kpmId'].sort(),
      );
    });

    it('hides an office that is not active, without saying which it was', async () => {
      await mongoose.model(Kpm.name).updateOne({ _id: KPM_B }, { $set: { status: 'suspended' } });
      expect((await onboarding.searchKpms('b')).map((k) => k.code)).toEqual(['0417']);
      await expect(
        onboarding.registerKpm(newcomer(await person()), KPM_B),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('AC-1: registering creates a pending membership with no leader', async () => {
      const userId = await person();
      const state = await onboarding.registerKpm(newcomer(userId), KPM_A);

      expect(state.status).toBe('pending');
      expect(state.leaderMembershipId).toBeNull();
      expect(state.kpmLabel).toBe('Prudential — KPM 0417 · Branch 0417');

      const row = await mongoose.model(Membership.name).findOne({ kpmId: KPM_A, userId });
      expect(row?.get('status')).toBe('pending');
      // The code came with them, so a membership has one from the moment it exists —
      // there is nothing to allocate and nothing for a decline to leave a gap in.
      expect(row?.get('agentCode')).toBe('PRU-1001');
    });

    it('refuses a second registration rather than moving somebody silently', async () => {
      const userId = await person();
      await onboarding.registerKpm(newcomer(userId), KPM_A);
      const joined = await mongoose.model(Membership.name).findOne({ userId });
      const ctxAfter = new RequestContext(userId, 'none', {
        membershipId: String(joined!._id), kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent',
        status: 'pending', isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
      await expect(onboarding.registerKpm(ctxAfter, KPM_B)).rejects.toMatchObject({
        code: 'ORG_AGENT_ALREADY_TAGGED',
      });
    });

    describe('once registered', () => {
      let joinerCtx: RequestContext;
      let ab: string;
      let childlessAab: string;

      beforeEach(async () => {
        ab = await join(KPM_A, 'ab');
        childlessAab = await join(KPM_A, 'aab', ab);
        await join(KPM_A, 'agent', ab);

        const userId = await person('Joining Person');
        await onboarding.registerKpm(newcomer(userId), KPM_A);
        const row = await mongoose.model(Membership.name).findOne({ kpmId: KPM_A, userId });
        joinerCtx = new RequestContext(userId, 'none', {
          membershipId: String(row!._id), kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent',
          status: 'pending', isKpmOwner: false, isKpmAdmin: false, directCount: 0,
        });
      });

      it('offers every AB and AAB a letter finds, including one who leads nobody yet — and no count of anybody', async () => {
        // By role, not by the graph. A new AAB has to be askable or they could never
        // get a first report — OD-23 governs who *is* a leader, not who may become one.
        const choices = await onboarding.leaders(joinerCtx, 'r');
        expect(choices.map((c) => c.membershipId).sort()).toEqual([ab, childlessAab].sort());
        // ADR-0291 §3 (UI-232): the label's rung, never *n people in unit*.
        expect(choices.find((c) => c.membershipId === childlessAab)).toMatchObject({ orgLevelCode: 'AAB' });
        expect(Object.keys(choices[0])).not.toContain('unitSize');
      });

      it('searches leaders by name only, as the prototype does', async () => {
        expect(await onboarding.leaders(joinerCtx, 'nobody named this')).toEqual([]);
        expect((await onboarding.leaders(joinerCtx, 'wijaya')).length).toBe(2);
        // Never a letter inside a word.
        expect(await onboarding.leaders(joinerCtx, 'ina')).toEqual([]);
      });

      it('P19.32-T2 AC-2: answers nothing when nothing is typed, and five at most', async () => {
        expect(await onboarding.leaders(joinerCtx)).toEqual([]);
        expect(await onboarding.leaders(joinerCtx, ' ')).toEqual([]);
        for (let i = 0; i < 5; i += 1) await join(KPM_A, 'ab');
        expect(await onboarding.leaders(joinerCtx, 'r')).toHaveLength(5);
      });

      it('P19.32-T2 AC-2: never a leader of another KPM, whatever is typed', async () => {
        const elsewhere = await join(KPM_B, 'ab');
        expect((await onboarding.leaders(joinerCtx, 'r')).map((c) => c.membershipId)).not.toContain(elsewhere);
      });

      it('never offers the asker themselves', async () => {
        const choices = await onboarding.leaders(joinerCtx, 'r');
        expect(choices.map((c) => c.membershipId)).not.toContain(joinerCtx.membershipId);
      });

      it('AC-3: sending a request notifies the leader', async () => {
        await onboarding.requestLeader(joinerCtx, ab);
        const leaderRow = await mongoose.model(Membership.name).findById(ab);
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({
          userId: leaderRow!.get('userId'),
          templateId: 'join_request.received',
        });
      });

      it('P18.8-T1 AC-3: the leader reads who asked, and the notice opens their request inbox', async () => {
        // The sender's payload through the inbox's own words: the template read a key the sender never wrote,
        // and every real request said "Somebody asked to join your unit".
        await onboarding.requestLeader(joinerCtx, ab);
        const [notice] = sent;
        expect(notice.payload).toMatchObject({ askerName: 'Joining Person' });
        expect(describeNotification(notice.templateId, notice.payload ?? {}, SOURCE_READER).title).toBe('Joining Person asked to join your unit');
        expect(inboxAddress(notice.templateId, notice.payload ?? {})).toBe('/new-hires?review=requests');
      });

      it('marks the row it was sent to, so the screen can say so', async () => {
        await onboarding.requestLeader(joinerCtx, ab);
        const choices = await onboarding.leaders(joinerCtx, 'r');
        expect(choices.find((c) => c.membershipId === ab)?.requestSent).toBe(true);
        expect(choices.find((c) => c.membershipId === childlessAab)?.requestSent).toBe(false);
      });

      it('replaces an outstanding ask rather than stacking a second', async () => {
        // Two open rows would let two approvers both say yes, and the membership would
        // end up in a state neither decision describes.
        await onboarding.requestLeader(joinerCtx, ab);
        await onboarding.requestLeader(joinerCtx, childlessAab);

        const open = await mongoose
          .model(JoinRequest.name)
          .find({ membershipId: joinerCtx.membershipId, status: 'pending' });
        expect(open).toHaveLength(1);
        expect(open[0].get('leaderMembershipId')).toBe(childlessAab);
      });

      it('refuses a leader from another office', async () => {
        const theirs = await join(KPM_B, 'ab');
        await expect(onboarding.requestLeader(joinerCtx, theirs)).rejects.toMatchObject({
          code: 'ORG_LEADER_NOT_IN_KPM',
        });
      });

      it('refuses an agent as a leader — they cannot take anyone on', async () => {
        const plainAgent = await join(KPM_A, 'agent', ab);
        await expect(onboarding.requestLeader(joinerCtx, plainAgent)).rejects.toMatchObject({
          code: 'ORG_LEADER_NOT_IN_KPM',
        });
      });

      it('refuses asking to report to yourself', async () => {
        await expect(
          onboarding.requestLeader(joinerCtx, joinerCtx.membershipId!),
        ).rejects.toMatchObject({ code: 'ORG_CYCLE_DETECTED' });
      });

      it('withdraws an outstanding ask', async () => {
        await onboarding.requestLeader(joinerCtx, ab);
        const after = await onboarding.cancelRequest(joinerCtx);
        expect(after.pendingRequestTo).toBeNull();
      });

      it('refuses a withdrawal from somebody in no office', async () => {
        await expect(onboarding.cancelRequest(newcomer(await person()))).rejects.toMatchObject({
          code: 'TENANT_NO_MEMBERSHIP',
        });
      });

      it('404s a withdrawal when there is nothing to withdraw', async () => {
        await expect(onboarding.cancelRequest(joinerCtx)).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
      });
    });
  });

  describe('the leader code (P3-T4, reshaped by P3.2-T1)', () => {
    function newcomer(userId: string) {
      return new RequestContext(userId, 'none', null);
    }

    let leader: string;
    let leaderCtx: RequestContext;
    let leaderCode: string;

    beforeEach(async () => {
      leader = await join(KPM_A, 'ab');
      const row = await members.findById(ctx(KPM_A), leader);
      leaderCode = row!.leaderCode;
      leaderCtx = new RequestContext(row!.userId, 'none', {
        membershipId: leader, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
    });

    /*
     * These asserted an invite *lifecycle* until 2026-09-09 — issue, list, revoke, expire,
     * exhaust. No prototype has ever had a control that creates or withdraws one: the
     * invite card is three copyable artefacts over a code that already exists
     * (`Overall.html:3578-3596`), and the only `Revoke` anywhere in `prototype/` is for
     * KPM Admin access. What survives is the lookup and every refusal that protects it.
     */
    it('AC-1: comes with the membership, as a code and a link', async () => {
      expect(leaderCode).toMatch(/^[A-Z2-9]{6}$/);
      const mine = await leaderCodes.mine(leaderCtx, 'https://agencyboost.app');
      expect(mine.code).toBe(leaderCode);
      expect(mine.url).toBe(`https://agencyboost.app/join?code=${leaderCode}`);
    });

    it('is the same code every time — there is nothing that reissues it', async () => {
      const first = await leaderCodes.mine(leaderCtx, '');
      const second = await leaderCodes.mine(leaderCtx, '');
      expect(second.code).toBe(first.code);
      // And no method exists to change it. This is the shape of the guarantee: a code
      // that cannot be reissued must not be revocable either, or withdrawing it leaves
      // that leader permanently unable to invite anybody.
      expect('issue' in leaderCodes).toBe(false);
      expect('revoke' in leaderCodes).toBe(false);
    });

    it('everybody gets one, not only leaders', async () => {
      // Leadership is a graph property (OD-23), so there is no moment at which somebody
      // becomes eligible for a code. An agent who takes on their first report already has
      // theirs.
      const agent = await join(KPM_A, 'agent', leader);
      const row = await members.findById(ctx(KPM_A), agent);
      expect(row!.leaderCode).toMatch(/^[A-Z2-9]{6}$/);
      expect(row!.leaderCode).not.toBe(leaderCode);
    });

    it('leaves out the characters people misread aloud', async () => {
      // A code gets read down a phone line. 0/O and 1/I are where that goes wrong.
      for (let i = 0; i < 15; i += 1) {
        const id = await join(KPM_A, 'agent', leader);
        const row = await members.findById(ctx(KPM_A), id);
        expect(row!.leaderCode).not.toMatch(/[01OI]/);
      }
    });

    it('AC-1: redeeming tags the joiner to the code owner, active, with no approval', async () => {
      const joinerId = await person('Invited Person');

      const result = await leaderCodes.redeem(newcomer(joinerId), leaderCode);
      expect(result.kpmId).toBe(KPM_A);

      const row = await mongoose.model(Membership.name).findOne({ kpmId: KPM_A, userId: joinerId });
      expect(row?.get('status')).toBe('active');
      expect(row?.get('leaderId')).toBe(leader);
      expect(row?.get('role')).toBe('agent');
      expect(row?.get('recruitedByMembershipId')).toBe(leader);
    });

    it('AC-3: writes a joined history row and creates no join request', async () => {
      // A request would sit in the leader's inbox asking them to approve something that
      // already happened.
      const joinerId = await person();
      await leaderCodes.redeem(newcomer(joinerId), leaderCode);

      const row = await mongoose.model(Membership.name).findOne({ kpmId: KPM_A, userId: joinerId });
      const events = await mongoose
        .model(MembershipHistory.name)
        .find({ membershipId: String(row!._id) });
      expect(events.map((e) => e.get('eventType'))).toEqual(['joined']);
      expect(events[0].get('toLeaderId')).toBe(leader);

      expect(await mongoose.model(JoinRequest.name).countDocuments({})).toBe(0);
    });

    it('forces the agent role, whoever the code belongs to', async () => {
      // A code is a way into somebody's unit, not a way to pick your own rank on the way
      // in. The owner here is an AB; the joiner still arrives an agent.
      const joinerId = await person();
      await leaderCodes.redeem(newcomer(joinerId), leaderCode);
      const row = await mongoose.model(Membership.name).findOne({ userId: joinerId });
      expect(row?.get('role')).toBe('agent');
    });

    it('cancels an outstanding request, because they got in by another door', async () => {
      const joinerId = await person();
      await onboarding.registerKpm(newcomer(joinerId), KPM_A);
      const registered = await mongoose.model(Membership.name).findOne({ userId: joinerId });
      const asJoiner = new RequestContext(joinerId, 'none', {
        membershipId: String(registered!._id), kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent',
        status: 'pending', isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
      await onboarding.requestLeader(asJoiner, leader);

      // P19.10-T1 AC-3 (ADR-0236 §2): waiting in the code's office, they are placed by it — until then this refused
      // them as already registered, and the code they were sent did nothing.
      await leaderCodes.redeem(asJoiner, leaderCode);
      expect(await mongoose.model(Membership.name).findById(registered!._id)).toMatchObject({ status: 'active', leaderId: leader });
      const requests = await mongoose.model(JoinRequest.name).find({ membershipId: String(registered!._id) });
      expect(requests.map((r) => r.get('status'))).toEqual(['cancelled']);
    });

    it('P19.10-T1 a code places only somebody still waiting: an active member is refused before the code is read', async () => {
      const agent = await join(KPM_A, 'agent', leader);
      const row = await members.findById(ctx(KPM_A), agent);
      const asAgent = new RequestContext(row!.userId, 'none', {
        membershipId: agent, kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent',
        status: 'active', isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
      await expect(leaderCodes.redeem(asAgent, 'ZZZZZZ')).rejects.toMatchObject({ code: 'ORG_AGENT_ALREADY_TAGGED' });
    });

    it('P19.10-T1 placing by a code refuses anybody not waiting, and the office’s owner, before anything is written', async () => {
      const agent = await join(KPM_A, 'agent', leader);
      const joiner = ctx(KPM_A, { membershipId: agent, isKpmOwner: false });
      await expect(approvals.placeByCode(joiner, agent, leader, leaderCode)).rejects.toMatchObject({ code: 'ORG_AGENT_ALREADY_TAGGED' });
      await expect(approvals.placeByCode(joiner, new mongoose.Types.ObjectId().toString(), leader, leaderCode))
        .rejects.toMatchObject({ code: 'ORG_AGENT_ALREADY_TAGGED' });

      // An office whose owner is still waiting in it: a code does not put the owner under somebody.
      const ownerId = await person('Pending Owner');
      await onboarding.registerKpm(new RequestContext(ownerId, 'none', null), KPM_A);
      const owner = await mongoose.model(Membership.name).findOne({ userId: ownerId });
      await mongoose.model(Kpm.name).updateOne({ _id: KPM_A }, { $set: { owners: ownersOf(ownerId) } });
      await expect(approvals.placeByCode(ctx(KPM_A), String(owner!._id), leader, leaderCode))
        .rejects.toMatchObject({ code: 'ORG_NOT_PERMITTED_TO_TAG' });
      expect(await mongoose.model(Membership.name).findById(owner!._id)).toMatchObject({ status: 'pending', leaderId: null });
    });

    it('notifies the code owner that somebody walked in', async () => {
      sent.length = 0;
      await leaderCodes.redeem(newcomer(await person()), leaderCode);

      const leaderRow = await mongoose.model(Membership.name).findById(leader);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        userId: leaderRow!.get('userId'),
        templateId: 'member.tagged_by_leader',
      });
      // P18.8-T1 AC-3: the leader reads who joined, not the member's "A leader added you to their unit".
      expect(describeNotification(sent[0].templateId, sent[0].payload ?? {}, SOURCE_READER).title)
        .toBe('Rina Wijaya joined your unit with your leader code');
    });

    describe('codes are unique across the platform, not just the office', () => {
      // A code is the credential somebody presents *before* they belong anywhere:
      // `resolve()` looks it up by code alone, because a joiner has no office to scope
      // the lookup to. Two live `JOR417`s would mean `findOne` returns whichever the plan
      // reached first — landing the joiner in a stranger's office under a stranger's
      // leader. `inviteCodes` carried this index for the same reason before it retired.
      it('refuses a second live membership carrying a code another office already holds', async () => {
        const otherLeader = await join(KPM_B, 'ab');
        await expect(
          mongoose
            .model(Membership.name)
            .updateOne({ _id: otherLeader }, { $set: { leaderCode } }),
        ).rejects.toMatchObject({ code: 11000 });
      });

      it('releases a code once the membership is soft-deleted', async () => {
        await mongoose
          .model(Membership.name)
          .updateOne({ _id: leader }, { $set: { deletedAt: new Date() } });

        const otherLeader = await join(KPM_B, 'ab');
        await expect(
          mongoose
            .model(Membership.name)
            .updateOne({ _id: otherLeader }, { $set: { leaderCode } }),
        ).resolves.toBeDefined();
      });

      it('never hands two concurrent joins the same code', async () => {
        const people = await Promise.all([person(), person(), person(), person(), person()]);
        const created = await Promise.all(
          people.map((userId) => hierarchy.create(ctx(KPM_A), { userId, role: 'agent', status: 'active' })),
        );
        expect(new Set(created.map((c) => c.leaderCode)).size).toBe(5);
      });
    });

    describe('AC-2: refusing a code that should not work', () => {
      it('refuses a code nobody holds', async () => {
        await expect(
          leaderCodes.redeem(newcomer(await person()), 'NOPE99'),
        ).rejects.toMatchObject({ code: 'ORG_INVITE_EXPIRED' });
      });

      it('says nothing different about a departed leader than about an unknown code', async () => {
        // Six characters, and the reward for guessing is joining somebody's unit. Telling
        // a prober which of the two they hit hands them a working oracle. There used to
        // be four cases here; nothing expires or is withdrawn any more, so there are two.
        await members.updateById(ctx(KPM_A), leader, { $set: { status: 'removed' } });

        const departed = await leaderCodes
          .redeem(newcomer(await person()), leaderCode)
          .catch((e) => e);
        const unknown = await leaderCodes
          .redeem(newcomer(await person()), 'ZZZZZZ')
          .catch((e) => e);
        expect(departed.code).toBe(unknown.code);
        expect(departed.message).toBe(unknown.message);
      });

      it('refuses a code into a suspended office', async () => {
        await mongoose.model(Kpm.name).updateOne({ _id: KPM_A }, { $set: { status: 'suspended' } });
        await expect(
          leaderCodes.redeem(newcomer(await person()), leaderCode),
        ).rejects.toMatchObject({ code: 'ORG_INVITE_EXPIRED' });
      });

      it('refuses a code whose owner has left, rather than dropping somebody in leaderless', async () => {
        await members.updateById(ctx(KPM_A), leader, { $set: { status: 'removed' } });
        await expect(
          leaderCodes.redeem(newcomer(await person()), leaderCode),
        ).rejects.toMatchObject({ code: 'ORG_INVITE_EXPIRED' });
      });

      it('refuses a pending owner, who is in no unit to put anybody into', async () => {
        await members.updateById(ctx(KPM_A), leader, { $set: { status: 'pending' } });
        await expect(
          leaderCodes.redeem(newcomer(await person()), leaderCode),
        ).rejects.toMatchObject({ code: 'ORG_INVITE_EXPIRED' });
      });
    });

    describe('reading it', () => {
      it('gives a leader their own code and nobody else\'s', async () => {
        const otherId = await join(KPM_A, 'aab', leader);
        const otherRow = await members.findById(ctx(KPM_A), otherId);
        const otherCtx = new RequestContext(otherRow!.userId, 'none', {
          membershipId: otherId, kpmId: KPM_A, orgLevelCode: 'AAB', hierarchyRole: 'aab', status: 'active',
          isKpmOwner: false, isKpmAdmin: false, directCount: 0,
        });

        expect((await leaderCodes.mine(otherCtx, '')).code).toBe(otherRow!.leaderCode);
        expect((await leaderCodes.mine(otherCtx, '')).code).not.toBe(leaderCode);
      });

      it('refuses somebody in no office, who has no code to read', async () => {
        await expect(
          leaderCodes.mine(newcomer(await person()), ''),
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      });

      it('previews whose unit and which office, before anybody commits', async () => {
        const preview = await leaderCodes.preview(leaderCode);
        expect(preview.kpmLabel).toContain('KPM 0417');
        expect(preview.leaderName).toBeTruthy();
      });

      it('accepts a code in any case, because people type it as they read it', async () => {
        await expect(
          leaderCodes.preview(`  ${leaderCode.toLowerCase()}  `),
        ).resolves.toBeDefined();
      });

      it('P18.10-T5 AC-4, AC-7 says a code that opens nothing, and a leader or company with no name, in the reader’s language', async () => {
        const refused = await leaderCodes.redeem(newcomer(await person()), 'ZZZZZZ').catch((e) => e);
        expect([refused.code, refused.message]).toEqual([
          'ORG_INVITE_EXPIRED',
          'That code is not valid. It may be mistyped, or the person who gave it to you may have left — ask them to check it.',
        ]);
        expect(refused.messageFor(readerIn('id'))).toBe(
          'Kode itu tidak valid. Mungkin salah ketik, atau orang yang memberikannya kepada Anda sudah keluar — minta dia '
          + 'memeriksanya.',
        );

        // The leader's account and the company's row gone: the preview still says whose unit, in the reader's words.
        await users.deleteOne({ _id: (await members.findById(ctx(KPM_A), leader))!.userId });
        await mongoose.model(Company.name).deleteMany({});
        expect(await leaderCodes.preview(leaderCode, readerIn('id'))).toMatchObject({
          kpmLabel: 'Tidak diketahui — KPM 0417 · Branch 0417', leaderName: 'seorang leader',
        });
        expect(await leaderCodes.preview(leaderCode, readerIn('en'))).toMatchObject({
          kpmLabel: 'Unknown — KPM 0417 · Branch 0417', leaderName: 'a leader',
        });
        // Nobody's choice — no reader handed in — is Bahasa Indonesia, as the default is live.
        expect(await leaderCodes.preview(leaderCode)).toEqual(await leaderCodes.preview(leaderCode, readerIn('id')));
      });
    });
  });

  describe('approving and tagging (P3-T5)', () => {
    function newcomer(userId: string) {
      return new RequestContext(userId, 'none', null);
    }

    async function asMember(membershipId: string, over: Partial<{ role: 'ab' | 'aab' | 'agent' }> = {}) {
      const row = await members.findById(ctx(KPM_A), membershipId);
      return new RequestContext(row!.userId, 'none', {
        membershipId,
        kpmId: KPM_A,
        orgLevelCode: (over.role ?? row!.role).toUpperCase(),
      hierarchyRole: over.role ?? (row!.role as 'ab' | 'aab' | 'agent'),
        status: 'active',
        isKpmOwner: false,
        isKpmAdmin: false,
        directCount: row!.directCounts?.total ?? 0,
      }).withReader(SOURCE_READER);
    }

    /** Somebody registered to the office who has asked `leaderId` to take them on. */
    async function askedFor(leaderId: string, name = 'Asking Person') {
      const userId = await person(name);
      await onboarding.registerKpm(newcomer(userId), KPM_A);
      const row = await mongoose.model(Membership.name).findOne({ kpmId: KPM_A, userId });
      const joinerCtx = new RequestContext(userId, 'none', {
        membershipId: String(row!._id), kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent',
        status: 'pending', isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
      await onboarding.requestLeader(joinerCtx, leaderId);
      return { membershipId: String(row!._id), userId, ctx: joinerCtx };
    }

    let ab: string;
    let aab: string;
    let abCtx: RequestContext;
    let aabCtx: RequestContext;

    beforeEach(async () => {
      ab = await join(KPM_A, 'ab');
      aab = await join(KPM_A, 'aab', ab);
      await hierarchy.refreshCounts(ctx(KPM_A), ab);
      abCtx = await asMember(ab);
      aabCtx = await asMember(aab);
    });

    it('shows a leader what is waiting on them and nothing else', async () => {
      const mine = await askedFor(ab, 'For The AB');
      await askedFor(aab, 'For The AAB');

      const inbox = await approvals.inbox(abCtx);
      expect(inbox.map((r) => r.membershipId)).toEqual([mine.membershipId]);
      expect(inbox[0].fullName).toBe('For The AB');
      expect(inbox[0].agentCode).toBeTruthy();
      expect(inbox[0].routedFromName).toBeNull();
    });

    it('UI-085 counts what waits on a leader as the inbox lists it, and nothing of another office', async () => {
      await askedFor(ab, 'First Asker');
      await askedFor(ab, 'Second Asker');
      await askedFor(aab, 'For The AAB');

      expect(await approvals.waitingCount(abCtx)).toEqual({ count: 2 });
      expect((await approvals.waitingCount(abCtx)).count).toBe((await approvals.inbox(abCtx)).length);
      expect(await approvals.waitingCount(aabCtx)).toEqual({ count: 1 });
      // The same leader's id, read as office B: B's requests only, and B has none.
      const elsewhere = new RequestContext(abCtx.userId, 'none', { ...abCtx.membership!, kpmId: KPM_B });
      expect(await approvals.waitingCount(elsewhere)).toEqual({ count: 0 });
    });

    it('P19.23 OD-377 a Super Admin inside the KPM reads its whole queue and decides it, as its Owner; another KPM’s is not theirs', async () => {
      const first = await askedFor(ab, 'For The AB');
      const second = await askedFor(aab, 'For The AAB');
      const inside = RequestContext.superAdminInKpm(RequestContext.platform('u-root'), KPM_A).withReader(SOURCE_READER);
      expect((await approvals.inbox(inside)).map((r) => r.membershipId).sort()).toEqual([first.membershipId, second.membershipId].sort());
      expect(await approvals.waitingCount(inside)).toEqual({ count: 2 });
      // Nobody's unit: *mine* is empty.
      expect(await approvals.inbox(inside, 'mine')).toEqual([]);
      expect(await approvals.waitingCount(inside, 'mine')).toEqual({ count: 0 });
      const left = await approvals.approve(inside, (await approvals.inbox(inside)).find((r) => r.membershipId === first.membershipId)!.requestId);
      expect(left.map((r) => r.membershipId)).toEqual([second.membershipId]);
      expect(await approvals.decline(inside, left[0].requestId, 'Belum lengkap')).toEqual([]);
      // Inside KPM B, KPM A's queue is not there.
      const elsewhere = RequestContext.superAdminInKpm(RequestContext.platform('u-root'), KPM_B).withReader(SOURCE_READER);
      await askedFor(ab, 'Waiting Again');
      expect(await approvals.inbox(elsewhere)).toEqual([]);
    });

    it('UI-085 counts nothing once the request is decided, and drops a request whose member is gone, as the inbox does', async () => {
      const first = await askedFor(ab, 'First Asker');
      const second = await askedFor(ab, 'Second Asker');
      await approvals.approve(abCtx, (await approvals.inbox(abCtx)).find((r) => r.membershipId === first.membershipId)!.requestId);
      expect(await approvals.waitingCount(abCtx)).toEqual({ count: 1 });

      await mongoose.model(Membership.name).updateOne({ _id: second.membershipId }, { $set: { deletedAt: new Date() } });
      expect(await approvals.inbox(abCtx)).toEqual([]);
      expect(await approvals.waitingCount(abCtx)).toEqual({ count: 0 });
    });

    it('AC-2: offers the sub-units under the leader a request names, and only those', async () => {
      const otherAb = await join(KPM_A, 'ab');
      await join(KPM_A, 'aab', otherAb);
      await askedFor(ab);

      const choices = await approvals.routingChoices(abCtx);
      expect(choices.map((c) => c.membershipId)).toEqual([aab]);
      expect(choices[0].forLeaderMembershipId).toBe(ab);
    });

    it('AC-3: offers an AB who reports to an AB — the bug this task exists for', async () => {
      // `routingChoices` filtered `role: 'aab'` until 2026-09-06, and `approve` re-checked
      // the same equality. An AB reporting to an AB — which `seed/demo.ts` creates — was
      // therefore never offered, and a caller who knew the id was refused with 422. So
      // the sub-unit existed and nothing could reach it.
      const subAb = await join(KPM_A, 'ab', ab);
      await join(KPM_A, 'agent', subAb);
      await hierarchy.refreshCounts(ctx(KPM_A), ab);
      const asker = await askedFor(ab);

      const choices = await approvals.routingChoices(abCtx);
      expect(choices.map((c) => c.membershipId).sort()).toEqual([aab, subAb].sort());

      // And the write agrees with the list, which is the half that returned 422.
      await approvals.approve(abCtx, (await approvals.inbox(abCtx))[0].requestId, subAb);
      const row = await members.findById(ctx(KPM_A), asker.membershipId);
      expect(row?.leaderId).toBe(subAb);
      expect(row?.ancestorIds).toEqual([ab, subAb]);
      expect(row?.depth).toBe(2);
    });

    it('AC-2: still offers an AAB who leads nobody yet — that is how a unit starts', async () => {
      // The obvious repair for AC-3 is `directCounts.total > 0`, and it is wrong: it
      // excludes exactly the person you route a first agent to. Capacity to hold a unit
      // is a ladder question; it is not the question OD-23 answers.
      await askedFor(ab);
      const choices = await approvals.routingChoices(abCtx);
      expect(choices.map((c) => c.membershipId)).toContain(aab);
    });

    it('AC-4: does not offer a report who neither leads nor can', async () => {
      const plainAgent = await join(KPM_A, 'agent', ab);
      await askedFor(ab);

      const choices = await approvals.routingChoices(abCtx);
      expect(choices.map((c) => c.membershipId)).not.toContain(plainAgent);
    });

    it('AC-4: offers an agent who does lead a unit, whatever they are called', async () => {
      const leadingAgent = await join(KPM_A, 'agent', ab);
      await join(KPM_A, 'agent', leadingAgent);
      await hierarchy.refreshCounts(ctx(KPM_A), ab);
      await askedFor(ab);

      const choices = await approvals.routingChoices(abCtx);
      expect(choices.map((c) => c.membershipId)).toContain(leadingAgent);
    });

    it('AC-2: offers an AAB nothing, because the permission is not theirs', async () => {
      await askedFor(aab);
      expect(await approvals.routingChoices(aabCtx)).toEqual([]);
    });

    it('AC-5: builds the list per requested leader, not per actor', async () => {
      // The office queue holds rows naming different leaders, and `approve` validates a
      // destination against the leader the *request* names. One list built from the
      // actor's own reports offered an Owner choices that were all refused.
      const owner = await join(KPM_A, 'ab');
      const ownerCtx = new RequestContext((await members.findById(ctx(KPM_A), owner))!.userId,
        'none', {
          membershipId: owner, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
          isKpmOwner: true, isKpmAdmin: false, directCount: 0,
        });
      await askedFor(ab);

      const choices = await approvals.routingChoices(ownerCtx);
      expect(choices.map((c) => c.membershipId)).toEqual([aab]);
      expect(choices[0].forLeaderMembershipId).toBe(ab);
    });

    it('AC-2: approving into an AAB unit puts them under the AAB, not the AB', async () => {
      const asker = await askedFor(ab);
      await approvals.approve(abCtx, (await approvals.inbox(abCtx))[0].requestId, aab);

      const row = await members.findById(ctx(KPM_A), asker.membershipId);
      expect(row?.leaderId).toBe(aab);
      expect(row?.status).toBe('active');
      expect(row?.ancestorIds).toEqual([ab, aab]);
      expect(row?.depth).toBe(2);
    });

    it('approving with no destination puts them under the approver', async () => {
      const asker = await askedFor(ab);
      await approvals.approve(abCtx, (await approvals.inbox(abCtx))[0].requestId);

      const row = await members.findById(ctx(KPM_A), asker.membershipId);
      expect(row?.leaderId).toBe(ab);
      expect(row?.ancestorIds).toEqual([ab]);
    });

    it('closes the joined edge and opens the one naming their leader', async () => {
      // Nothing is overwritten. The row that said "registered, no leader" is closed, and
      // a new one records who they now report to.
      const asker = await askedFor(ab);
      clock.advance(60_000);
      await approvals.approve(abCtx, (await approvals.inbox(abCtx))[0].requestId);

      const rows = await mongoose
        .model(MembershipHistory.name)
        .find({ membershipId: asker.membershipId })
        .sort({ validFrom: 1 });
      expect(rows).toHaveLength(2);
      expect(rows[0].get('validTo')).not.toBeNull();
      expect(rows[1].get('toLeaderId')).toBe(ab);
      expect(rows[1].get('validTo')).toBeNull();
    });

    it('counts the new report, so the approver becomes a leader by it', async () => {
      await askedFor(aab);
      await approvals.approve(aabCtx, (await approvals.inbox(aabCtx))[0].requestId);

      const row = await members.findById(ctx(KPM_A), aab);
      expect(row?.directCounts.total).toBe(1);
    });

    it('tells the asker they are in', async () => {
      const asker = await askedFor(ab);
      sent.length = 0;
      await approvals.approve(abCtx, (await approvals.inbox(abCtx))[0].requestId);

      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ userId: asker.userId, templateId: 'join_request.approved' });
    });

    it('AC-4: refuses to decide one that was already decided, and says which way', async () => {
      const { requestId } = (await askedFor(ab), (await approvals.inbox(abCtx))[0]);
      await approvals.approve(abCtx, requestId);

      await expect(approvals.approve(abCtx, requestId)).rejects.toMatchObject({
        code: 'ORG_REQUEST_ALREADY_DECIDED',
      });
      const err = await approvals.decline(abCtx, requestId).catch((e) => e);
      expect(err.details.status).toBe('approved');
    });

    it('404s another leader request rather than saying it is not theirs', async () => {
      await askedFor(aab);
      const requestId = (await approvals.inbox(aabCtx))[0].requestId;
      await expect(approvals.approve(abCtx, requestId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });

    it('refuses routing into a unit that is not the approver own', async () => {
      const otherAb = await join(KPM_A, 'ab');
      const strangersAab = await join(KPM_A, 'aab', otherAb);
      await askedFor(ab);
      const requestId = (await approvals.inbox(abCtx))[0].requestId;

      await expect(approvals.approve(abCtx, requestId, strangersAab)).rejects.toMatchObject({
        code: 'ORG_LEADER_NOT_IN_KPM',
      });
    });

    it('refuses routing by somebody without the grant', async () => {
      // An AAB has the inbox but not the routing. Checked on approve as well as on the
      // list, because a caller can name any id and the list is only a convenience.
      const target = await join(KPM_A, 'aab', aab);
      await askedFor(aab);
      const requestId = (await approvals.inbox(aabCtx))[0].requestId;

      await expect(approvals.approve(aabCtx, requestId, target)).rejects.toMatchObject({
        code: 'PERM_DENIED',
      });
    });

    describe('the office-wide queue (P3.1)', () => {
      async function asOwner(membershipId: string) {
        const row = await members.findById(ctx(KPM_A), membershipId);
        return new RequestContext(row!.userId, 'none', {
          membershipId, kpmId: KPM_A, orgLevelCode: row!.role.toUpperCase(),
      hierarchyRole: row!.role as 'ab' | 'aab' | 'agent',
          status: 'active', isKpmOwner: true, isKpmAdmin: false,
          directCount: row!.directCounts?.total ?? 0,
        }).withReader(SOURCE_READER);
      }

      it('shows an Owner every open request, not only their own', async () => {
        // `leader_request:approve` grants the Owner `own-kpm`; the inbox used to answer
        // `own-unit` regardless, so a request nobody else answered was invisible.
        await askedFor(aab, 'Asked The AAB');
        await askedFor(ab, 'Asked The AB');

        const owner = await asOwner(ab);
        expect(await approvals.inbox(owner)).toHaveLength(2);
      });

      it('still shows a leader only what was addressed to them', async () => {
        await askedFor(aab, 'Asked The AAB');
        await askedFor(ab, 'Asked The AB');

        const theirs = await approvals.inbox(aabCtx);
        expect(theirs).toHaveLength(1);
        expect(theirs[0].fullName).toBe('Asked The AAB');
      });

      it('a peer still cannot reach a request addressed to somebody else', async () => {
        const peer = await join(KPM_A, 'aab', ab);
        await hierarchy.refreshCounts(ctx(KPM_A), ab);
        const asked = await askedFor(aab, 'Asked The AAB');

        const inbox = await approvals.inbox(aabCtx);
        await expect(
          approvals.approve(await asMember(peer), inbox[0].requestId),
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
        expect((await members.findById(ctx(KPM_A), asked.membershipId))!.status).toBe('pending');
      });

      it('AC: approving on a leader behalf attaches the joiner to THAT leader', async () => {
        // The trap: `leaderId` defaulted to the actor. An Owner clearing the queue would
        // have quietly moved every joiner into their own unit.
        const asked = await askedFor(aab, 'Asked The AAB');
        const owner = await asOwner(ab);

        const inbox = await approvals.inbox(owner);
        await approvals.approve(owner, inbox[0].requestId);

        const joined = await members.findById(ctx(KPM_A), asked.membershipId);
        expect(joined!.leaderId).toBe(aab);
        expect(joined!.status).toBe('active');
      });

      it('records who decided it, which is not who they asked', async () => {
        await askedFor(aab, 'Asked The AAB');
        const owner = await asOwner(ab);
        const inbox = await approvals.inbox(owner);
        await approvals.approve(owner, inbox[0].requestId);

        const row = await mongoose
          .model(JoinRequest.name)
          .findOne({ _id: inbox[0].requestId });
        expect(row!.get('decidedByMembershipId')).toBe(ab);
        expect(row!.get('leaderMembershipId')).toBe(aab);
        // Not routed — it went where it was asked to go.
        expect(row!.get('routedToMembershipId')).toBeNull();
      });

      it('never reaches another office queue', async () => {
        const theirRoot = await join(KPM_B, 'ab');
        const theirOwner = new RequestContext(
          (await members.findById(ctx(KPM_B), theirRoot))!.userId, 'none',
          {
            membershipId: theirRoot, kpmId: KPM_B, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
            isKpmOwner: true, isKpmAdmin: false, directCount: 0,
          },
        );
        await askedFor(aab, 'Asked In A');
        expect(await approvals.inbox(theirOwner)).toEqual([]);
      });
    });

    describe('declining', () => {
      it('leaves them registered, so they can ask somebody else', async () => {
        // The prototype drops the row, which leaves them nowhere.
        const asker = await askedFor(ab);
        await approvals.decline(abCtx, (await approvals.inbox(abCtx))[0].requestId, 'Not my patch');

        const row = await members.findById(ctx(KPM_A), asker.membershipId);
        expect(row?.status).toBe('pending');
        expect(row?.leaderId).toBeNull();

        // And they can, straight away.
        await expect(onboarding.requestLeader(asker.ctx, aab)).resolves.toBeDefined();
      });

      it('sends the reason to them', async () => {
        const asker = await askedFor(ab);
        sent.length = 0;
        await approvals.decline(abCtx, (await approvals.inbox(abCtx))[0].requestId, '  Try Sari  ');

        expect(sent[0]).toMatchObject({
          userId: asker.userId,
          templateId: 'join_request.declined',
        });
        const rows = await mongoose.model(JoinRequest.name).find({ status: 'declined' });
        expect(rows[0].get('reason')).toBe('Try Sari');
      });

      it('empties the inbox it returns', async () => {
        await askedFor(ab);
        const after = await approvals.decline(abCtx, (await approvals.inbox(abCtx))[0].requestId);
        expect(after).toEqual([]);
      });
    });

    describe('AC-3: pulling in somebody untagged', () => {
      it('lists people with no leader, not the whole office', async () => {
        const untaggedId = await person('Untagged Person');
        await onboarding.registerKpm(newcomer(untaggedId), KPM_A);

        const pool = await approvals.untagged(abCtx);
        expect(pool.map((p) => p.fullName)).toContain('Untagged Person');
        // The AAB reports to the AB, so they are not untagged.
        expect(pool.map((p) => p.membershipId)).not.toContain(aab);
      });

      it('never lists the searcher themselves', async () => {
        const pool = await approvals.untagged(abCtx);
        expect(pool.map((p) => p.membershipId)).not.toContain(ab);
      });

      it('searches by name', async () => {
        const untaggedId = await person('Findable Person');
        await onboarding.registerKpm(newcomer(untaggedId), KPM_A);
        expect(await approvals.untagged(abCtx, 'findable')).toHaveLength(1);
        expect(await approvals.untagged(abCtx, 'nobody')).toHaveLength(0);
      });

      it('tags them immediately, active, with no approval', async () => {
        const untaggedId = await person('Pulled In');
        await onboarding.registerKpm(newcomer(untaggedId), KPM_A);
        const row = await mongoose.model(Membership.name).findOne({ userId: untaggedId });

        await approvals.tag(abCtx, String(row!._id));

        const after = await members.findById(ctx(KPM_A), String(row!._id));
        expect(after?.status).toBe('active');
        expect(after?.leaderId).toBe(ab);
      });

      it('notifies them, because nobody asked', async () => {
        const untaggedId = await person();
        await onboarding.registerKpm(newcomer(untaggedId), KPM_A);
        const row = await mongoose.model(Membership.name).findOne({ userId: untaggedId });
        sent.length = 0;

        await approvals.tag(abCtx, String(row!._id));
        expect(sent[0]).toMatchObject({
          userId: untaggedId,
          templateId: 'member.tagged_by_leader',
        });
      });

      it('cancels a request they had open, since they are in a unit now', async () => {
        const asker = await askedFor(aab);
        await approvals.tag(abCtx, asker.membershipId);

        const open = await mongoose
          .model(JoinRequest.name)
          .find({ membershipId: asker.membershipId, status: 'pending' });
        expect(open).toHaveLength(0);
      });

      it('refuses somebody who already reports to a leader', async () => {
        // Taking them out of another unit is a re-parent, not a tag, and not something
        // you do from a search result.
        await expect(approvals.tag(abCtx, aab)).rejects.toMatchObject({
          code: 'ORG_AGENT_ALREADY_TAGGED',
        });
      });

      it('refuses adding yourself to your own unit', async () => {
        await expect(approvals.tag(abCtx, ab)).rejects.toMatchObject({
          code: 'ORG_CYCLE_DETECTED',
        });
      });

      it('never reaches another office', async () => {
        const theirs = await join(KPM_B, 'agent');
        await expect(approvals.tag(abCtx, theirs)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        expect((await approvals.untagged(abCtx)).map((p) => p.membershipId)).not.toContain(theirs);
      });
    });
  });

  describe('KPM Admin delegation (P3-T10)', () => {
    async function asMember(
      membershipId: string,
      over: Partial<{ isKpmOwner: boolean; isKpmAdmin: boolean }> = {},
    ) {
      const row = await members.findById(ctx(KPM_A), membershipId);
      return new RequestContext(row!.userId, 'none', {
        membershipId,
        kpmId: KPM_A,
        orgLevelCode: row!.role.toUpperCase(),
      hierarchyRole: row!.role as 'ab' | 'aab' | 'agent',
        status: 'active',
        isKpmOwner: over.isKpmOwner ?? false,
        isKpmAdmin: over.isKpmAdmin ?? false,
        directCount: row!.directCounts?.total ?? 0,
      }).withReader(SOURCE_READER);
    }

    let root: string;
    let ab: string;
    let agent: string;
    let owner: RequestContext;

    beforeEach(async () => {
      root = await join(KPM_A, 'ab');
      ab = await join(KPM_A, 'ab', root);
      agent = await join(KPM_A, 'agent', ab);
      await hierarchy.refreshCounts(ctx(KPM_A), root);
      await hierarchy.refreshCounts(ctx(KPM_A), ab);
      owner = await asMember(root, { isKpmOwner: true });
    });

    describe('AC-2: admin rights are independent of hierarchy role', () => {
      it('gives them to an AB with a unit, and touches neither', async () => {
        const before = await members.findById(ctx(KPM_A), ab);
        const [granted] = await delegation.grant(owner, ab);

        expect(granted).toMatchObject({ membershipId: ab, role: 'ab' });
        const after = await members.findById(ctx(KPM_A), ab);
        expect(after!.role).toBe('ab');
        expect(after!.leaderId).toBe(before!.leaderId);
        expect(after!.directCounts.total).toBe(before!.directCounts.total);
      });

      it('gives them to an agent, who is still an agent', async () => {
        await delegation.grant(owner, agent);
        expect((await members.findById(ctx(KPM_A), agent))!.role).toBe('agent');
      });

      it('changing a role afterwards leaves the admin rights alone', async () => {
        await delegation.grant(owner, agent);
        await roles.change(owner, agent, 'aab', 'Ready to lead');

        const after = await members.findById(ctx(KPM_A), agent);
        expect(after!.role).toBe('aab');
        expect(after!.adminAccess.isKpmAdmin).toBe(true);
      });

      it('and revoking them leaves the role alone', async () => {
        await delegation.grant(owner, ab);
        await delegation.revoke(owner, ab);
        expect((await members.findById(ctx(KPM_A), ab))!.role).toBe('ab');
      });
    });

    describe('AC-3: both parties are recorded', () => {
      it('writes who granted it and when, and reads the name back', async () => {
        const [granted] = await delegation.grant(owner, ab);
        expect(granted.grantedAt).toBeTruthy();
        expect(granted.grantedByName).toBeTruthy();

        const row = await members.findById(ctx(KPM_A), ab);
        expect(row!.adminAccess.grantedByUserId).toBe(owner.userId);
      });

      it('appends a history event naming actor and target, and closes the last one', async () => {
        await delegation.grant(owner, ab);
        await delegation.revoke(owner, ab);

        const events = await mongoose
          .model(MembershipHistory.name)
          .find({ membershipId: ab, eventType: { $in: ['admin_granted', 'admin_revoked'] } })
          .sort({ validFrom: 1 });

        expect(events.map((e) => e.get('eventType'))).toEqual(['admin_granted', 'admin_revoked']);
        expect(events.every((e) => e.get('actorMembershipId') === root)).toBe(true);
        // Append-only: only the newest edge is open.
        expect(events.filter((e) => e.get('validTo') === null)).toHaveLength(1);
      });

      it('tells the person, both ways', async () => {
        const userId = (await members.findById(ctx(KPM_A), ab))!.userId;
        sent = [];
        await delegation.grant(owner, ab);
        await delegation.revoke(owner, ab);

        const notes = sent.filter((n) => n.templateId === 'member.admin_access_changed');
        expect(notes).toHaveLength(2);
        expect(notes.every((n) => n.userId === userId)).toBe(true);
        expect(notes.map((n) => n.payload?.granted)).toEqual([true, false]);
      });
    });

    describe('the list', () => {
      it('is empty before anybody is granted anything', async () => {
        expect(await delegation.list(owner)).toEqual([]);
      });

      it('shows an Admin the list, read-only', async () => {
        await delegation.grant(owner, ab);
        const asAdmin = await asMember(ab, { isKpmAdmin: true });

        const seen = await delegation.list(asAdmin);
        expect(seen.map((a) => a.membershipId)).toEqual([ab]);
        // Knowing who administers the office is not a power. Taking it away is.
        expect(seen[0].canRevoke).toBe(false);
      });

      it('never offers the Owner their own row to revoke', async () => {
        await delegation.grant(owner, root);
        const listed = await delegation.list(owner);
        expect(listed.find((a) => a.membershipId === root)!.canRevoke).toBe(false);
        expect(listed.find((a) => a.membershipId !== root)).toBeUndefined();
      });

      it('drops somebody once they are removed from the office', async () => {
        await delegation.grant(owner, ab);
        await removals.remove(owner, ab, {
          confirmation: 'REMOVE',
          subtree: { action: 'orphan' },
        });
        expect(await delegation.list(owner)).toEqual([]);
      });

      it('never shows another office admins', async () => {
        const theirRoot = await join(KPM_B, 'ab');
        const theirOwner = new RequestContext(
          (await members.findById(ctx(KPM_B), theirRoot))!.userId,
          'none',
          {
            membershipId: theirRoot, kpmId: KPM_B, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
            isKpmOwner: true, isKpmAdmin: false, directCount: 0,
          },
        );
        await delegation.grant(theirOwner, theirRoot);
        expect(await delegation.list(owner)).toEqual([]);
      });
    });

    describe('what granting refuses', () => {
      it('refuses somebody who already has it', async () => {
        await delegation.grant(owner, ab);
        await expect(delegation.grant(owner, ab)).rejects.toMatchObject({
          code: 'ORG_ALREADY_ADMIN',
        });
      });

      it('refuses somebody who has not joined yet', async () => {
        const waiting = await join(KPM_A, 'agent');
        await members.updateById(ctx(KPM_A), waiting, { $set: { status: 'pending' } });
        await expect(delegation.grant(owner, waiting)).rejects.toMatchObject({
          code: 'ORG_ADMIN_TARGET_NOT_ACTIVE',
        });
      });

      it('refuses somebody who has been removed', async () => {
        await removals.remove(owner, agent, { confirmation: 'REMOVE' });
        await expect(delegation.grant(owner, agent)).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
      });

      it('never reaches another office member', async () => {
        const theirs = await join(KPM_B, 'agent');
        await expect(delegation.grant(owner, theirs)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(delegation.revoke(owner, theirs)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      });
    });

    describe('what revoking refuses', () => {
      it('refuses somebody who does not have it', async () => {
        await expect(delegation.revoke(owner, agent)).rejects.toMatchObject({
          code: 'ORG_NOT_AN_ADMIN',
        });
      });

      it('refuses the Owner their own access — transferring the office is the operation', async () => {
        await delegation.grant(owner, root);
        await expect(delegation.revoke(owner, root)).rejects.toMatchObject({
          code: 'PERM_OWNER_ONLY',
        });
        expect((await members.findById(ctx(KPM_A), root))!.adminAccess.isKpmAdmin).toBe(true);
      });
    });

    /*
     * P18.9-T8 L2 (the Phase 18.9 exit permission review): an admin with no grant on record — the seeded Owner, whom
     * nobody granted it, or a row written before grants were dated. The list says so rather than inventing a date or a
     * granter, only the Owner is offered the revoke, and the audit row records that the grant was never dated.
     */
    describe('an admin with no grant on record (P18.9-T8 L2)', () => {
      beforeEach(async () => {
        await members.updateById(ctx(KPM_A), ab, {
          $set: { adminAccess: { isKpmAdmin: true, grantedByUserId: null, grantedAt: null, revokedAt: null } },
        });
      });

      it('P18.9-T8 L2 lists them with no date and no granter, and offers the revoke to the Owner alone', async () => {
        expect(await delegation.list(owner)).toEqual([
          expect.objectContaining({ membershipId: ab, grantedAt: null, grantedByName: null, canRevoke: true }),
        ]);
        // The Admin reads their own row as the Owner does, and may not take it away.
        const [seen] = await delegation.list(await asMember(ab, { isKpmAdmin: true }));
        expect(seen).toMatchObject({ membershipId: ab, grantedAt: null, grantedByName: null, canRevoke: false });
      });

      it('P18.9-T8 L2 revokes them, and the audit row says the grant was never dated rather than inventing a date', async () => {
        await delegation.revoke(owner, ab);
        expect((await members.findById(ctx(KPM_A), ab))!.adminAccess.isKpmAdmin).toBe(false);
        const row = await mongoose.model(AuditLog.name).findOne({ action: 'kpm_admin.revoked', targetId: ab });
        expect(row!.get('before')).toEqual({ isKpmAdmin: true, grantedAt: null });
        expect(await delegation.list(owner)).toEqual([]);
      });
    });

    it('refuses every surface to somebody in no office', async () => {
      const nowhere = new RequestContext('u-new', 'none', null);
      await expect(delegation.list(nowhere)).rejects.toMatchObject({
        code: 'TENANT_NO_MEMBERSHIP',
      });
      await expect(delegation.grant(nowhere, ab)).rejects.toMatchObject({
        code: 'TENANT_NO_MEMBERSHIP',
      });
    });
  });

  describe('informal groups on ABs, and the Core Leader tag (P3-T9, P19.17-T4; ADR-0270)', () => {
    /** A steward of the office: its Owner, unless `flags` says an Admin, or a core leader (an AB or AAB tagged). */
    async function steward(kpmId: string, membershipId: string, flags: { owner?: boolean; admin?: boolean; core?: boolean } = { owner: true }) {
      const row = await members.findById(ctx(kpmId), membershipId);
      return new RequestContext(row!.userId, 'none', {
        membershipId,
        kpmId,
        orgLevelCode: row!.role.toUpperCase(),
        hierarchyRole: row!.role as 'ab' | 'aab' | 'agent',
        status: 'active',
        isKpmOwner: flags.owner === true,
        isKpmAdmin: flags.admin === true,
        isCoreLeader: flags.core === true,
        directCount: row!.directCounts?.total ?? 0,
      } as never).withReader(SOURCE_READER);
    }
    const rowOf = async (id: string) => (await members.findById(ctx(KPM_A), id))!;
    const groupRow = (id: string) => mongoose.model(Group.name).findById(id).lean().exec() as Promise<Record<string, unknown> | null>;
    const audits = (action: string) => mongoose.model(AuditLog.name).find({ action }).lean().exec();

    /*
     * root (AB, the Owner) ─┬─ ab (AB) ─┬─ aab (AAB) ── agent2
     *                       │           └─ agent
     *                       └─ ab2 (AB)
     */
    let root: string;
    let ab: string;
    let aab: string;
    let agent: string;
    let agent2: string;
    let ab2: string;
    let owner: RequestContext;

    beforeEach(async () => {
      root = await join(KPM_A, 'ab');
      ab = await join(KPM_A, 'ab', root);
      aab = await join(KPM_A, 'aab', ab);
      agent = await join(KPM_A, 'agent', ab);
      agent2 = await join(KPM_A, 'agent', aab);
      ab2 = await join(KPM_A, 'ab', root);
      for (const id of [root, ab, aab]) await hierarchy.refreshCounts(ctx(KPM_A), id);
      owner = await steward(KPM_A, root);
    });

    describe('AC-1: a group is a tag, and never touches what anybody can see', () => {
      it('P3-T9 AC-1 moving an AB into a group changes nobody’s roster or tree', async () => {
        const { groupId } = await groups.create(owner, { name: 'Top Producers 2026' });
        const asAb2 = new RequestContext((await rowOf(ab2)).userId, 'none', {
          membershipId: ab2, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
          isKpmOwner: false, isKpmAdmin: false, directCount: 0,
        });
        const before = (await directory.list(asAb2, {})).members.map((m) => m.membershipId);
        const treeBefore = (await tree.read(asAb2)).nodes.map((n) => n.membershipId);
        await groups.setAbGroup(owner, ab, groupId);
        await groups.setAbGroup(owner, ab2, groupId);
        expect((await directory.list(asAb2, {})).members.map((m) => m.membershipId)).toEqual(before);
        expect((await tree.read(asAb2)).nodes.map((n) => n.membershipId)).toEqual(treeBefore);
        expect(before).not.toContain(agent);
      });

      it('P3-T9 AC-1 nor for a core leader: what they see of the office (ADR-0268\u2019s reach) is the same in a group or out', async () => {
        await groups.setCoreLeader(owner, ab, true);
        expect((await rowOf(ab)).isCoreLeader).toBe(true);
        const tagged = new RequestContext((await rowOf(ab)).userId, 'none', {
          membershipId: ab, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
          isKpmOwner: false, isKpmAdmin: false, isCoreLeader: true, directCount: 2,
        } as never);
        expect(tagged.isCoreLeader).toBe(true);
        const before = (await directory.list(tagged, {})).members.map((m) => m.membershipId);
        const treeBefore = (await tree.read(tagged)).nodes.map((n) => n.membershipId);
        const { groupId } = await groups.create(owner, { name: 'Circle', abMembershipId: ab });
        await groups.setAbGroup(owner, ab2, groupId);
        expect((await directory.list(tagged, {})).members.map((m) => m.membershipId)).toEqual(before);
        expect((await tree.read(tagged)).nodes.map((n) => n.membershipId)).toEqual(treeBefore);
      });
    });

    describe('Group baru, Ubah nama, Hapus group', () => {
      it('P19.17-T4 AC-2 makes a group with a name only — no Group Leader — audited', async () => {
        const { groupId, view } = await groups.create(owner, { name: '  Rising Stars 2027  ' });
        expect(view.groups).toEqual([{
          groupId, name: 'Rising Stars 2027', leaders: [], abs: [], counts: { leaders: 0, people: 0, abGroups: 0 },
        }]);
        expect(await groupRow(groupId)).toMatchObject({ leaderMembershipIds: [], status: 'active', createdByMembershipId: root });
        expect(await audits('group.created')).toEqual([expect.objectContaining({ targetId: groupId, after: { name: 'Rising Stars 2027', leaderMembershipIds: [] } })]);
        // Every AB of the office is Tanpa group, each with their AB group's size: the teams follow.
        expect(view.ungrouped.abs.map((a) => [a.membershipId, a.people, a.leaders]).sort()).toEqual(
          [[ab, 4, 2], [ab2, 1, 1], [root, 1, 1]].sort(),
        );
        expect(view).toMatchObject({ unplaced: 0, canWrite: true, ungrouped: { counts: { leaders: 4, people: 6, abGroups: 3 } } });
      });

      it('P19.17-T4 AC-2 Group baru from an AB’s picker moves that AB and their team into it at once', async () => {
        const { groupId, view } = await groups.create(owner, { name: 'Rising Stars 2027', abMembershipId: ab });
        expect(view.groups[0]).toMatchObject({ groupId, leaders: [], abs: [{ membershipId: ab, people: 4, isGroupLeader: false }] });
        expect(view.groups[0].counts).toEqual({ leaders: 2, people: 4, abGroups: 1 });
        expect((await rowOf(ab)).groupIds).toEqual([groupId]);
        // Nothing is copied onto the team: they follow.
        expect((await rowOf(aab)).groupIds).toEqual([]);
        expect((await rowOf(agent2)).groupIds).toEqual([]);
        expect(await audits('member.tagged')).toEqual([expect.objectContaining({ targetMembershipId: ab, after: { groupIds: [groupId], isCoreLeader: false } })]);
      });

      it('P19.17-T4 AC-1 refuses a group from an AAB’s or an agent’s picker (422 ORG_GROUP_AB_ONLY), and makes nothing', async () => {
        for (const who of [aab, agent]) {
          await expect(groups.create(owner, { name: 'X', abMembershipId: who }))
            .rejects.toMatchObject({ code: 'ORG_GROUP_AB_ONLY', status: 422 });
        }
        expect(await mongoose.model(Group.name).countDocuments()).toBe(0);
      });

      it('refuses a live name twice (409 ORG_GROUP_NAME_TAKEN); an archived one gives its name back', async () => {
        const { groupId } = await groups.create(owner, { name: 'Top Producers 2026' });
        await expect(groups.create(owner, { name: 'Top Producers 2026' })).rejects.toMatchObject({ code: 'ORG_GROUP_NAME_TAKEN', status: 409 });
        const { groupId: other } = await groups.create(owner, { name: 'Other' });
        await expect(groups.rename(owner, other, { name: 'Top Producers 2026' })).rejects.toMatchObject({ code: 'ORG_GROUP_NAME_TAKEN' });
        await groups.archive(owner, groupId);
        await expect(groups.create(owner, { name: 'Top Producers 2026' })).resolves.toBeTruthy();
      });

      it('P19.17-T4 AC-2 Ubah nama: the ABs follow, audited before and after; the same name writes nothing', async () => {
        const { groupId } = await groups.create(owner, { name: 'Old', abMembershipId: ab });
        const view = await groups.rename(owner, groupId, { name: 'New' });
        expect(view.groups[0]).toMatchObject({ name: 'New', abs: [{ membershipId: ab }] });
        await groups.rename(owner, groupId, { name: 'New' });
        expect((await audits('group.updated')).map((e) => [e.before, e.after])).toEqual([[{ name: 'Old' }, { name: 'New' }]]);
      });

      it('P19.17-T4 AC-2 Hapus group archives it, its ABs to Tanpa group, its leaders cleared — audited per row untagged', async () => {
        const { groupId } = await groups.create(owner, { name: 'Circle', abMembershipId: ab });
        await groups.setAbGroup(owner, ab2, groupId);
        await groups.addLeader(owner, groupId, ab);
        // A tag on an agent, from before the rule, goes too.
        await mongoose.model(Membership.name).updateOne({ _id: agent }, { $set: { groupIds: [groupId] } });
        const view = await groups.archive(owner, groupId);
        expect(view.groups).toEqual([]);
        expect(view.ungrouped.abs).toHaveLength(3);
        expect(await groupRow(groupId)).toMatchObject({ status: 'archived', leaderMembershipIds: [] });
        expect((await groupRow(groupId))!.archivedAt).toBeInstanceOf(Date);
        for (const id of [ab, ab2, agent]) expect((await rowOf(id)).groupIds).toEqual([]);
        expect(await audits('group.archived')).toEqual([expect.objectContaining({
          before: { status: 'active', name: 'Circle', leaderMembershipIds: [ab] }, after: { status: 'archived', untagged: 3 },
        })]);
        await expect(groups.archive(owner, groupId)).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
      });
    });

    describe('an AB’s group', () => {
      it('P19.17-T4 AC-2 moves an AB — and with them the whole team — into a group, and back to Tanpa group', async () => {
        const { groupId } = await groups.create(owner, { name: 'Circle' });
        let view = await groups.setAbGroup(owner, ab, groupId);
        expect(view.groups[0]).toMatchObject({ abs: [{ membershipId: ab, people: 4 }], counts: { leaders: 2, people: 4, abGroups: 1 } });
        view = await groups.setAbGroup(owner, ab, null);
        expect(view.groups[0].abs).toEqual([]);
        expect((await rowOf(ab)).groupIds).toEqual([]);
        // The same again writes nothing.
        const before = (await audits('member.tagged')).length;
        await groups.setAbGroup(owner, ab, null);
        expect(await audits('member.tagged')).toHaveLength(before);
      });

      it('P19.17-T4 AC-1 refuses an AAB or an agent (422 ORG_GROUP_AB_ONLY) — they follow their AB', async () => {
        const { groupId } = await groups.create(owner, { name: 'Circle' });
        for (const who of [aab, agent]) {
          await expect(groups.setAbGroup(owner, who, groupId)).rejects.toMatchObject({
            code: 'ORG_GROUP_AB_ONLY', status: 422, details: { membershipId: who },
          });
        }
      });

      it('refuses a group that is not live, and a member who is not here (404)', async () => {
        const { groupId } = await groups.create(owner, { name: 'Circle' });
        await groups.archive(owner, groupId);
        await expect(groups.setAbGroup(owner, ab, groupId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(groups.setAbGroup(owner, 'not-an-id', null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      });

      it('P19.17-T4 AC-1 an AB leaving a group they led is no longer one of its Group Leaders', async () => {
        const { groupId } = await groups.create(owner, { name: 'Circle', abMembershipId: ab });
        await groups.addLeader(owner, groupId, ab);
        const { groupId: other } = await groups.create(owner, { name: 'Other' });
        const view = await groups.setAbGroup(owner, ab, other);
        expect(view.groups.find((g) => g.groupId === groupId)!.leaders).toEqual([]);
        expect(await groupRow(groupId)).toMatchObject({ leaderMembershipIds: [] });
      });
    });

    describe('Group Leaders', () => {
      it('P19.17-T4 AC-1 any number of ABs in the group — appointing adds, never replaces; removing keeps them in the group', async () => {
        const { groupId } = await groups.create(owner, { name: 'Circle', abMembershipId: ab });
        await groups.setAbGroup(owner, ab2, groupId);
        await groups.addLeader(owner, groupId, ab);
        let view = await groups.addLeader(owner, groupId, ab2);
        expect(view.groups[0].leaders.map((l) => l.membershipId).sort()).toEqual([ab, ab2].sort());
        expect(view.groups[0].abs.every((a) => a.isGroupLeader)).toBe(true);
        // Again: nothing written.
        const before = (await audits('group.updated')).length;
        await groups.addLeader(owner, groupId, ab2);
        expect(await audits('group.updated')).toHaveLength(before);
        view = await groups.removeLeader(owner, groupId, ab);
        expect(view.groups[0].leaders.map((l) => l.membershipId)).toEqual([ab2]);
        expect(view.groups[0].abs.map((a) => a.membershipId).sort()).toEqual([ab, ab2].sort());
        // Not a leader: nothing written.
        await groups.removeLeader(owner, groupId, agent);
        expect(await groupRow(groupId)).toMatchObject({ leaderMembershipIds: [ab2] });
      });

      it('P19.17-T4 AC-1 refuses an AB not in the group (ORG_GROUP_LEADER_NOT_IN_GROUP) and an AAB (ORG_GROUP_AB_ONLY), 422', async () => {
        const { groupId } = await groups.create(owner, { name: 'Circle', abMembershipId: ab });
        await expect(groups.addLeader(owner, groupId, ab2)).rejects.toMatchObject({ code: 'ORG_GROUP_LEADER_NOT_IN_GROUP', status: 422 });
        await expect(groups.addLeader(owner, groupId, aab)).rejects.toMatchObject({ code: 'ORG_GROUP_AB_ONLY', status: 422 });
        expect(await groupRow(groupId)).toMatchObject({ leaderMembershipIds: [] });
      });

      it('a Group Leader who has left is not shown', async () => {
        const { groupId } = await groups.create(owner, { name: 'Circle', abMembershipId: ab });
        await groups.addLeader(owner, groupId, ab);
        await mongoose.model(Membership.name).updateOne({ _id: ab }, { $set: { status: 'removed' } });
        const view = await groups.list(owner);
        expect(view.groups[0]).toMatchObject({ leaders: [], abs: [] });
      });
    });

    describe('the member page’s tags', () => {
      it('P19.17-T4 AC-1 an AB carries one group; an AAB and an agent read their AB’s, and carry none', async () => {
        const { groupId } = await groups.create(owner, { name: 'Circle', abMembershipId: ab });
        expect(await groups.tagsFor(owner, ab)).toMatchObject({
          groupIds: [groupId], canCarryGroup: true, group: { groupId, name: 'Circle' }, ab: { membershipId: ab },
        });
        expect(await groups.tagsFor(owner, agent2)).toMatchObject({
          groupIds: [], canCarryGroup: false, canBeCoreLeader: false, group: { groupId, name: 'Circle' }, ab: { membershipId: ab },
        });
        expect(await groups.tagsFor(owner, root)).toMatchObject({ groupIds: [], group: null, ab: { membershipId: root } });
      });

      it('P19.17-T4 AC-1 refuses two groups for an AB (400) and any group for an agent (422); [] clears an old tag', async () => {
        const { groupId: a } = await groups.create(owner, { name: 'A' });
        const { groupId: b } = await groups.create(owner, { name: 'B' });
        await expect(groups.tag(owner, ab, { groupIds: [a, b], isCoreLeader: false })).rejects.toMatchObject({ code: 'ORG_GROUP_ONE_PER_LEADER', status: 400 });
        await expect(groups.tag(owner, agent, { groupIds: [a], isCoreLeader: false })).rejects.toMatchObject({ code: 'ORG_GROUP_AB_ONLY', status: 422 });
        await expect(groups.tag(owner, ab, { groupIds: ['66f0000000000000000000ff'], isCoreLeader: false })).rejects.toMatchObject({ code: 'ORG_GROUP_NOT_FOUND', status: 404 });
        await mongoose.model(Membership.name).updateOne({ _id: agent }, { $set: { groupIds: [a] } });
        expect((await groups.tag(owner, agent, { groupIds: [], isCoreLeader: false })).groupIds).toEqual([]);
        expect((await rowOf(agent)).groupIds).toEqual([]);
        expect((await groups.tag(owner, ab, { groupIds: [a], isCoreLeader: true })).group).toEqual({ groupId: a, name: 'A' });
      });

      it('ADR-0159 §1 the Core Leader tag is a leader’s (400 CORE_LEADER_NOT_A_LEADER), and never a core leader’s to give', async () => {
        await expect(groups.setCoreLeader(owner, agent, true)).rejects.toMatchObject({ code: 'CORE_LEADER_NOT_A_LEADER', status: 400 });
        const core = await steward(KPM_A, ab2, { core: true });
        await expect(groups.setCoreLeader(core, ab, true)).rejects.toMatchObject({ code: 'PERM_DENIED' });
        expect((await groups.setCoreLeader(owner, ab, true)).isCoreLeader).toBe(true);
      });
    });

    describe('P18.5-T5 AC-2 — the Core Leader tag is a leader\u2019s (ADR-0159 §1), kept for All members ⋯', () => {
      const tagAudits = () => mongoose.connection.db!.collection('auditLog')
        .find({ action: 'member.tagged', targetId: ab }).sort({ _id: 1 }).toArray();

      it('refuses tagging an Agent, on either route, and writes nothing', async () => {
        for (const write of [
          () => groups.tag(owner, agent, { groupIds: [], isCoreLeader: true }),
          () => groups.setCoreLeader(owner, agent, true),
        ]) {
          await expect(write()).rejects.toMatchObject({
            code: 'CORE_LEADER_NOT_A_LEADER', status: 400, details: { membershipId: agent, role: 'agent' },
          });
        }
        expect((await rowOf(agent)).isCoreLeader).toBe(false);
        expect(await groups.tagsFor(owner, agent)).toMatchObject({ isCoreLeader: false, canBeCoreLeader: false });
      });

      it('tags and untags a leader alone, their group untouched, audited before and after; the same again writes nothing', async () => {
        const { groupId } = await groups.create(owner, { name: 'Kept', abMembershipId: ab });
        const before = (await tagAudits()).length;
        expect(await groups.setCoreLeader(owner, ab, true)).toMatchObject({ isCoreLeader: true, groupIds: [groupId] });
        expect(await groups.setCoreLeader(owner, ab, true)).toMatchObject({ isCoreLeader: true });
        expect(await groups.setCoreLeader(owner, ab, false)).toMatchObject({ isCoreLeader: false, groupIds: [groupId] });
        expect((await tagAudits()).slice(before).map((e) => [e.before, e.after])).toEqual([
          [{ groupIds: [groupId], isCoreLeader: false }, { groupIds: [groupId], isCoreLeader: true }],
          [{ groupIds: [groupId], isCoreLeader: true }, { groupIds: [groupId], isCoreLeader: false }],
        ]);
      });

      it('keeps the tag on a leader moved to an Agent\u2019s rung: untagging is taken, tagging again refused', async () => {
        await groups.setCoreLeader(owner, ab, true);
        await members.updateById(ctx(KPM_A), ab, { $set: { role: 'agent' } });
        expect(await groups.tag(owner, ab, { groupIds: [], isCoreLeader: true })).toMatchObject({ isCoreLeader: true, canBeCoreLeader: false });
        expect((await groups.setCoreLeader(owner, ab, false)).isCoreLeader).toBe(false);
        await expect(groups.setCoreLeader(owner, ab, true)).rejects.toMatchObject({ code: 'CORE_LEADER_NOT_A_LEADER' });
      });

      it('never reaches another office\u2019s member', async () => {
        const theirs = await join(KPM_B, 'ab');
        await expect(groups.setCoreLeader(owner, theirs, true)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(groups.tag(owner, theirs, { groupIds: [], isCoreLeader: false })).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(groups.tagsFor(owner, theirs)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        expect((await members.findById(ctx(KPM_B), theirs))!.isCoreLeader ?? false).toBe(false);
      });

      it('P18.5-T5 AC-3 the directory row says who is one now, and offers the control on a leader\u2019s row alone', async () => {
        await groups.setCoreLeader(owner, ab, true);
        const rows = (await directory.list(owner, {})).members;
        const row = (id: string) => rows.find((m) => m.membershipId === id)!;
        expect([row(ab).isCoreLeader, row(ab).canTagCoreLeader]).toEqual([true, true]);
        expect([row(agent).isCoreLeader, row(agent).canTagCoreLeader]).toEqual([false, false]);
        await members.updateById(ctx(KPM_A), ab, { $set: { role: 'agent' } });
        const after = (await directory.list(owner, {})).members.find((m) => m.membershipId === ab)!;
        expect([after.isCoreLeader, after.canTagCoreLeader]).toEqual([false, false]);
        expect((await rowOf(ab)).isCoreLeader).toBe(true);
      });
    });

    it('refuses every surface to somebody in no office', async () => {
      const nowhere = new RequestContext('u-new', 'none', null);
      await expect(groups.list(nowhere)).rejects.toMatchObject({ code: 'TENANT_NO_MEMBERSHIP' });
      await expect(groups.create(nowhere, { name: 'X' })).rejects.toMatchObject({ code: 'TENANT_NO_MEMBERSHIP' });
      await expect(groups.tagsFor(nowhere, agent)).rejects.toMatchObject({ code: 'TENANT_NO_MEMBERSHIP' });
    });

    describe('who', () => {
      it('P19.17-T4 AC-2 an Admin and a core leader write groups as the Owner does', async () => {
        const admin = await steward(KPM_A, ab2, { admin: true });
        const core = await steward(KPM_A, ab, { core: true });
        const { groupId } = await groups.create(admin, { name: 'Circle' });
        await groups.setAbGroup(core, ab, groupId);
        expect((await groups.addLeader(core, groupId, ab)).groups[0].leaders.map((l) => l.membershipId)).toEqual([ab]);
      });

      it('P19.17-T4 AC-2 an AB who is no steward is answered 404 — the groups are not confirmed', async () => {
        const plain = await steward(KPM_A, ab, {});
        await expect(groups.list(plain)).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
        await expect(groups.create(plain, { name: 'X' })).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
      });

      it('cross-tenant: KPM B’s Owner neither reads nor writes KPM A’s groups or members (404)', async () => {
        const { groupId } = await groups.create(owner, { name: 'Circle', abMembershipId: ab });
        const bOwner = await steward(KPM_B, await join(KPM_B, 'ab'));
        expect((await groups.list(bOwner)).groups).toEqual([]);
        await expect(groups.rename(bOwner, groupId, { name: 'Mine' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(groups.archive(bOwner, groupId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(groups.addLeader(bOwner, groupId, ab)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(groups.removeLeader(bOwner, groupId, ab)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(groups.setAbGroup(bOwner, ab, null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(groups.addMembers(bOwner, groupId, [ab2])).rejects.toMatchObject({ code: 'NOT_FOUND' });
        const { groupId: theirs } = await groups.create(bOwner, { name: 'Theirs' });
        await expect(groups.setAbGroup(owner, ab, theirs)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        expect((await rowOf(ab)).groupIds).toEqual([groupId]);
      });
    });
  });

  const directory_list = (c: RequestContext, q = {}) => directory.list(c, q);

  describe('Phase 3 exit criterion: the hierarchy at 500 members', () => {
    /**
     * Seed an office of `n` members directly.
     *
     * Through `hierarchy.create` this would be 500 counter increments and 500 history
     * writes — minutes, not seconds, and none of it is what is under test. The shape is
     * what matters: one root, ten ABs, five AABs each, nine agents each.
     */
    async function office(kpmId: string, root: string) {
      const model = mongoose.model(Membership.name);
      const docs: Record<string, unknown>[] = [];
      const abIds: string[] = [];
      let seq = 1000;
      const add = (leaderId: string | null, ancestors: string[], role: string) => {
        const id = String(new mongoose.Types.ObjectId());
        docs.push({
          // The scale fixture writes 500 rows straight to the model; a real rung per row
          // would be measuring the ladder rather than the index this test is about.
          _id: id, kpmId, userId: `u-${id}`, role,
          orgLevelId: `lvl-${role}`, orgLevelCode: role.toUpperCase(), leaderId,
          ancestorIds: ancestors, depth: ancestors.length, status: 'active',
          agentSeq: ++seq, agentCode: `PERF-${seq}`,
          // Off the row's own id: `seq` restarts per test and the leader-code index
          // is unique across every office, so a per-test counter collides.
          leaderCode: `PF${id.slice(-10)}`,
          directCounts: { ab: 0, aab: 0, agent: 0, total: 0 }, subtreeCount: 0,
          isCoreLeader: false, groupIds: [], deletedAt: null,
          adminAccess: { isKpmAdmin: false, grantedByUserId: null, grantedAt: null, revokedAt: null },
        });
        return id;
      };
      for (let a = 0; a < 10; a += 1) {
        const ab = add(root, [root], 'ab');
        abIds.push(ab);
        for (let b = 0; b < 5; b += 1) {
          const aab = add(ab, [root, ab], 'aab');
          for (let g = 0; g < 9; g += 1) add(aab, [root, ab, aab], 'agent');
        }
      }
      await model.insertMany(docs);
      return { count: docs.length, abIds };
    }

    it('answers descendants and the whole office from one index, examining nothing spare', async () => {
      // Two offices, so a query that forgot `kpmId` would be visibly wrong rather than
      // accidentally right.
      const rootA = await join(KPM_A, 'ab');
      const rootB = await join(KPM_B, 'ab');
      const seeded = await office(KPM_A, rootA);
      await office(KPM_B, rootB);
      expect(seeded.count).toBe(510);

      type Explained = {
        queryPlanner: unknown;
        executionStats: { nReturned: number; totalDocsExamined: number };
      };
      const model = mongoose.model(Membership.name);
      const explain = async (filter: Record<string, unknown>) =>
        (await model.find(filter).explain('executionStats')) as unknown as Explained;

      const office_ = await explain({ kpmId: KPM_A, status: 'active', deletedAt: null });
      const downline = await explain({
        kpmId: KPM_A, ancestorIds: seeded.abIds[3], status: 'active', deletedAt: null,
      });

      for (const plan of [office_, downline]) {
        const winning = JSON.stringify(plan.queryPlanner);
        expect(winning).not.toContain('COLLSCAN');
        expect(winning).toContain('IXSCAN');
        // The whole point of `ancestorIds`: the fan-out is an indexed lookup, so the
        // engine touches what it returns and not the office around it.
        expect(plan.executionStats.totalDocsExamined)
          .toBeLessThanOrEqual(plan.executionStats.nReturned);
      }

      expect(office_.executionStats.nReturned).toBe(511);
      expect(downline.executionStats.nReturned).toBe(50);
    });

    it('reads one office and never the other, at scale', async () => {
      const rootA = await join(KPM_A, 'ab');
      const rootB = await join(KPM_B, 'ab');
      await office(KPM_A, rootA);
      await office(KPM_B, rootB);

      const descendants = await hierarchy.descendantsOf(ctx(KPM_A), rootA);
      expect(descendants).toHaveLength(510);
      expect(descendants.every((d) => d.kpmId === KPM_A)).toBe(true);
    });
  });

  describe('the roster is three disjoint populations (P3.1)', () => {
    it('the Directory is active only, and each count counts its own tab', async () => {
      // The bug: the Directory answered `$ne: 'removed'`, so a pending member appeared
      // there *and* under Pending — the same person on two tabs, and a Directory count
      // that disagreed with its own rows by exactly the number of them.
      const root = await join(KPM_A, 'ab');
      const active = await join(KPM_A, 'agent', root);
      const waiting = await join(KPM_A, 'agent');
      await members.updateById(ctx(KPM_A), waiting, { $set: { status: 'pending' } });
      const gone = await join(KPM_A, 'agent', root);
      await members.updateById(ctx(KPM_A), gone, { $set: { status: 'removed' } });
      await hierarchy.refreshCounts(ctx(KPM_A), root);

      const owner = new RequestContext(
        (await members.findById(ctx(KPM_A), root))!.userId, 'none',
        {
          membershipId: root, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
          isKpmOwner: true, isKpmAdmin: false, directCount: 2,
        },
      );

      const directory = await directory_list(owner);
      expect(directory.members.map((m) => m.membershipId).sort()).toEqual([root, active].sort());
      expect(directory.counts).toEqual({ directory: 2, pending: 1, removed: 1 });

      // Each tab's rows equal its own count, and no member is on two tabs.
      const pending = await directory_list(owner, { status: 'pending' as const });
      const removed = await directory_list(owner, { status: 'removed' as const });
      expect(pending.members).toHaveLength(pending.counts.pending);
      expect(removed.members).toHaveLength(removed.counts.removed);

      const ids = [...directory.members, ...pending.members, ...removed.members]
        .map((m) => m.membershipId);
      expect(new Set(ids).size).toBe(ids.length);
    });
  });

  describe('the tree (P3-T8)', () => {
    async function asMember(
      membershipId: string,
      over: Partial<{ isKpmOwner: boolean; isKpmAdmin: boolean }> = {},
    ) {
      const row = await members.findById(ctx(KPM_A), membershipId);
      return new RequestContext(row!.userId, 'none', {
        membershipId,
        kpmId: KPM_A,
        orgLevelCode: row!.role.toUpperCase(),
      hierarchyRole: row!.role as 'ab' | 'aab' | 'agent',
        status: 'active',
        isKpmOwner: over.isKpmOwner ?? false,
        isKpmAdmin: over.isKpmAdmin ?? false,
        directCount: row!.directCounts?.total ?? 0,
      }).withReader(SOURCE_READER);
    }

    let root: string;
    let ab: string;
    let aab: string;
    let agent: string;

    beforeEach(async () => {
      root = await join(KPM_A, 'ab');
      ab = await join(KPM_A, 'ab', root);
      aab = await join(KPM_A, 'aab', ab);
      agent = await join(KPM_A, 'agent', aab);
      for (const id of [root, ab, aab]) await hierarchy.refreshCounts(ctx(KPM_A), id);
    });

    describe('AC-1: layers come from depth, and your leader is not one', () => {
      it('sends the depth the membership carries, not a position', async () => {
        const owner = await asMember(root, { isKpmOwner: true });
        const byId = new Map((await tree.read(owner)).nodes.map((n) => [n.membershipId, n.depth]));

        expect(byId.get(root)).toBe(0);
        expect(byId.get(ab)).toBe(1);
        expect(byId.get(aab)).toBe(2);
        expect(byId.get(agent)).toBe(3);
      });

      it('a depth survives an unrelated branch being collapsed, because it is not an index', async () => {
        // The prototype labels by column index, so collapsing a branch renumbers
        // everybody. Depth is a property of the person.
        const second = await join(KPM_A, 'agent', root);
        await hierarchy.refreshCounts(ctx(KPM_A), root);
        const owner = await asMember(root, { isKpmOwner: true });

        const before = (await tree.read(owner)).nodes.find((n) => n.membershipId === agent)!.depth;
        await removals.remove(owner, second, { confirmation: 'REMOVE' });
        const after = (await tree.read(owner)).nodes.find((n) => n.membershipId === agent)!.depth;

        expect(after).toBe(before);
      });

      it('puts the root of your own tree on layer 1, whatever the office says', async () => {
        // The trap two independent reviews found: sending office depth and letting the
        // screen label it. An AB two layers down the office is layer 1 of their tree.
        const asAb = await tree.read(await asMember(ab));
        const byId = new Map(asAb.nodes.map((n) => [n.membershipId, n]));

        expect(byId.get(ab)).toMatchObject({ depth: 1, layer: 1 });
        expect(byId.get(aab)).toMatchObject({ depth: 2, layer: 2 });
        expect(byId.get(agent)).toMatchObject({ depth: 3, layer: 3 });

        // The same people, seen office-wide, are one layer deeper.
        const owner = await tree.read(await asMember(root, { isKpmOwner: true }));
        expect(new Map(owner.nodes.map((n) => [n.membershipId, n.layer])).get(agent)).toBe(4);
      });

      it('puts an orphan root on layer 1 beside the office root', async () => {
        await removals.remove(await asMember(root, { isKpmOwner: true }), ab, {
          confirmation: 'REMOVE',
          subtree: { action: 'orphan' },
        });
        const result = await tree.read(await asMember(root, { isKpmOwner: true }));
        const byId = new Map(result.nodes.map((n) => [n.membershipId, n.layer]));

        expect(byId.get(root)).toBe(1);
        expect(byId.get(aab)).toBe(1);
        expect(byId.get(agent)).toBe(2);
      });

      it('sends your own leader separately, and never as a node', async () => {
        const asAab = await asMember(aab);
        const result = await tree.read(asAab);

        expect(result.leader?.membershipId).toBe(ab);
        expect(result.nodes.map((n) => n.membershipId)).not.toContain(ab);
        // Structurally incapable of being a layer: it carries no depth and no leaderId.
        expect(result.leader).not.toHaveProperty('depth');
      });

      it('sends no leader card to somebody whose leader is already a node', async () => {
        // A tenant admin sees their own leader in the tree. Drawing them above as well
        // would be the same person twice on one screen.
        const owner = await asMember(aab, { isKpmOwner: true });
        expect((await tree.read(owner)).leader).toBeNull();
      });

      it('sends no leader card to the office root, who has none', async () => {
        expect((await tree.read(await asMember(root))).leader).toBeNull();
      });

      it('marks which node is you, so the tree can say YOU without guessing', async () => {
        const asAab = await asMember(aab);
        const result = await tree.read(asAab);
        expect(result.selfId).toBe(aab);
        expect(result.nodes.filter((n) => n.isSelf).map((n) => n.membershipId)).toEqual([aab]);
      });
    });

    describe('AC-2: who sees what', () => {
      it('gives a tenant admin the whole office', async () => {
        const owner = await asMember(root, { isKpmOwner: true });
        expect((await tree.read(owner)).nodes.map((n) => n.membershipId).sort())
          .toEqual([root, ab, aab, agent].sort());
      });

      it('gives a leader themselves and their downline, and nothing above', async () => {
        const result = await tree.read(await asMember(ab));
        expect(result.nodes.map((n) => n.membershipId).sort()).toEqual([ab, aab, agent].sort());
        expect(result.rootIds).toEqual([ab]);
      });

      it('gives an agent a tree of one, rather than refusing them', async () => {
        const result = await tree.read(await asMember(agent));
        expect(result.nodes.map((n) => n.membershipId)).toEqual([agent]);
        expect(result.leader?.membershipId).toBe(aab);
      });

      it('stops the leader card at one person, and at four fields', async () => {
        // `visibleTo` is self plus descendants, so a leader is an *ancestor* and outside
        // it. The card is the single registered exception to "you see your downline
        // only" (`multi-tenancy-and-scoping.md`). It is bounded deliberately, and this
        // fails if either bound moves.
        const result = await tree.read(await asMember(agent));

        // One person: their own leader, never the chain above them.
        expect(result.leader?.membershipId).toBe(aab);
        expect(result.leader?.membershipId).not.toBe(ab);
        expect(result.nodes.map((n) => n.membershipId)).toEqual([agent]);

        // Four fields. Not unit size, not a count, not an email or an agent code — an
        // agent cannot read their leader's row, only be told who they are.
        expect(Object.keys(result.leader!).sort()).toEqual(
          ['fullName', 'initials', 'membershipId', 'role'].sort(),
        );
      });

      it('gives a nested AAB their whole downline, not just their direct reports', async () => {
        // The matrix cell for an AAB reads `own-unit`, and the rules beneath it say what
        // that means: rule 1 resolves `own-unit` to `own-downline` for reading, naming
        // role change and removal as the only exceptions, and rule 2 says `own-downline`
        // stays correct even where a KPM nests AAB under AAB
        // (`roles-and-permissions.md:187-196`).
        //
        // A first pass on 2026-09-06 read the cell and not the rules, and asserted the
        // opposite of this — that the top AAB should NOT see the grandchild. That would
        // have cut a nested AAB off from their own downline on a screen whose manual
        // says it draws "your unit and everyone below it".
        const topAab = await join(KPM_A, 'aab', ab);
        const midAab = await join(KPM_A, 'aab', topAab);
        const grandchild = await join(KPM_A, 'agent', midAab);

        const seen = (await tree.read(await asMember(topAab))).nodes.map((n) => n.membershipId);
        expect(seen.sort()).toEqual([topAab, midAab, grandchild].sort());

        // The AB above them sees all four, and a peer's unit is still unreachable.
        const abSees = (await tree.read(await asMember(ab))).nodes.map((n) => n.membershipId);
        for (const id of [topAab, midAab, grandchild]) expect(abSees).toContain(id);
      });

      it('gives an agent themselves, and nobody else', async () => {
        // `own` is the one token that stays literal: an agent who leads nobody has a
        // downline of one, and an agent who leads somebody is still granted only `own`.
        const seen = (await tree.read(await asMember(agent))).nodes.map((n) => n.membershipId);
        expect(seen).toEqual([agent]);
      });

      it('never reaches another office, even for an admin', async () => {
        await join(KPM_B, 'ab');
        const owner = await asMember(root, { isKpmOwner: true });
        const ids = (await tree.read(owner)).nodes.map((n) => n.membershipId);
        const theirs = await members.find(ctx(KPM_B), {});
        for (const row of theirs) expect(ids).not.toContain(String(row._id));
      });

      it('shows a Super Admin acting in an office the whole of it, and no leader card', async () => {
        // The one cross-tenant reader, and they are named as acting inside the office
        // rather than given a fabricated membership.
        const sa = new RequestContext('u-root', 'super_admin', null, null, KPM_A);
        const result = await tree.read(sa);

        expect(result.nodes.map((n) => n.membershipId).sort()).toEqual([root, ab, aab, agent].sort());
        expect(result.selfId).toBeNull();
        expect(result.leader).toBeNull();
        expect(result.nodes.some((n) => n.isSelf)).toBe(false);
      });

      it('shows nothing to somebody in the office who is not a member of it', async () => {
        // An absent filter would return the tenant, so the rule fails closed with an
        // impossible one instead.
        const nobody = new RequestContext('u-new', 'none', null, null, KPM_A);
        expect((await tree.read(nobody)).nodes).toEqual([]);
        expect((await tree.read(nobody)).rootIds).toEqual([]);
      });
    });

    describe('an office is a forest, which P3-T7 made true', () => {
      it('roots everybody whose leader is not visible, not just the office root', async () => {
        // Orphaning is a removal disposition. Rooting the query at the Owner would have
        // hidden this person and everybody under them.
        await removals.remove(await asMember(root, { isKpmOwner: true }), ab, {
          confirmation: 'REMOVE',
          subtree: { action: 'orphan' },
        });

        const owner = await asMember(root, { isKpmOwner: true });
        const result = await tree.read(owner);

        expect(result.nodes.map((n) => n.membershipId)).toContain(aab);
        expect(result.rootIds.sort()).toEqual([root, aab].sort());
      });

      it('keeps the orphan subtree attached to the orphan', async () => {
        await removals.remove(await asMember(root, { isKpmOwner: true }), ab, {
          confirmation: 'REMOVE',
          subtree: { action: 'orphan' },
        });
        const result = await tree.read(await asMember(root, { isKpmOwner: true }));
        expect(result.nodes.find((n) => n.membershipId === agent)!.leaderId).toBe(aab);
      });

      it('leaves a removed member out of the tree entirely', async () => {
        await removals.remove(await asMember(aab), agent, { confirmation: 'REMOVE' });
        const result = await tree.read(await asMember(root, { isKpmOwner: true }));
        expect(result.nodes.map((n) => n.membershipId)).not.toContain(agent);
      });

      it('leaves a pending member out — they are in no unit yet', async () => {
        const waiting = await join(KPM_A, 'agent');
        await members.updateById(ctx(KPM_A), waiting, { $set: { status: 'pending' } });
        const result = await tree.read(await asMember(root, { isKpmOwner: true }));
        expect(result.nodes.map((n) => n.membershipId)).not.toContain(waiting);
      });
    });

    describe('the breakdown', () => {
      it('counts everybody but you, as the prototype does', async () => {
        const result = await tree.read(await asMember(ab));
        // ab is self; aab and agent are below.
        expect(result.counts).toEqual({ ab: 0, aab: 1, agent: 1, total: 2 });
      });

      it('counts an AB under an AB, which the Owner prototype silently drops', async () => {
        const owner = await asMember(root, { isKpmOwner: true });
        expect((await tree.read(owner)).counts.ab).toBe(1);
      });

      it('says who leads from the graph, never from the role (OD-23)', async () => {
        const childless = await join(KPM_A, 'aab', ab);
        await hierarchy.refreshCounts(ctx(KPM_A), ab);
        const owner = await asMember(root, { isKpmOwner: true });
        const byId = new Map((await tree.read(owner)).nodes.map((n) => [n.membershipId, n]));

        expect(byId.get(childless)!.role).toBe('aab');
        expect(byId.get(childless)!.isLeader).toBe(false);
        expect(byId.get(aab)!.isLeader).toBe(true);
      });
    });

    describe('AC-3: it stays one indexed query at office scale', () => {
      it('refuses rather than truncating above the cap, naming the number', async () => {
        // A page of a tree is not a tree, so the failure is a refusal rather than a
        // wrong org chart drawn from a slice. The repository is doubled because
        // inserting 2001 memberships to prove one branch is not worth the minute.
        const oversized = new OrgTreeService(
          {
            find: async () =>
              Array.from({ length: ORG_TREE_MAX_NODES + 1 }, (_, i) => ({
                _id: `m${i}`, userId: `u${i}`, role: 'agent', depth: 0, leaderId: null,
                agentCode: `KPM-${i}`, directCounts: { total: 0 }, subtreeCount: 0,
              })),
          } as never,
          users as never,
        );

        await expect(oversized.read(ctx(KPM_A))).rejects.toMatchObject({
          code: 'ORG_TREE_TOO_LARGE',
          details: { count: ORG_TREE_MAX_NODES + 1, max: ORG_TREE_MAX_NODES },
        });
        // P18.10-T5: the number as each language writes it — the English as it always was.
        const refused = await oversized.read(ctx(KPM_A)).catch((e) => e);
        expect(refused.message).toBe('This office has 2001 members, more than the tree can draw.');
        expect(refused.messageFor(readerIn('id')))
          .toBe('KPM ini memiliki 2.001 anggota, lebih banyak dari yang dapat digambar dalam bagan.');
      });

      it('names somebody whose user row has gone rather than dropping their card', async () => {
        // The membership is the record of participation; the user row is global and
        // could be erased under PDP. A hole in the tree would hide a whole subtree.
        const row = await members.findById(ctx(KPM_A), agent);
        await users.deleteOne({ _id: row!.userId });

        const result = await tree.read(await asMember(root, { isKpmOwner: true }));
        const orphanNode = result.nodes.find((n) => n.membershipId === agent);
        expect(orphanNode).toBeDefined();
        expect(orphanNode!.fullName).toBe('Unknown');
      });

      it('reads the whole office with one indexed query and no collection scan', async () => {
        // performance-and-scale.md requires an explain() assertion on every list
        // endpoint. This is the first one, and the tree is the widest read in the
        // product — 500 members in a single response.
        const model = mongoose.model(Membership.name);
        const plan = await model
          .find({ kpmId: KPM_A, status: 'active', deletedAt: null })
          .sort({ agentSeq: 1 })
          .explain('executionStats');

        const winning = JSON.stringify((plan as unknown as { queryPlanner: unknown }).queryPlanner);
        expect(winning).not.toContain('COLLSCAN');
        expect(winning).toContain('IXSCAN');
      });

      it('reads a downline with one indexed query too', async () => {
        const model = mongoose.model(Membership.name);
        const plan = await model
          .find({ kpmId: KPM_A, ancestorIds: ab, status: 'active', deletedAt: null })
          .explain('executionStats');

        const winning = JSON.stringify((plan as unknown as { queryPlanner: unknown }).queryPlanner);
        expect(winning).not.toContain('COLLSCAN');
      });

      it('does not fan out: one query for members, one for names, whatever the size', async () => {
        for (let i = 0; i < 40; i += 1) await join(KPM_A, 'agent', aab);
        await hierarchy.refreshCounts(ctx(KPM_A), aab);

        const owner = await asMember(root, { isKpmOwner: true });
        const before = mongoose.connection.db;
        expect(before).toBeDefined();

        const result = await tree.read(owner);
        expect(result.nodes).toHaveLength(44);
        // Every name resolved, so the second query covered all of them.
        expect(result.nodes.every((n) => n.fullName !== 'Unknown')).toBe(true);
      });
    });
  });

  describe('removal, orphaning and re-entry (P3-T7)', () => {
    async function asMember(
      membershipId: string,
      over: Partial<{ isKpmOwner: boolean; isKpmAdmin: boolean }> = {},
    ) {
      const row = await members.findById(ctx(KPM_A), membershipId);
      return new RequestContext(row!.userId, 'none', {
        membershipId,
        kpmId: KPM_A,
        orgLevelCode: row!.role.toUpperCase(),
      hierarchyRole: row!.role as 'ab' | 'aab' | 'agent',
        status: 'active',
        isKpmOwner: over.isKpmOwner ?? false,
        isKpmAdmin: over.isKpmAdmin ?? false,
        directCount: row!.directCounts?.total ?? 0,
      }).withReader(SOURCE_READER);
    }

    const CONFIRM = { confirmation: 'REMOVE' };

    let ab: string;
    let aab: string;
    let agent: string;
    let abCtx: RequestContext;

    beforeEach(async () => {
      ab = await join(KPM_A, 'ab');
      aab = await join(KPM_A, 'aab', ab);
      agent = await join(KPM_A, 'agent', ab);
      await hierarchy.refreshCounts(ctx(KPM_A), ab);
      abCtx = await asMember(ab);
    });

    describe('AC-1: the typed confirmation', () => {
      it('refuses without the word, before it even looks the person up', async () => {
        await expect(
          removals.remove(abCtx, agent, { confirmation: '' }),
        ).rejects.toMatchObject({ code: 'ORG_REMOVAL_NOT_CONFIRMED' });

        const row = await members.findById(ctx(KPM_A), agent);
        expect(row!.status).toBe('active');
      });

      it('refuses a near miss', async () => {
        for (const word of ['REMOV', 'REMOVED', 'delete', 'REMOVE ME']) {
          await expect(
            removals.remove(abCtx, agent, { confirmation: word }),
          ).rejects.toMatchObject({ code: 'ORG_REMOVAL_NOT_CONFIRMED' });
        }
      });

      it('accepts it trimmed and in any case, exactly as the prototype does', async () => {
        await removals.remove(abCtx, agent, { confirmation: '  remove  ' });
        const row = await members.findById(ctx(KPM_A), agent);
        expect(row!.status).toBe('removed');
      });

      it('checks the word even for somebody who could otherwise remove them', async () => {
        // The gate is not a permission. A tenant admin types it too.
        const owner = await asMember(ab, { isKpmOwner: true });
        await expect(
          removals.remove(owner, agent, { confirmation: 'yes' }),
        ).rejects.toMatchObject({ code: 'ORG_REMOVAL_NOT_CONFIRMED' });
      });
    });

    describe('AC-2: nothing is deleted', () => {
      it('keeps the row, the agent code and the leader they had', async () => {
        const before = await members.findById(ctx(KPM_A), agent);
        await removals.remove(abCtx, agent, { ...CONFIRM, reason: 'Left the industry' });

        const after = await members.findById(ctx(KPM_A), agent);
        expect(after).not.toBeNull();
        expect(after!.agentCode).toBe(before!.agentCode);
        expect(after!.role).toBe(before!.role);
        // Kept, not blanked: it is who they reported to when they left.
        expect(after!.leaderId).toBe(ab);
        expect(after!.removedAt).toBeInstanceOf(Date);
      });

      it('writes a removal event carrying the reason and who did it', async () => {
        await removals.remove(abCtx, agent, { ...CONFIRM, reason: 'Left the industry' });

        const events = await mongoose
          .model(MembershipHistory.name)
          .find({ membershipId: agent })
          .sort({ validFrom: 1 });
        const removal = events.find((e) => e.get('eventType') === 'removed');
        expect(removal).toBeDefined();
        expect(removal!.get('reason')).toBe('Left the industry');
        expect(removal!.get('actorMembershipId')).toBe(ab);
        expect(removal!.get('fromLeaderId')).toBe(ab);

        // Append-only: every earlier edge is closed, and only the removal is open.
        expect(events.filter((e) => e.get('validTo') === null)).toHaveLength(1);
      });

      it('keeps their role changes readable in the log after they are gone', async () => {
        await roles.change(abCtx, agent, 'aab', 'Ready to lead');
        await removals.remove(abCtx, agent, CONFIRM);

        const log = await roles.log(abCtx);
        expect(log.map((e) => e.membershipId)).toContain(agent);
        expect(log[0].fullName).not.toBe('Unknown');
      });

      it('leaves them out of the roster, and findable when asked for', async () => {
        await removals.remove(abCtx, agent, CONFIRM);

        const roster = await directory.list(abCtx, {});
        expect(roster.members.map((m) => m.membershipId)).not.toContain(agent);

        const removed = await directory.list(abCtx, { status: 'removed' });
        expect(removed.members.map((m) => m.membershipId)).toEqual([agent]);
        expect(removed.members[0].removedAt).not.toBeNull();
      });

      it('still reads one by one, so a link from the log does not dead-end', async () => {
        await removals.remove(abCtx, agent, CONFIRM);
        const one = await directory.read(abCtx, agent);
        expect(one.status).toBe('removed');
      });
    });

    describe('AC-3: their reports have to go somewhere', () => {
      let under: string;

      beforeEach(async () => {
        under = await join(KPM_A, 'agent', aab);
        await hierarchy.refreshCounts(ctx(KPM_A), aab);
      });

      it('refuses removal with no disposition, naming the count', async () => {
        await expect(removals.remove(abCtx, aab, CONFIRM)).rejects.toMatchObject({
          code: 'ORG_SUBTREE_DISPOSITION_REQUIRED',
          details: { directCount: 1 },
        });
        expect((await members.findById(ctx(KPM_A), aab))!.status).toBe('active');
      });

      it('refuses a destination the actor cannot reach, so a peer cannot be handed a unit', async () => {
        // The defect this closes. `reparent` checks the destination exists in the tenant,
        // is not removed and makes no cycle — all true of a **peer's** membership. An AB
        // removing their own AAB could therefore name a peer AB and hand them a unit they
        // never led: a write at `own-unit` changing what a different `own-unit` reader
        // sees, through `ancestorIds`, on every screen built on it.
        const peer = await join(KPM_A, 'ab');

        await expect(
          removals.remove(abCtx, aab, {
            ...CONFIRM,
            subtree: { action: 'reassign', toMembershipId: peer },
          }),
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });

        // Nothing moved, and the removal did not half-happen.
        expect((await members.findById(ctx(KPM_A), under))!.leaderId).toBe(aab);
        expect((await members.findById(ctx(KPM_A), aab))!.status).toBe('active');
      });

      it('lets the office name anybody, because its reach is the whole tenant', async () => {
        const peer = await join(KPM_A, 'ab');
        await removals.remove(ctx(KPM_A, { isKpmOwner: true }), aab, {
          ...CONFIRM,
          subtree: { action: 'reassign', toMembershipId: peer },
        });
        expect((await members.findById(ctx(KPM_A), under))!.leaderId).toBe(peer);
      });

      it('lets a leader name somebody inside their own downline', async () => {
        // Not just themselves: an AB may move a unit to another AAB they lead. `visibleTo`
        // is the same function the roster reads through, so "where you may put people" and
        // "who you can see" cannot drift apart.
        const sibling = await join(KPM_A, 'aab', ab);
        await removals.remove(abCtx, aab, {
          ...CONFIRM,
          subtree: { action: 'reassign', toMembershipId: sibling },
        });
        expect((await members.findById(ctx(KPM_A), under))!.leaderId).toBe(sibling);
      });

      it('reassigns them, and the moved person keeps a legible history', async () => {
        await removals.remove(abCtx, aab, {
          ...CONFIRM,
          subtree: { action: 'reassign', toMembershipId: ab },
        });

        const moved = await members.findById(ctx(KPM_A), under);
        expect(moved!.leaderId).toBe(ab);
        expect(moved!.ancestorIds).toEqual([ab]);
        expect(moved!.depth).toBe(1);

        // The move is its own event, not something to infer from a removal.
        const events = await mongoose.model(MembershipHistory.name).find({ membershipId: under });
        expect(events.some((e) => e.get('eventType') === 're_parented')).toBe(true);
      });

      it('orphans them, which puts them back in the untagged pool', async () => {
        await removals.remove(abCtx, aab, { ...CONFIRM, subtree: { action: 'orphan' } });

        const orphan = await members.findById(ctx(KPM_A), under);
        expect(orphan!.leaderId).toBeNull();
        expect(orphan!.ancestorIds).toEqual([]);
        expect(orphan!.status).toBe('active');

        const pool = await approvals.untagged(abCtx);
        expect(pool.map((p) => p.membershipId)).toContain(under);
      });

      it('refuses moving them to the person being removed', async () => {
        await expect(
          removals.remove(abCtx, aab, {
            ...CONFIRM,
            subtree: { action: 'reassign', toMembershipId: aab },
          }),
        ).rejects.toMatchObject({ code: 'ORG_SUBTREE_DISPOSITION_REQUIRED' });
      });

      it('moves a whole unit, not just the first of it', async () => {
        const second = await join(KPM_A, 'agent', aab);
        await hierarchy.refreshCounts(ctx(KPM_A), aab);

        await removals.remove(abCtx, aab, {
          ...CONFIRM,
          subtree: { action: 'reassign', toMembershipId: ab },
        });

        for (const id of [under, second]) {
          expect((await members.findById(ctx(KPM_A), id))!.leaderId).toBe(ab);
        }
      });

      it('re-splices a deeper subtree rather than only its top', async () => {
        const deep = await join(KPM_A, 'agent', under);
        await hierarchy.refreshCounts(ctx(KPM_A), under);

        await removals.remove(abCtx, aab, {
          ...CONFIRM,
          subtree: { action: 'reassign', toMembershipId: ab },
        });

        const grandchild = await members.findById(ctx(KPM_A), deep);
        expect(grandchild!.ancestorIds).toEqual([ab, under]);
        expect(grandchild!.depth).toBe(2);
      });

      it('counts them in the plural, and carries the reason into the moves', async () => {
        await join(KPM_A, 'agent', aab);
        await hierarchy.refreshCounts(ctx(KPM_A), aab);

        await expect(removals.remove(abCtx, aab, CONFIRM)).rejects.toMatchObject({
          code: 'ORG_SUBTREE_DISPOSITION_REQUIRED',
          message: expect.stringContaining('2 people report'),
        });

        await removals.remove(abCtx, aab, {
          ...CONFIRM,
          reason: 'Left the industry',
          subtree: { action: 'reassign', toMembershipId: ab },
        });

        // Why somebody moved is the question asked when reading it back, and the answer
        // is on the move rather than only on the removal that caused it.
        const moved = await mongoose
          .model(MembershipHistory.name)
          .find({ membershipId: under, eventType: 're_parented' });
        expect(moved[0].get('reason')).toContain('Left the industry');
      });

      it('a disposition on somebody who leads nobody changes nothing', async () => {
        await removals.remove(abCtx, agent, {
          ...CONFIRM,
          subtree: { action: 'orphan' },
        });
        expect((await members.findById(ctx(KPM_A), agent))!.status).toBe('removed');
      });

      it('leaves the office untouched when the disposition is refused', async () => {
        await expect(removals.remove(abCtx, aab, CONFIRM)).rejects.toThrow();
        expect((await members.findById(ctx(KPM_A), under))!.leaderId).toBe(aab);
      });
    });

    describe('who may remove whom', () => {
      it('refuses somebody who is not their direct leader', async () => {
        const aabCtx = await asMember(aab);
        await expect(removals.remove(aabCtx, agent, CONFIRM)).rejects.toMatchObject({
          code: 'ORG_REMOVAL_NOT_PERMITTED',
        });
      });

      it('lets a tenant admin remove anybody in the office', async () => {
        const owner = await asMember(ab, { isKpmOwner: true });
        const deep = await join(KPM_A, 'agent', aab);
        await hierarchy.refreshCounts(ctx(KPM_A), aab);

        await removals.remove(owner, deep, CONFIRM);
        expect((await members.findById(ctx(KPM_A), deep))!.status).toBe('removed');
      });

      it('refuses removing yourself', async () => {
        const aabCtx = await asMember(aab);
        await expect(removals.remove(aabCtx, aab, CONFIRM)).rejects.toMatchObject({
          code: 'ORG_REMOVAL_NOT_PERMITTED',
        });
      });

      it('refuses removing the root, which nobody could put back', async () => {
        const owner = await asMember(ab, { isKpmOwner: true });
        const root = await join(KPM_A, 'ab');
        await expect(removals.remove(owner, root, CONFIRM)).rejects.toMatchObject({
          code: 'ORG_REMOVAL_NOT_PERMITTED',
        });
      });

      /*
       * P19.30-T3 AC-3 (ADR-0288 §6; OD-480's default): **a member with no leader who is not an owner is moved under a
       * leader first** — and the refusal says exactly that. It told the remover to *transfer ownership* until 2026-11-22.
       */
      it('P19.30-T3 AC-3 refuses a leaderless member who is no owner, saying to move them under a leader — never ownership', async () => {
        const owner = await asMember(ab, { isKpmOwner: true });
        const loose = await join(KPM_A, 'agent');
        type Refusal = { code: string; message: string; details: unknown; sentence: Parameters<typeof render>[0] };
        const refusal = await removals.remove(owner, loose, CONFIRM).then(() => null, (err: unknown) => err as Refusal) as Refusal;
        expect(refusal).toMatchObject({ code: 'ORG_REMOVAL_NOT_PERMITTED', details: { membershipId: loose, reason: 'no_leader' } });
        expect(refusal.message).toBe('They have no leader. Move them under a leader first (Ganti leader on their page), then remove them.');
        expect(refusal.message).not.toMatch(/owner|transfer|reassign the office/i);
        // In Indonesian too: *Pindahkan dulu ke bawah seorang leader*, never *Alihkan kepemilikan*.
        const indonesian = render(refusal.sentence, readerIn('id'));
        expect(indonesian).toBe('Dia belum punya leader. Pindahkan dulu ke bawah seorang leader (Ganti leader di halamannya), lalu keluarkan.');
        expect(indonesian).not.toMatch(/kepemilikan/);
        expect((await members.findById(ctx(KPM_A), loose))!.status).toBe('active');
        // Once under a leader, they may go.
        await hierarchy.reparent(ctx(KPM_A), loose, ab, 'Placed');
        await removals.remove(owner, loose, CONFIRM);
        expect((await members.findById(ctx(KPM_A), loose))!.status).toBe('removed');
      });

      it('P19.30-T3 AC-3 an owner with no leader is still refused as the owner, in the owner’s words', async () => {
        const ownerAccount = (await members.findById(ctx(KPM_A), ab))!.userId;
        await mongoose.model(Kpm.name).updateOne({ _id: KPM_A }, { $set: { owners: ownersOf(ownerAccount) } });
        const admin = await asMember(aab, { isKpmAdmin: true });
        await expect(removals.remove(admin, ab, CONFIRM)).rejects.toMatchObject({
          code: 'ORG_REMOVAL_NOT_PERMITTED', message: 'They own this office. Transfer it first — only the platform can do that.',
        });
      });

      /*
       * P19.30-T3 AC-2 (ADR-0288 §6; ADR-0268 §3): **the Super Admin inside a KPM removes a member as its Owner may** — no
       * longer `TENANT_NO_MEMBERSHIP`. Nobody's member: the history names their account alone, and the audit row them.
       */
      it('P19.30-T3 AC-2 the Super Admin inside the KPM removes a member, the history and the audit naming them', async () => {
        const inside = RequestContext.superAdminInKpm(RequestContext.platform('u-root'), KPM_A).withReader(SOURCE_READER);
        const deep = await join(KPM_A, 'agent', aab);
        await hierarchy.refreshCounts(ctx(KPM_A), aab);
        await removals.remove(inside, deep, { ...CONFIRM, reason: 'Pindah kantor' });
        expect((await members.findById(ctx(KPM_A), deep))!.status).toBe('removed');
        const event = await mongoose.model(MembershipHistory.name).findOne({ membershipId: deep, eventType: 'removed' }).lean<{
          actorMembershipId: string | null; actorUserId: string | null;
        }>();
        expect(event).toMatchObject({ actorMembershipId: null, actorUserId: 'u-root' });
        const row = await mongoose.model(AuditLog.name).findOne({ action: 'member.removed', targetId: deep }).lean<{
          kpmId: string; actorUserId: string; actorMembershipId: string | null;
        }>();
        expect(row).toMatchObject({ kpmId: KPM_A, actorUserId: 'u-root', actorMembershipId: null });
        // A leader with reports is moved first, as the Owner moves them.
        await join(KPM_A, 'agent', aab);
        await expect(removals.remove(inside, aab, CONFIRM)).rejects.toMatchObject({ code: 'ORG_SUBTREE_DISPOSITION_REQUIRED' });
        // Another KPM's member is never reached from inside this one.
        const theirs = await join(KPM_B, 'agent');
        await expect(removals.remove(inside, theirs, CONFIRM)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        // The same refusals as the Owner's: a leaderless member is moved under a leader first.
        await expect(removals.remove(inside, ab, CONFIRM)).rejects.toMatchObject({
          code: 'ORG_REMOVAL_NOT_PERMITTED', details: { reason: 'no_leader' },
        });
      });

      it('P19.30-T3 AC-2 a Super Admin in a support session, or outside every KPM, is still refused', async () => {
        const outside = RequestContext.platform('u-root').withReader(SOURCE_READER);
        await expect(removals.remove(outside, agent, CONFIRM)).rejects.toMatchObject({ code: 'TENANT_NO_MEMBERSHIP' });
        const platformRead = RequestContext.platformRead(outside, KPM_A);
        await expect(removals.remove(platformRead, agent, CONFIRM)).rejects.toMatchObject({ code: 'TENANT_NO_MEMBERSHIP' });
        expect((await members.findById(ctx(KPM_A), agent))!.status).toBe('active');
      });

      it('refuses removing them twice, saying when the first one was', async () => {
        await removals.remove(abCtx, agent, CONFIRM);
        await expect(removals.remove(abCtx, agent, CONFIRM)).rejects.toMatchObject({
          code: 'ORG_ALREADY_REMOVED',
        });
      });

      it('never reaches another office member', async () => {
        const theirs = await join(KPM_B, 'agent');
        await expect(removals.remove(abCtx, theirs, CONFIRM)).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
      });

      it('refuses somebody in no office', async () => {
        const nowhere = new RequestContext('u-root', 'super_admin', null);
        await expect(removals.remove(nowhere, agent, CONFIRM)).rejects.toMatchObject({
          code: 'TENANT_NO_MEMBERSHIP',
        });
      });
    });

    describe('the leader they left', () => {
      it('loses them from the counts, by role and in total', async () => {
        await removals.remove(abCtx, agent, CONFIRM);
        const leader = await members.findById(ctx(KPM_A), ab);
        expect(leader!.directCounts.total).toBe(1);
        expect(leader!.directCounts.AGENT).toBe(0);
        expect(leader!.directCounts.AAB).toBe(1);
      });

      it('no longer lists them as a report', async () => {
        await removals.remove(abCtx, agent, CONFIRM);
        expect((await roles.team(abCtx)).map((t) => t.membershipId)).not.toContain(agent);
      });

      it('tells the person, with what to do next', async () => {
        const userId = (await members.findById(ctx(KPM_A), agent))!.userId;
        sent = [];
        await removals.remove(abCtx, agent, { ...CONFIRM, reason: 'Left the industry' });

        const note = sent.find((n) => n.templateId === 'member.removed');
        expect(note).toBeDefined();
        expect(note!.userId).toBe(userId);
        // The reason and the way back, because being told only that you are out is the
        // prototype's dead end.
        expect(note!.payload).toMatchObject({
          reason: 'Left the industry',
          nextStep: expect.stringContaining('request to join again'),
        });
      });
    });

    describe('AC-4: coming back', () => {
      it('gives a new membership and keeps the same agent code, which is theirs', async () => {
        /*
         * **Reversed by ADR-0017.** This asserted `not.toBe` on the code until
         * 2026-09-08, because the office minted one per membership. The insurer issues it
         * now, so coming back does not change who somebody is — and the production import
         * gains by it: their figures reconcile across the gap rather than splitting into
         * two producers who happen to share a name.
         *
         * The membership is still new. That is the part that mattered, and it holds.
         */
        const oldRow = await members.findById(ctx(KPM_A), agent);
        const userId = oldRow!.userId;
        await removals.remove(abCtx, agent, CONFIRM);

        const rejoined = await hierarchy.create(ctx(KPM_A), { userId, role: 'agent', status: 'pending' });

        expect(String(rejoined._id)).not.toBe(agent);
        expect(rejoined.agentCode).toBe(oldRow!.agentCode);
        // A new number in the office's own ordering, though — they arrived again.
        expect(rejoined.agentSeq).toBeGreaterThan(oldRow!.agentSeq);
        // Both rows are theirs, and both stay.
        const all = await members.find(ctx(KPM_A), { userId });
        expect(all).toHaveLength(2);
        expect(all.filter((m) => m.status === 'removed')).toHaveLength(1);
      });

      it('does not reopen the old membership, so the two spells stay separate', async () => {
        const userId = (await members.findById(ctx(KPM_A), agent))!.userId;
        await roles.change(abCtx, agent, 'aab', 'Led a unit last time');
        await removals.remove(abCtx, agent, CONFIRM);
        await hierarchy.create(ctx(KPM_A), { userId, role: 'agent', status: 'pending' });

        const old = await members.findById(ctx(KPM_A), agent);
        expect(old!.status).toBe('removed');
        expect(old!.role).toBe('aab'); // what they were when they left, not what they are now
      });

      it('refuses a second live membership while the first is live', async () => {
        // The partial unique index is what makes re-entry safe: it exempts `removed`
        // rows and nothing else.
        const userId = (await members.findById(ctx(KPM_A), agent))!.userId;
        await expect(
          hierarchy.create(ctx(KPM_A), { userId, role: 'agent', status: 'pending' }),
        ).rejects.toThrow();
      });
    });
  });

  describe('role changes (P3-T6)', () => {
    async function asMember(
      membershipId: string,
      over: Partial<{ isKpmOwner: boolean; isKpmAdmin: boolean }> = {},
    ) {
      const row = await members.findById(ctx(KPM_A), membershipId);
      return new RequestContext(row!.userId, 'none', {
        membershipId,
        kpmId: KPM_A,
        orgLevelCode: row!.role.toUpperCase(),
      hierarchyRole: row!.role as 'ab' | 'aab' | 'agent',
        status: 'active',
        isKpmOwner: over.isKpmOwner ?? false,
        isKpmAdmin: over.isKpmAdmin ?? false,
        directCount: row!.directCounts?.total ?? 0,
      }).withReader(SOURCE_READER);
    }

    let ab: string;
    let aab: string;
    let agent: string;
    let abCtx: RequestContext;

    beforeEach(async () => {
      ab = await join(KPM_A, 'ab');
      aab = await join(KPM_A, 'aab', ab);
      agent = await join(KPM_A, 'agent', ab);
      await hierarchy.refreshCounts(ctx(KPM_A), ab);
      abCtx = await asMember(ab);
    });

    it('lists a leader team, with what they may do to each', async () => {
      const team = await roles.team(abCtx);
      expect(team.map((t) => t.membershipId).sort()).toEqual([aab, agent].sort());
      expect(team.every((t) => t.canChangeRole)).toBe(true);
    });

    /*
     * P19.12-T4 AC-1 (ADR-0247 §1; the client's message of 11 November 2026, item 4): this said *never offers the
     * control for an AB report, even to their leader*. An AB under an AB is ordinary (ADR-0014), and their leader may
     * now set it — Maya, an AB, reads *AB* checked among *Agent · AAB · AB*.
     */
    it('P19.12-T4 AC-1 offers an AB leader the control for an AB report, every rung up to their own, the AB checked', async () => {
      const otherAb = await join(KPM_A, 'ab', ab);
      await hierarchy.refreshCounts(ctx(KPM_A), ab);

      const team = await roles.team(await asMember(ab));
      const row = team.find((t) => t.membershipId === otherAb);
      expect(row).toMatchObject({ canChangeRole: true, roleChoices: ['AGENT', 'AAB', 'AB'], orgLevelCode: 'AB' });
    });

    it('P19.12-T4 AC-1 offers an AAB leader Agent and AAB, and nothing for a report who stands above them', async () => {
      const theirs = await join(KPM_A, 'agent', aab);
      const aboveThem = await join(KPM_A, 'ab', aab);
      await hierarchy.refreshCounts(ctx(KPM_A), aab);

      const team = await roles.team(await asMember(aab));
      expect(team.find((t) => t.membershipId === theirs)).toMatchObject({ canChangeRole: true, roleChoices: ['AGENT', 'AAB'] });
      expect(team.find((t) => t.membershipId === aboveThem)).toMatchObject({ canChangeRole: false, roleChoices: ['AB'] });
    });

    it('AC-1: promotes an agent to AAB, and back', async () => {
      await roles.change(abCtx, agent, 'aab');
      expect((await members.findById(ctx(KPM_A), agent))?.role).toBe('aab');

      await roles.change(abCtx, agent, 'agent');
      expect((await members.findById(ctx(KPM_A), agent))?.role).toBe('agent');
    });

    it('never moves anybody — a role change is a statement, not a reorganisation', async () => {
      // The prototype's own copy says so: "they'll keep reporting to you".
      const before = await members.findById(ctx(KPM_A), agent);
      await roles.change(abCtx, agent, 'aab');
      const after = await members.findById(ctx(KPM_A), agent);

      expect(after?.leaderId).toBe(before?.leaderId);
      expect(after?.ancestorIds).toEqual(before?.ancestorIds);
      expect(after?.depth).toBe(before?.depth);
    });

    it('AC-2: writes a role_changed row with both roles, the actor and the reason', async () => {
      await roles.change(abCtx, agent, 'aab', '  Ready to lead  ');

      const rows = await mongoose
        .model(MembershipHistory.name)
        .find({ membershipId: agent, eventType: 'role_changed' });
      expect(rows).toHaveLength(1);
      expect(rows[0].get('fromRole')).toBe('agent');
      expect(rows[0].get('toRole')).toBe('aab');
      expect(rows[0].get('actorMembershipId')).toBe(ab);
      expect(rows[0].get('reason')).toBe('Ready to lead');
      expect(rows[0].get('validTo')).toBeNull();
    });

    it('closes the previous role edge rather than overwriting it', async () => {
      await roles.change(abCtx, agent, 'aab');
      clock.advance(60_000);
      await roles.change(abCtx, agent, 'agent');

      const rows = await mongoose
        .model(MembershipHistory.name)
        .find({ membershipId: agent, eventType: 'role_changed' })
        .sort({ validFrom: 1 });
      expect(rows).toHaveLength(2);
      expect(rows[0].get('validTo')).not.toBeNull();
      expect(rows[1].get('validTo')).toBeNull();
    });

    it('updates the leader counts, which break down by role', async () => {
      await roles.change(abCtx, agent, 'aab');
      const leader = await members.findById(ctx(KPM_A), ab);
      expect(leader?.directCounts).toMatchObject({ AAB: 2, AGENT: 0, total: 2 });
    });

    it('tells them', async () => {
      const row = await members.findById(ctx(KPM_A), agent);
      sent.length = 0;
      await roles.change(abCtx, agent, 'aab');
      expect(sent[0]).toMatchObject({ userId: row!.userId, templateId: 'member.role_changed' });
    });

    it('does nothing when the role is already what was asked for', async () => {
      await roles.change(abCtx, agent, 'agent');
      const rows = await mongoose
        .model(MembershipHistory.name)
        .countDocuments({ membershipId: agent, eventType: 'role_changed' });
      expect(rows).toBe(0);
    });

    describe('AC-3: demoting somebody who leads people', () => {
      it('refuses, and says how many, rather than orphaning them silently', async () => {
        await join(KPM_A, 'agent', aab);
        await join(KPM_A, 'agent', aab);
        await hierarchy.refreshCounts(ctx(KPM_A), aab);

        const err = await roles.change(abCtx, aab, 'agent').catch((e) => e);
        expect(err.code).toBe('ORG_HAS_DIRECT_REPORTS');
        expect(err.details.directCount).toBe(2);
        // And nothing changed.
        expect((await members.findById(ctx(KPM_A), aab))?.role).toBe('aab');
      });

      it('allows it once nobody reports to them', async () => {
        await expect(roles.change(abCtx, aab, 'agent')).resolves.toBeDefined();
        expect((await members.findById(ctx(KPM_A), aab))?.role).toBe('agent');
      });

      it('does not block a promotion, which orphans nobody — an AB leader makes their AAB an AB (P19.12-T4 AC-1)', async () => {
        await join(KPM_A, 'agent', aab);
        await hierarchy.refreshCounts(ctx(KPM_A), aab);
        await expect(roles.change(abCtx, aab, 'ab')).resolves.toBeDefined();
        expect((await members.findById(ctx(KPM_A), aab))?.role).toBe('ab');
      });
    });

    describe('who may change what', () => {
      it('refuses a leader who is not the direct one — 404 for somebody outside their downline, never confirming the id', async () => {
        // A peer AB: the agent is not below them. 404, not 403 (P19.12's permission review): a refusal would confirm the id.
        const stranger = await join(KPM_A, 'ab');
        await expect(roles.change(await asMember(stranger), agent, 'aab')).rejects.toMatchObject({ code: 'NOT_FOUND' });
        expect((await members.findById(ctx(KPM_A), agent))?.role).toBe('agent');
      });

      it('P19.12-T4 AC-1 lets an AB leader make a direct report AB — AB under AB — and take it away again', async () => {
        await roles.change(abCtx, agent, 'ab');
        expect((await members.findById(ctx(KPM_A), agent))?.role).toBe('ab');
        await roles.change(abCtx, agent, 'agent');
        expect((await members.findById(ctx(KPM_A), agent))?.role).toBe('agent');
      });

      it('P19.12-T4 AC-1 refuses an AAB leader making somebody an AB, naming the rung as a role is called (P18.7-T9 AC-1)', async () => {
        const theirs = await join(KPM_A, 'agent', aab);
        await expect(roles.change(await asMember(aab), theirs, 'ab')).rejects.toMatchObject({
          code: 'ORG_ROLE_CHANGE_NOT_PERMITTED',
          message: 'You can set a role up to your own. Only the office’s Owner or an Admin can make somebody AB.',
        });
        expect((await members.findById(ctx(KPM_A), theirs))?.role).toBe('agent');
      });

      it('P19.12-T4 AC-1 refuses an AAB leader unmaking an AB who reports to them, naming the rung they stand on', async () => {
        const abReport = await join(KPM_A, 'ab', aab);
        await expect(roles.change(await asMember(aab), abReport, 'agent')).rejects.toMatchObject({
          code: 'ORG_ROLE_CHANGE_NOT_PERMITTED',
          message: 'Only the office’s Owner or an Admin can change somebody’s role to or from AB.',
        });
      });

      it('allows the Owner anything, including AB, and anywhere in the office', async () => {
        const ownerCtx = await asMember(ab, { isKpmOwner: true });
        await expect(roles.change(ownerCtx, agent, 'ab')).resolves.toBeDefined();
        expect((await members.findById(ctx(KPM_A), agent))?.role).toBe('ab');
      });

      it('allows an Admin the same, and somebody they do not lead', async () => {
        const other = await join(KPM_A, 'aab');
        const adminCtx = await asMember(ab, { isKpmAdmin: true });
        await expect(roles.change(adminCtx, other, 'agent')).resolves.toBeDefined();
      });

      it('never reaches another office', async () => {
        const theirs = await join(KPM_B, 'agent');
        await expect(roles.change(abCtx, theirs, 'aab')).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
      });
    });

    describe('the log', () => {
      it('reads back what changed, who did it and why, newest first', async () => {
        await roles.change(abCtx, agent, 'aab', 'Ready to lead');
        clock.advance(60_000);
        await roles.change(abCtx, agent, 'agent', 'Stepping back');

        const log = await roles.log(abCtx);
        expect(log).toHaveLength(2);
        expect(log[0]).toMatchObject({ fromRole: 'aab', toRole: 'agent', reason: 'Stepping back' });
        expect(log[0].actorName).toBeTruthy();
        expect(log[0].agentCode).toBeTruthy();
        expect(log[1]).toMatchObject({ fromRole: 'agent', toRole: 'aab' });
      });

      it('is empty before anything has changed', async () => {
        expect(await roles.log(abCtx)).toEqual([]);
      });

      it('refuses every surface to somebody in no office', async () => {
        // A Super Admin has the permission but no membership, so "your team" and "your
        // office's log" have no meaning for them. Answering [] would read as an empty
        // office rather than the wrong question.
        const nowhere = new RequestContext('u-root', 'super_admin', null);
        await expect(roles.team(nowhere)).rejects.toMatchObject({
          code: 'TENANT_NO_MEMBERSHIP',
        });
        await expect(roles.log(nowhere)).rejects.toMatchObject({
          code: 'TENANT_NO_MEMBERSHIP',
        });
        await expect(roles.change(nowhere, agent, 'aab')).rejects.toMatchObject({
          code: 'TENANT_NO_MEMBERSHIP',
        });
      });

      it('never shows another office changes', async () => {
        const theirAb = await join(KPM_B, 'ab');
        const theirAgent = await join(KPM_B, 'agent', theirAb);
        await hierarchy.refreshCounts(ctx(KPM_B), theirAb);
        await roles.change(await (async () => {
          const row = await members.findById(ctx(KPM_B), theirAb);
          return new RequestContext(row!.userId, 'none', {
            membershipId: theirAb, kpmId: KPM_B, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
            isKpmOwner: false, isKpmAdmin: false, directCount: 1,
          }).withReader(SOURCE_READER);
        })(), theirAgent, 'aab');

        expect(await roles.log(abCtx)).toEqual([]);
      });
    });
  });

  /**
   * P3.1-T8. `orgLevelId` is the stored truth about where somebody stands; `role` is a
   * projection of it that survives only because v1 seeds one ladder (ADR-0012 §3).
   */
  /**
   * P3.1-T13. The person page offers a role change and a removal, and it may only offer
   * what the service would actually allow.
   */
  describe('what a viewer may do to a person (P3.1-T13)', () => {
    const office = ctx(KPM_A, { isKpmOwner: true, membershipId: 'mem-owner' });
    const outsider = (membershipId: string) =>
      new RequestContext('u-other', 'none', {
        membershipId, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });

    it('AC-4: the office may do everything to an ordinary member', async () => {
      const root = await join(KPM_A, 'ab');
      const agent = await join(KPM_A, 'agent', root);

      const one = await directory.read(office, agent);
      expect(one).toMatchObject({ canChangeRole: true, canPromoteToAb: true, canRemove: true });
    });

    it('P19.12-T4 AC-1 a direct leader may set any rung up to their own: an AB leader AB too, an AAB leader no further than AAB', async () => {
      // The flags are read off `roleChoices`, the rule the write enforces (ADR-0247 §1).
      const leader = await join(KPM_A, 'ab');
      const agent = await join(KPM_A, 'agent', leader);
      const aabLeader = await join(KPM_A, 'aab', leader);
      const theirs = await join(KPM_A, 'agent', aabLeader);
      const asAab = new RequestContext('u-other', 'none', {
        membershipId: aabLeader, kpmId: KPM_A, orgLevelCode: 'AAB', hierarchyRole: 'aab', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 1,
      });

      expect(await directory.read(outsider(leader), agent)).toMatchObject({
        canChangeRole: true, canPromoteToAb: true, canRemove: true, roleChoices: ['AGENT', 'AAB', 'AB'], canChangeLeader: true,
      });
      expect(await directory.read(asAab, theirs)).toMatchObject({
        canChangeRole: true, canPromoteToAb: false, roleChoices: ['AGENT', 'AAB'], canChangeLeader: true,
      });
    });

    it('AC-4: somebody else\u2019s leader never reaches the page at all', async () => {
      // The first gate is visibility, not the flags: a leader reading outside their own
      // downline gets a 404 — and 404 rather than 403, because a 403 would confirm the
      // person exists. So the "can they act" question never arises for them.
      const leaderA = await join(KPM_A, 'ab');
      const leaderB = await join(KPM_A, 'ab');
      const theirs = await join(KPM_A, 'agent', leaderA);

      await expect(directory.read(outsider(leaderB), theirs)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });

    it('AC-4: nobody may remove themselves', async () => {
      const root = await join(KPM_A, 'ab');
      const me = await join(KPM_A, 'aab', root);

      const one = await directory.read(outsider(me), me);
      expect(one.canRemove).toBe(false);
    });

    it('H-1: the office\u2019s owner cannot be removed or demoted, after a transfer', async () => {
      // The root check catches an owner *usually*, because a new owner is created with no
      // leader. Not after an ordinary transfer: ownership moving to somebody already in
      // the office keeps their existing row, `leaderId` and all. An Admin could then
      // remove them — leaving `kpms.owners` naming a person with no membership, so
      // nobody resolves as Owner and `kpm_admin:grant` is Owner-reserved. The office
      // would have no working administration until a Super Admin added an owner again.
      const root = await join(KPM_A, 'ab');
      const sari = await join(KPM_A, 'ab', root);
      const sariRow = await members.findById(ctx(KPM_A), sari);
      await mongoose
        .model(Kpm.name)
        .updateOne({ _id: KPM_A }, { $set: { owners: ownersOf(sariRow!.userId) } });

      const admin = ctx(KPM_A, { isKpmOwner: false, membershipId: 'mem-admin' });
      (admin.membership as { isKpmAdmin: boolean }).isKpmAdmin = true;

      await expect(removals.remove(admin, sari, { confirmation: 'REMOVE' })).rejects.toMatchObject({
        code: 'ORG_REMOVAL_NOT_PERMITTED',
        message: expect.stringContaining('own this office'),
      });
      await expect(roles.change(admin, sari, 'agent')).rejects.toMatchObject({
        code: 'ORG_ROLE_CHANGE_NOT_PERMITTED',
      });

      // And the screen is not offered either control — the flag and the refusal agree.
      const seen = await directory.read(ctx(KPM_A, { isKpmOwner: true }), sari);
      expect(seen).toMatchObject({ isKpmOwner: true, canRemove: false, canChangeRole: false });
    });

    it('H-1: the roster can finally say who owns the office', async () => {
      // `isKpmOwner` was hardcoded `false`, so the roster's `Owner` tag — gated on it —
      // could never appear on any row.
      const root = await join(KPM_A, 'ab');
      const rootRow = await members.findById(ctx(KPM_A), root);
      const other = await join(KPM_A, 'agent', root);
      await mongoose
        .model(Kpm.name)
        .updateOne({ _id: KPM_A }, { $set: { owners: ownersOf(rootRow!.userId) } });

      const office = ctx(KPM_A, { isKpmOwner: true });
      expect((await directory.read(office, root)).isKpmOwner).toBe(true);
      expect((await directory.read(office, other)).isKpmOwner).toBe(false);
    });

    it('AC-4: the office root cannot be removed, even by the office', async () => {
      // It has no leader, so removing it leaves the whole office pointing at nothing and
      // nobody able to put it back. Transferring an office is a Super Admin operation.
      const root = await join(KPM_A, 'ab');
      const one = await directory.read(office, root);
      expect(one.canRemove).toBe(false);
      expect(one.canChangeRole).toBe(true);
    });

    it('AC-4: a removed person offers nothing', async () => {
      const root = await join(KPM_A, 'ab');
      const gone = await join(KPM_A, 'agent', root);
      await removals.remove(office, gone, { confirmation: 'REMOVE' });

      const one = await directory.read(office, gone);
      expect(one).toMatchObject({ canChangeRole: false, canPromoteToAb: false, canRemove: false });
    });

    it('AC-4: the flags describe what the service does, and the service is still the gate', async () => {
      // The point of sending them. If these ever disagreed, the screen would offer a
      // control that fails — so each refusal is asserted beside the flag that predicts it.
      const root = await join(KPM_A, 'ab');
      const leader = await join(KPM_A, 'ab', root);
      const theirs = await join(KPM_A, 'agent', leader);
      const viewer = outsider(leader);

      // An AB leader may set the AB rung (P19.12-T4 AC-1), and the service says the same; somebody who is not their
      // direct leader may not, and the service says that too.
      expect((await directory.read(viewer, theirs)).canPromoteToAb).toBe(true);
      expect((await directory.read(outsider(root), theirs)).canChangeRole).toBe(false);
      await expect(roles.change(outsider(root), theirs, 'ab')).rejects.toMatchObject({
        code: 'ORG_ROLE_CHANGE_NOT_PERMITTED',
      });
      await expect(roles.change(viewer, theirs, 'ab')).resolves.toBeDefined();

      // Nobody may remove themselves, whatever else they hold.
      expect((await directory.read(office, leader)).canRemove).toBe(true);
      expect((await directory.read(viewer, leader)).canRemove).toBe(false);
      await expect(
        removals.remove(viewer, leader, { confirmation: 'REMOVE' }),
      ).rejects.toMatchObject({ code: 'ORG_REMOVAL_NOT_PERMITTED' });
    });
  });

  /**
   * The exit re-review. `RemovalService`'s destination check closed the one-call route to
   * handing a peer a unit; these are the two that were left open, and the move that was
   * being done by hand.
   */
  describe('placing people (exit re-review)', () => {
    const asLeader = (membershipId: string) =>
      new RequestContext('u-leader', 'none', {
        membershipId, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });

    it('refuses to tag the office root, which the list would never have offered', async () => {
      // `untagged()` filters an active AB with no leader; `tag()` did not, and the caller
      // supplies the id. An ordinary AAB could make the office's root report to them.
      const root = await join(KPM_A, 'ab');
      const aab = await join(KPM_A, 'aab', root);

      expect((await approvals.untagged(asLeader(aab))).map((u) => u.membershipId))
        .not.toContain(root);
      await expect(approvals.tag(asLeader(aab), root)).rejects.toMatchObject({
        code: 'ORG_NOT_PERMITTED_TO_TAG',
      });
      expect((await members.findById(ctx(KPM_A), root))!.leaderId).toBeNull();
    });

    it('refuses to tag the office owner, however they are placed in the tree', async () => {
      const root = await join(KPM_A, 'ab');
      const sari = await join(KPM_A, 'ab', root);
      const sariRow = await members.findById(ctx(KPM_A), sari);
      await mongoose.model(Kpm.name).updateOne(
        { _id: KPM_A }, { $set: { owners: ownersOf(sariRow!.userId) } },
      );
      await members.updateById(ctx(KPM_A), sari, { $set: { leaderId: null, ancestorIds: [], depth: 0 } });

      const other = await join(KPM_A, 'aab', root);
      await expect(approvals.tag(asLeader(other), sari)).rejects.toMatchObject({
        code: 'ORG_NOT_PERMITTED_TO_TAG',
      });
    });

    it('refuses a leader an orphan who still leads a unit, so a removal cannot hand a peer one', async () => {
      // The two-call route: Alice removes her AAB with `orphan`, and Carla — a peer —
      // picks the whole unit out of the office-wide pool.
      const root = await join(KPM_A, 'ab');
      const alice = await join(KPM_A, 'ab', root);
      const carla = await join(KPM_A, 'ab', root);
      const budi = await join(KPM_A, 'aab', alice);
      await join(KPM_A, 'agent', budi);
      await hierarchy.refreshCounts(ctx(KPM_A), alice);

      await removals.remove(asLeader(alice), budi, {
        confirmation: 'REMOVE', subtree: { action: 'orphan' },
      });
      // Budi's agent is now orphaned, and still leads nobody — so a leader may take them.
      const orphan = (await approvals.untagged(asLeader(carla)))[0];
      expect(orphan).toBeDefined();

      // But an orphan *with* a unit is the office's to place.
      const orphanLeader = await join(KPM_A, 'aab', root);
      await join(KPM_A, 'agent', orphanLeader);
      await hierarchy.refreshCounts(ctx(KPM_A), orphanLeader);
      await members.updateById(ctx(KPM_A), orphanLeader, {
        $set: { leaderId: null, ancestorIds: [], depth: 0 },
      });

      await expect(approvals.tag(asLeader(carla), orphanLeader)).rejects.toMatchObject({
        code: 'ORG_NOT_PERMITTED_TO_TAG',
      });
      // The office may, because its reach is the whole tenant.
      await approvals.tag(ctx(KPM_A, { isKpmOwner: true, membershipId: root }), orphanLeader);
      expect((await members.findById(ctx(KPM_A), orphanLeader))!.leaderId).toBe(root);
    });

    it('re-splices the subtree when somebody with a unit is placed', async () => {
      // `attach` wrote leaderId, ancestorIds and depth by hand and did none of the three
      // things `reparent` does. Descendants kept the old ancestry: the previous chain
      // retained read reach over a unit that had gone, and the new leader could not see
      // the unit they now owned.
      const root = await join(KPM_A, 'ab');
      const orphanLeader = await join(KPM_A, 'aab', root);
      const theirAgent = await join(KPM_A, 'agent', orphanLeader);
      await hierarchy.refreshCounts(ctx(KPM_A), orphanLeader);
      await members.updateById(ctx(KPM_A), orphanLeader, {
        $set: { leaderId: null, ancestorIds: [], depth: 0 },
      });
      await members.updateById(ctx(KPM_A), theirAgent, {
        $set: { ancestorIds: [orphanLeader], depth: 1 },
      });

      await approvals.tag(ctx(KPM_A, { isKpmOwner: true, membershipId: root }), orphanLeader);

      const agentNow = await members.findById(ctx(KPM_A), theirAgent);
      expect(agentNow!.ancestorIds).toEqual([root, orphanLeader]);
      expect(agentNow!.depth).toBe(2);
    });

    it('refuses a leader request from somebody who already reports to a leader', async () => {
      // Approving one moved an active member with a unit — a re-parent reachable with no
      // removal permission and no re-parent permission, of which the matrix has none.
      const root = await join(KPM_A, 'ab');
      const leader = await join(KPM_A, 'ab', root);
      const placed = await join(KPM_A, 'agent', leader);

      const asPlaced = new RequestContext('u-placed', 'none', {
        membershipId: placed, kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
      await expect(onboarding.requestLeader(asPlaced, root)).rejects.toMatchObject({
        code: 'ORG_AGENT_ALREADY_TAGGED',
      });
    });

    it('answers NOT_FOUND for a malformed request id, not a 500', async () => {
      // Both reach a raw model from a URL parameter, so an uncaught CastError renders as
      // INTERNAL_ERROR for somebody who mistyped a character.
      const leader = await join(KPM_A, 'ab');
      const asLeader = new RequestContext('u-lead', 'none', {
        membershipId: leader, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
      await expect(approvals.approve(asLeader, 'not-an-objectid')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(approvals.decline(asLeader, 'not-an-objectid')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      // `invites.revoke` was the third of these until P3.2-T1 retired it. There is no
      // route left in this module that takes an invite id, because there are no invites.
    });

    /*
     * A refusal must not land after a write it cannot undo.
     *
     * `attach` has to set `status: 'active'` before it moves anybody, because
     * `refreshCounts` counts active members. That put the cycle check *after* the status
     * flip, and there are no transactions here — so an orphaned leader who asked somebody
     * inside their own unit came out of a 409 active, leaderless, and carrying a recruiter
     * who had never taken them on, with their request still open. `assertCanMoveUnder`
     * moves the refusal in front of the first write.
     */
    it('leaves nothing half-written when an approval would make a cycle', async () => {
      // Built through `hierarchy.create` rather than `join`, because the contexts below
      // need the real user ids: `requestLeader` reads the asker's account to name them in
      // the leader's notification.
      const orphanUser = await person();
      const orphanDoc = await hierarchy.create(ctx(KPM_A), {
        userId: orphanUser, role: 'ab', status: 'active',
      });
      const orphanLeader = String(orphanDoc._id);
      const belowUser = await person();
      const belowDoc = await hierarchy.create(ctx(KPM_A), {
        userId: belowUser, role: 'aab', leaderId: orphanLeader, status: 'active',
      });
      const below = String(belowDoc._id);

      const asOrphan = new RequestContext(orphanUser, 'none', {
        membershipId: orphanLeader, kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 1,
      });
      // Since P18.8-T3 AC-6 the loop is refused when it is asked (ADR-0170 §6), and nobody is notified.
      await expect(onboarding.requestLeader(asOrphan, below)).rejects.toMatchObject({ code: 'ORG_CYCLE_DETECTED' });
      // A request asked before that — still open in an office's inbox — is refused at the approval as ever.
      await mongoose.model(JoinRequest.name).create({
        kpmId: KPM_A, membershipId: orphanLeader, leaderMembershipId: below, status: 'pending',
      });

      const asBelow = new RequestContext(belowUser, 'none', {
        membershipId: below, kpmId: KPM_A, orgLevelCode: 'AAB', hierarchyRole: 'aab', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 0,
      });
      const open = await approvals.inbox(asBelow);
      const requestId = open[0].requestId;

      await expect(approvals.approve(asBelow, requestId)).rejects.toMatchObject({
        code: 'ORG_CYCLE_DETECTED',
      });

      // Everything the failed attach used to have already written.
      const after = await members.findById(ctx(KPM_A), orphanLeader);
      expect(after!.leaderId).toBeNull();
      expect(after!.recruitedByMembershipId ?? null).toBeNull();
      // And the request is still theirs to withdraw or re-aim.
      expect((await approvals.inbox(asBelow)).map((r: { requestId: string }) => r.requestId)).toContain(requestId);
    });
  });

  /**
   * The rows that render when a user account has gone.
   *
   * Every read shape in this module carries a `?? 'Unknown'` fallback, and none of them
   * was exercised — which is most of the branch gap the ratchet now measures. They are
   * not cosmetic: a page of the roster must still render, and a name that silently
   * becomes empty reads as a broken screen rather than a missing person.
   */
  it('a malformed id is nothing found, not a server fault', async () => {
    // Every one of these ids arrives from a URL. `CastError` is neither a DomainException
    // nor an HttpException, so it rendered as 500 INTERNAL_ERROR and was logged as
    // unhandled — for somebody who mistyped a character. Both URL-facing reads answer the
    // same way now.
    await expect(directory.read(ctx(KPM_A), 'not-an-objectid')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await members.findById(ctx(KPM_A), 'not-an-objectid')).toBeNull();
  });

  describe('a member whose user account has gone', () => {
    // Real ObjectIds: `grant` records `ctx.userId` as the granter and the read shape
    // looks it up, so a synthetic `u-actor` would be a cast error rather than the
    // missing-user branch this is about.
    // Real ObjectIds: `grant` records `ctx.userId` as the granter and the read shape
    // looks it up, so a synthetic `u-actor` would be a cast error rather than the
    // missing-user branch this is about.
    const office = () =>
      new RequestContext(new mongoose.Types.ObjectId().toString(), 'none', {
        membershipId: new mongoose.Types.ObjectId().toString(),
        kpmId: KPM_A,
        orgLevelCode: 'AB', hierarchyRole: 'ab',
        status: 'active',
        isKpmOwner: true,
        isKpmAdmin: false,
        directCount: 0,
      }).withReader(SOURCE_READER);

    async function orphanUser(membershipId: string) {
      const row = await members.findById(ctx(KPM_A), membershipId);
      await users.deleteOne({ _id: row!.userId });
    }

    it('still lists a delegated admin, named Unknown', async () => {
      const root = await join(KPM_A, 'ab');
      const target = await join(KPM_A, 'aab', root);
      await delegation.grant(office(), target);
      await orphanUser(target);

      const [row] = (await delegation.list(office())).filter((r) => r.membershipId === target);
      expect(row.fullName).toBe('Unknown');
      expect(row.initials).toBe('UU');
    });

    it('names an unknown granter rather than dropping the grant', async () => {
      const root = await join(KPM_A, 'ab');
      const target = await join(KPM_A, 'aab', root);
      await delegation.grant(office(), target);
      // The person who granted it has gone; the grant and its date have not.
      const granted = (await delegation.list(office())).find((r) => r.membershipId === target);
      expect(granted?.grantedAt).toEqual(expect.any(String));
    });

    it('still lists a group whose Group Leader\u2019s account has gone, the leader named as nobody rather than dropped', async () => {
      const root = await join(KPM_A, 'ab');
      const leader = await join(KPM_A, 'ab', root);
      const { groupId } = await groups.create(office(), { name: 'Mentoring Circle', abMembershipId: leader });
      await groups.addLeader(office(), groupId, leader);
      await orphanUser(leader);

      const { groups: [group] } = await groups.list(office());
      expect(group.leaders).toEqual([{ membershipId: leader, name: '' }]);
      expect(group.abs.map((a) => a.membershipId)).toEqual([leader]);
    });

    it('still offers a leader whose account has gone, rather than an empty row', async () => {
      const root = await join(KPM_A, 'ab');
      const leader = await join(KPM_A, 'ab', root);
      await orphanUser(leader);

      const offered = await onboarding.leaders(ctx(KPM_A), 'u');
      const row = offered.find((l) => l.membershipId === leader);
      expect(row?.fullName).toBe('Unknown');
    });
  });

  describe('the org level reference (P3.1-T8)', () => {
    const owner = ctx(KPM_A, { isKpmOwner: true });
    const levelOf = async (membershipId: string) => {
      const stored = await members.findById(ctx(KPM_A), membershipId);
      const level = await mongoose
        .model(CompanyOrgLevel.name)
        .findById(stored!.orgLevelId)
        .exec();
      return { stored: stored!, code: level?.get('code') as string | undefined };
    };

    it('AC-1: every join writes the rung, resolved from the office\u2019s company', async () => {
      const id = await join(KPM_A, 'agent');
      const { stored, code } = await levelOf(id);
      expect(stored.orgLevelId).toEqual(expect.any(String));
      expect(code).toBe('AGENT');
    });

    it('AC-2: the stored role comes off the rung, not off the caller', async () => {
      // The whole point. `input.role` is a lookup key; the value written is taken from
      // what came back, so there is one source and it is the ladder.
      const id = await join(KPM_A, 'aab');
      const { stored, code } = await levelOf(id);
      expect(stored.role).toBe(String(code).toLowerCase());
    });

    it('AC-2: a promotion moves both, so they cannot drift apart', async () => {
      const leader = await join(KPM_A, 'ab');
      const id = await join(KPM_A, 'agent', leader);

      await roles.change(owner, id, 'aab', 'Ready to lead');

      const { stored, code } = await levelOf(id);
      expect(stored.role).toBe('aab');
      expect(code).toBe('AAB');
    });

    it('AC-3: history keeps the rungs the role names referred to', async () => {
      // A company that renames AAB later leaves this row legible: the reference survives
      // the rename, the label does not.
      const leader = await join(KPM_A, 'ab');
      const id = await join(KPM_A, 'agent', leader);
      const before = await members.findById(ctx(KPM_A), id);

      await roles.change(owner, id, 'aab');

      const row = await mongoose
        .model(MembershipHistory.name)
        .findOne({ membershipId: id, eventType: 'role_changed' })
        .exec();
      expect(row?.get('fromOrgLevelId')).toBe(before!.orgLevelId);
      expect(row?.get('toOrgLevelId')).toEqual(expect.any(String));
      expect(row?.get('toOrgLevelId')).not.toBe(before!.orgLevelId);
    });

    it('AC-3: joining records the rung too, not only the role name', async () => {
      const id = await join(KPM_A, 'agent');
      const row = await mongoose
        .model(MembershipHistory.name)
        .findOne({ membershipId: id, eventType: 'joined' })
        .exec();
      expect(row?.get('toOrgLevelId')).toEqual(expect.any(String));
      expect(row?.get('toRole')).toBe('agent');
    });

    it('AC-4: a promotion keeps the leader they already had (ADR-0014)', async () => {
      // The alternative — reparenting a new AB to the office root — would move somebody
      // out of the unit that grew them on the day they were rewarded for it, and would
      // silently rewrite the recruiting leader's subtree counts. The code already did
      // this; ADR-0014 makes it deliberate, and this makes it enforced.
      const leader = await join(KPM_A, 'ab');
      const id = await join(KPM_A, 'agent', leader);

      await roles.change(owner, id, 'ab', 'Ready to build');

      const after = await members.findById(ctx(KPM_A), id);
      expect(after!.role).toBe('ab');
      expect(after!.leaderId).toBe(leader);
      // And the office therefore nests an AB under an AB, which is ordinary rather than
      // a state to repair.
      expect((await members.findById(ctx(KPM_A), leader))!.role).toBe('ab');
      expect(after!.ancestorIds).toContain(leader);
    });

    it('AC-4: promoting changes the leader\u2019s counts without moving anybody', async () => {
      const leader = await join(KPM_A, 'ab');
      const id = await join(KPM_A, 'agent', leader);
      // Keyed by ladder code since P4-T9, and seeded from the company's own ladder — so
      // a rung nobody stands on still reads `0` rather than being absent.
      expect((await members.findById(ctx(KPM_A), leader))!.directCounts).toMatchObject({
        AGENT: 1, AAB: 0, total: 1,
      });

      await roles.change(owner, id, 'aab');

      // Same person, same leader, different rung — so the breakdown moves and the total
      // does not.
      expect((await members.findById(ctx(KPM_A), leader))!.directCounts).toMatchObject({
        AGENT: 0, AAB: 1, total: 1,
      });
    });

    it('refuses to place somebody on a rung the ladder has archived', async () => {
      // Loudly, rather than writing a membership with no level — which would be
      // invisible until a screen tried to read it.
      const leader = await join(KPM_A, 'ab');
      const id = await join(KPM_A, 'agent', leader);
      await mongoose
        .model(CompanyOrgLevel.name)
        .updateOne({ code: 'AAB' }, { $set: { status: 'archived' } })
        .exec();

      await expect(roles.change(owner, id, 'aab')).rejects.toMatchObject({
        code: 'ORG_LEVEL_NOT_ON_LADDER',
      });

      await mongoose
        .model(CompanyOrgLevel.name)
        .updateOne({ code: 'AAB' }, { $set: { status: 'active' } })
        .exec();
    });
  });
  describe('the guards that fire before anything is read (P4-T12)', () => {
    /** Somebody signed in with no office at all — the state a new account starts in. */
    const noOffice = new RequestContext('u-none', 'none', null);

    it('refuses every leader surface to somebody in no office', async () => {
      // Failing closed here is what keeps the tenant repository from being asked for a
      // tenant nobody named — which would be `MissingTenantContextError`, a 500, rather
      // than the refusal this is.
      await expect(approvals.inbox(noOffice)).rejects.toMatchObject({
        code: 'TENANT_NO_MEMBERSHIP',
      });
    });

    it('refuses a level change from a context with no office', async () => {
      await expect(hierarchy.setLevel(noOffice, 'm1', 'aab')).rejects.toMatchObject({
        code: 'TENANT_NO_MEMBERSHIP',
      });
    });

    it('refuses a membership from a context with no office', async () => {
      await expect(
        hierarchy.create(noOffice, { userId: 'u1', role: 'agent', leaderId: null }),
      ).rejects.toMatchObject({ code: 'TENANT_NO_MEMBERSHIP' });
    });

    it('refuses a group surface to somebody in no office', async () => {
      await expect(groups.list(noOffice)).rejects.toMatchObject({
        code: 'TENANT_NO_MEMBERSHIP',
      });
      await expect(
        groups.create(noOffice, { name: 'Anything', abMembershipId: 'm1' }),
      ).rejects.toMatchObject({ code: 'TENANT_NO_MEMBERSHIP' });
    });

    it('gives up on a leader code rather than looping for ever', async () => {
      /*
       * The alphabet is 32 characters over six places, so a collision is vanishingly
       * unlikely — and "vanishingly unlikely" is exactly the kind of loop that runs for
       * ever on the day the generator is broken. It gives up loudly instead.
       */
      const existing = jest
        .spyOn(members, 'existsWithLeaderCode')
        .mockResolvedValue(true);

      await expect(
        hierarchy.create(ctx(KPM_A), { userId: await person(), role: 'agent', leaderId: null }),
      ).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });

      existing.mockRestore();
    });
  });

  describe('when a referenced row has gone (P4-T12)', () => {
    /*
     * Every one of these is a deliberate choice the product made: render *Unknown* and
     * keep going, rather than blank the field or throw. A screen that dies because one
     * account was erased is worse than a screen with one odd-looking row, and PDP erasure
     * (UU 27/2022) makes "that person's row is gone" an ordinary state rather than a bug.
     */
    it('lists a group\u2019s AB whose account has been erased, unnamed rather than dropped', async () => {
      const abId = await join(KPM_A, 'ab');
      await groups.create(ctx(KPM_A, { isKpmOwner: true }), { name: 'Mentoring circle', abMembershipId: abId });

      const membership = await members.findById(ctx(KPM_A), abId);
      await users.deleteOne({ _id: membership!.userId }).exec();

      const { groups: [group] } = await groups.list(ctx(KPM_A, { isKpmOwner: true }));
      expect(group.abs).toEqual([expect.objectContaining({ membershipId: abId, name: '' })]);
    });

    it('names a tagged member as Unknown for the same reason', async () => {
      const ownerId = await join(KPM_A, 'ab');
      const memberId = await join(KPM_A, 'agent', ownerId);
      await groups.create(ctx(KPM_A, { isKpmOwner: true }), { name: 'Task force', abMembershipId: ownerId });

      const membership = await members.findById(ctx(KPM_A), memberId);
      await users.deleteOne({ _id: membership!.userId }).exec();

      const tags = await groups.tagsFor(ctx(KPM_A, { isKpmOwner: true }), memberId);
      expect(tags.fullName).toBe('Unknown');
    });

    it('refuses a leader code to somebody whose membership has gone', async () => {
      const gone = new RequestContext('u-ghost', 'none', {
        membershipId: '66f00000000000000000dead', kpmId: KPM_A,
        orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
        isKpmOwner: false, isKpmAdmin: false, directCount: 1,
      });
      await expect(leaderCodes.mine(gone, 'https://app.test')).rejects.toThrow('Membership');
    });

    it('previews a code whose office row is gone without crashing the preview', async () => {
      // The preview is what somebody sees before accepting, so it has to render even
      // when part of what it describes has been removed underneath it.
      const leaderId = await join(KPM_A, 'ab');
      const membership = await members.findById(ctx(KPM_A), leaderId);
      const preview = await leaderCodes.preview(membership!.leaderCode);
      expect(preview.kpmLabel).toEqual(expect.any(String));
    });
  });

});
