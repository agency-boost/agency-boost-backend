import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { baseSchemaOptions } from '@/common/schema/base.schema';
import {
  GENDERS, LANGUAGES, WORK_STATUSES, type Gender, type Language, type WorkStatus,
} from '@/domain/constants';

export type UserDocument = HydratedDocument<User>;

/** Identity is global; participation in an office is a membership (ADR-0002). */
@Schema({ ...baseSchemaOptions, collection: 'users' })
export class User {
  /**
   * Stored lower-cased and unique. Email is case-insensitive in practice — treating
   * `Rina@x.test` and `rina@x.test` as two accounts is a support ticket, not a feature.
   */
  @Prop({ type: String, required: true, unique: true, lowercase: true, trim: true, index: true })
  email!: string;

  @Prop({ type: String, default: null })
  phone!: string | null;

  /**
   * The insurer this person sells for, chosen when they register.
   *
   * A person belongs to one company (ADR-0017). It is on `users` rather than on the
   * membership because the agent code below is theirs, and they have one before any
   * office has let them in — a registered person with no membership is a state this
   * product supports and shows.
   *
   * Null only for a Super Admin, who sells for nobody.
   */
  @Prop({ type: String, default: null, index: true })
  companyId!: string | null;

  /**
   * The producer id the insurer issued them — their identifier alongside their email.
   *
   * **Unique within the company, not globally** (ADR-0017). Two insurers may issue the
   * same string to different people, and their numbering rules are their own. Stored
   * upper-cased and trimmed, because it is read off a contract and typed by hand.
   *
   * Immutable once set: it is the join key the monthly production import matches on, so
   * changing one silently breaks the attribution of every row already imported under the
   * old value.
   *
   * **Digits only on every new write since ADR-0158 §4** (`AGENT_CODE_PATTERN`, 3 to 32 of
   * them): registration and the roster import refuse anything else. A code written before
   * keeps its letters — nothing here checks the shape, so nothing old is refused.
   */
  @Prop({ type: String, default: null, uppercase: true, trim: true })
  agentCode!: string | null;

  @Prop({ type: String, required: true, select: false })
  passwordHash!: string;

  @Prop({ type: String, required: true, trim: true })
  fullName!: string;

  @Prop({ type: String, default: null })
  preferredName!: string | null;

  /**
   * Defaults to `they`. A name does not tell you someone's pronouns, and the coaching
   * commitment sentence interpolates this — a wrong guess misgenders a real person on
   * a screen their leader reads.
   */
  @Prop({ type: String, enum: ['she', 'he', 'they'], default: 'they' })
  pronoun!: 'she' | 'he' | 'they';

  /*
   * **What a person records about themselves** (ADR-0158, P18.5-T4): the three facts that are theirs
   * and the same in every office, beside the agent code. Required by the roster import and by
   * registration; **optional here**, because everybody who arrived before them has none, and is not
   * refused anything for it — they complete them on `/profile`. A screen reads a missing one as
   * *Not recorded*.
   *
   * Personal data under UU 27/2022 (the security and privacy rules): shown to the person, the Owner and the
   * Admins, and nobody else; carried by the export and the erasure cascade (P20-T1).
   */

  /** `YYYY-MM-DD`, a calendar day — never an instant, so no timezone moves it. At least 18 years ago. */
  @Prop({ type: String, default: null })
  dateOfBirth!: string | null;

  @Prop({ type: String, enum: [...GENDERS, null], default: null })
  gender!: Gender | null;

  /** `YYYY-MM`: the month they joined their **insurer** (*Joined Prudential*), not an office. */
  @Prop({ type: String, default: null })
  companyJoinMonth!: string | null;

  /**
   * `YYYY-MM-DD`: **the day their agent code was issued** (owner, 24 Dec 2026), asked on every add form and at sign-up
   * from then on. `companyJoinMonth` is written beside it as its month, so what reads the month still does; an account
   * from before has only the month, and this stays `null`.
   */
  @Prop({ type: String, default: null })
  codeIssuedOn!: string | null;

  /**
   * **Full-time or part-time, as they said at registration**, before any office has them.
   *
   * Work status lives on the membership (`memberships.workStatus`, ADR-0158 §1) — it is how somebody
   * works *in an office*. A person who registers has no membership yet, so their answer waits here and
   * `HierarchyService` copies it onto the membership they are given, whichever way they join. Read by
   * nothing else once they belong somewhere.
   */
  @Prop({ type: String, enum: [...WORK_STATUSES, null], default: null })
  registeredWorkStatus!: WorkStatus | null;

  /**
   * **Their profile photo: the stored object's key, never a link** (UI V1, UI-111). The name is older than the
   * decision: the bucket is private (ADR-0153) and every link expires, so `PUT /auth/me/avatar` writes the key of the
   * 256px JPEG under `<env>/user/<userId>/avatar/`, and **every read that draws the photo signs a link to it**
   * (`AvatarLinks`) — `GET /auth/me`, the group tree, the forum. `null`: initials. Never sent to a client as it is.
   */
  @Prop({ type: String, default: null })
  avatarUrl!: string | null;

  /**
   * **The language this person chose to read AgencyBoost in** (ADR-0179 §2; P18.10-T2): `'id'` or `'en'`, set by the
   * *ID | EN* switch and by *Language* on *Your account*, through `PATCH /auth/me`. It follows them to every device.
   *
   * **`null` is a person who has chosen nothing, and reads Bahasa Indonesia** (`languageOf`, `DEFAULT_LANGUAGE`).
   * Every account made before the switch holds `null` — nothing wrote the field until then (ADR-0016) — so there is no
   * migration. The reader's language, never the office's: `kpms.locale` stays `id-ID`.
   */
  @Prop({ type: String, enum: [...LANGUAGES, null], default: null })
  locale!: Language | null;

  @Prop({ type: String, default: null })
  timezone!: string | null;

  @Prop({ type: String, enum: ['super_admin', 'none'], default: 'none', index: true })
  platformRole!: 'super_admin' | 'none';

  @Prop({ type: String, enum: ['invited', 'active', 'deactivated'], default: 'invited', index: true })
  status!: 'invited' | 'active' | 'deactivated';

  @Prop({ type: Date, default: null })
  emailVerifiedAt!: Date | null;

  /**
   * They are signed in on a password somebody else chose for them.
   *
   * **Set by the *Akun & password* PDF** (`TemporaryPasswordsService`; P19.30-T1, ADR-0288 §1): each download issues
   * every account of the KPM not yet its person's own a fresh temporary password, writes its hash and sets this. *Was*
   * set by the roster import (P3.2-T4), which generated one for an admin to pass on, until ADR-0205 §10 (P19.3-T4)
   * replaced that with invitations — from then until P19.30 nothing set it, and the import writes `false` (it holds no
   * password anybody knows). Until it is replaced, `AuthGuard` refuses every route but the ones that let them replace it
   * (`@AllowTemporaryPassword`: `/auth/me`, `/auth/change-password`, `/auth/logout`) — a screen-level redirect would
   * leave the temporary password working against the API for as long as the account exists.
   *
   * Cleared by `POST /auth/change-password`, and by a reset through the forgot-password flow or an invitation's link,
   * which prove control of the mailbox.
   */
  @Prop({ type: Boolean, default: false })
  mustChangePassword!: boolean;

  @Prop({ type: Date, default: null })
  lastLoginAt!: Date | null;

  /**
   * ***Akun tes*: a test account, never shown or counted anywhere** (ADR-0267 §1; P19.17-T1 AC-1;
   * the data definitions of 19 November, *Who is counted*). On the global identity, because a test account is a
   * fact about the person, whichever office they sit in. `isTestAccount` is the one predicate.
   *
   * **Stored, never worked out at read time**: every demo address ends in `.test` and a one-word name may be a real
   * person in production, so neither decides it (OD-370). Migration `0065` decided every account written before the field
   * once — `true` for a full name beginning *FMT* or *TES IMPOR* (`isTestAccountName`), `false` for the rest — and never
   * looks again at an account that holds a value; anybody else is flagged by hand (the Super Admin, a later phase).
   *
   * **Copied onto every membership of the person** (`memberships.testAccount`), which is what the reads of a KPM's members
   * filter on (`NOT_A_TEST_ACCOUNT`); the two are written together, by `0065`, by `HierarchyService` when a membership is
   * made, and by whatever later sets the flag.
   */
  @Prop({ type: Boolean, default: false })
  testAccount!: boolean;

  /**
   * **Soft-deleted**: nothing signs in as it, and nothing finds it by its address or code (every such read filters
   * `deletedAt: null`). *Since P19.31 (ADR-0289):* set by ***Hapus akun*** — the Super Admin retiring the account — with
   * `deletedByUserId` and `deletedReason`, and `email` replaced by the tombstone `retired+<userId>@akun-dihapus.invalid`
   * (`retiredEmailOf`), since the email index is unique over soft-deleted rows too. The agent code is released by
   * `deletedAt` alone (its index covers live rows only). **The name stays**: every membership and its history still read
   * who did what. Not erasure — that is Phase 20's.
   */
  @Prop({ type: Date, default: null, index: true })
  deletedAt!: Date | null;

  /** Who retired the account (*Hapus akun*, P19.31): the Super Admin's own user id. `null` otherwise. */
  @Prop({ type: String, default: null })
  deletedByUserId!: string | null;

  /** Why, as the Super Admin typed it (*Hapus akun*, P19.31). `null` otherwise. */
  @Prop({ type: String, default: null })
  deletedReason!: string | null;
}

export const UserSchema = SchemaFactory.createForClass(User);

/** The reserved domain a retired account's address is moved to (ADR-0289 §1): `.invalid` never delivers. */
export const RETIRED_EMAIL_DOMAIN = 'akun-dihapus.invalid';

/** **A retired account's tombstone address** (ADR-0289 §1): unique by its id, so the email index never refuses it. */
export function retiredEmailOf(userId: string): string {
  return `retired+${userId}@${RETIRED_EMAIL_DOMAIN}`;
}

/**
 * Unique per company, over live rows only.
 *
 * `partialFilterExpression` does two jobs. It excludes soft-deleted rows, so erasing an
 * account releases its code. And it excludes the `(null, null)` pair every Super Admin
 * carries — a plain compound unique index would admit exactly one of them and refuse the
 * second operator, which is a state the seed creates deliberately.
 */
UserSchema.index(
  { companyId: 1, agentCode: 1 },
  {
    unique: true,
    partialFilterExpression: {
      deletedAt: null,
      companyId: { $type: 'string' },
      agentCode: { $type: 'string' },
    },
  },
);

/** Initials for the avatar chip, derived rather than stored. */
export function initialsOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
