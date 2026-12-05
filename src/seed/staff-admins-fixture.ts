import { createHash, randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import type { Clock } from '@/common/clock/clock.port';
import { STAFF_INVITES } from '@/domain/constants';
import { generateLeaderCode } from '@/modules/org/leader-code';
import { MembershipHistory, MembershipHistorySchema } from '@/modules/org/membership-history.schema';
import { Membership, MembershipSchema } from '@/modules/org/membership.schema';
import { StaffInvitation, StaffInvitationSchema } from '@/modules/org/staff-invitation.schema';
import { CompanyOrgLevel, CompanyOrgLevelSchema } from '@/modules/tenants/company-org-level.schema';
import { User, UserSchema } from '@/modules/users/user.schema';
import { seedObjectId } from './coaching-fixture';

const RECOMPILE = { overwriteModels: true } as const;
const DAY_MS = 86_400_000;

/**
 * **A KPM's staff admins, seeded** (P19.32-T4 AC-1; ADR-0291 §4; the 24 November brief's Case 4): *KPM admins* on 0417
 * shows both states of *Tambah admin* › *Undang via email*, so the *Staf* pill, the *Menunggu* row and its *Kirim ulang* /
 * *Batalkan* can be reviewed in a browser — and every count of 0417's members can be checked to leave the staff out.
 *
 * - ***Staf*** — **Nadia Kartika** (`staf.admin@kpm0417.test`, password `demo password staf`): office staff, invited a
 *   week ago and accepted the next day. A staff membership (`memberships.staff`), an Admin of 0417, no agent code, no
 *   leader; she signs in to KPM Overview and is counted in no member figure.
 * - ***Menunggu*** — **Dewi Lestari** (`dewi.admin@kpm0417.test`): invited yesterday, not taken up. Her link was emailed
 *   and only its hash is kept, so the demo sends it again (*Kirim ulang*) to get one in the dev mailbox.
 *
 * Idempotent: fixed `_id`s, and a row already there is left as it is.
 */
export const STAFF_ADMINS_SEED = {
  accepted: { fullName: 'Nadia Kartika', email: 'staf.admin@kpm0417.test', password: 'demo password staf', invitedDaysAgo: 7 },
  pending: { fullName: 'Dewi Lestari', email: 'dewi.admin@kpm0417.test', invitedDaysAgo: 1 },
} as const;

export interface StaffAdminsFixtureDeps {
  clock: Clock;
  /** KPM 0417. */
  kpmId: string;
  companyId: string;
  /** Who invited: the Owner of 0417. */
  invitedByUserId: string;
  invitedByMembershipId: string;
  hash: (password: string) => Promise<string>;
  /** The leaders whose links the guide quotes: `/join?code=…`. */
  leaderCodes: readonly string[];
}

/** A link nobody holds: the hash of a secret dropped at once. */
const unheldTokenHash = (kpmId: string) =>
  createHash('sha256').update(`${kpmId}.${randomBytes(24).toString('base64url')}`).digest('hex');

export async function seedStaffAdminsFixture(deps: StaffAdminsFixtureDeps): Promise<{ written: number; guide: string }> {
  const Users = mongoose.model(User.name, UserSchema, undefined, RECOMPILE);
  const Memberships = mongoose.model(Membership.name, MembershipSchema, undefined, RECOMPILE);
  const History = mongoose.model(MembershipHistory.name, MembershipHistorySchema, undefined, RECOMPILE);
  const Invitations = mongoose.model(StaffInvitation.name, StaffInvitationSchema, undefined, RECOMPILE);
  const Levels = mongoose.model(CompanyOrgLevel.name, CompanyOrgLevelSchema, undefined, RECOMPILE);
  const now = deps.clock.now();
  let written = 0;

  async function account(key: 'accepted' | 'pending'): Promise<string> {
    const seed = STAFF_ADMINS_SEED[key];
    const found = await Users.findOne({ email: seed.email }).exec();
    if (found) return String(found._id);
    const made = await Users.create({
      _id: new mongoose.Types.ObjectId(seedObjectId('staff-admins-fixture', 'user', key)),
      email: seed.email,
      passwordHash: await deps.hash(key === 'accepted' ? STAFF_ADMINS_SEED.accepted.password : randomBytes(24).toString('hex')),
      fullName: seed.fullName,
      status: key === 'accepted' ? 'active' : 'invited',
      platformRole: 'none',
      emailVerifiedAt: key === 'accepted' ? new Date(now.getTime() - (seed.invitedDaysAgo - 1) * DAY_MS) : null,
    });
    written += 1;
    return String(made._id);
  }

  async function invitation(key: 'accepted' | 'pending', userId: string, membershipId: string | null): Promise<void> {
    const id = new mongoose.Types.ObjectId(seedObjectId('staff-admins-fixture', 'invitation', key, deps.kpmId));
    if (await Invitations.exists({ _id: id }).exec()) return;
    const seed = STAFF_ADMINS_SEED[key];
    const invitedAt = new Date(now.getTime() - seed.invitedDaysAgo * DAY_MS);
    await Invitations.create({
      _id: id,
      kpmId: deps.kpmId,
      fullName: seed.fullName,
      email: seed.email,
      userId,
      invitedByUserId: deps.invitedByUserId,
      invitedByMembershipId: deps.invitedByMembershipId,
      tokenHash: unheldTokenHash(deps.kpmId),
      status: key === 'accepted' ? 'accepted' : 'pending',
      invitedAt,
      expiresAt: new Date(invitedAt.getTime() + STAFF_INVITES.EXPIRY_DAYS * DAY_MS),
      acceptedAt: key === 'accepted' ? new Date(invitedAt.getTime() + DAY_MS) : null,
      acceptedMembershipId: membershipId,
      deletedAt: null,
      createdBy: deps.invitedByMembershipId,
      updatedBy: deps.invitedByMembershipId,
    });
    written += 1;
  }

  // Nadia: her account, her staff membership — an Admin of 0417, nothing an agent has — the grant's history, the row.
  const nadia = await account('accepted');
  const membershipId = seedObjectId('staff-admins-fixture', 'membership', deps.kpmId);
  if (!(await Memberships.exists({ _id: membershipId }).exec())) {
    const entry = await Levels.findOne({ companyId: deps.companyId, code: 'AGENT', deletedAt: null }).exec();
    const acceptedAt = new Date(now.getTime() - (STAFF_ADMINS_SEED.accepted.invitedDaysAgo - 1) * DAY_MS);
    await Memberships.create({
      _id: new mongoose.Types.ObjectId(membershipId),
      kpmId: deps.kpmId,
      userId: nadia,
      staff: true,
      agentCode: '',
      agentSeq: 0,
      leaderCode: generateLeaderCode(),
      orgLevelId: String(entry?._id ?? ''),
      orgLevelCode: entry?.code ?? 'AGENT',
      role: 'agent',
      leaderId: null,
      ancestorIds: [],
      depth: 0,
      status: 'active',
      joinedAt: acceptedAt,
      adminAccess: { isKpmAdmin: true, grantedByUserId: deps.invitedByUserId, grantedAt: acceptedAt, revokedAt: null },
      testAccount: false,
    });
    await History.create({
      kpmId: deps.kpmId,
      membershipId,
      eventType: 'admin_granted',
      validFrom: acceptedAt,
      validTo: null,
      actorMembershipId: deps.invitedByMembershipId,
      actorUserId: deps.invitedByUserId,
    });
    written += 2;
  }
  await invitation('accepted', nadia, membershipId);
  // Dewi: an account nobody holds the password to, and her invitation waiting.
  await invitation('pending', await account('pending'), null);

  const guide = [
    `Staff admins (${written} written) — KPM admins on 0417 (/people/admins), as owner@kpm0417.test:`,
    `    Staf: ${STAFF_ADMINS_SEED.accepted.fullName} (${STAFF_ADMINS_SEED.accepted.email} / `
      + `${STAFF_ADMINS_SEED.accepted.password}) — an admin who is not an agent, in no member count;`,
    `    Menunggu: ${STAFF_ADMINS_SEED.pending.fullName} (${STAFF_ADMINS_SEED.pending.email}) — tap → Kirim ulang · Batalkan.`,
    `    A leader's invite link (signed out): ${deps.leaderCodes.map((c) => `/join?code=${c}`).join(' · ')}; `
      + 'a dead one: /join?code=ZZZZZZ.',
  ].join('\n');
  return { written, guide };
}
