import { Injectable } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import { FNA_TANGGA } from '@/domain/constants/fna';
import { FnaRepository } from './fna.repository';

/**
 * **What a lead's card and sheet read of its saved analysis**: when it was last saved, and — since P19.43-T2 AC-3
 * (ADR-0303 §3) — where its ladder stood, **read from the result as it was saved** (`result.ladder`), never worked out
 * here: the document icon's sheet draws *Laporan <date> · Tangga n dari 5 · <layer>* and the staircase from it. `null`
 * where the stored result holds no ladder.
 */
export interface LeadFna {
  savedAt: string;
  ladder: { reached: number; focus: number | null } | null;
}

/** The stored result's ladder, as far as it is one: `reached` 0–5 and `focus` 1–5 or `null`; anything else `null`. */
export function ladderOf(result: unknown): LeadFna['ladder'] {
  const ladder = (result as { ladder?: { reached?: unknown; focus?: unknown; order?: unknown } } | null | undefined)?.ladder;
  if (!ladder || typeof ladder.reached !== 'number') return null;
  const tangga = typeof ladder.focus === 'number' ? ladder.focus : null;
  // R11: the stored `focus` names the tangga; the lead shows its place in the client's order, as the Hasil does.
  const place = tangga !== null && Array.isArray(ladder.order) ? ladder.order.indexOf(FNA_TANGGA[tangga - 1]) + 1 : 0;
  const focus = place || tangga;
  return { reached: ladder.reached, focus };
}

/**
 * **What the leads module reads of the Financial Needs Analysis, and nothing else** (P19.39-T3 AC-1; ADR-0298 §6): the
 * saved analyses on a page of the owner's own leads — one query, never one per lead. The caller passes its own
 * membership and only its own leads, never a leader's reach: a leader reads a downline's lead, never its client's
 * finances. **Read by the lead** (the permission review of Phases 19.32–19.41, finding 7): an analysis belongs to its
 * lead, so a lead reassigned shows its pill to the new owner, who may open it.
 */
@Injectable()
export class FnaReadings {
  constructor(private readonly records: FnaRepository) {}

  async ofLeads(ctx: RequestContext, ownerMembershipId: string, leadIds: readonly string[]): Promise<Map<string, LeadFna>> {
    const out = new Map<string, LeadFna>();
    // The caller's own leads only (`LeadService` asks for its own page); a reader who is not their owner reads none.
    if (leadIds.length === 0 || ownerMembershipId !== ctx.membershipId) return out;
    const rows = await this.records.find(
      ctx,
      { leadId: { $in: [...leadIds] } },
      { projection: { leadId: 1, savedAt: 1, 'result.ladder': 1 } },
    );
    for (const row of rows) out.set(row.leadId, { savedAt: row.savedAt.toISOString(), ladder: ladderOf(row.result) });
    return out;
  }
}
