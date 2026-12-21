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

export const LEAD_ACTS = {
  $concatArrays: [
    [act('createdBy', 'createdAt'), act('updatedBy', 'updatedAt'), act('nextActionDone.byMembershipId', 'nextActionDone.at')],
    actsIn('transitions', 'byMembershipId'), actsIn('historyNotes', 'byMembershipId'), actsIn('commitments', 'byMembershipId'),
  ],
} as const;
