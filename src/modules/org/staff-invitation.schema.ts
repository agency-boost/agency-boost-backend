import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { baseSchemaOptions } from '@/common/schema/base.schema';

export type StaffInvitationDocument = HydratedDocument<StaffInvitation>;

/**
 * Where a staff admin's invitation stands. **`expired` is never written**: a `pending` row past `expiresAt` reads as
 * expired (`staffInvitationStateOf`), so *Kirim ulang* revives it with a new link and nothing sweeps the collection.
 */
export const STAFF_INVITATION_STATUSES = ['pending', 'accepted', 'cancelled'] as const;
export type StaffInvitationStatus = (typeof STAFF_INVITATION_STATUSES)[number];

/**
 * ***Tambah admin* › *Undang via email*** (ADR-0291 §4; P19.32-T3; UI-221 (24 Nov), R2): a KPM's office staff invited to
 * be its admin — **not an agent**: a name and an email, nothing an insurer issues. *Menunggu* on *KPM admins* until they
 * open the emailed link and make their password; then a staff membership (`memberships.staff`) holds their admin rights
 * and this row is `accepted`.
 *
 * - **Tenant-scoped**: `kpmId` leads every index, and the link's token is `{kpmId}.{secret}`, so opening it reads this
 *   KPM's rows and no other (invariant §1).
 * - **Only the token's SHA-256 is kept.** The link is in the email, and nowhere else.
 * - **The account is made with the invitation** (`userId`), with a password nobody holds, because the email needs an
 *   addressee (`NotificationService.send`) — as a new KPM's Owner's is (ADR-0212 §2). It has no insurer, no agent code
 *   and no membership until the link is taken up, so it is in nothing anybody counts.
 * - **One waiting invitation per email per KPM** (the partial unique index): a second is `409 ORG_INVITE_PENDING`.
 * - **Cancelled, it stays**: the record of who invited whom.
 * - **Counts in nothing.** No roster, count or metric reads this collection.
 */
@Schema({ ...baseSchemaOptions, collection: 'staffInvitations' })
export class StaffInvitation {
  @Prop({ type: String, required: true, index: true })
  kpmId!: string;

  /** *Nama* as typed. *Nama lengkap* on the sign-up form starts from it, and is theirs to correct. */
  @Prop({ type: String, required: true, trim: true })
  fullName!: string;

  /** *Email*, lower-cased: where the link goes, and the account's address — locked on the sign-up form. */
  @Prop({ type: String, required: true, lowercase: true, trim: true })
  email!: string;

  /** The account made for it (`users._id`), with a password nobody holds until the link is taken up. */
  @Prop({ type: String, required: true })
  userId!: string;

  /** Who invited: the account — the Owner's, or the Super Admin's inside the KPM. */
  @Prop({ type: String, required: true })
  invitedByUserId!: string;

  /** Who invited, as a member of this KPM; `null` for the Super Admin, who is in none. */
  @Prop({ type: String, default: null })
  invitedByMembershipId!: string | null;

  /** The hex SHA-256 of the token. The token itself is never stored. */
  @Prop({ type: String, required: true })
  tokenHash!: string;

  @Prop({ type: String, enum: STAFF_INVITATION_STATUSES, default: 'pending' })
  status!: StaffInvitationStatus;

  /** When it was sent, or last sent again. */
  @Prop({ type: Date, required: true })
  invitedAt!: Date;

  /** `STAFF_INVITES.EXPIRY_DAYS` after `invitedAt`. The link opens strictly before it. */
  @Prop({ type: Date, required: true })
  expiresAt!: Date;

  @Prop({ type: Date, default: null })
  resentAt!: Date | null;

  @Prop({ type: Date, default: null })
  acceptedAt!: Date | null;

  /** The staff membership the link made (`memberships._id`, invariant §2). */
  @Prop({ type: String, default: null })
  acceptedMembershipId!: string | null;

  @Prop({ type: Date, default: null })
  cancelledAt!: Date | null;

  @Prop({ type: String, default: null })
  cancelledByUserId!: string | null;

  @Prop({ type: Date, default: null, index: true })
  deletedAt!: Date | null;

  /** Membership ids, as every tenant-scoped row writes them (`null` for the Super Admin). */
  @Prop({ type: String, default: null })
  createdBy!: string | null;

  @Prop({ type: String, default: null })
  updatedBy!: string | null;
}

export const StaffInvitationSchema = SchemaFactory.createForClass(StaffInvitation);

/** Opening a link: one per token in a KPM. */
StaffInvitationSchema.index({ kpmId: 1, tokenHash: 1 }, { unique: true });
/** *KPM admins*' *Menunggu* rows: the waiting ones, newest first. */
StaffInvitationSchema.index({ kpmId: 1, status: 1, invitedAt: -1 });
/** One waiting invitation per email in a KPM — the database's half of the check `invite` makes first. */
StaffInvitationSchema.index(
  { kpmId: 1, email: 1 },
  { unique: true, partialFilterExpression: { status: 'pending', deletedAt: null } },
);

/** How an invitation reads now: `expired` is a pending one past its `expiresAt`, computed and never stored. */
export type StaffInvitationState = 'pending' | 'expired' | 'accepted' | 'cancelled';

export function staffInvitationStateOf(
  row: { status: StaffInvitationStatus; expiresAt: Date },
  now: Date,
): StaffInvitationState {
  if (row.status !== 'pending') return row.status;
  return row.expiresAt.getTime() > now.getTime() ? 'pending' : 'expired';
}
