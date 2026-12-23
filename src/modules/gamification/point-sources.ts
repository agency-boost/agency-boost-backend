import { localDayOf, type LocalDate } from '@/common/time/local-day';
import { GAMIFICATION_ACTIVITY, POINTS, type PointSource } from '@/domain/constants';

/**
 * **What each source earns, as rows** (P19.35-T1 AC-1; ADR-0294 §1; R5) — plain functions over rows already read, so the
 * write-through signal, a settle and the year's backfill derive one answer the same way, and a unit test pins each.
 *
 * Every row is one unit (`points` the source's, from `POINTS`), keyed so a source is counted once: a key names the
 * thing, never a position or a name.
 */
export interface DerivedEntry {
  membershipId: string;
  source: PointSource;
  sourceKey: string;
  points: number;
  localDate: LocalDate;
  refId: string | null;
  detail: string | null;
  /** The source's own time, when it keeps one: becomes the row's `earnedAt` if earlier than its writing. */
  at?: Date | null;
}

/**
 * **Which ledger rows count**: now, those not voided; **as of** a moment (a *Final*), those earned before it and not voided
 * then — nor inside a void that a later revive ended (`lastVoidedAt` … `revivedAt`). One filter for the ranking and the
 * month's stars, so a stored *Final* and its *Bintang KPM* read the same rows.
 */
export function countedAsOf(asOf: Date | null): Record<string, unknown> {
  if (!asOf) return { voidedAt: null };
  return {
    earnedAt: { $lt: asOf },
    $or: [{ voidedAt: null }, { voidedAt: { $gte: asOf } }],
    $nor: [{ lastVoidedAt: { $lte: asOf }, revivedAt: { $gt: asOf } }],
  };
}

/** A day's log, as `activityLogs` holds it. */
export interface LogRow {
  membershipId: string;
  localDate: LocalDate;
  totalCount: number;
  entries: readonly { activityTypeCode: string; count: number }[];
  /**
   * When the day's log was last written: its `activity_day` row's `at`. Never earlier than the moment the day first had
   * an activity (a log can exist with none before one is added), so a *Final* never counts a day that qualified later.
   */
  updatedAt?: Date | null;
}

/**
 * **+1 per day with ≥ 1 activity, +3 per sales meeting** (R5): a day whose total is at least one — a log, a *dari
 * Calendar* credit or a check-in, all in the same row — earns `activity_day`; each of its *Melakukan presentasi
 * penjualan* (`SELL_PRESENTATION`, by code) earns a `sales_meeting`, the k-th keyed `…:{k}` so a count lowered with −
 * voids only the last. A submission (`SELL_SUBMISSION`) earns nothing.
 */
export function activityEntries(logs: readonly LogRow[]): DerivedEntry[] {
  const out: DerivedEntry[] = [];
  for (const log of logs) {
    if ((log.totalCount ?? 0) < 1) continue;
    out.push({
      membershipId: log.membershipId, source: 'activity_day', sourceKey: `activity_day:${log.localDate}`,
      points: POINTS.ACTIVITY_DAY, localDate: log.localDate, refId: null, detail: null, at: log.updatedAt,
    });
    const meetings = log.entries
      .filter((e) => e.activityTypeCode === GAMIFICATION_ACTIVITY.SALES_MEETING_CODE)
      .reduce((sum, e) => sum + Math.max(0, e.count ?? 0), 0);
    for (let k = 1; k <= meetings; k += 1) {
      out.push({
        membershipId: log.membershipId, source: 'sales_meeting', sourceKey: `sales_meeting:${log.localDate}:${k}`,
        // No `at`: a meeting added to an older day is written when it is added, not when the day was first logged.
        points: POINTS.SALES_MEETING, localDate: log.localDate, refId: null, detail: null,
      });
    }
  }
  return out;
}

/** **+2 per new lead** (R5): the lead's owner, on the office day it was created. */
export function leadEntries(leads: readonly { id: string; ownerMembershipId: string; createdAt: Date }[], timezone: string): DerivedEntry[] {
  return leads.map((lead) => ({
    membershipId: lead.ownerMembershipId, source: 'lead' as const, sourceKey: `lead:${lead.id}`,
    points: POINTS.NEW_LEAD, localDate: localDayOf(lead.createdAt, timezone), refId: lead.id, detail: null, at: lead.createdAt,
  }));
}

/**
 * **+3 per coaching session, to both sides** (R5: *"agent attended / leader held"*): a 1:1 finalized at least once,
 * on its day (the first finalize's, ADR-0079) — `held` for its coach, `attended` for its coachee.
 */
export function coachingEntries(
  sessions: readonly { id: string; coachMembershipId: string; coacheeMembershipId: string; date: LocalDate; at?: Date | null }[],
): DerivedEntry[] {
  return sessions.flatMap((s) => [
    {
      membershipId: s.coachMembershipId, source: 'coaching' as const, sourceKey: `coaching:${s.id}:held`,
      points: POINTS.COACHING_SESSION, localDate: s.date, refId: s.id, detail: 'held', at: s.at,
    },
    {
      membershipId: s.coacheeMembershipId, source: 'coaching' as const, sourceKey: `coaching:${s.id}:attended`,
      points: POINTS.COACHING_SESSION, localDate: s.date, refId: s.id, detail: 'attended', at: s.at,
    },
  ]);
}

/** **+5 per event checked in** (R5, R9: *"not RSVP"*), keyed as the check-in hands itself over (`sourceKey`). */
export function checkInEntries(
  records: readonly { membershipId: string; eventId: string; localDate: LocalDate; sourceKey: string; at?: Date | null }[],
): DerivedEntry[] {
  return records.map((r) => ({
    membershipId: r.membershipId, source: 'event_check_in' as const, sourceKey: r.sourceKey,
    points: POINTS.EVENT_CHECK_IN, localDate: r.localDate, refId: r.eventId, detail: null, at: r.at,
  }));
}

/** **+5 per training module finished** (R5): *Done*, on the office day it was completed. */
export function trainingEntries(
  rows: readonly { membershipId: string; moduleCode: string; completedAt: Date }[], timezone: string,
): DerivedEntry[] {
  return rows.map((row) => ({
    membershipId: row.membershipId, source: 'training_module' as const, sourceKey: `training_module:${row.moduleCode}`,
    points: POINTS.TRAINING_MODULE, localDate: localDayOf(row.completedAt, timezone), refId: row.moduleCode, detail: null,
    at: row.completedAt,
  }));
}

/** **+20 per recruit** (R5: *"new agent code"*; `RECRUITS_JOINED`): to whoever registered them, on their join date. */
export function recruitEntries(
  recruits: readonly { membershipId: string; joinDate: LocalDate; registeredByMembershipId: string | null }[],
): DerivedEntry[] {
  return recruits
    .filter((r) => r.registeredByMembershipId !== null)
    .map((r) => ({
      membershipId: r.registeredByMembershipId!, source: 'recruit' as const, sourceKey: `recruit:${r.membershipId}`,
      points: POINTS.RECRUIT, localDate: r.joinDate, refId: r.membershipId, detail: null,
    }));
}

/** One member's month in the office's production file: its policies, and the day the file (or a correction) named them. */
export interface ClosingCell {
  membershipId: string;
  month: string;
  policies: number;
  /** The office day of the upload — or the correction — that wrote the figure. */
  namedOn: LocalDate;
  /** That upload's — or correction's — own time. */
  at?: Date | null;
}

/**
 * **+20 per closing — only once the office's production upload names it, dated by the upload** (R5): a member's month
 * with *n* policies (`POLICY_COUNT`) earns *n* rows, the k-th keyed `closing:{month}:{k}`. A row already written keeps
 * its day, so a later upload that raises the month to *n + 2* dates only the two it added — by that upload — and one
 * that lowers it voids the last. A lead marked *Polis paid and issued* earns nothing here.
 */
export function closingEntries(cells: readonly ClosingCell[]): DerivedEntry[] {
  const out: DerivedEntry[] = [];
  for (const cell of cells) {
    const count = Math.max(0, Math.floor(cell.policies));
    for (let k = 1; k <= count; k += 1) {
      out.push({
        membershipId: cell.membershipId, source: 'closing', sourceKey: `closing:${cell.month}:${k}`,
        points: POINTS.CLOSING, localDate: cell.namedOn, refId: null, detail: cell.month, at: cell.at,
      });
    }
  }
  return out;
}

/** **The reconcile** (ADR-0294 §2): what to insert, void and revive so the ledger says what its sources say. */
export function reconcile(
  desired: readonly DerivedEntry[],
  existing: readonly { id: string; membershipId: string; sourceKey: string; voided: boolean }[],
): { insert: DerivedEntry[]; voidIds: string[]; reviveIds: string[] } {
  const keyOf = (m: string, k: string) => `${m}\u0000${k}`;
  const wanted = new Map(desired.map((d) => [keyOf(d.membershipId, d.sourceKey), d]));
  const have = new Map(existing.map((e) => [keyOf(e.membershipId, e.sourceKey), e]));
  const insert = [...wanted].filter(([key]) => !have.has(key)).map(([, d]) => d);
  const voidIds = existing.filter((e) => !e.voided && !wanted.has(keyOf(e.membershipId, e.sourceKey))).map((e) => e.id);
  const reviveIds = existing.filter((e) => e.voided && wanted.has(keyOf(e.membershipId, e.sourceKey))).map((e) => e.id);
  return { insert, voidIds, reviveIds };
}
