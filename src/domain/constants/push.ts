/**
 * **Install on the phone and notifications** (Phase 19.41; ADR-0300; the 26 Nov report's R11, R12, UI-262 (26 Nov);
 * `metrics-and-definitions.md` §B.57).
 *
 * Every time, count and window the push notices read lives here, once (invariant §7), and is pinned by `push.spec.ts`.
 * The API sends the times the screens print (`GET /notifications/push`); the ask's three numbers are mirrored in the
 * frontend's `lib/push.ts`, whose spec reads this file and fails the day the two differ.
 */

/** The twelve notifications R12 lists, by their number (approved by the owner, 26 Nov 2026). */
export const PUSH_KINDS = ['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9', 'N10', 'N11', 'N12'] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

/**
 * **The switches in *Profil › Notifikasi*** (R12: *"Each type switchable"*; OD-591): one per notification, but N5 and N6
 * share *Permintaan* as the stop motion draws it. The first six are the stop motion's rows in its order; the other five
 * are the notifications it does not draw, after them.
 */
export const PUSH_SWITCHES = [
  'morning', 'evening', 'schedule', 'agency_update', 'requests', 'contest',
  'team', 'coaching', 'survey', 'premium_table', 'data_upload',
] as const;
export type PushSwitch = (typeof PUSH_SWITCHES)[number];

/**
 * **The switches a KPM's staff admin is offered** (ADR-0291 §4; the permission review of Phases 19.32–19.41, finding 3):
 * the notices sent to them, and no other — N4 to the whole KPM, N5 and N10 to the Owner and the Admins. Never a field
 * member's: a staff admin logs no activity, leads nobody, is coached by nobody, chases no contest, prices no product and
 * is asked no survey, so *Pagi*, *Malam*, *Jadwal* and the rest would switch off notices that never come.
 */
export const PUSH_STAFF_SWITCHES: readonly PushSwitch[] = Object.freeze(['agency_update', 'requests', 'data_upload'] as const);

/** Which switch turns each notification off. */
export const PUSH_SWITCH_OF: Readonly<Record<PushKind, PushSwitch>> = Object.freeze({
  N1: 'morning',
  N2: 'evening',
  N3: 'schedule',
  N4: 'agency_update',
  N5: 'requests',
  N6: 'requests',
  N7: 'team',
  N8: 'coaching',
  N9: 'contest',
  N10: 'data_upload',
  N11: 'premium_table',
  N12: 'survey',
});

/**
 * **When, in the office's day** (Asia/Jakarta through `kpms.timezone`, invariant §9), as `HH:MM`.
 *
 * - `MORNING` — **07:30**, N1 *Ringkasan pagi* (R12), and the time the ask sheet prints (*07.30 Jadwal & aksi hari ini*).
 * - `EVENING` — **20:00**, N2 *Isi aktivitas* (R12), printed as *20.00 Isi aktivitas, jika belum*.
 * - `TEAM` — **20:30**, N7 *Tim belum lapor* (R12).
 * - `COACHING` — **08:00**, N8 on the morning of a session (R12 *"morning of the session"*; OD-594): after N1, so the two
 *   never arrive in the same minute.
 * - `PREMIUM_TABLE` — **08:00**, N11 on the day a table comes into force (R12 *"on the validity date"*; OD-596).
 * - `SURVEY_REMINDER` — **09:00**, N12's reminder three days before the last day (OD-597).
 * - `DATA_UPLOAD` — **09:00 on the 5th**, N10 (R12).
 * - `CONTEST` — **10:00**, N9's countdown on its days (OD-595).
 */
export const PUSH_TIMES = Object.freeze({
  MORNING: '07:30',
  EVENING: '20:00',
  TEAM: '20:30',
  COACHING: '08:00',
  PREMIUM_TABLE: '08:00',
  SURVEY_REMINDER: '09:00',
  DATA_UPLOAD: '09:00',
  CONTEST: '10:00',
} as const);

/**
 * **The rules every notice obeys** (R12).
 *
 * - `QUIET_FROM` / `QUIET_UNTIL` — **21:00 to 07:00**: a notice due inside waits to 07:00 (*"items queued to 07.00"*);
 *   each person may turn quiet hours off in *Profil › Notifikasi*. On by default.
 * - `DAILY_CAP` — **5** a person a day; N5 and N6 (`UNCOUNTED`) are not counted (*"max 5 per person per day (N5/N6 not
 *   counted)"*). A notice past the cap is not sent; the bell still has it where it is in-app (OD-593).
 * - `DATA_UPLOAD_DAY` — the **5th** of the month, N10.
 * - `SCHEDULE_LEAD_MINUTES` — **30**: N3 thirty minutes before a timed entry or an event (*"30 min before"*).
 * - `SURVEY_REMINDER_DAYS_BEFORE` — **3**: N12's reminder three days before the last day, to whoever has not sent it.
 * - `CONTEST_DAYS_LEFT` — N9 at 10:00 on the days a seasonal contest has **7, 5, 3 or 1** days left after today, and on
 *   its last day (0): never more than once in 24 hours, never more than 48 hours apart in its last week (*"max once per
 *   24–48 h"*; OD-595).
 * - `CATCH_UP_MINUTES` — **60**: a scheduled notice is still sent by a run up to an hour after its time (a VM restarting,
 *   a run that failed), and never later — an evening reminder at midnight would be worse than none.
 * - `TICK_MINUTES` — **5**: `agencyboost-notify.timer` runs every five minutes (`deploy/systemd`), which a test compares.
 * - `MAX_ATTEMPTS` — **3**: a push service that answers neither yes nor *gone* is tried at three runs, then given up.
 * - `TTL_SECONDS` — **12 hours**: how long a push service keeps a notice for a phone that is off.
 */
export const PUSH_RULES = Object.freeze({
  QUIET_FROM: '21:00',
  QUIET_UNTIL: '07:00',
  DAILY_CAP: 5,
  UNCOUNTED: ['N5', 'N6'] as readonly PushKind[],
  DATA_UPLOAD_DAY: 5,
  SCHEDULE_LEAD_MINUTES: 30,
  SURVEY_REMINDER_DAYS_BEFORE: 3,
  CONTEST_DAYS_LEFT: [7, 5, 3, 1, 0] as readonly number[],
  CATCH_UP_MINUTES: 60,
  TICK_MINUTES: 5,
  MAX_ATTEMPTS: 3,
  TTL_SECONDS: 12 * 60 * 60,
} as const);

/**
 * **Asking, per device** (R12, situations C and E; R11), which the frontend mirrors (`lib/push.ts`):
 *
 * - `LATER_DAYS` — **7**: *Nanti saja* asks again seven days later (*"Oke, kami tanya lagi 7 hari lagi"*).
 * - `MAX_ASKS` — **3**: the sheet is shown at most three times in all; from the second it offers *Jangan tanya lagi*.
 * - `BLOCKED_CARD_DAYS` — **30**: the red *Notifikasi mati* card on Home at most once in thirty days; its ✕ hides it so long.
 * - `INSTALL_LATER_DAYS` — **7**: *Nanti saja* on the *Instal aplikasi di HP* card hides it seven days (R11).
 */
export const PUSH_ASK = Object.freeze({
  LATER_DAYS: 7,
  MAX_ASKS: 3,
  BLOCKED_CARD_DAYS: 30,
  INSTALL_LATER_DAYS: 7,
} as const);

/**
 * **The push services a subscription may name** (ADR-0300 §4): the browsers' own — Google's (Chrome, Edge on Android,
 * Samsung Internet, Opera), Mozilla's, Microsoft's (Edge on a laptop) and Apple's. A subscription whose endpoint is any
 * other host is refused, so the API never posts to an address a member typed (a request forged to an internal host).
 * Matched as the host itself or a sub-domain of it.
 */
export const PUSH_SERVICE_HOSTS = [
  'fcm.googleapis.com',
  'android.googleapis.com',
  'push.services.mozilla.com',
  'notify.windows.com',
  'push.apple.com',
] as const;

/** Whether an endpoint is a browser's push service, over HTTPS. */
export function isPushServiceEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_SERVICE_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}
