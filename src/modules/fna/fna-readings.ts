import { Injectable } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import { FnaRepository } from './fna.repository';

/** **The pill on a lead's card** (R8: *"Financial Needs Analysis · <date>"*): when it was last saved. */
export interface LeadFna {
  savedAt: string;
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
      { projection: { leadId: 1, savedAt: 1 } },
    );
    for (const row of rows) out.set(row.leadId, { savedAt: row.savedAt.toISOString() });
    return out;
  }
}
