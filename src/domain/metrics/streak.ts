import { DateTime } from 'luxon';
import { addDays, type LocalDate } from '@/common/time/local-day';
import { STREAK, type FlameBand, type StreakState } from '@/domain/constants';

/** A member's streak as of an office day (R4; `STREAK_CURRENT`, `STREAK_RECORD`). */
export interface StreakReading {
  /** Days in a row with ≥ 1 activity, through today when today is logged, else through yesterday; `0` when broken. */
  current: number;
  /** The longest run ever, today's included. Kept when the streak breaks. */
  record: number;
  loggedToday: boolean;
  state: StreakState;
  flame: FlameBand;
}

/** How many days in a row, counted back from `from`, are logged. */
function runBack(logged: ReadonlySet<LocalDate>, from: LocalDate): number {
  let length = 0;
  for (let day = from; logged.has(day); day = addDays(day, -1)) length += 1;
  return length;
}

/**
 * **`STREAK_CURRENT`** (R4): days in a row with ≥ 1 activity, every day counting — **no rest days**. Today, not yet
 * logged, does not break it: the streak runs through yesterday until the office's 23.59 (`at_risk`). A day missed
 * before today ends it.
 */
export function currentStreak(logged: ReadonlySet<LocalDate>, today: LocalDate): { current: number; loggedToday: boolean } {
  const loggedToday = logged.has(today);
  return { loggedToday, current: runBack(logged, loggedToday ? today : addDays(today, -1)) };
}

/** **`STREAK_RECORD`**: the longest run of consecutive logged days among `days`, inside `[from, to]` when given. */
export function longestRun(days: Iterable<LocalDate>, within?: { from: LocalDate; to: LocalDate }): number {
  const sorted = [...new Set(days)]
    .filter((day) => !within || (day >= within.from && day <= within.to))
    .sort();
  let best = 0;
  let run = 0;
  let previous: LocalDate | null = null;
  for (const day of sorted) {
    run = previous !== null && addDays(previous, 1) === day ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }
  return best;
}

/**
 * **The flame's colour** (R4): grey < 7 · yellow 7+ · orange 14+ · red 30+ · purple 60+ (`STREAK.FLAME_BANDS`); a broken
 * streak's is dim blue.
 */
export function flameBand(current: number, broken = false): FlameBand {
  if (broken) return STREAK.BROKEN_BAND;
  return STREAK.FLAME_BANDS.reduce<FlameBand>((band, step) => (current >= step.from ? step.band : band), STREAK.FLAME_BANDS[0].band);
}

/**
 * **The strip's state** (R4): `safe` once today is logged; `at_risk` while a streak runs through yesterday and today
 * is not; `broken` when a missed day ended a streak there was; `none` before the first log.
 */
export function streakStateOf(current: number, loggedToday: boolean, record: number): StreakState {
  if (loggedToday) return 'safe';
  if (current > 0) return 'at_risk';
  return record > 0 ? 'broken' : 'none';
}

/** A member's whole reading from the office days they logged on (only days up to `today` are read). */
export function streakOf(logged: ReadonlySet<LocalDate>, today: LocalDate): StreakReading {
  const { current, loggedToday } = currentStreak(logged, today);
  const record = Math.max(longestRun([...logged].filter((day) => day <= today)), current);
  const state = streakStateOf(current, loggedToday, record);
  return { current, record, loggedToday, state, flame: flameBand(current, state === 'broken') };
}

/**
 * **Hours left to keep the streak** (R4; Case 6: *"logs nothing by 15.00 → sisa 9 jam"*): whole hours, rounded up, to
 * the office's next midnight — the day ends at 23.59 in its zone, never the server's (invariant §9).
 */
export function hoursLeftToday(now: Date, timezone: string): number {
  const local = DateTime.fromJSDate(now, { zone: 'utc' }).setZone(timezone);
  const midnight = local.plus({ days: 1 }).startOf('day');
  return Math.max(0, Math.ceil(midnight.diff(local, 'hours').hours - 1e-9));
}
