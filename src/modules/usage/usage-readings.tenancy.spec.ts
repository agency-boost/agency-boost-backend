import mongoose from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { addDays } from '@/common/time/local-day';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';

/** 10:00 on Friday 20 November 2026 in Jakarta. */
const NOW = new Date('2026-11-20T03:00:00Z');
const TODAY = '2026-11-20';
const DAY = { today: TODAY, timezone: 'Asia/Jakarta' };
const KPM_A = '66f0000000000000000000a1';
const KPM_B = '66f0000000000000000000b1';
const RINA = '66f000000000000000000101';
const BUDI = '66f000000000000000000102';
const DEWI = '66f000000000000000000103';
const SITI = '66f000000000000000000104';

const leader = (kpmId = KPM_A) => new RequestContext('u-ab', 'none', {
  membershipId: '66f000000000000000000100', kpmId, orgLevelCode: 'AB', hierarchyRole: 'ab',
  status: 'active', isKpmOwner: false, isKpmAdmin: false, directCount: 4,
} as never);

const day = (kpmId: string, membershipId: string, localDate: string, total: number, deletedAt: Date | null = null) => ({
  kpmId, membershipId, localDate, deletedAt, source: 'self', enteredByMembershipId: membershipId, version: 1,
  frozenAt: null, corrections: [],
  entries: total === 0 ? [] : [{ activityTypeId: 't-LEADS_CONTACTED', activityTypeCode: 'LEADS_CONTACTED', count: total }],
  totalCount: total,
});

/**
 * **`UsageReadings.usageOf`: each person's use of the app** (P19.17-T1 AC-4; ADR-0267 §4): *Pakai* in a period,
 * *Pernah pakai*, *Pakai 14 hari terakhir* — any action of their own (UI-301) — the days of the last 30 and *Power user
 * ★*, a saved day, an all-zero one included (ADR-0042); office days throughout, within the office.
 */
describe('usage per person, read (P19.17-T1 AC-4)', () => {
  let wired: ReturnType<typeof configModule>;

  beforeAll(async () => {
    await startMongo();
    wired = configModule(NOW);
  });
  afterAll(stopMongo);
  beforeEach(async () => {
    await clearCollections();
    const rows = [
      // Rina: ten days of the last thirty, every third day back from today — a power user, today the latest.
      ...Array.from({ length: 10 }, (_, i) => day(KPM_A, RINA, addDays(TODAY, -3 * i), 1)),
      // Budi: an all-zero day 14 days back (it counts), and an older one in October.
      day(KPM_A, BUDI, '2026-11-06', 0),
      day(KPM_A, BUDI, '2026-10-02', 4),
      // Dewi: last in August, so > 14 hari; a deleted day yesterday never reads.
      day(KPM_A, DEWI, '2026-08-15', 2),
      day(KPM_A, DEWI, '2026-11-19', 5, NOW),
      // Another office's days against Siti's id: never hers here.
      ...Array.from({ length: 12 }, (_, i) => day(KPM_B, SITI, addDays(TODAY, -i), 1)),
    ];
    await mongoose.connection.db!.collection('activityLogs').insertMany(rows as never);
  });

  const NOVEMBER = { from: '2026-11-01', to: '2026-11-30' };

  it('P19.17-T1 AC-4 reads each person’s usage, every one asked about answered', async () => {
    const usage = await wired.usageReadings.usageOf(leader(), [RINA, BUDI, DEWI, SITI], DAY, NOVEMBER);

    expect(usage.get(RINA)).toEqual({
      lastUsedOn: TODAY, everUsed: true, daysSinceLastUsed: 0, usedLast14Days: true,
      daysLoggedLast30: 10, powerUser: true, status: 'recent', usedInPeriod: true, powerStatus: null, powerUserLastMonth: null,
    });
    expect(usage.get(BUDI)).toEqual({
      lastUsedOn: '2026-11-06', everUsed: true, daysSinceLastUsed: 14, usedLast14Days: true,
      daysLoggedLast30: 1, powerUser: false, status: 'recent', usedInPeriod: true, powerStatus: null, powerUserLastMonth: null,
    });
    expect(usage.get(DEWI)).toMatchObject({
      lastUsedOn: '2026-08-15', daysSinceLastUsed: 97, usedLast14Days: false, daysLoggedLast30: 0,
      status: 'lapsed', usedInPeriod: false,
    });
    // Siti logged only in another office: nothing here, Belum pernah.
    expect(usage.get(SITI)).toMatchObject({ everUsed: false, status: 'never', daysLoggedLast30: 0, usedInPeriod: false });
  });

  it('UI-304 Power user: now, once (the latest month with ten days) and never — within the office', async () => {
    const tenDays = (id: string, month: string, n = 10) =>
      Array.from({ length: n }, (_, i) => day(KPM_A, id, `${month}-${String(i + 1).padStart(2, '0')}`, 1));
    await mongoose.connection.db!.collection('activityLogs').insertMany([
      ...tenDays(BUDI, '2026-07'), ...tenDays(BUDI, '2026-08', 12), ...tenDays(BUDI, '2026-09', 9),
    ] as never);
    const usage = await wired.usageReadings.usageOf(leader(), [RINA, BUDI, DEWI, SITI], DAY, undefined, { powerHistory: true });
    const power = (id: string) => [usage.get(id)?.powerStatus, usage.get(id)?.powerUserLastMonth, usage.get(id)?.daysLoggedLast30];
    expect(power(RINA)).toEqual(['now', null, 10]);
    expect(power(BUDI)).toEqual(['past', '2026-08', 1]);
    expect(power(DEWI)).toEqual(['never', null, 0]);
    // Twelve days in another office make nobody a power user here.
    expect(power(SITI)).toEqual(['never', null, 0]);
  });

  it('P19.17-T1 AC-4 reads a period outside the last 30 days with its own read: Pakai in October', async () => {
    const usage = await wired.usageReadings.usageOf(leader(), [BUDI, DEWI], DAY, { from: '2026-10-01', to: '2026-10-31' });
    expect(usage.get(BUDI)?.usedInPeriod).toBe(true);
    expect(usage.get(DEWI)?.usedInPeriod).toBe(false);
  });

  it('P19.17-T1 AC-4 answers Pakai only for a period asked about, and nothing for an empty list', async () => {
    expect((await wired.usageReadings.usageOf(leader(), [RINA], DAY)).get(RINA)?.usedInPeriod).toBeNull();
    expect(await wired.usageReadings.usageOf(leader(), [], DAY)).toEqual(new Map());
  });

  it('P19.17-T1 AC-4 reads the other office’s own days there, and never this office’s (cross-tenant)', async () => {
    const asB = await wired.usageReadings.usageOf(leader(KPM_B), [SITI, RINA], DAY, NOVEMBER);
    expect(asB.get(SITI)).toMatchObject({ daysLoggedLast30: 12, powerUser: true, status: 'recent' });
    expect(asB.get(RINA)).toMatchObject({ everUsed: false, status: 'never' });
  });

  /*
   * **UI-301** (the owner's rule R1, 2026-12-17): *Pakai* is any action of the person's own. Each source alone, with
   * everything else empty, so a source that stopped being read fails by name.
   */
  describe('UI-301 Pakai is any action of the person’s own', () => {
    const COACH = '66f000000000000000000100';
    /** 23:30 UTC on 17 November: already the 18th in Jakarta. */
    const AT = new Date('2026-11-17T23:30:00Z');
    const ON = '2026-11-18';
    const col = (name: string) => mongoose.connection.db!.collection(name);
    const usageOf = async (id: string, today = TODAY, period?: { from: string; to: string }) =>
      (await wired.usageReadings.usageOf(leader(), [id], { ...DAY, today }, period)).get(id)!;
    const row = (over: Record<string, unknown>) => ({ kpmId: KPM_A, deletedAt: null, ...over });
    /** Rina did it: the collection and the row. */
    const OWN: Record<string, [string, Record<string, unknown>]> = {
      'a lead added': ['leads', { ownerMembershipId: RINA, createdBy: RINA, createdAt: AT }],
      'a lead changed': ['leads', { ownerMembershipId: BUDI, createdBy: null, updatedBy: RINA, updatedAt: AT }],
      'a lead moved': ['leads', { ownerMembershipId: RINA, transitions: [{ at: AT, byMembershipId: RINA }] }],
      'a lead noted': ['leads', { ownerMembershipId: RINA, historyNotes: [{ at: AT, byMembershipId: RINA }] }],
      'a lead committed': ['leads', { ownerMembershipId: RINA, commitments: [{ at: AT, byMembershipId: RINA }] }],
      'a lead’s follow-up done': ['leads', { ownerMembershipId: RINA, nextActionDone: { at: AT, byMembershipId: RINA } }],
      'a goal set': ['goals', { membershipId: RINA, savedByMembershipId: RINA, savedAt: AT, updatedBy: null }],
      'a goal set, then changed by a leader': ['goals', {
        membershipId: RINA, savedByMembershipId: COACH, savedAt: NOW, updatedBy: COACH, updatedAt: NOW,
        revisions: [{ at: AT, byMembershipId: RINA }],
      }],
      'a module finished': ['trainingProgress', { membershipId: RINA, moduleCode: 'M1', status: 'done', completedAt: AT }],
      'a QR check-in': ['eventRsvps', { membershipId: RINA, eventId: 'e1', checkInMethod: 'qr', checkedInAt: AT }],
      'a campaign joined': ['campaignChases', { membershipId: RINA, campaignCode: 'C1', chasing: true, chasedAt: AT }],
      'a Proposal PDF': ['proposals', { ownerMembershipId: RINA, leadId: 'l1', firstDoneAt: AT, doneAt: null }],
      'a Financial Needs Analysis': ['fnaAnalyses', { ownerMembershipId: RINA, leadId: 'l1', savedAt: AT }],
      'a Calendar item': ['calendarEvents', { organiserMembershipId: RINA, createdAt: AT }],
      'a 1-on-1 received': ['coachingSessions', { coacheeMembershipId: RINA, coachMembershipId: COACH, status: 'finalized', date: ON }],
      'a 1-on-1 held': ['coachingSessions', { coacheeMembershipId: BUDI, coachMembershipId: RINA, status: 'reopened', date: ON }],
    };

    beforeEach(clearCollections);

    it.each(Object.keys(OWN))('counts %s, on the office’s day', async (name) => {
      const [collection, over] = OWN[name];
      await col(collection).insertOne(row(over) as never);
      expect(await usageOf(RINA, TODAY, { from: ON, to: TODAY })).toEqual({
        lastUsedOn: ON, everUsed: true, daysSinceLastUsed: 2, usedLast14Days: true, usedInPeriod: true, status: 'recent',
        // Power user stays activity days: no other action is one.
        daysLoggedLast30: 0, powerUser: false, powerStatus: null, powerUserLastMonth: null,
      });
      // The day before it, nothing yet; another office reads nothing of it.
      expect(await usageOf(RINA, '2026-11-17')).toMatchObject({ everUsed: false, status: 'never' });
      expect((await wired.usageReadings.usageOf(leader(KPM_B), [RINA], DAY)).get(RINA)!.everUsed).toBe(false);
    });

    /** Somebody else did it for Rina, or it is not finished: never Rina's. */
    const NOT_OWN: Record<string, [string, Record<string, unknown>]> = {
      'a goal a leader set': ['goals', { membershipId: RINA, savedByMembershipId: COACH, savedAt: AT, updatedBy: COACH, updatedAt: AT }],
      'a goal nobody is named on': ['goals', { membershipId: RINA, savedByMembershipId: null, savedAt: AT, updatedBy: null, updatedAt: AT }],
      'an activity day a leader saved': ['activityLogs', { ...day(KPM_A, RINA, ON, 3), source: 'proxy', enteredByMembershipId: COACH }],
      'a lead a leader added for them': ['leads', { ownerMembershipId: RINA, createdBy: COACH, createdAt: AT, updatedBy: COACH, updatedAt: AT }],
      'a module only opened': ['trainingProgress', { membershipId: RINA, moduleCode: 'M1', status: 'in_progress', startedAt: AT, completedAt: null }],
      'a check-in a steward ticked': ['eventRsvps', { membershipId: RINA, eventId: 'e1', checkInMethod: 'manual', checkedInAt: AT }],
      'an RSVP alone': ['eventRsvps', { membershipId: RINA, eventId: 'e1', rsvpStatus: 'going', rsvpAt: AT, checkInMethod: null, checkedInAt: null }],
      'a proposal draft': ['proposals', { ownerMembershipId: RINA, leadId: 'l1', firstDoneAt: null, doneAt: null, createdAt: AT }],
      'a 1-on-1 still a draft': ['coachingSessions', { coacheeMembershipId: RINA, coachMembershipId: COACH, status: 'draft', date: ON }],
      'a deleted Calendar item': ['calendarEvents', { organiserMembershipId: RINA, createdAt: AT, deletedAt: NOW }],
    };
    it.each(Object.keys(NOT_OWN))('does not count %s', async (name) => {
      const [collection, over] = NOT_OWN[name];
      await col(collection).insertOne(row(over) as never);
      expect(await usageOf(RINA)).toMatchObject({ lastUsedOn: null, everUsed: false, status: 'never' });
    });

    it('a day a leader saved for an agent is the leader’s use, and still the agent’s activity day (Power user)', async () => {
      await col('activityLogs').insertMany(Array.from({ length: 10 }, (_, i) => ({
        ...day(KPM_A, RINA, addDays(TODAY, -i), 1), source: 'proxy', enteredByMembershipId: COACH,
      })) as never);
      expect(await usageOf(RINA)).toMatchObject({ everUsed: false, daysLoggedLast30: 10, powerUser: true });
      expect(await usageOf(COACH)).toMatchObject({ lastUsedOn: TODAY, daysLoggedLast30: 0, powerUser: false });
      // The Overview's read, which takes both facts from one read of the days, says the same.
      const both = await wired.usageReadings.usageOf(leader(), [RINA, COACH], DAY, undefined, { powerHistory: true });
      expect(both.get(RINA)).toMatchObject({ everUsed: false, daysLoggedLast30: 10, powerStatus: 'now' });
      expect(both.get(COACH)).toMatchObject({ lastUsedOn: TODAY, daysLoggedLast30: 0, powerStatus: 'never' });
      expect((await wired.usageReadings.usageOf(leader(KPM_B), [RINA, COACH], DAY, undefined, { powerHistory: true })).get(COACH)!.everUsed).toBe(false);
    });

    it('takes the latest of every source', async () => {
      await col('activityLogs').insertOne(day(KPM_A, RINA, '2026-11-02', 1) as never);
      await col('goals').insertOne(row(OWN['a goal set'][1]) as never);
      await col('proposals').insertOne(row({ ...OWN['a Proposal PDF'][1], firstDoneAt: new Date('2026-11-10T03:00:00Z') }) as never);
      expect((await usageOf(RINA)).lastUsedOn).toBe(ON);
      expect((await usageOf(RINA, '2026-11-15')).lastUsedOn).toBe('2026-11-10');
    });
  });
});
