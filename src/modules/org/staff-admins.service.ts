import { createHash, randomBytes } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { DomainException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { joinSentences, type Sentence } from '@/common/i18n/sentence';
import { STAFF_INVITES } from '@/domain/constants';
import { AuditService } from '@/modules/audit/audit.service';
import { PasswordService } from '@/modules/auth/password.service';
import { NotificationService } from '@/modules/notifications/notification.service';
import { NotificationTemplate } from '@/modules/notifications/notification.types';
import { Kpm, KpmDocument } from '@/modules/tenants/kpm.schema';
import { isEnded } from '@/modules/tenants/subscription';
import { User, UserDocument } from '@/modules/users/user.schema';
import { HierarchyService } from './hierarchy.service';
import { ownsAccount } from './invitation-state';
import { MembershipRepository } from './membership.repository';
import { MembershipHistoryRepository } from './org.repositories';
import { STAFF_ADMINS_REFUSALS } from './staff-admins.messages';
import { StaffInvitationRepository } from './staff-invitation.repository';
import { StaffInvitationDocument, staffInvitationStateOf } from './staff-invitation.schema';
import { UserInvitationRepository } from './user-invitation.repository';

const SAY = STAFF_ADMINS_REFUSALS;
const TOKEN_BYTES = 24;
const DAY_MS = 24 * 60 * 60_000;

export const staffInviteTokenHash = (token: string): string => createHash('sha256').update(token).digest('hex');
const newToken = (kpmId: string) => `${kpmId}.${randomBytes(TOKEN_BYTES).toString('base64url')}`;

/** One waiting invitation, as *KPM admins* draws its *Menunggu* row. */
export interface StaffInvitationView {
  invitationId: string;
  fullName: string;
  email: string;
  status: 'pending' | 'expired';
  invitedAt: string;
  expiresAt: string;
}

/** What the emailed link opens on, public. */
export interface StaffInviteBanner {
  kpmName: string;
  kpmCode: string;
  fullName: string;
  email: string;
  expiresAt: string;
}

/**
 * **A KPM's office staff as its admins** (ADR-0291 §4; P19.32-T3; UI-221 (24 Nov), R2; the stop motion's section C).
 *
 * - ***Undang via email*** — *Nama* and *Email* → *Kirim undangan*: an account is made for the address with a password
 *   nobody holds (the email needs an addressee, as a new KPM's Owner's does — ADR-0212 §2), the invitation is kept with
 *   its token's hash, and the link is emailed. *Menunggu* on *KPM admins* from then on, with *Kirim ulang* and *Batalkan*.
 *   The KPM's Owner, or the Super Admin inside it — `kpm_admin:grant`, as *Jadikan admin* — and nobody else.
 * - ***Buat akun admin*** — the link's form: *Nama lengkap*, *Email* (locked), *Kata sandi*, *Konfirmasi kata sandi*. It
 *   sets the password, proves the address (the link came to it), and makes the **staff membership** — an Admin of the
 *   KPM and nothing an agent is (`HierarchyService.createStaff`): **never manpower** (`NOT_A_TEST_ACCOUNT`), no hierarchy
 *   grant (`holds`). Signed in at once by the route (`AuthController.staffInvite`), as registering is (ADR-0245 §3).
 * - An address that already has an account is refused, **unless this flow made that account and nothing else ever
 *   touched it** (`reusable`): a member is chosen on *Pilih anggota*.
 */
@Injectable()
export class StaffAdminsService {
  constructor(
    private readonly invitations: StaffInvitationRepository,
    private readonly members: MembershipRepository,
    private readonly history: MembershipHistoryRepository,
    private readonly hierarchy: HierarchyService,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(Kpm.name) private readonly kpms: Model<KpmDocument>,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly clock: Clock,
    private readonly userInvitations: UserInvitationRepository,
  ) {}

  private requireOffice(ctx: RequestContext): string {
    // The guard has already let only a KPM's steward through; a context with no KPM has nothing to list or invite to.
    if (!ctx.kpmId) throw new DomainException(ErrorCode.NOT_FOUND, SAY.NOT_FOUND.noInvitation, HttpStatus.NOT_FOUND);
    return ctx.kpmId;
  }

  /** ***Menunggu***: the KPM's waiting invitations — an expired one too, which *Kirim ulang* revives — newest first. */
  async list(ctx: RequestContext): Promise<StaffInvitationView[]> {
    this.requireOffice(ctx);
    const rows = await this.invitations.find(ctx, { status: 'pending' }, { sort: { invitedAt: -1 } });
    const now = this.clock.now();
    return rows.map((row) => ({
      invitationId: String(row._id),
      fullName: row.fullName,
      email: row.email,
      status: staffInvitationStateOf(row, now) === 'expired' ? 'expired' : 'pending',
      invitedAt: row.invitedAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    }));
  }

  /** ***Kirim undangan*** (AC-1): the account, the invitation and the email. Answers the waiting list as it now stands. */
  async invite(ctx: RequestContext, input: { fullName: string; email: string }): Promise<StaffInvitationView[]> {
    const kpmId = this.requireOffice(ctx);
    const email = input.email.trim().toLowerCase();
    const fullName = input.fullName.trim();

    const waiting = await this.invitations.findOne(ctx, { email, status: 'pending' });
    if (waiting) throw new DomainException(ErrorCode.ORG_INVITE_PENDING, SAY.ORG_INVITE_PENDING.waiting, HttpStatus.CONFLICT);

    /*
     * **An address that already has an account is refused** — an agent, a member somewhere, a Super Admin, an account
     * another flow made or another KPM waits on: a member of this KPM is made an admin on *Pilih anggota*, and nobody's
     * account is taken over by an email typed here. Only an account **this flow made and nothing else ever touched** — an
     * earlier staff invitation's, cancelled — is used again (`reusable`), **and its name is left as it is**: the
     * invitation carries the name typed now, and the person writes their own on the link.
     */
    const existing = await this.users.findOne({ email, deletedAt: null }).exec();
    if (existing && !(await this.reusable(kpmId, existing))) {
      throw new DomainException(ErrorCode.AUTH_EMAIL_TAKEN, SAY.AUTH_EMAIL_TAKEN.hasAccount, HttpStatus.CONFLICT, { field: 'email' });
    }
    const account = existing ?? await this.users.create({
      email,
      passwordHash: await this.passwords.hash(this.passwords.generateToken()),
      fullName,
      status: 'invited',
      platformRole: 'none',
    });

    const now = this.clock.now();
    const token = newToken(kpmId);
    const row = await this.invitations.create(ctx, {
      fullName,
      email,
      userId: String(account._id),
      invitedByUserId: ctx.auditActors.actorUserId,
      invitedByMembershipId: ctx.membershipId,
      tokenHash: staffInviteTokenHash(token),
      status: 'pending',
      invitedAt: now,
      expiresAt: new Date(now.getTime() + STAFF_INVITES.EXPIRY_DAYS * DAY_MS),
      createdBy: ctx.membershipId,
    });
    await this.sendLink(kpmId, row, token);
    await this.audit.record(ctx, {
      action: 'kpm_staff.invited',
      targetCollection: 'staffInvitations',
      targetId: String(row._id),
      after: { email, fullName, userId: String(account._id) },
    });
    return this.list(ctx);
  }

  /** ***Kirim ulang***: a new link and the days again; the old link opens nothing now. */
  async resend(ctx: RequestContext, invitationId: string): Promise<StaffInvitationView[]> {
    const kpmId = this.requireOffice(ctx);
    const row = await this.waitingOne(ctx, invitationId);
    const now = this.clock.now();
    const token = newToken(kpmId);
    const moved = await this.invitations.updateIfWaiting(ctx, invitationId, {
      tokenHash: staffInviteTokenHash(token),
      invitedAt: now,
      resentAt: now,
      expiresAt: new Date(now.getTime() + STAFF_INVITES.EXPIRY_DAYS * DAY_MS),
    });
    if (!moved) throw this.decided(await this.invitations.findById(ctx, invitationId));
    await this.sendLink(kpmId, row, token);
    await this.audit.record(ctx, {
      action: 'kpm_staff.invitation_resent',
      targetCollection: 'staffInvitations',
      targetId: invitationId,
      after: { email: row.email },
    });
    return this.list(ctx);
  }

  /** ***Batalkan***: the link opens nothing from now on. The row stays, cancelled, as the record of who invited whom. */
  async cancel(ctx: RequestContext, invitationId: string): Promise<StaffInvitationView[]> {
    this.requireOffice(ctx);
    const row = await this.waitingOne(ctx, invitationId);
    const now = this.clock.now();
    const moved = await this.invitations.updateIfWaiting(ctx, invitationId, {
      status: 'cancelled',
      cancelledAt: now,
      cancelledByUserId: ctx.auditActors.actorUserId,
    });
    if (!moved) throw this.decided(await this.invitations.findById(ctx, invitationId));
    await this.audit.record(ctx, {
      action: 'kpm_staff.invitation_cancelled',
      targetCollection: 'staffInvitations',
      targetId: invitationId,
      before: { status: 'pending' },
      after: { status: 'cancelled', email: row.email },
    });
    return this.list(ctx);
  }

  /** **The link's banner** — public: the person opening it has no password yet. A dead link is `404`. */
  async banner(token: string): Promise<StaffInviteBanner> {
    const { row, kpm } = await this.open(token);
    return {
      kpmName: kpm.branchName,
      kpmCode: kpm.code,
      fullName: row.fullName,
      email: row.email,
      expiresAt: row.expiresAt.toISOString(),
    };
  }

  /**
   * ***Buat akun*** on the link (AC-2): the password, the name, the address proven, and the staff membership — an Admin of
   * the KPM from this instant. **Single use**: the invitation is taken first, so of two taps one makes the account; a
   * failure after that gives the link back. Answers the account, which the route signs in.
   */
  async accept(token: string, input: { fullName: string; password: string }): Promise<{ userId: string; kpmId: string }> {
    const problems = this.passwords.validate(input.password);
    if (problems.length) {
      throw new DomainException(
        ErrorCode.VALIDATION_FAILED, joinSentences(problems), HttpStatus.BAD_REQUEST, { field: 'password', problems },
      );
    }
    const { row, kpm, read } = await this.open(token);
    const kpmId = String(kpm._id);
    const account = await this.users.findOne({ _id: row.userId, deletedAt: null }).exec();
    // An account somebody has made their own since the invitation (signed in, or proved the address) is never given a
    // new password by this link: the link opens nothing, as a dead one (the permission review of 19.32–19.41, finding 6).
    if (!account || ownsAccount(account)) throw this.dead();
    const userId = String(account._id);
    if (await this.members.liveForUserAnywhere(userId)) {
      throw new DomainException(
        ErrorCode.ORG_AGENT_ALREADY_TAGGED, SAY.ORG_AGENT_ALREADY_TAGGED.alreadyInAKpm, HttpStatus.CONFLICT,
      );
    }

    // The person writing themselves into the KPM they are joining, as every link's acceptance is.
    const scoped = RequestContext.joiningTenant(new RequestContext(userId, 'none', null), kpmId);
    const now = this.clock.now();
    const id = String(row._id);
    if (!(await this.invitations.updateIfWaiting(read, id, { status: 'accepted', acceptedAt: now }))) throw this.dead();

    let membershipId: string;
    try {
      const membership = await this.hierarchy.createStaff(scoped, userId, row.invitedByUserId, now);
      membershipId = String(membership._id);
    } catch (err) {
      // Nothing was made: the link works again.
      await this.invitations.updateById(read, id, { $set: { status: 'pending', acceptedAt: null } });
      throw err;
    }
    await this.users.updateOne({ _id: userId }, {
      $set: {
        fullName: input.fullName.trim(),
        passwordHash: await this.passwords.hash(input.password),
        // The link came to this address: it is proven, as a reset link proves it (ADR-0190 §3).
        emailVerifiedAt: account.emailVerifiedAt ?? now,
        status: 'active',
      },
    }).exec();
    await this.invitations.updateById(read, id, { $set: { acceptedMembershipId: membershipId } });
    // The grant's history, as *Jadikan admin* writes it: who could administer the KPM, and since when.
    await this.history.create(scoped, {
      membershipId,
      eventType: 'admin_granted',
      validFrom: now,
      validTo: null,
      actorMembershipId: row.invitedByMembershipId,
      actorUserId: row.invitedByUserId,
    });
    await this.audit.record(scoped, {
      action: 'kpm_staff.accepted',
      targetCollection: 'memberships',
      targetId: membershipId,
      targetMembershipId: membershipId,
      after: { staff: true, isKpmAdmin: true, invitationId: id },
    });
    return { userId, kpmId };
  }

  // ------------------------------------------------------------------ internals

  /**
   * **May *Undang via email* use this existing account again?** (ADR-0291 §4, OD-505; the permission review of Phases
   * 19.32–19.41, finding 6). Only when **its only ties are this flow's**:
   *
   * - nobody has made it their own — never signed in, address never proven (`ownsAccount`) — and it is still `invited`;
   * - it is no Super Admin's and carries no agent code;
   * - **it was made by a staff invitation** (any KPM's) — an account another flow made (*Tambah user*, a KPM's Owner, an
   *   import, a registration never verified) is that flow's, never this one's;
   * - it has **no membership at all**, in any KPM, of any status — history included;
   * - **nothing waits on it elsewhere**: no staff invitation pending in another KPM, no *Tambah user* invitation pending
   *   for it or its address.
   *
   * Each cross-KPM question is a named read that answers a boolean or the KPM ids, never another KPM's row.
   */
  private async reusable(kpmId: string, account: UserDocument): Promise<boolean> {
    if (ownsAccount(account) || account.platformRole === 'super_admin' || account.agentCode || account.status !== 'invited') {
      return false;
    }
    const userId = String(account._id);
    const [kpmsEver, ties, waitingInvite] = await Promise.all([
      this.members.kpmIdsOfUserAnywhere(userId),
      this.invitations.tiesOfAccountAcrossTenants(userId, kpmId),
      this.userInvitations.waitingForAccountAcrossTenants({ userId, email: account.email }),
    ]);
    return kpmsEver.length === 0 && ties.made && !ties.waitingElsewhere && !waitingInvite;
  }

  private dead(): DomainException {
    return new DomainException(ErrorCode.NOT_FOUND, SAY.NOT_FOUND.linkNotValid, HttpStatus.NOT_FOUND);
  }

  /** The invitation a live link opens and its KPM — or `404`, alike for every way a link opens nothing. */
  private async open(token: string): Promise<{ row: StaffInvitationDocument; kpm: KpmDocument; read: RequestContext }> {
    const [kpmId, secret] = (token ?? '').split('.');
    if (!secret || !isValidObjectId(kpmId)) throw this.dead();
    const kpm = await this.kpms.findOne({ _id: kpmId, deletedAt: null }).exec();
    // A KPM stopped — archived, suspended, ended past its grace — takes nobody: to the holder it reads as a dead link.
    if (!kpm || kpm.status !== 'active' || isEnded(kpm, this.clock)) throw this.dead();
    const read = RequestContext.tenantRead(kpmId, 'staff-invite');
    const row = await this.invitations.findOne(read, { tokenHash: staffInviteTokenHash(token) });
    if (!row || staffInvitationStateOf(row, this.clock.now()) !== 'pending') throw this.dead();
    return { row, kpm, read };
  }

  /** One of the KPM's invitations, still waiting — `404` for one that is nobody's or another KPM's, `409` once decided. */
  private async waitingOne(ctx: RequestContext, invitationId: string): Promise<StaffInvitationDocument> {
    const row = isValidObjectId(invitationId) ? await this.invitations.findById(ctx, invitationId) : null;
    if (!row) throw new DomainException(ErrorCode.NOT_FOUND, SAY.NOT_FOUND.noInvitation, HttpStatus.NOT_FOUND);
    if (row.status !== 'pending') throw this.decided(row);
    return row;
  }

  private decided(row: StaffInvitationDocument | null): DomainException {
    const sentence: Sentence<'ORG_REQUEST_ALREADY_DECIDED'> = row?.status === 'accepted'
      ? SAY.ORG_REQUEST_ALREADY_DECIDED.accepted
      : SAY.ORG_REQUEST_ALREADY_DECIDED.cancelled;
    return new DomainException(ErrorCode.ORG_REQUEST_ALREADY_DECIDED, sentence, HttpStatus.CONFLICT);
  }

  private async sendLink(kpmId: string, row: StaffInvitationDocument, token: string): Promise<void> {
    const kpm = await this.kpms.findOne({ _id: kpmId }).select('branchName code').exec();
    await this.notifications.send({
      userId: row.userId,
      kpmId,
      templateId: NotificationTemplate.STAFF_INVITATION,
      payload: {
        token,
        fullName: row.fullName,
        office: kpm?.branchName ?? '',
        days: STAFF_INVITES.EXPIRY_DAYS,
      },
    });
  }
}
