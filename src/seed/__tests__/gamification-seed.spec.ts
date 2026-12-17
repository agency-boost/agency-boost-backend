import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { gamificationModule } from '../../../test/gamification-office';
import { seedDemo } from '../demo';

const RUN_MS = 240_000;
const quiet = () => undefined;
const col = (name: string) => mongoose.connection.db!.collection(name);

async function as(email: string): Promise<RequestContext> {
  const kpm = await col('kpms').findOne({ code: '0417' });
  const account = await col('users').findOne({ email });
  const member = (await col('memberships').findOne({ kpmId: String(kpm!._id), userId: String(account!._id), status: 'active' }))!;
  return new RequestContext(String(member.userId), 'none', {
    membershipId: String(member._id), kpmId: member.kpmId, orgLevelCode: member.orgLevelCode,
    hierarchyRole: member.role, status: 'active', isKpmOwner: false, isKpmAdmin: false, directCount: 0,
  } as never);
}

/** P19.35-T4 AC-1: what 0417's demo shows on Pencapaian, the Streak sheet, the leaderboard and Bintang KPM. */
describe('P19.35-T4 AC-1 the gamification seed', () => {
  const clock = new FixedClock(new Date('2026-11-29T08:00:00Z'));
  let wired: ReturnType<typeof gamificationModule>;

  beforeAll(async () => {
    await startMongo();
    await clearCollections();
    await seedDemo({ clock, log: quiet });
    wired = gamificationModule(clock.now());
    await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
  }, RUN_MS);
  afterAll(stopMongo);

  it('Pencapaian: tiers at several levels — the Owner Platinum, Dewi Gold, Agus Silver, Raka Bronze', async () => {
    expect((await wired.service.me(await as('owner@kpm0417.test'))).tier.code).toBe('PLATINUM');
    expect((await wired.service.me(await as('dewi@kpm0417.test'))).tier.code).toBe('GOLD');
    expect((await wired.service.me(await as('agus@kpm0417.test'))).tier.code).toBe('SILVER');
    expect((await wired.service.me(await as('raka@kpm0417.test'))).tier.code).toBe('BRONZE');
  });

  it('the strip in every state: logged today, not yet logged today (Case 6), broken (Case 7), none', async () => {
    expect((await wired.service.me(await as('indah@kpm0417.test'))).streak).toMatchObject({ state: 'safe' });
    expect((await wired.service.me(await as('satria@kpm0417.test'))).streak).toMatchObject({ state: 'at_risk' });
    expect((await wired.service.me(await as('owner@kpm0417.test'))).streak).toMatchObject({ state: 'broken', flame: 'blue' });
    expect((await wired.service.me(await as('budi@kpm0417.test'))).streak).toMatchObject({ state: 'broken' });
    expect((await wired.service.me(await as('raka@kpm0417.test'))).streak).toMatchObject({ state: 'none' });
  });

  it('Case 10: a member above Bronze is owed the celebration once', async () => {
    expect((await wired.service.me(await as('dewi@kpm0417.test'))).celebration?.tier.code).toBe('GOLD');
  });

  it('the leaderboard has a podium, Bintang KPM a winner for every recognition and Naik tier a list — never a test account', async () => {
    const owner = await as('owner@kpm0417.test');
    const board = await wired.leaderboard.leaderboard(owner, {});
    expect(board.rows.slice(0, 3).every((r) => r.points > 0)).toBe(true);
    const tests = await col('memberships').find({ testAccount: true }).project({ _id: 1 }).toArray();
    const testIds = new Set(tests.map((t) => String(t._id)));
    expect(board.rows.filter((r) => testIds.has(r.membershipId))).toEqual([]);
    const { recognitions, naikTier } = await wired.service.recognitions(owner);
    expect(recognitions.map((r) => [r.code, r.winner !== null])).toEqual([
      ['MOST_CLOSINGS', true], ['MOST_PRESENTATIONS', true], ['MOST_RECRUITS', true],
      ['MOST_RECRUIT_PRESENTATIONS', true], ['BEST_COACH', true], ['LONGEST_STREAK', true],
    ]);
    expect(naikTier.total).toBeGreaterThan(4);
  });

  it('the Streak sheet: Agus’s team has somebody not logged today on top; the KPM tab its longest streaks', async () => {
    const sheet = await wired.service.streak(await as('agus@kpm0417.test'), {});
    expect(sheet.team!.people[0].loggedToday).toBe(false);
    expect(sheet.kpm.length).toBeGreaterThan(3);
  });

  it('a second run writes nothing', async () => {
    const second = await seedDemo({ clock, log: quiet });
    expect(second.written.activityLogs ?? 0).toBe(0);
  });
});
