/**
 * **QR check-in and activity from Calendar** (Phase 19.34; ADR-0293; the 24 Nov brief R9, R11; UI-235, UI-239).
 *
 * Every number the check-in and the Calendar's activity count read lives here, once (invariant §7), documented in
 * the metric registry and pinned by `event-check-in.spec.ts`. The frontend reads them from the API.
 */

/**
 * **The rotating check-in code** (R9: *"The QR changes every 30 s (a forwarded screenshot does not work)"*; 15 s since
 * Ko Stefan's call of 22 Dec 2026, after Prudential saw members check in without coming).
 *
 * - `ROTATE_SECONDS` — a code names one 15-second window of the clock; the QR on the screen is redrawn each window.
 * - `GRACE_SECONDS` — how long after its window ends a scanned code is still taken: five seconds, so a code read in
 *   the last second of its window and sent over a slow line checks in. A code is therefore good for 20 seconds from
 *   the moment it is drawn, never more; Case 9's screenshot scanned two minutes later is refused.
 * - `OPENS_BEFORE_MINUTES` — check-in opens this long before the event starts (*08.45 for 09.00*) and closes at its end;
 *   the Home card shows over the same span, in the office's zone.
 */
export const EVENT_CHECK_IN = {
  ROTATE_SECONDS: 15,
  GRACE_SECONDS: 5,
  OPENS_BEFORE_MINUTES: 15,
} as const;

/** How a member was checked in: by scanning the rotating code, or by a steward from *Daftar hadir*. */
export const EVENT_CHECK_IN_METHODS = ['qr', 'manual'] as const;
export type EventCheckInMethod = (typeof EVENT_CHECK_IN_METHODS)[number];

/**
 * **Which activity row a Calendar item adds one to** (R11; UI-235), by code, never by position (invariant §4):
 *
 * | Calendar item | Who | Activity |
 * |---|---|---|
 * | An office event, **checked in** | the member | `DEV_TRAINING_ATTEND` — *Menghadiri meeting atau training dari KPM atau perusahaan* |
 * | A *1:1 coaching* entry | the member coached (an attendee) | `DEV_COACHING_RECEIVED` — *1-on-1 coaching dengan leader saya* |
 * | A *1:1 coaching* entry | the leader who held it (its organiser) | `DEV_TEAM_ACTIVITY` — *Aktivitas team development* |
 * | A *Pertemuan nasabah* (`client`) entry | its organiser and each attendee who answered *Hadir* | `SELL_PRESENTATION` — *Melakukan presentasi penjualan* |
 *
 * A row the person's rung is not shown falls back to the other coaching row where it is shown, and is otherwise not
 * counted. *Tugas*, trips and internal meetings never count.
 */
export const ACTIVITY_FROM_CALENDAR = {
  EVENT_CODE: 'DEV_TRAINING_ATTEND',
  CLIENT_CODE: 'SELL_PRESENTATION',
  COACHED_CODE: 'DEV_COACHING_RECEIVED',
  COACH_CODE: 'DEV_TEAM_ACTIVITY',
  /** The calendar entry types that count, after their end. */
  ENTRY_TYPES: ['coaching', 'client'] as const,
  /**
   * **How far back the lazy count looks, in days** (ADR-0293 §6): an item that ended inside the office's correction
   * window is counted when its person next opens Home or Log Activity; a day outside the window is frozen (ADR-0042)
   * and never written by the count. The window itself is the office's `activityBackdateGraceDays`; this is the most the
   * read ever scans.
   */
  SETTLE_LOOKBACK_DAYS: 31,
} as const;

/** Where a credit came from: a check-in, or a calendar entry after its end. */
export const ACTIVITY_CREDIT_SOURCES = ['event_check_in', 'calendar_entry'] as const;
export type ActivityCreditSource = (typeof ACTIVITY_CREDIT_SOURCES)[number];
