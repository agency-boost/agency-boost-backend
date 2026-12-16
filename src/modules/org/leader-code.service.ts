import { HttpStatus, Injectable, Optional, Inject } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { DomainException, NotFoundException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { readerOf, type Reader } from '@/common/i18n/reader';
import { render } from '@/common/i18n/sentence';
import { AuditService } from '@/modules/audit/audit.service';
import { NotificationService } from '@/modules/notifications/notification.service';
import { NotificationTemplate } from '@/modules/notifications/notification.types';
import { Company, CompanyDocument } from '@/modules/tenants/company.schema';
import { Kpm, KpmDocument } from '@/modules/tenants/kpm.schema';
import { isEnded } from '@/modules/tenants/subscription';
import { User, UserDocument } from '@/modules/users/user.schema';
import { ActivationStarter, startActivation } from './activation-starter.port';
import { ApprovalsService } from './approvals.service';
import { HierarchyService } from './hierarchy.service';
import { JoinRequestRepository } from './org.repositories';
import { leaderCodeUrl } from './leader-code';
import { MembershipRepository } from './membership.repository';
import { MembershipDocument, type HierarchyRole } from './membership.schema';
import { AvatarLinks } from '@/modules/users/avatar.service';
import { ONBOARDING_MESSAGES, ONBOARDING_REFUSALS } from './onboarding.messages';
import { ORG_MESSAGES } from './org.messages';

/** A leader's own code, in the three forms the prototype shows it. */
export interface MyLeaderCode {
  code: string;
  /** The shareable form. The QR encodes exactly this string. */
  url: string;
}

/**
 * **Who invites, before anybody signs in** (ADR-0291 §1; P19.32-T1 AC-1; UI-219 (24 Nov)): the card a leader's link opens
 * on — the inviter's photo (or initials), NAME with the AB / AAB label, the KPM and its insurer — and what *Buat akun*
 * locks the form to (`companyId`). Nothing else: no agent code of theirs, no count, no phone.
 */
export interface InvitePreview {
  code: string;
  kpmLabel: string;
  leaderName: string;
  leaderRole: HierarchyRole;
  leaderLevelCode: string;
  leaderPhotoUrl: string | null;
  kpmCode: string;
  kpmName: string;
  companyId: string;
  companyName: string;
}

/**
 * The leader code: read it, show it, redeem it.
 *
 * **This was `InviteService`, and it could issue, list and revoke.** None of that had a
 * counterpart in any prototype — the only `Revoke` in the prototypes is for KPM Admin
 * access, and the invite card is three *copyable* artefacts over a code that already
 * exists (the agent-app prototype at `:3578-3596`, the User Management prototype at `:446-454`). We had built
 * a lifecycle nobody asked for, and it was in no row of the parity register.
 *
 * So there is one code per membership, generated with it by `HierarchyService` and never
 * reissued. A code that cannot be reissued must not be revocable either: withdrawing one
 * would leave that leader permanently unable to invite anybody.
 *
 * What that removes, and what it does not: `maxUses`, `useCount`, `expiresAt`, `revokedAt`
 * and `label` are gone, because each existed only to bound a credential somebody could
 * mint again. The lookup and the refusals stay, and so does the reason they are shaped the
 * way they are — presenting a code puts a stranger into somebody's unit with nobody
 * approving it.
 */
@Injectable()
export class LeaderCodeService {
  constructor(
    private readonly members: MembershipRepository,
    private readonly hierarchy: HierarchyService,
    private readonly requests: JoinRequestRepository,
    /** P19.10-T1 AC-3: a member waiting in the code's office is placed as an approval or a tag places one. */
    private readonly approvals: ApprovalsService,
    @InjectModel(Kpm.name) private readonly kpms: Model<KpmDocument>,
    @InjectModel(Company.name) private readonly companies: Model<CompanyDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly clock: Clock,
    /** OD-119, P13-T1 AC-1: a code places its joiner under a leader, at the Agent rung — a hire. */
    @Optional() @Inject(ActivationStarter) private readonly activations: ActivationStarter | null = null,
    /** The inviter's photo, signed (ADR-0291 §1). Optional: without it the card draws initials. */
    @Optional() @Inject(AvatarLinks) private readonly avatarLinks: AvatarLinks | null = null,
  ) {}

  /**
   * The caller's own code, for the panel that shares it.
   *
   * `appOrigin` arrives from the controller rather than being injected here: the link
   * points at the **app**, not the API, and the controller is the layer that knows which
   * deployment it is answering for.
   */
  async mine(ctx: RequestContext, appOrigin: string): Promise<MyLeaderCode> {
    if (!ctx.kpmId || !ctx.membershipId) throw new NotFoundException('Membership');
    const me = await this.members.findById(ctx, ctx.membershipId);
    if (!me) throw new NotFoundException('Membership');
    return { code: me.leaderCode, url: leaderCodeUrl(appOrigin, me.leaderCode) };
  }

  /**
   * The membership a code names, or a refusal that says nothing useful to a prober.
   *
   * Unknown and belonging-to-somebody-who-has-left answer alike. Codes are six characters
   * and the reward for guessing one is joining somebody's unit uninvited, so telling a
   * prober *which* of the two they hit hands them an oracle. There is no longer a third
   * or fourth case — nothing expires and nothing is withdrawn.
   */
  private async resolve(code: string): Promise<{ leader: MembershipDocument; kpm: KpmDocument }> {
    const refuse = () =>
      new DomainException(
        ErrorCode.ORG_INVITE_EXPIRED,
        ONBOARDING_REFUSALS.ORG_INVITE_EXPIRED.codeNotValid,
        HttpStatus.GONE,
      );

    const leader = await this.members.findByLeaderCode(code.trim().toUpperCase());
    // Refused rather than dropping the joiner into an office with a leader who has gone. **Nor a KPM's staff admin**
    // (ADR-0291 §4): they lead nobody, so their membership's code admits nobody — answered as a code nobody holds.
    if (!leader || leader.status !== 'active' || leader.staff === true) throw refuse();

    const kpm = await this.kpms.findOne({ _id: leader.kpmId, deletedAt: null }).exec();
    // A suspended office refuses its own members; it must not admit new ones either. Nor
    // does an office whose subscription has ended (ADR-0112 §3): to an outsider it reads as
    // a suspended one, the same refusal and nothing that says why.
    if (!kpm || kpm.status !== 'active' || isEnded(kpm, this.clock)) throw refuse();

    return { leader, kpm };
  }

  /**
   * What the joiner sees before committing: whose unit, and which office.
   *
   * **Public since ADR-0291 §1** (P19.32-T1 AC-1; UI-219 (24 Nov)): the link opens signed out on the inviter's card — the
   * owner's rule, *"Opening the link signed out shows who invites"*. It was authenticated from 2026-09-09 so a prober
   * walking 32⁶ codes needed an account; the route is now limited per client address instead, sixty an hour, as an
   * invite's banner is (`OnboardingController.previewInvite`), which makes the walk as slow, and it names only what the
   * card shows. A code nobody holds and one whose leader has left still answer alike.
   *
   * `reader`: the request's, for the words written where a name is missing (P18.10-T5 AC-4).
   */
  async preview(code: string, reader: Reader = readerOf()): Promise<InvitePreview> {
    const { leader, kpm } = await this.resolve(code);
    const company = await this.companies.findOne({ _id: kpm.companyId }).exec();
    const leaderUser = await this.users.findOne({ _id: leader.userId }).exec();
    const companyName = company?.name ?? render(ORG_MESSAGES.unknownName, reader);
    const photoUrl = this.avatarLinks ? await this.avatarLinks.linkFor(leaderUser?.avatarUrl) : null;

    return {
      code: leader.leaderCode,
      kpmLabel: `${companyName} — KPM ${kpm.code} · ${kpm.branchName}`,
      leaderName: leaderUser?.fullName ?? render(ONBOARDING_MESSAGES.aLeader, reader),
      leaderRole: leader.role,
      leaderLevelCode: leader.orgLevelCode,
      leaderPhotoUrl: photoUrl ?? null,
      kpmCode: kpm.code,
      kpmName: kpm.branchName,
      companyId: kpm.companyId,
      companyName,
    };
  }

  /**
   * Redeem: register and get tagged in one step, with no approval.
   *
   * This is the whole difference from Flow A. The joiner ends `active` under the leader
   * whose code they used, and **no join request is created** — a request would sit in that
   * leader's inbox asking them to approve something that already happened.
   *
   * **Somebody already waiting in the code's office is placed too** (P19.10-T1 AC-3; ADR-0236 §2): they registered to
   * it and asked nobody yet, or asked and were not answered, and the code is the answer. Until then they were refused
   * as *already registered*, and the code they were sent did nothing. Waiting in **another** office is still refused,
   * in words that say so: a code is a way into somebody's unit, not a way from one office to another. Somebody active
   * anywhere is refused before the code is read, as before.
   */
  async redeem(ctx: RequestContext, code: string): Promise<{ kpmId: string; leaderName: string }> {
    if (ctx.membership && ctx.membership.status !== 'pending') {
      throw new DomainException(
        ErrorCode.ORG_AGENT_ALREADY_TAGGED,
        ONBOARDING_REFUSALS.ORG_AGENT_ALREADY_TAGGED.alreadyRegistered,
        HttpStatus.CONFLICT,
        { kpmId: ctx.kpmId },
      );
    }

    const { leader, kpm } = await this.resolve(code);
    const kpmId = String(kpm._id);

    if (ctx.membership) {
      if (ctx.kpmId !== kpmId) {
        throw new DomainException(
          ErrorCode.ORG_AGENT_ALREADY_TAGGED,
          ONBOARDING_REFUSALS.ORG_AGENT_ALREADY_TAGGED.waitingElsewhere,
          HttpStatus.CONFLICT,
          { kpmId: ctx.kpmId },
        );
      }
      // The placement writes the history, the join date, the audit row and the activation (`attach`).
      await this.approvals.placeByCode(ctx, ctx.membershipId!, String(leader._id), leader.leaderCode);
      await this.tellLeader(leader, ctx.userId, kpmId);
    } else {
      await this.admit(RequestContext.joiningTenant(ctx, kpmId), leader, kpmId, ctx.userId);
    }

    const leaderUser = await this.users.findOne({ _id: leader.userId }).exec();
    return {
      kpmId,
      leaderName: leaderUser?.fullName ?? render(ONBOARDING_MESSAGES.yourLeader, ctx.reader),
    };
  }

  /**
   * **Registering on a leader's link** (P19.10-T1 AC-1; ADR-0236 §1): what `POST /auth/register` with `leaderCode`
   * makes the account with — the insurer of the code's office, whatever the form sent. A code that opens nothing is
   * refused here, `410` as a redemption is, before any account is made.
   */
  async forRegistration(code: string): Promise<{ companyId: string }> {
    const { kpm } = await this.resolve(code);
    return { companyId: kpm.companyId };
  }

  /**
   * **A new account, made on the leader's link, joins at once** (P19.10-T1 AC-1): active under the code's leader, as
   * redeeming it signed in would place them, whether or not the email is verified yet. The code is resolved again, so
   * an office that stopped between the two reads admits nobody.
   */
  async joinNewAccount(code: string, userId: string): Promise<void> {
    const { leader, kpm } = await this.resolve(code);
    const kpmId = String(kpm._id);
    const scoped = RequestContext.joiningTenant(new RequestContext(userId, 'none', null), kpmId);
    await this.admit(scoped, leader, kpmId, userId);
  }

  /** A newcomer in: the membership, active under the leader at the joining rung, the notice, the audit row, the activation. */
  private async admit(scoped: RequestContext, leader: MembershipDocument, kpmId: string, userId: string): Promise<void> {
    const membership = await this.hierarchy.create(scoped, {
      userId,
      // Flow C forces the ladder's lowest rung that leads nobody (`AGENT` on the default ladder, ADR-0156): a
      // code is a way into somebody's unit, not a way to choose your own rank on the way in.
      role: await this.hierarchy.entryRungCode(kpmId, 'joiner'),
      leaderId: String(leader._id),
      status: 'active',
      recruitedByMembershipId: String(leader._id),
      // ADR-0267 §3: a self-join on a leader's code or link is that leader's recruit.
      registeredByMembershipId: String(leader._id),
    });

    // Any request they had open is moot — they are in, and by another door.
    await this.requests.updateMany(
      scoped,
      { membershipId: String(membership._id), status: 'pending' },
      { $set: { status: 'cancelled', decidedAt: this.clock.now() } },
    );

    await this.tellLeader(leader, userId, kpmId);

    await this.audit.record(scoped, {
      action: 'leader_code.redeemed',
      targetCollection: 'memberships',
      targetId: String(membership._id),
      after: { code: leader.leaderCode, leaderMembershipId: String(leader._id) },
    });

    // Their activation starts in the same call that placed them (OD-119), failing open.
    await startActivation(this.activations, scoped, String(membership._id));
  }

  /** The code's owner is told somebody walked in, by the joiner's name. */
  private async tellLeader(leader: MembershipDocument, joinerUserId: string, kpmId: string): Promise<void> {
    const joiner = await this.users.findOne({ _id: joinerUserId }).exec();
    await this.notifications.send({
      userId: leader.userId,
      kpmId,
      templateId: NotificationTemplate.MEMBER_TAGGED_BY_LEADER,
      payload: {
        // No name, no word: the inbox writes its own for a notice with none, in its reader's language (P18.10-T5 AC-4).
        joinerName: joiner?.fullName ?? null,
        via: 'leader-code',
        code: leader.leaderCode,
      },
    });
  }
}
