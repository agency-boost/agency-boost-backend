import { addDays, type LocalDate } from '@/common/time/local-day';
import { USAGE, type UsageStatus } from '@/domain/constants/usage';

/**
 * **One person's use of AgencyBoost** (`APP_USE_IN_PERIOD`, `APP_EVER_USED`, `APP_USED_LAST_14D`, `POWER_USER`;
 * the metric registry §A.20; ADR-0267 §4). Pure: the reading behind it is `UsageReadings.usageOf`.
 *
 * **Two facts** (the owner's rules R1 and R5, 2026-12-17; UI-301): a person **used** the app on a day they did anything
 * in it themselves (`OwnActions`); they are a **power user** by the days with a saved activity, an all-zero one included
 * (ADR-0042). Every day is an **office day** (`YYYY-MM-DD` in `kpms.timezone`, invariant §9): the caller passes the
 * office's today from `TenantDay`, never the server's.
 */
export interface UsageReading {
  /** The latest office day the person did anything themselves, ever; `null`: never. */
  lastUsedOn: LocalDate | null;
  /** *Pernah pakai*: at least one such day, ever. */
  everUsed: boolean;
  /** Whole days from `lastUsedOn` to today (today is 0); `null` with none. */
  daysSinceLastUsed: number | null;
  /** *Pakai 14 hari terakhir*: `daysSinceLastUsed ≤ USAGE.RECENT_MAX_DAYS`. */
  usedLast14Days: boolean;
  /** Days with a saved activity in the last `USAGE.POWER_USER_WINDOW_DAYS`, today included. */
  daysLoggedLast30: number;
  /** *Power user ★*: `daysLoggedLast30 ≥ USAGE.POWER_USER_MIN_DAYS`. */
  powerUser: boolean;
  /**
   * *Power user*'s three groups (R5, UI-304): `now`; `past`, at least `POWER_USER_MIN_DAYS` days in some calendar month
   * but not now; `never`. `null` when the past was not read.
   */
  powerStatus: PowerUserStatus | null;
  /** The latest calendar month (`YYYY-MM`) with that many days; `null` with none, or when the past was not read. */
  powerUserLastMonth: string | null;
  /** `never` *Belum pernah* · `lapsed` *> 14 hari* · `recent` *≤ 14 hari*. */
  status: UsageStatus;
  /** *Pakai*: at least one action of their own in the period asked about; `null` when no period was asked about. */
  usedInPeriod: boolean | null;
}

/** *Belum pernah* · *Dulu power user* · *Power user*. */
export const POWER_USER_STATUSES = ['never', 'past', 'now'] as const;
export type PowerUserStatus = (typeof POWER_USER_STATUSES)[number];

/** Whole calendar days from `from` to `to` — office dates, so no zone moves them (`local-day.ts`, UTC arithmetic). */
export function daysFrom(from: LocalDate, to: LocalDate): number {
  const at = (d: LocalDate) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.round((at(to) - at(from)) / 86_400_000);
}

/** The last `USAGE.POWER_USER_WINDOW_DAYS` office days, today included: the window *Power user* counts over. */
export function powerUserWindow(today: LocalDate): { from: LocalDate; to: LocalDate } {
  return { from: addDays(today, -(USAGE.POWER_USER_WINDOW_DAYS - 1)), to: today };
}

/** The usage bucket from the days since the latest day used: `null` is *Belum pernah*. */
export function usageStatus(daysSinceLastUsed: number | null): UsageStatus {
  if (daysSinceLastUsed === null) return 'never';
  return daysSinceLastUsed <= USAGE.RECENT_MAX_DAYS ? 'recent' : 'lapsed';
}

/**
 * **A person's usage, from three facts read once**: the latest day they did anything, how many of the power-user
 * window's days hold a saved activity, and — for *Pakai* — whether they did anything in the period. A latest day after today (a clock that moved back)
 * reads as today.
 */
export function usageOf(
  facts: {
    lastUsedOn: LocalDate | null; daysLoggedLast30: number; usedInPeriod?: boolean | null;
    /** Present when the past was read: the latest month with enough days, or `null` for none. */
    powerUserLastMonth?: string | null;
  },
  today: LocalDate,
): UsageReading {
  const last = facts.lastUsedOn;
  const days = last === null ? null : Math.max(0, daysFrom(last, today));
  const powerUser = facts.daysLoggedLast30 >= USAGE.POWER_USER_MIN_DAYS;
  const month = facts.powerUserLastMonth;
  return {
    lastUsedOn: last,
    everUsed: last !== null,
    daysSinceLastUsed: days,
    usedLast14Days: days !== null && days <= USAGE.RECENT_MAX_DAYS,
    daysLoggedLast30: facts.daysLoggedLast30,
    powerUser,
    powerStatus: month === undefined ? null : powerUser ? 'now' : month === null ? 'never' : 'past',
    powerUserLastMonth: month ?? null,
    status: usageStatus(days),
    usedInPeriod: facts.usedInPeriod ?? null,
  };
}

/** *Pakai* as a count: of the people given, how many used the app in the period (`usedInPeriod`). */
export function usedCount(readings: Iterable<UsageReading>): number {
  let n = 0;
  for (const r of readings) if (r.usedInPeriod === true) n += 1;
  return n;
}
