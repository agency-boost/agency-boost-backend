/**
 * **Points, the streak, tiers, the leaderboard and *Bintang KPM*** (Phase 19.35; ADR-0294; the 24 Nov brief R4–R8;
 * UI-241, UI-242, UI-245; the metric registry §B.50).
 *
 * Every number gamification reads lives here, once (invariant §7), and is pinned by `gamification.spec.ts`. **Fixed for
 * every KPM** (R5: *"not editable by owners"*): nothing here is an office setting. The frontend reads them from the API
 * (`GET /gamification/me`, `/gamification/me/rules`, `/gamification/streak`), never re-declares them.
 */

/**
 * **What earns points, and how many** (R5). One ledger row per unit earned (`pointLedger`), keyed by its source
 * (`POINT_SOURCES`), so a source is counted once however often it is read.
 *
 * | Source | Points | Per | Read from |
 * |---|---|---|---|
 * | `activity_day` | +1 | day with ≥ 1 activity | `activityLogs.totalCount ≥ 1` — a log, a *dari Calendar* credit or a check-in |
 * | `lead` | +2 | new lead | `leads`, by its creation day |
 * | `sales_meeting` | +3 | sales meeting / presentation | `activityLogs`, the `SELL_PRESENTATION` row's count (invariant §4) |
 * | `coaching` | +3 | 1:1 held (the leader) or attended (the member) | `coachingSessions` finalized at least once, by `date` |
 * | `event_check_in` | +5 | event checked in (not an RSVP) | `eventRsvps.checkedInAt` (`EventCheckInHooks`) |
 * | `training_module` | +5 | training module finished | `trainingProgress.status = done`, by `completedAt` |
 * | `closing` | +20 | policy in the KPM's production upload, **dated by the upload** | `monthlyAgentData.values.POLICY_COUNT` |
 * | `recruit` | +20 | new agent code (`RECRUITS_JOINED`) | `memberships`, credited to `registeredByMembershipId` |
 *
 * **A policy submission earns nothing** (`POLICY_SUBMISSION: 0`), and neither does a lead moved to *Polis paid and
 * issued*: a closing counts only once the office's own production file names it.
 */
export const POINTS = {
  ACTIVITY_DAY: 1,
  NEW_LEAD: 2,
  SALES_MEETING: 3,
  COACHING_SESSION: 3,
  EVENT_CHECK_IN: 5,
  TRAINING_MODULE: 5,
  CLOSING: 20,
  RECRUIT: 20,
  POLICY_SUBMISSION: 0,
} as const;

/** The ledger's sources, in *Cara*'s order (UI-241). */
export const POINT_SOURCES = [
  'activity_day', 'lead', 'sales_meeting', 'coaching', 'event_check_in', 'training_module', 'closing', 'recruit',
] as const;
export type PointSource = (typeof POINT_SOURCES)[number];

/** Each source's points (`POINTS`) and what one unit is — *Cara*'s *+{x} per …*. */
export const POINT_RULES: readonly { readonly source: PointSource; readonly points: number; readonly per: string }[] = [
  { source: 'activity_day', points: POINTS.ACTIVITY_DAY, per: 'day' },
  { source: 'lead', points: POINTS.NEW_LEAD, per: 'lead' },
  { source: 'sales_meeting', points: POINTS.SALES_MEETING, per: 'meeting' },
  { source: 'coaching', points: POINTS.COACHING_SESSION, per: 'session' },
  { source: 'event_check_in', points: POINTS.EVENT_CHECK_IN, per: 'event' },
  { source: 'training_module', points: POINTS.TRAINING_MODULE, per: 'module' },
  { source: 'closing', points: POINTS.CLOSING, per: 'closing' },
  { source: 'recruit', points: POINTS.RECRUIT, per: 'recruit' },
];

/**
 * **The activity rows points and *Bintang KPM* read, by code** (invariant §4): *Melakukan presentasi penjualan* is the
 * sales meeting (+3, *Presentasi terbanyak*); *Presentasi recruitment* is *Presentasi rekrut terbanyak* (no points).
 * `SELL_SUBMISSION` — a policy submission — earns nothing.
 */
export const GAMIFICATION_ACTIVITY = {
  SALES_MEETING_CODE: 'SELL_PRESENTATION',
  RECRUIT_PRESENTATION_CODE: 'RECRUIT_PRESENTATION',
  SUBMISSION_CODE: 'SELL_SUBMISSION',
} as const;

/** The production file's column a closing is read from: its policies, per member per month (ADR-0214). */
export const CLOSING_COLUMN = 'POLICY_COUNT';

/**
 * **Tiers, per calendar year** (R6): Bronze 0 · Silver 100 · Gold 500 · Platinum 1.500 · Diamond 3.000 points earned in
 * the office's calendar year. **Reset every 1 January**: a year's points are the rows dated in it, so the first day of
 * a year starts everybody at Bronze 0 with nothing written (Case 12). Separate from the streak.
 */
export const TIERS = [
  { code: 'BRONZE', name: 'Bronze', min: 0 },
  { code: 'SILVER', name: 'Silver', min: 100 },
  { code: 'GOLD', name: 'Gold', min: 500 },
  { code: 'PLATINUM', name: 'Platinum', min: 1500 },
  { code: 'DIAMOND', name: 'Diamond', min: 3000 },
] as const;
export type TierCode = (typeof TIERS)[number]['code'];
export const TIER_CODES: readonly TierCode[] = TIERS.map((t) => t.code);

/**
 * **The streak** (R4): days in a row with ≥ 1 activity logged, **every day counting — no rest days** — each day the
 * office's day, ending at 23.59 in its zone (`kpms.timezone`, Asia/Jakarta; invariant §9). A missed day ends it (back
 * to 0); the record is kept.
 *
 * - `FLAME_BANDS` — the flame's colour by length: grey < 7 · yellow 7+ · orange 14+ · red 30+ · purple 60+. A broken
 *   streak's is `blue` (*dim blue flame with a sad face*), whatever its record.
 * - `KPM_LIST` — how many people the Streak sheet's *KPM* tab lists: the longest current streaks.
 */
export const STREAK = {
  REST_DAYS: 0,
  FLAME_BANDS: [
    { band: 'grey', from: 0 },
    { band: 'yellow', from: 7 },
    { band: 'orange', from: 14 },
    { band: 'red', from: 30 },
    { band: 'purple', from: 60 },
  ],
  BROKEN_BAND: 'blue',
  KPM_LIST: 10,
} as const;
export type FlameBand = (typeof STREAK.FLAME_BANDS)[number]['band'] | typeof STREAK.BROKEN_BAND;

/**
 * The strip's four states (R4): `none` — no streak yet, never logged; `at_risk` — a streak through yesterday, nothing
 * logged today (*Belum aman · sisa {h} jam*); `safe` — logged today (*Aman hari ini*); `broken` — a missed day ended
 * it (*Yah, streak terhenti*).
 */
export const STREAK_STATES = ['none', 'at_risk', 'safe', 'broken'] as const;
export type StreakState = (typeof STREAK_STATES)[number];

/**
 * **The leaderboard** (R7): KPM-wide, the points of the office's current month — or its current week, Monday to Sunday
 * (`Minggu ini`), or the calendar year. `LIST` is how many rows the page lists; the reader's own row is always given besides.
 *
 * **Its history** (2026-12-17, UI-300 to UI-303; the spec's defaults, the owner's to change here):
 * - `GRACE_DAYS` — after a period ends it is *Sementara* this many days, then *Final* on the next at 00.0`FINAL_MINUTE`.
 * - `HISTORY_MONTHS` — how far back it can be read. `STARTED_ON` — no period that ended before points existed is shown.
 * - `STAFF_RANKED` — whether the Owner and the KPM's Admins take a place, and may win a *Bintang KPM*.
 * - `CHAMPIONS_UNTIL_DAY` — the last day of the month the Overview shows last month's winners.
 */
export const LEADERBOARD = {
  PERIODS: ['week', 'month', 'year'] as const,
  LIST: 50,
  PODIUM: 3,
  GRACE_DAYS: 3,
  FINAL_MINUTE: 5,
  HISTORY_MONTHS: 12,
  STARTED_ON: '2026-11-24',
  STAFF_RANKED: false,
  CHAMPIONS_UNTIL_DAY: 10,
} as const;
export type LeaderboardPeriod = (typeof LEADERBOARD.PERIODS)[number];

/**
 * ***Bintang KPM*** (R8): the running month — the 1st to today, restarting on each 1st (Case 11) — six recognitions,
 * one winner each: results on the left, effort on the right.
 */
export const RECOGNITIONS = [
  'MOST_CLOSINGS', 'MOST_PRESENTATIONS',
  'MOST_RECRUITS', 'MOST_RECRUIT_PRESENTATIONS',
  'BEST_COACH', 'LONGEST_STREAK',
] as const;
export type Recognition = (typeof RECOGNITIONS)[number];

/**
 * ***Naik tier · {month}*** (R8; UI-243): everybody whose tier at the office's today is above the one they held at the
 * end of last month (the year's start in January). `PREVIEW` people on the card; *Semua ({n})* opens the rest.
 */
export const NAIK_TIER = { PREVIEW: 4 } as const;

/**
 * **How the ledger keeps up** (ADR-0294 §3). The API runs no job (ADR-0281): a write signals the ledger
 * (`PointsEvents`), and a read settles what a missed signal left — the reader's own year at most every
 * `SELF_SETTLE_MINUTES`, the office's month at most every `OFFICE_SETTLE_MINUTES` — and **the office's whole year once,
 * on its first read of the year** (the backfill). `HISTORY_DAYS` is *Riwayat*'s page: that many days with points.
 */
export const POINTS_LEDGER = {
  SELF_SETTLE_MINUTES: 5,
  OFFICE_SETTLE_MINUTES: 10,
  HISTORY_DAYS: 14,
} as const;
