import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { DomainException } from '@/common/errors/domain.exception';
import { MemberNames } from '@/modules/org/member-names.service';
import { MembershipHistory, MembershipHistorySchema } from '@/modules/org/membership-history.schema';
import { MembershipHistoryRepository } from '@/modules/org/org.repositories';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import { buildCoachingOffice, KPM_A, KPM_B, ROSTER_NOW, type CoachingOffice, type Who } from '../../../test/coaching-office';
import { MemberTour, MemberTourSchema } from './member-tour.schema';
import { MemberTourRepository } from './member-tour.repository';
import type { TourAction } from './tour.dto';
import { TourService } from './tour.service';

const DAY_MS = 86_400_000;

/**
 * **The welcome tour, on real rows** (P19.36-T2 AC-1; ADR-0295 §5; the 24 Nov brief R10, UI-237, Cases 1 and 2): the
 * coaching roster's office (`test/coaching-office.ts`), *today* Monday 14 September 2026. INDAH and DIMAS joined under
 * Agus three days ago, each through his link (a `joined` edge they wrote themselves) — INDAH a new hire, DIMAS years at
 * the insurer and so an existing agent (ADR-0264); LUKAS was imported three days ago (the importer's edge); everybody
 * else joined in January.
 */
describe('P19.36-T2 the welcome tour (GET / POST /home/tour), on real rows', () => {
  let wired: ReturnType<typeof configModule>;
  let office: CoachingOffice;
  let tour: TourService;
  /** A new agent whose 90-Day Activation runs: the activation's own answer, stubbed to say one does. */
  let withActivation: TourService;
  const db = () => mongoose.connection.db!;
  const clock = () => wired.clock as FixedClock;
  const oid = (id: string) => new mongoose.Types.ObjectId(id);

  const build = (activations: unknown) => new TourService(
    new MemberTourRepository(mongoose.model(MemberTour.name, MemberTourSchema) as never),
    wired.memberships,
    new MembershipHistoryRepository(mongoose.model(MembershipHistory.name, MembershipHistorySchema) as never),
    new MemberNames(wired.memberships, wired.users as never),
    new TenantDay(wired.kpms as never, wired.clock),
    wired.clock,
    wired.users as never,
    activations as never,
  );

  const userOf = async (who: Who) => String((await db().collection('memberships').findOne({ _id: oid(office.id[who]) }))!.userId);
  const joinMonth = async (who: Who, month: string | null) =>
    db().collection('users').updateOne({ _id: oid(await userOf(who)) }, { $set: { companyJoinMonth: month } });

  beforeAll(async () => {
    await startMongo();
    wired = configModule(ROSTER_NOW);
    await clearCollections();
    office = await buildCoachingOffice(wired);
    tour = build(null);
    withActivation = build({ runningOf: async () => ({ done: 3, total: 15 }) });
    // INDAH and DIMAS: placed under Agus as new hires three days ago (R1's joiner, OD-540).
    const threeDaysAgo = new Date(ROSTER_NOW.getTime() - 3 * DAY_MS);
    await db().collection('memberships').updateMany(
      { _id: { $in: [oid(office.id.INDAH), oid(office.id.DIMAS)] } },
      { $set: { joinedAs: 'new_hire', joinedAt: threeDaysAgo, joinDate: '2026-09-11' } },
    );
    await db().collection('memberships').updateMany(
      { _id: { $nin: [oid(office.id.INDAH), oid(office.id.DIMAS)] } },
      { $set: { joinedAs: 'existing_agent' } },
    );
    await db().collection('memberships').updateOne(
      { _id: oid(office.id.LUKAS) }, { $set: { joinedAt: threeDaysAgo, joinDate: '2026-09-11' } },
    );
    await db().collection('memberships').updateOne({ _id: oid(office.id.DIMAS) }, { $set: { joinedAs: 'existing_agent' } });
    // The `joined` edges: INDAH's and DIMAS's written by themselves (a leader's link), LUKAS's by the Owner who imported him.
    const edge = async (who: Who, actor: Who) => db().collection('membershipHistory').insertOne({
      kpmId: KPM_A, membershipId: office.id[who], eventType: 'joined', toRole: 'agent', toLeaderId: office.id.AGUS,
      validFrom: threeDaysAgo, validTo: null, actorMembershipId: actor === who ? office.id[who] : office.id[actor],
      actorUserId: await userOf(actor), deletedAt: null,
    });
    await edge('INDAH', 'INDAH');
    await edge('DIMAS', 'DIMAS');
    await edge('LUKAS', 'OWNER');
    await joinMonth('INDAH', '2026-06');
    await joinMonth('DIMAS', '2023-04');
  }, 120_000);
  afterAll(stopMongo);
  beforeEach(async () => {
    clock().set(ROSTER_NOW);
    await db().collection('memberTours').deleteMany({});
  });

  const act = (who: Who, action: TourAction, service = tour) => service.act(office.as(who), action);
  const refusalOf = async (promise: Promise<unknown>) => {
    const err = await promise.then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(DomainException);
    return { code: (err as DomainException).code, status: (err as DomainException).getStatus(), details: (err as DomainException).details };
  };

  describe('P19.36-T2 AC-1 OD-540 OD-541 who is offered it', () => {
    it('P19.36-T2 AC-1 a new hire placed under a leader is offered it: the leader named, four steps without an activation', async () => {
      expect(await tour.read(office.as('INDAH'))).toEqual({
        state: 'offered', step: null, steps: ['goal', 'activity', 'leads', 'calendar'], leaderName: 'Agus Salim',
      });
    });

    it('P19.36-T2 AC-1 Case 1 a new agent (joined the insurer < 1 year ago) whose activation runs gets five steps', async () => {
      expect((await withActivation.read(office.as('INDAH'))).steps).toEqual(['goal', 'activity', 'leads', 'calendar', 'activation']);
    });

    it('P19.36-T2 AC-1 Case 2 a senior agent (joined the insurer ≥ 1 year ago, an existing agent by ADR-0264) is offered it, and it ends after step 4', async () => {
      expect(await withActivation.read(office.as('DIMAS'))).toMatchObject({ state: 'offered', steps: ['goal', 'activity', 'leads', 'calendar'] });
    });

    it('P19.36-T2 AC-1 OD-542 an unrecorded insurer month counts as new: five steps with an activation running', async () => {
      await joinMonth('INDAH', null);
      expect((await withActivation.read(office.as('INDAH'))).steps).toHaveLength(5);
      await joinMonth('INDAH', '2026-06');
    });

    it('P19.36-T2 AC-1 OD-540 nobody who was already there, nor a roster import: RINA, AGUS, SARI, the Owner (no leader), LUKAS (imported)', async () => {
      for (const who of ['RINA', 'AGUS', 'SARI', 'OWNER', 'LUKAS'] as const) {
        expect(await tour.read(office.as(who))).toEqual({ state: 'none', step: null, steps: [], leaderName: null });
      }
    });

    it('P19.36-T2 AC-1 OD-541 not once 30 days have passed since joining', async () => {
      clock().set(new Date(ROSTER_NOW.getTime() + 27 * DAY_MS + 1000));
      expect((await tour.read(office.as('INDAH'))).state).toBe('none');
      clock().set(new Date(ROSTER_NOW.getTime() + 26 * DAY_MS));
      expect((await tour.read(office.as('INDAH'))).state).toBe('offered');
    });

    it('P19.36-T2 AC-1 never a KPM’s staff admin (R2: not an agent)', async () => {
      await db().collection('memberships').updateOne({ _id: oid(office.id.DIMAS) }, { $set: { staff: true } });
      expect((await tour.read(office.as('DIMAS'))).state).toBe('none');
      await refusalOf(act('DIMAS', 'start'));
      await db().collection('memberships').updateOne({ _id: oid(office.id.DIMAS) }, { $set: { staff: false } });
    });
  });

  describe('P19.36-T2 AC-1 Mulai, Lanjut ›, Lewati and Nanti — kept on the server', () => {
    it('P19.36-T2 AC-1 Mulai runs it from step 1; each Lanjut › moves on; the last ends it done', async () => {
      expect(await act('INDAH', 'start', withActivation)).toMatchObject({ state: 'running', step: 1, leaderName: 'Agus Salim' });
      for (const step of [2, 3, 4, 5]) {
        expect(await act('INDAH', 'next')).toMatchObject({ state: 'running', step });
      }
      // Fixed by *Mulai*: five steps although this service has no activation to ask.
      expect((await tour.read(office.as('INDAH'))).steps).toHaveLength(5);
      expect(await act('INDAH', 'next')).toMatchObject({ state: 'done', step: 5, leaderName: 'Agus Salim' });
      const row = await db().collection('memberTours').findOne({ membershipId: office.id.INDAH });
      expect(row).toMatchObject({ kpmId: KPM_A, state: 'done', endedAt: expect.any(Date), deletedAt: null });
    });

    it('P19.36-T2 AC-1 the state survives devices: a second read, anywhere, is the same step', async () => {
      await act('INDAH', 'start');
      await act('INDAH', 'next');
      expect(await tour.read(office.as('INDAH'))).toMatchObject({ state: 'running', step: 2 });
    });

    it('P19.36-T2 AC-1 Lewati ends it where it is, and it is never offered again', async () => {
      await act('INDAH', 'start');
      await act('INDAH', 'next');
      expect(await act('INDAH', 'skip')).toMatchObject({ state: 'skipped', step: 2 });
      expect((await tour.read(office.as('INDAH'))).state).toBe('skipped');
      expect(await refusalOf(act('INDAH', 'start'))).toMatchObject({ code: 'TOUR_NOT_OFFERED', status: 409, details: { state: 'skipped' } });
    });

    it('P19.36-T2 AC-1 Nanti keeps it for Home, and Mulai from Home’s strip starts it', async () => {
      expect(await act('INDAH', 'later')).toMatchObject({ state: 'later', step: null, steps: ['goal', 'activity', 'leads', 'calendar'] });
      expect((await tour.read(office.as('INDAH'))).state).toBe('later');
      expect(await act('INDAH', 'start')).toMatchObject({ state: 'running', step: 1 });
    });

    it('P19.36-T2 AC-1 Nanti is kept past the offer window: it was answered', async () => {
      await act('INDAH', 'later');
      clock().set(new Date(ROSTER_NOW.getTime() + 60 * DAY_MS));
      expect((await tour.read(office.as('INDAH'))).state).toBe('later');
    });

    it('P19.36-T2 AC-1 an action its state does not allow is 409 TOUR_NOT_OFFERED, nothing written', async () => {
      expect(await refusalOf(act('INDAH', 'next'))).toMatchObject({ code: 'TOUR_NOT_OFFERED', status: 409, details: { state: 'offered' } });
      expect(await refusalOf(act('RINA', 'start'))).toMatchObject({ code: 'TOUR_NOT_OFFERED', details: { state: 'none' } });
      expect(await refusalOf(act('RINA', 'skip'))).toMatchObject({ code: 'TOUR_NOT_OFFERED', details: { state: 'none' } });
      await act('INDAH', 'start');
      expect(await refusalOf(act('INDAH', 'start'))).toMatchObject({ details: { state: 'running' } });
      expect(await refusalOf(act('INDAH', 'later'))).toMatchObject({ details: { state: 'running' } });
      expect(await db().collection('memberTours').countDocuments({ membershipId: office.id.RINA })).toBe(0);
    });
  });

  describe('P19.36-T2 AC-1 one KPM never reads or writes another’s tour (invariant §1)', () => {
    it('P19.36-T2 AC-1 a row under another KPM is not the reader’s: KPM B’s row for the same id is never read', async () => {
      await db().collection('memberTours').insertOne({
        kpmId: KPM_B, membershipId: office.id.INDAH, state: 'done', step: 4, steps: ['goal', 'activity', 'leads', 'calendar'],
        startedAt: null, endedAt: null, deletedAt: null, createdBy: null, updatedBy: null,
      });
      expect((await tour.read(office.as('INDAH'))).state).toBe('offered');
      await act('INDAH', 'start');
      // The write is KPM A's own row; B's is untouched.
      expect(await db().collection('memberTours').findOne({ kpmId: KPM_B })).toMatchObject({ state: 'done' });
      expect(await db().collection('memberTours').findOne({ kpmId: KPM_A })).toMatchObject({ state: 'running', step: 1 });
    });

    it('P19.36-T2 AC-1 a reader in KPM B sees nothing of KPM A’s tours', async () => {
      await act('INDAH', 'start');
      expect(await tour.read(office.as('B_AGENT'))).toEqual({ state: 'none', step: null, steps: [], leaderName: null });
      await refusalOf(act('B_AGENT', 'next'));
      expect(await db().collection('memberTours').countDocuments({ kpmId: KPM_B })).toBe(0);
    });

    it('P19.36-T2 AC-1 a membership of KPM A presented in KPM B is no membership there', async () => {
      const indah = office.as('INDAH');
      const forged = new RequestContext(indah.userId, 'none', { ...indah.membership!, kpmId: KPM_B });
      await expect(tour.read(forged)).rejects.toThrow();
      await expect(tour.act(forged, 'start')).rejects.toThrow();
      expect(await db().collection('memberTours').countDocuments({})).toBe(0);
    });
  });
});
