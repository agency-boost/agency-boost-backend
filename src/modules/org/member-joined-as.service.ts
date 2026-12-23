import { Inject, Injectable, Optional } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import { NotFoundException } from '@/common/errors/domain.exception';
import type { JoinedAs } from '@/domain/constants';
import { AuditService } from '@/modules/audit/audit.service';
import { ActivationStarter, startActivation } from './activation-starter.port';
import { MembershipRepository } from './membership.repository';

/** What `PATCH /members/:membershipId/joined-as` answers: whose, and what they are now. */
export interface MemberJoinedAs {
  membershipId: string;
  joinedAs: JoinedAs;
}

/**
 * ***Ubah jenis anggota*: the office corrects new hire / existing agent** (owner, 23 Dec 2026). The system decides it from
 * the month the agent code was issued (`joinedAsFor`), whoever adds the person; this is the correction for when that
 * month was wrong or missing.
 *
 * - **Who**: `member:change_joined_as`, the KPM Owner and an Admin (`own-kpm`; ADR-0028: an Admin does all the Owner
 *   does but manage admins) and the Super Admin — never a leader.
 *   An active member of the office, else `404`.
 * - **What**: `memberships.joinedAs` — to a new hire, `registeredByMembershipId` too: their unit's leader, or nobody without
 *   one, so the importer or placer never takes the +20 — and a new hire's activation started (`ActivationStarter`). What reads it follows by
 *   itself: New Hires and `RECRUITS_JOINED` list a new hire, and the points ledger's next reconcile gives or takes the
 *   recruiter's +20 (`recruitEntries`).
 * - **Why**: a reason is required, and kept in the one `member.joined_as_changed` audit entry with the before and after.
 *   The same value again is answered as it stands, with nothing written.
 */
@Injectable()
export class MemberJoinedAsService {
  constructor(
    private readonly members: MembershipRepository,
    private readonly audit: AuditService,
    @Optional() @Inject(ActivationStarter) private readonly activations: ActivationStarter | null = null,
  ) {}

  async change(ctx: RequestContext, membershipId: string, joinedAs: JoinedAs, reason: string): Promise<MemberJoinedAs> {
    const member = await this.members.findById(ctx, membershipId);
    if (!member || member.status !== 'active') throw new NotFoundException('Membership');
    if (member.joinedAs === joinedAs) return { membershipId, joinedAs };
    // A new hire now: the recruiter is the unit's leader, as Tambah user records it — not whoever imported or placed
    // them, who would take the +20 and the recruit; nobody without a leader (as an import). Existing agent: untouched.
    const recruiter = joinedAs === 'new_hire' ? { registeredByMembershipId: member.leaderId ?? null } : {};
    await this.members.updateById(ctx, membershipId, { $set: { joinedAs, ...recruiter } });
    await this.audit.record(ctx, {
      action: 'member.joined_as_changed',
      targetCollection: 'memberships',
      targetId: membershipId,
      targetMembershipId: membershipId,
      before: { joinedAs: member.joinedAs, ...(joinedAs === 'new_hire' ? { registeredByMembershipId: member.registeredByMembershipId ?? null } : {}) },
      after: { joinedAs, reason, ...recruiter },
    });
    // A new hire now: their activation starts as a new hire's does on joining, failing open.
    if (joinedAs === 'new_hire') await startActivation(this.activations, ctx, membershipId);
    return { membershipId, joinedAs };
  }
}
