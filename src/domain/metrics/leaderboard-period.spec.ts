import { finalDayOf, periodOf, periodStatus, rankStandings, type Standing } from './leaderboard-period';

/** **The leaderboard's periods and its order** (UI-300, UI-301; the spec of 17 December 2026, §2, §3). */
describe('the leaderboard’s periods', () => {
  it('a week Monday to Sunday, a month, a year', () => {
    expect(periodOf('week', '2026-11-29')).toEqual({ period: 'week', from: '2026-11-23', to: '2026-11-29' });
    expect(periodOf('week', '2026-11-30')).toEqual({ period: 'week', from: '2026-11-30', to: '2026-12-06' });
    expect(periodOf('month', '2028-02-03')).toEqual({ period: 'month', from: '2028-02-01', to: '2028-02-29' });
    expect(periodOf('year', '2026-11-30')).toEqual({ period: 'year', from: '2026-01-01', to: '2026-12-31' });
  });

  it('is locked on the 4th; a week on Thursday; a year on 4 January', () => {
    expect(finalDayOf(periodOf('month', '2026-11-01'))).toBe('2026-12-04');
    expect(finalDayOf(periodOf('week', '2026-11-23'))).toBe('2026-12-03');
    expect(finalDayOf(periodOf('year', '2026-11-23'))).toBe('2027-01-04');
  });

  it('runs to its last day, then waits until 00.05 on the final day', () => {
    const month = periodOf('month', '2026-11-01');
    const finalAt = new Date('2026-12-04T00:05:00+07:00');
    const at = (iso: string) => periodStatus(month, iso.slice(0, 10), new Date(`${iso}:00+07:00`), finalAt);
    expect(at('2026-11-30T23:59')).toBe('running');
    expect(at('2026-12-01T00:00')).toBe('provisional');
    expect(at('2026-12-03T23:59')).toBe('provisional');
    expect(at('2026-12-04T00:04')).toBe('provisional');
    expect(at('2026-12-04T00:05')).toBe('final');
  });
});

describe('the leaderboard’s order', () => {
  const row = (membershipId: string, over: Partial<Standing> = {}): Standing =>
    ({ membershipId, points: 121, closings: 2, recruits: 1, reachedOn: '2026-11-20', reachedAt: 1, ...over });
  const order = (rows: Standing[]) => rankStandings(rows).map((r) => [r.membershipId, r.rank, r.tie]);

  it('points, then closings, recruits and who was there first; no place shared, and why said under the lower one', () => {
    expect(order([
      row('later', { reachedOn: '2026-11-21' }), row('first'), row('recruits', { recruits: 0 }), row('closings', { closings: 1, recruits: 5 }),
      row('most', { points: 122, closings: 0 }),
    ])).toEqual([['most', 1, null], ['first', 2, null], ['later', 3, 'later'], ['recruits', 4, 'recruits'], ['closings', 5, 'closings']]);
    expect(order([row('b', { reachedAt: 9 }), row('a', { reachedAt: 8 })])).toEqual([['a', 1, null], ['b', 2, 'later']]);
  });
});
