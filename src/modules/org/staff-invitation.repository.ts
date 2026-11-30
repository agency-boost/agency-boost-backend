import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, isValidObjectId, Model } from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { TenantScopedRepository } from '@/common/tenancy/tenant-scoped.repository';
import { StaffInvitation, StaffInvitationDocument } from './staff-invitation.schema';

/**
 * ***Tambah admin* › *Undang via email*'s invitations** (ADR-0291 §4; P19.32-T3): read and written inside one KPM through
 * the inherited scoped methods — the Owner's own, the Super Admin's inside the KPM, and the link's through a context that
 * names the token's KPM (`RequestContext.tenantRead`, `joiningTenant`).
 *
 * **One read goes past the KPM, by name** (the permission review of Phases 19.32–19.41, finding 6):
 * `tiesOfAccountAcrossTenants`, two booleans *Undang via email* asks before it uses an existing account again — whether
 * this flow made it, and whether another KPM's invitation waits on it. Never a row, an office or a name; registered in
 * `named-cross-tenant-reads.tenancy.spec.ts`.
 */
@Injectable()
export class StaffInvitationRepository extends TenantScopedRepository<StaffInvitationDocument> {
  constructor(@InjectModel(StaffInvitation.name) model: Model<StaffInvitationDocument>) {
    super(model, 'staffInvitations');
  }

  /**
   * **What ties an account to this flow, in any KPM** — `made`: a staff invitation was ever made for it (any KPM, any
   * state), so the account is this flow's own and nobody else's; `waitingElsewhere`: one still waits for it in a KPM other
   * than `kpmId` (an expired one too, which *Kirim ulang* revives). Two booleans and nothing else.
   */
  async tiesOfAccountAcrossTenants(userId: string, kpmId: string): Promise<{ made: boolean; waitingElsewhere: boolean }> {
    const of = (filter: Record<string, unknown>) => ({ ...filter, userId, deletedAt: null }) as FilterQuery<StaffInvitationDocument>;
    const [made, waitingElsewhere] = await Promise.all([
      this.model.exists(of({})).exec(),
      this.model.exists(of({ status: 'pending', kpmId: { $ne: kpmId } })).exec(),
    ]);
    return { made: made !== null, waitingElsewhere: waitingElsewhere !== null };
  }

  /**
   * **Write an invitation only while it is still waiting** — accepting, cancelling or a new link: of two taps at once,
   * exactly one matches. `true` when it matched.
   */
  async updateIfWaiting(ctx: RequestContext, id: string, set: Record<string, unknown>): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const result = await this.model
      .updateOne(
        this.scope(ctx, 'updateIfWaiting', { _id: id, status: 'pending' } as never),
        { $set: { ...set, updatedBy: ctx.membershipId } },
      )
      .exec();
    return result.matchedCount === 1;
  }
}
