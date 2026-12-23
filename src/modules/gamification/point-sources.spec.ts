import {
  activityEntries, checkInEntries, closingEntries, coachingEntries, countedAsOf, leadEntries, reconcile, recruitEntries, trainingEntries,
} from './point-sources';

const day = (localDate: string, entries: [string, number][], membershipId = 'm1') => ({
  membershipId, localDate,
  totalCount: entries.reduce((sum, [, n]) => sum + n, 0),
  entries: entries.map(([activityTypeCode, count]) => ({ activityTypeCode, count })),
});

describe('what each source earns (P19.35-T1 AC-1; R5)', () => {
  it('+1 a day with ≥ 1 activity and +3 per sales meeting, by code; a submission and an all-zero day earn nothing', () => {
    const rows = activityEntries([
      day('2026-11-24', [['SELL_PRESENTATION', 2], ['SELL_SUBMISSION', 3], ['LEADS_CONTACTED', 1]]),
      day('2026-11-25', [['SELL_PRESENTATION', 0], ['LEADS_CONTACTED', 0]]),
    ]);
    expect(rows.map((r) => [r.source, r.sourceKey, r.points])).toEqual([
      ['activity_day', 'activity_day:2026-11-24', 1],
      ['sales_meeting', 'sales_meeting:2026-11-24:1', 3],
      ['sales_meeting', 'sales_meeting:2026-11-24:2', 3],
    ]);
  });

  it('+2 per new lead, on the office day it was created (Jakarta, not UTC)', () => {
    const [row] = leadEntries([{ id: 'l1', ownerMembershipId: 'm1', createdAt: new Date('2026-11-23T18:30:00Z') }], 'Asia/Jakarta');
    expect(row).toEqual({
      membershipId: 'm1', source: 'lead', sourceKey: 'lead:l1', points: 2, localDate: '2026-11-24', refId: 'l1', detail: null,
      at: new Date('2026-11-23T18:30:00Z'),
    });
  });

  it('a Final counts rows earned before its moment, not voided then, nor inside a void a later revive ended (countedAsOf)', () => {
    const asOf = new Date('2026-12-04T17:05:00Z');
    expect(countedAsOf(null)).toEqual({ voidedAt: null });
    expect(countedAsOf(asOf)).toEqual({
      earnedAt: { $lt: asOf },
      $or: [{ voidedAt: null }, { voidedAt: { $gte: asOf } }],
      $nor: [{ lastVoidedAt: { $lte: asOf }, revivedAt: { $gt: asOf } }],
    });
  });

  it('+3 per coaching session to both sides — held by the leader, attended by the agent', () => {
    const rows = coachingEntries([{ id: 's1', coachMembershipId: 'lead', coacheeMembershipId: 'agent', date: '2026-11-23' }]);
    expect(rows.map((r) => [r.membershipId, r.sourceKey, r.points, r.detail])).toEqual([
      ['lead', 'coaching:s1:held', 3, 'held'], ['agent', 'coaching:s1:attended', 3, 'attended'],
    ]);
  });

  it('+5 per QR check-in, keyed as the check-in hands itself over; +5 per module finished', () => {
    expect(checkInEntries([{ membershipId: 'm1', eventId: 'e1', localDate: '2026-11-26', sourceKey: 'event_check_in:e1:m1' }])[0])
      .toMatchObject({ source: 'event_check_in', points: 5, sourceKey: 'event_check_in:e1:m1', refId: 'e1' });
    expect(trainingEntries([{ membershipId: 'm1', moduleCode: 'M01', completedAt: new Date('2026-11-22T10:00:00Z') }], 'Asia/Jakarta')[0])
      .toMatchObject({ source: 'training_module', points: 5, sourceKey: 'training_module:M01', localDate: '2026-11-22' });
  });

  it('+20 per recruit to whoever registered them, on the join date; nobody on record earns nobody anything', () => {
    const rows = recruitEntries([
      { membershipId: 'r1', joinDate: '2026-11-10', registeredByMembershipId: 'm1' },
      { membershipId: 'r2', joinDate: '2026-11-11', registeredByMembershipId: null },
    ]);
    expect(rows).toEqual([{
      membershipId: 'm1', source: 'recruit', sourceKey: 'recruit:r1', points: 20, localDate: '2026-11-10', refId: 'r1', detail: null,
    }]);
  });

  it('+20 per closing the office’s upload names, dated by the upload, the k-th keyed by its month', () => {
    const rows = closingEntries([{ membershipId: 'm1', month: '2026-10', policies: 2, namedOn: '2026-11-05' }]);
    expect(rows.map((r) => [r.sourceKey, r.points, r.localDate, r.detail])).toEqual([
      ['closing:2026-10:1', 20, '2026-11-05', '2026-10'], ['closing:2026-10:2', 20, '2026-11-05', '2026-10'],
    ]);
  });
});

describe('the reconcile (ADR-0294 §2): idempotent, append-only', () => {
  const want = activityEntries([day('2026-11-24', [['SELL_PRESENTATION', 2]])]);

  it('writes only what is missing — a second settle writes nothing', () => {
    expect(reconcile(want, []).insert).toHaveLength(3);
    const written = want.map((w, i) => ({ id: `x${i}`, membershipId: w.membershipId, sourceKey: w.sourceKey, voided: false }));
    expect(reconcile(want, written)).toEqual({ insert: [], voidIds: [], reviveIds: [] });
  });

  it('voids what a source withdrew (a presentation taken back with −) and revives what returns', () => {
    const written = [
      { id: 'a', membershipId: 'm1', sourceKey: 'activity_day:2026-11-24', voided: false },
      { id: 'b', membershipId: 'm1', sourceKey: 'sales_meeting:2026-11-24:1', voided: true },
      { id: 'c', membershipId: 'm1', sourceKey: 'sales_meeting:2026-11-24:2', voided: false },
      { id: 'd', membershipId: 'm1', sourceKey: 'sales_meeting:2026-11-24:3', voided: false },
    ];
    expect(reconcile(want, written)).toEqual({ insert: [], voidIds: ['d'], reviveIds: ['b'] });
  });

  it('keeps one member’s key apart from another’s', () => {
    const other = [{ id: 'z', membershipId: 'm2', sourceKey: 'activity_day:2026-11-24', voided: false }];
    const plan = reconcile(want, other);
    expect(plan.insert).toHaveLength(3);
    expect(plan.voidIds).toEqual(['z']);
  });
});
