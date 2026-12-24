/**
 * **What counts as a person's act on a lead** (the owner's rule R1, 2026-12-17; UI-301): who created it, last changed it,
 * moved it, noted it, made a commitment on it, or ticked its next action done — each with its instant, as `[{ by, at }]`.
 * A leader's change to a downline's lead is the leader's act. One expression, read by *Pakai* (`OwnActions`) and by the
 * KPM Overview's *Leads Mgmt* (`LeadReadings.leadActivityOfMany`), so the two cannot disagree about a lead.
 */
const act = (by: string, at: string) => ({ by: `$${by}`, at: `$${at}` });
const actsIn = (list: string, by: string) => ({
  $map: { input: { $ifNull: [`$${list}`, []] }, as: 'a', in: { by: `$$a.${by}`, at: '$$a.at' } },
});

/** The acts' fields, once: `LEAD_ACTS` and its pre-filter `leadActsBy` are both built from them, so they cannot drift. */
const SINGLE_ACTS = [['createdBy', 'createdAt'], ['updatedBy', 'updatedAt'], ['nextActionDone.byMembershipId', 'nextActionDone.at']] as const;
const LIST_ACTS = ['transitions', 'historyNotes', 'commitments'] as const;

export const LEAD_ACTS = {
  $concatArrays: [SINGLE_ACTS.map(([by, at]) => act(by, at)), ...LIST_ACTS.map((list) => actsIn(list, 'byMembershipId'))],
};

/**
 * **A lead with an act by any of `ids`**: the pre-filter that runs before `LEAD_ACTS` is unwound, on the same fields, so
 * a read of a few members' acts skips the office's other leads instead of unwinding every one (the review of 23
 * December 2026). It never drops a lead `LEAD_ACTS` would credit to them.
 */
export function leadActsBy(ids: readonly string[]): Record<string, unknown> {
  const among = { $in: [...ids] };
  return {
    $or: [...SINGLE_ACTS.map(([by]) => ({ [by]: among })), ...LIST_ACTS.map((list) => ({ [`${list}.byMembershipId`]: among }))],
  };
}
