import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { configSchemaOptions } from '@/common/schema/base.schema';
import { CALENDAR_ENTRY_TYPES, type CalendarEntryType } from '@/domain/constants';

export type CalendarEventDocument = HydratedDocument<CalendarEvent>;

/**
 * An attendee's answer — *Belum menjawab*, *Hadir*, *Tolak* (P19.34-T1; the 24 Nov brief UI-231). **The member a block
 * was placed on answers too** since ADR-0293 §1: the time is placed without asking (ADR-0098), and its member says
 * whether they will be there; migration 0080 gave every placed member `pending`.
 */
export const CALENDAR_ANSWERS = ['pending', 'accepted', 'declined'] as const;
export type CalendarAnswer = (typeof CALENDAR_ANSWERS)[number];

/**
 * **One member on an entry** (the data model, *`calendarEvents`*): an invitee, whose `answer` is theirs to
 * give, or the member a block was placed on, `placed: true` with no answer at all.
 *
 * By membership, never a user id or a name (invariant §2). An attendee is an active field member of
 * the entry's office when added (ADR-0094): no guest, no client, no free-text name.
 */
@Schema({ _id: false })
export class CalendarAttendee {
  @Prop({ type: String, required: true })
  membershipId!: string;

  /** The member a *Block time* entry was placed on (ADR-0098). At most one per entry, never its organiser. */
  @Prop({ type: Boolean, default: false })
  placed!: boolean;

  /** `pending` until the attendee answers — the placed member too (ADR-0293 §1); `null` only on a row before migration 0080. */
  // A null passes the enum: Mongoose runs no validator on a null that is not required.
  @Prop({ type: String, enum: CALENDAR_ANSWERS, default: 'pending' })
  answer!: CalendarAnswer | null;

  /** Set by the invitee's own answer, and by nothing else. */
  @Prop({ type: Date, default: null })
  answeredAt!: Date | null;

  @Prop({ type: Date, required: true })
  addedAt!: Date;
}

export const CalendarAttendeeSchema = SchemaFactory.createForClass(CalendarAttendee);

/**
 * **One calendar entry** (P12-T1 AC-4; the data model, *`calendarEvents`*; the calendar spec).
 *
 * **One record per entry, however many people are on it** — the prototype keeps a copy per person, and
 * its copies disagree (contradiction 11). Its organiser is the only member who edits or deletes it
 * (D-write); each attendee reads it through a per-entry grant; the organiser's ancestors read it through
 * `COACH` in a compared pane (ADR-0093).
 *
 * **Times are instants, days are the office's** (invariant §9): `startsAt` and `endsAt` are UTC instants
 * converted from the office's wall-clock through `kpms.timezone`; a timed entry ends no later than
 * midnight at the end of its date. Travel also keeps its two office dates, `startsOn` and `endsOn`, and
 * its instants are the office's midnights around them — or, for a trip with times (`allDay: false`, UI V1),
 * the wall clock on each of them — so one range query reads every type.
 *
 * **No correction shape** (ADR-0042): nothing relies on an entry, so an edit replaces it and `version`
 * is a concurrency pin, not a history. An answer moves no `version`. A deleted entry keeps its row.
 *
 * **It stores no coaching session**, and no session stores it (ADR-0099): a *1:1 coaching* entry counts
 * for nothing.
 *
 * Personal data under UU 27/2022 — a client's name and address can be typed into it, and every ancestor
 * of its organiser reads it (ADR-0093). P20-T1's erasure and export cascade reaches it.
 */
@Schema({ ...configSchemaOptions, collection: 'calendarEvents' })
export class CalendarEvent {
  @Prop({ type: String, required: true })
  kpmId!: string;

  /** Whose entry it is: the member who made it, or the leader who placed a block. */
  @Prop({ type: String, required: true })
  organiserMembershipId!: string;

  @Prop({ type: String, enum: CALENDAR_ENTRY_TYPES, required: true })
  type!: CalendarEntryType;

  /** Trimmed; `''` when none, drawn *"(untitled event)"*. */
  @Prop({ type: String, default: '' })
  title!: string;

  /** *Notes / location*; `''` when none. Free text, no address prompt (ADR-0093). */
  @Prop({ type: String, default: '' })
  notes!: string;

  @Prop({ type: Date, required: true })
  startsAt!: Date;

  /** Exclusive: an entry ending at 10:30 holds 10:00 to 10:29. Always after `startsAt`. */
  @Prop({ type: Date, required: true })
  endsAt!: Date;

  /** Travel's *Departure date*, `YYYY-MM-DD` in the office; `null` on every other type. */
  @Prop({ type: String, default: null })
  startsOn!: string | null;

  /** Travel's *Return date*, inclusive; `null` on every other type. */
  @Prop({ type: String, default: null })
  endsOn!: string | null;

  /**
   * **A trip's *Sepanjang hari*** (UI V1, 2026-10-30, UI-104 point 8; ADR-0180 §11): `true`, its two office dates and
   * the office's midnights around them; `false`, a start date and time and an end date and time, `startsAt` and
   * `endsAt` the instants they name. `false` on every other type. **`null` on a row older than the field** reads as its
   * type does — a trip all-day — and migration 0048 writes it on every row.
   */
  @Prop({ type: Boolean, default: null })
  allDay!: boolean | null;

  @Prop({ type: [CalendarAttendeeSchema], default: [] })
  attendees!: CalendarAttendee[];

  /** 1 at create, one more on each edit. An answer does not move it. */
  @Prop({ type: Number, required: true, default: 1 })
  version!: number;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;

  @Prop({ type: String, default: null })
  createdBy!: string | null;

  @Prop({ type: String, default: null })
  updatedBy!: string | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const CalendarEventSchema = SchemaFactory.createForClass(CalendarEvent);

/** The entries a member organises, in a range. `kpmId` leads (invariant §1). */
CalendarEventSchema.index({ kpmId: 1, organiserMembershipId: 1, startsAt: 1 });
/** The entries a member is on, in a range. */
CalendarEventSchema.index({ kpmId: 1, 'attendees.membershipId': 1, startsAt: 1 });
