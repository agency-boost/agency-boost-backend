import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { baseSchemaOptions } from '@/common/schema/base.schema';
import { TOUR_STEPS, type TourStep } from '@/domain/constants/home';

export type MemberTourDocument = HydratedDocument<MemberTour>;

/** What a tour row records: a member answered the popup, or walked it, or left it. `offered` and `none` are never stored. */
export const STORED_TOUR_STATES = ['later', 'running', 'skipped', 'done'] as const;
export type StoredTourState = (typeof STORED_TOUR_STATES)[number];

/**
 * **A member's welcome tour** (P19.36-T2 AC-1; ADR-0295 §5; the 24 Nov brief R10, UI-237): **on the server, per
 * membership**, so it follows the member to every device — never browser storage.
 *
 * - **No row** is a tour never answered: `GET /home/tour` works out whether it is offered (`TourService.offeredTo`).
 * - `later` — *Nanti*: Home offers it again from its strip. `running` — *Mulai*, on `step` (1-based) of `steps`.
 *   `skipped` — *Lewati*, the end. `done` — the last step's *Lanjut ›*.
 * - `steps` — the steps fixed when it started (four, or five with the 90-Day Activation, R10), so a month that turns a
 *   new agent senior mid-tour does not move the count under them.
 *
 * By membership (invariant §2): somebody who leaves and rejoins gets a new one. Soft-deleted with the person's records
 * on erasure (invariant §6).
 */
@Schema({ ...baseSchemaOptions, collection: 'memberTours' })
export class MemberTour {
  @Prop({ type: String, required: true })
  kpmId!: string;

  @Prop({ type: String, required: true })
  membershipId!: string;

  @Prop({ type: String, enum: STORED_TOUR_STATES, required: true })
  state!: StoredTourState;

  /** 1-based, while `running`; the step it stopped on once `skipped`; `null` before it starts. */
  @Prop({ type: Number, default: null })
  step!: number | null;

  /** The steps, by code, fixed by *Mulai* (R10); empty before it starts. */
  @Prop({ type: [String], enum: TOUR_STEPS, default: [] })
  steps!: TourStep[];

  @Prop({ type: Date, default: null })
  startedAt!: Date | null;

  /** When it was skipped or finished. */
  @Prop({ type: Date, default: null })
  endedAt!: Date | null;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;

  @Prop({ type: String, default: null })
  createdBy!: string | null;

  @Prop({ type: String, default: null })
  updatedBy!: string | null;
}

export const MemberTourSchema = SchemaFactory.createForClass(MemberTour);
/** One live tour per membership; `kpmId` leads (invariant §1). */
MemberTourSchema.index(
  { kpmId: 1, membershipId: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);
