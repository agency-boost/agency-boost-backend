import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, UpdateQuery } from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { TenantScopedRepository } from '@/common/tenancy/tenant-scoped.repository';
import { Lead, LeadDocument, type LeadNote } from './lead.schema';

/**
 * Every lead, through the chokepoint (invariant §1).
 *
 * **There is no unscoped method here, and there should be less of one than anywhere else.** Leads
 * carry a third party's name and contact details, typed by an agent about somebody who never
 * interacted with the platform — so even the Super Admin's ordinary escape hatch is wrong here:
 * §3.7 gives the platform and the office's admins **counts, not rows**, and a method that could
 * return rows across tenants would be the first thing somebody reached for when asked a question
 * counts could have answered.
 */
@Injectable()
export class LeadRepository extends TenantScopedRepository<LeadDocument> {
  constructor(@InjectModel(Lead.name) model: Model<LeadDocument>) {
    super(model, 'leads');
  }

  /**
   * **Update a lead only if it is still at `version`** — the check and the write in one operation
   * (P11-T4 AC-3).
   *
   * The service compares the pinned version with the row it read, and then writes. Between the two, a
   * second writer — the agent on a phone and the leader on a laptop in one 1-on-1 — could land, and a
   * write filtered on `_id` alone would overwrite what they did. With the version in the filter the
   * write finds nothing instead, and `null` lets the service answer `VERSION_CONFLICT`. Scoped like
   * every other write here: the tenant is injected into the filter, and `updatedBy` is the caller.
   */
  async updateAtVersion(
    ctx: RequestContext, id: string, version: number, update: UpdateQuery<LeadDocument>,
  ): Promise<LeadDocument | null> {
    return this.model
      .findOneAndUpdate(
        this.scope(ctx, 'updateAtVersion', { _id: id, version } as FilterQuery<LeadDocument>),
        { ...update, $set: { ...(update.$set ?? {}), updatedBy: ctx.membershipId } },
        { new: true },
      )
      .exec();
  }

  /**
   * **The client's answers the two flows share, written on the owner's own lead** (P19.42-T4 AC-3; OD-618): the tenant's
   * and the owner's filter, so another office's lead or another member's finds nothing (`null`). Like a place in a list,
   * **not a change to the lead**: no `version`, no `updatedBy`, no `updatedAt` — a leader's pinned edit never trips on
   * the agent's analysis.
   */
  async setClientAnswers(
    ctx: RequestContext, id: string, ownerMembershipId: string, answers: Lead['clientAnswers'],
  ): Promise<LeadDocument | null> {
    return this.model.findOneAndUpdate(
      this.scope(ctx, 'setClientAnswers', { _id: id, ownerMembershipId, deletedAt: null } as FilterQuery<LeadDocument>),
      { $set: { clientAnswers: answers } },
      { new: true, timestamps: false },
    ).exec();
  }

  /**
   * **A line in the lead's *Riwayat*, from a sales tool** (P19.43-T3 AC-4; ADR-0303 §5): *Financial Needs Analysis
   * disimpan*, *Proposal dibuat · <produk>*, *Proposal dikirim lewat WhatsApp* — appended as the analysis is saved or the
   * proposal saved or sent. The tenant's filter and a live lead; like the client's answers, **not a change to the lead**:
   * no `version`, no `updatedBy`, no `updatedAt`. A lead deleted since takes nothing (`false`).
   */
  async addNote(
    ctx: RequestContext, id: string,
    note: { kind: LeadNote['kind']; at: Date; byMembershipId: string; proposalId?: string | null; products?: readonly string[] },
  ): Promise<boolean> {
    const res = await this.model.updateOne(
      this.scope(ctx, 'addNote', { _id: id, deletedAt: null } as FilterQuery<LeadDocument>),
      { $push: { historyNotes: { proposalId: null, ...note, products: [...(note.products ?? [])] } } },
      { timestamps: false },
    ).exec();
    return res.matchedCount > 0;
  }

  /**
   * **One owner's leads, given the places `ids` lists them in — one `bulkWrite`** (P18.5-T7, ADR-0161
   * §1): the first id is place 0, the next 1, and so on.
   *
   * Every filter is the tenant's and the owner's, so an id from another office or another member's
   * list finds nothing here even if a caller got past the service's check. **Nothing else is
   * written**: not `version`, which a leader's pinned edit would then trip over; not `updatedBy`,
   * which would take the ✎ away from the leader who last changed the lead; and not `updatedAt`. A
   * place in a list is how its owner keeps it, not a change to the lead.
   */
  async reposition(
    ctx: RequestContext, ownerMembershipId: string, ids: readonly string[],
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const result = await this.model.bulkWrite(ids.map((id, position) => ({
      updateOne: {
        filter: this.scope(ctx, 'reposition', { _id: id, ownerMembershipId } as FilterQuery<LeadDocument>),
        update: { $set: { position } },
      },
    })), { ordered: false, timestamps: false });
    return result.modifiedCount;
  }
}
