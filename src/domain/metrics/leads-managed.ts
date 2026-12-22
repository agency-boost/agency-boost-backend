import type { LocalDate } from '@/common/time/local-day';

/** *Leads Mgmt*'s three readings of one member: done, worked on leads before the window, never held or touched one. */
export type LeadsMgmtStatus = 'active' | 'inactive' | 'no_leads';

/**
 * **`MANAGED_LEADS_RATE` — *Leads Mgmt*, one member** (P19.19-T3 AC-2; ADR-0272 §6; OD-395; the metric registry §A.21;
 * *changed 2026-12-21*, the owner: *"aktif kelola lead"*). **A member manages their leads when they acted on a lead
 * themselves inside the window** — the last 30 days, today included: added one, changed it, moved it, noted it, made a
 * commitment on it, or ticked its next action done (`LEAD_ACTS`, the acts *Pakai* reads). It was *every open lead with a
 * next action not overdue*, which a working pipeline almost never is — ticking a next action clears its date — so the
 * card read 0 in an office whose agents use Leads every day (Ko Stefan, 2026-12-21).
 *
 * Not done: `inactive` — they hold a lead or acted on one, the last time before the window (`lastAct`, or `null` when a
 * leader added theirs); `no_leads` — they hold none and never acted on one. Pure: the window is the office's.
 */
export function leadsMgmtStatus(
  member: { lastAct: LocalDate | null; holdsLeads: boolean }, window: { from: LocalDate; to: LocalDate },
): LeadsMgmtStatus {
  if (member.lastAct !== null && member.lastAct >= window.from && member.lastAct <= window.to) return 'active';
  return member.lastAct === null && !member.holdsLeads ? 'no_leads' : 'inactive';
}
