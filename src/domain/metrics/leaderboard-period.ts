import { DateTime } from 'luxon';
import { addDays, endOfMonth, type LocalDate } from '@/common/time/local-day';
import { LEADERBOARD, type LeaderboardPeriod } from '@/domain/constants';

/** One period of the leaderboard: a week Monday to Sunday, a calendar month, or a calendar year, in office days. */
export interface PeriodSpan {
  period: LeaderboardPeriod;
  from: LocalDate;
  to: LocalDate;
}

/** The period of its kind that holds `day`. */
export function periodOf(period: LeaderboardPeriod, day: LocalDate): PeriodSpan {
  if (period === 'month') return { period, from: `${day.slice(0, 7)}-01`, to: endOfMonth(day) };
  if (period === 'year') return { period, from: `${day.slice(0, 4)}-01-01`, to: `${day.slice(0, 4)}-12-31` };
  const from = addDays(day, 1 - DateTime.fromISO(day, { zone: 'utc' }).weekday);
  return { period, from, to: addDays(from, 6) };
}

/** The day a period is locked: the one after its grace days (`LEADERBOARD.GRACE_DAYS`) — the 4th, for a month. */
export const finalDayOf = (span: PeriodSpan): LocalDate => addDays(span.to, LEADERBOARD.GRACE_DAYS + 1);

/** *Berjalan* · *Sementara* · *Final* (UI-301): `finalAt` is 00.05 on the final day in the office's zone. */
export type PeriodStatus = 'running' | 'provisional' | 'final';
export function periodStatus(span: PeriodSpan, today: LocalDate, now: Date, finalAt: Date): PeriodStatus {
  if (today <= span.to) return 'running';
  return now.getTime() < finalAt.getTime() ? 'provisional' : 'final';
}

/** One person's period, as the ledger sums it. */
export interface Standing {
  membershipId: string;
  points: number;
  closings: number;
  recruits: number;
  /** When the last row that made their total counted: its office day, then when it was written. */
  reachedOn: LocalDate;
  reachedAt: number;
}

/** Why somebody is below another with the same points: fewer closings, fewer recruits, or there later. */
export type TieReason = 'closings' | 'recruits' | 'later';

/**
 * **The order** (UI-301): points, then closings, then recruits, then whoever reached that total first; ranks are 1, 2, 3…
 * and never shared. `tie` says what put a row under the one above it when their points are the same.
 */
export function rankStandings<T extends Standing>(rows: readonly T[]): (T & { rank: number; tie: TieReason | null })[] {
  const sorted = [...rows].sort((a, b) => b.points - a.points || b.closings - a.closings || b.recruits - a.recruits
    || a.reachedOn.localeCompare(b.reachedOn) || a.reachedAt - b.reachedAt || a.membershipId.localeCompare(b.membershipId));
  return sorted.map((row, i) => {
    const above = sorted[i - 1];
    const tie = !above || above.points !== row.points ? null
      : above.closings !== row.closings ? 'closings' : above.recruits !== row.recruits ? 'recruits' : 'later';
    return { ...row, rank: i + 1, tie };
  });
}
