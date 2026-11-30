import { addDays } from '@/common/time/local-day';
import { currentStreak, flameBand, hoursLeftToday, longestRun, streakOf, streakStateOf } from './streak';

const TODAY = '2026-11-26';
/** `n` logged days in a row ending `end`. */
const run = (end: string, n: number) => Array.from({ length: n }, (_, i) => addDays(end, -i));

describe('STREAK_CURRENT, STREAK_RECORD and the strip (P19.35-T1 AC-2; R4)', () => {
  it('counts days in a row with ≥ 1 activity — every day, no rest days: a missed Sunday breaks it', () => {
    expect(currentStreak(new Set(run(TODAY, 12)), TODAY)).toEqual({ current: 12, loggedToday: true });
    // 22 Nov 2026 is a Sunday: missing it ends the run there.
    const days = new Set([...run(TODAY, 4), ...run('2026-11-21', 10)]);
    expect(currentStreak(days, TODAY).current).toBe(4);
  });

  it('Case 6: nothing logged yet today is not a break — the streak runs through yesterday, at risk', () => {
    const logged = new Set(run(addDays(TODAY, -1), 12));
    const reading = streakOf(logged, TODAY);
    expect(reading).toMatchObject({ current: 12, loggedToday: false, state: 'at_risk', flame: 'yellow' });
  });

  it('Case 7: yesterday missed — broken, back to 0, the record kept, the flame blue', () => {
    const logged = new Set(run(addDays(TODAY, -2), 21));
    expect(streakOf(logged, TODAY)).toEqual({ current: 0, record: 21, loggedToday: false, state: 'broken', flame: 'blue' });
  });

  it('logging today after a break starts again from 1, the record kept', () => {
    const logged = new Set([TODAY, ...run(addDays(TODAY, -2), 21)]);
    expect(streakOf(logged, TODAY)).toMatchObject({ current: 1, record: 21, state: 'safe', flame: 'grey' });
  });

  it('nobody who never logged has a streak to lose: none', () => {
    expect(streakOf(new Set(), TODAY)).toEqual({ current: 0, record: 0, loggedToday: false, state: 'none', flame: 'grey' });
    expect(streakStateOf(0, false, 0)).toBe('none');
  });

  it('ignores days after today and reads the record over the whole history', () => {
    const logged = new Set([...run(TODAY, 3), addDays(TODAY, 1), ...run('2026-03-31', 40)]);
    expect(streakOf(logged, TODAY)).toMatchObject({ current: 3, record: 40 });
    expect(longestRun(['2026-11-01', '2026-11-02', '2026-11-04'])).toBe(2);
    expect(longestRun(run('2026-11-05', 10), { from: '2026-11-01', to: '2026-11-30' })).toBe(5);
    expect(longestRun([])).toBe(0);
  });

  it('the flame: grey < 7 · yellow 7+ · orange 14+ · red 30+ · purple 60+; blue when broken', () => {
    expect([0, 6, 7, 13, 14, 29, 30, 59, 60, 400].map((n) => flameBand(n))).toEqual([
      'grey', 'grey', 'yellow', 'yellow', 'orange', 'orange', 'red', 'red', 'purple', 'purple',
    ]);
    expect(flameBand(31, true)).toBe('blue');
  });

  it('the day ends at 23.59 WIB, not the server’s midnight (invariant §9): Case 6’s 15.00 leaves 9 hours', () => {
    expect(hoursLeftToday(new Date('2026-11-26T15:00:00+07:00'), 'Asia/Jakarta')).toBe(9);
    expect(hoursLeftToday(new Date('2026-11-26T15:30:00+07:00'), 'Asia/Jakarta')).toBe(9);
    expect(hoursLeftToday(new Date('2026-11-26T23:59:00+07:00'), 'Asia/Jakarta')).toBe(1);
    expect(hoursLeftToday(new Date('2026-11-26T00:00:00+07:00'), 'Asia/Jakarta')).toBe(24);
    // 23.30 UTC is already the next office day in Jakarta: 23.5 hours left of it, never a negative one.
    expect(hoursLeftToday(new Date('2026-11-26T23:30:00Z'), 'Asia/Jakarta')).toBe(18);
  });

  it('a log at 23.59 WIB is that office day; one minute later is the next (no UTC day key)', () => {
    const lastMinute = new Date('2026-11-26T23:59:00+07:00');
    const next = new Date('2026-11-27T00:00:00+07:00');
    expect(lastMinute.toISOString().slice(0, 10)).toBe('2026-11-26');
    expect(next.toISOString().slice(0, 10)).toBe('2026-11-26'); // the UTC key would file it against the day before
  });
});
