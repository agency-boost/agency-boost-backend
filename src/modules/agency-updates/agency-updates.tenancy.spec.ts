import mongoose from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import type { DomainException } from '@/common/errors/domain.exception';
import type { NotificationService } from '@/modules/notifications/notification.service';
import { Kpm, KpmSchema } from '@/modules/tenants/kpm.schema';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { clearCollections, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import { AgencyUpdateNotice } from './agency-update-notice';
import { AgencyUpdateRepository } from './agency-update.repository';
import { AgencyUpdate, AgencyUpdateSchema } from './agency-update.schema';
import { AgencyUpdatesService } from './agency-updates.service';

const NOW = new Date('2026-11-26T03:00:00Z'); // 10:00 in Jakarta
const PRUDENTIAL = '66f0000000000000000000c1';
const KPM_A = '66f0000000000000000000a1';
const KPM_B = '66f0000000000000000000b2';

const ctxOf = (kpmId: string, membershipId: string, userId: string, over: Record<string, unknown> = {}) =>
  new RequestContext(userId, 'none', {
    membershipId, kpmId, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
    isKpmOwner: false, isKpmAdmin: false, directCount: 0, ...over,
  } as never);
const OWNER_A = ctxOf(KPM_A, 'mem-owner-a', 'u-owner-a', { isKpmOwner: true });
const AGENT_A = ctxOf(KPM_A, 'mem-agent-a', 'u-agent-a', { orgLevelCode: 'AGENT', hierarchyRole: 'agent' });
const OWNER_B = ctxOf(KPM_B, 'mem-owner-b', 'u-owner-b', { isKpmOwner: true });
const ADMIN_B = ctxOf(KPM_B, 'mem-admin-b', 'u-admin-b', { isKpmAdmin: true });
const AGENT_B = ctxOf(KPM_B, 'mem-agent-b', 'u-agent-b', { orgLevelCode: 'AGENT', hierarchyRole: 'agent' });

/**
 * **Agency Update across offices, on real rows** (P19.40-T1; ADR-0299 §1; R9 *"always the whole KPM"*; invariant §1): a
 * post is its KPM's alone. Another KPM's Owner, Admin or agent never lists it, sees it as Home's card, opens it, reads its
 * PDF, changes it or deletes it — each `404`, never `403` — and the post is untouched after. Posted rows are written as
 * the service stores them, so the boundary is read without the upload path in the way.
 */
describe('P19.40-T1 Agency Update across offices (service, tenancy)', () => {
  let wired: ReturnType<typeof configModule>;
  let service: AgencyUpdatesService;
  let postA: string;
  const db = () => mongoose.connection.db!;
  const refusal = async (p: Promise<unknown>) => {
    try { await p; } catch (e) {
      const error = e as DomainException;
      return { code: error.code, status: error.getStatus() };
    }
    throw new Error('not refused');
  };

  beforeAll(async () => {
    await startMongo();
    wired = configModule(NOW);
    await syncIndexes();
    const notifications = { send: async () => undefined } as unknown as NotificationService;
    service = new AgencyUpdatesService(
      new AgencyUpdateRepository(mongoose.model(AgencyUpdate.name, AgencyUpdateSchema) as never), wired.memberships,
      wired.assets as never, wired.storage, new AgencyUpdateNotice(notifications), wired.audit,
      new TenantDay(wired.kpms as never, wired.clock), wired.clock, wired.kpms as never,
    );
  }, 60_000);
  afterAll(stopMongo);

  beforeEach(async () => {
    await clearCollections();
    await mongoose.model(Kpm.name, KpmSchema).create([
      { _id: KPM_A, companyId: PRUDENTIAL, code: '0417', branchName: 'BSD City', timezone: 'Asia/Jakarta' },
      { _id: KPM_B, companyId: PRUDENTIAL, code: '0555', branchName: 'Kelapa Gading', timezone: 'Asia/Jakarta' },
    ]);
    const post = (kpmId: string, title: string, by: RequestContext) => ({
      _id: new mongoose.Types.ObjectId(), kpmId, title,
      file: { storageKey: `dev/${kpmId}/agency-updates/${title}.pdf`, fileName: `${title}.pdf`, mimeType: 'application/pdf', bytes: 1024 },
      postedAt: new Date(NOW.getTime() - 3_600_000), postedByUserId: by.userId, postedByMembershipId: by.membershipId,
      recipientCount: 5, editedAt: null, deletedAt: null, deletedByUserId: null,
    });
    const rows = [post(KPM_A, 'Kontes Q4', OWNER_A), post(KPM_B, 'Kickoff Gading', OWNER_B)];
    await db().collection('agencyUpdates').insertMany(rows);
    postA = String(rows[0]._id);
  });

  it('another KPM lists only its own posts, and Home’s card there is its own newest — never KPM A’s', async () => {
    for (const reader of [OWNER_B, ADMIN_B, AGENT_B]) {
      expect((await service.list(reader)).map((r) => r.title)).toEqual(['Kickoff Gading']);
      expect((await service.latest(reader)).update?.title).toBe('Kickoff Gading');
    }
    expect((await service.list(AGENT_A)).map((r) => r.title)).toEqual(['Kontes Q4']);
  });

  it.each([['its Owner', OWNER_B], ['an Admin', ADMIN_B], ['an agent', AGENT_B]])(
    'KPM A’s post is 404 to %s of KPM B on every route — opened, its PDF, changed, deleted — and stays as it was',
    async (_who, reader) => {
      const P404 = { code: 'NOT_FOUND', status: 404 };
      expect(await refusal(service.read(reader, postA))).toEqual(P404);
      expect(await refusal(service.file(reader, postA))).toEqual(P404);
      expect(await refusal(service.change(reader, postA, { title: 'Diubah' }))).toEqual(P404);
      expect(await refusal(service.remove(reader, postA))).toEqual(P404);
      const row = await db().collection('agencyUpdates').findOne({ _id: new mongoose.Types.ObjectId(postA) });
      expect(row).toMatchObject({ title: 'Kontes Q4', deletedAt: null, editedAt: null });
      expect(await db().collection('auditLog').countDocuments({ targetId: postA })).toBe(0);
    },
  );

  it('the post’s own KPM still reads it', async () => {
    expect((await service.read(AGENT_A, postA)).title).toBe('Kontes Q4');
  });
});
