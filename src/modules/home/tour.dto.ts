import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { field } from '@/common/validation/violations';
import { TOUR_REFUSALS } from './tour.messages';

/**
 * **What the member did** (P19.36-T2 AC-1; R10; UI-237 (24 Nov)): *Mulai* (`start`), *Nanti* (`later`), *Lanjut ›*
 * (`next`), *Lewati* (`skip`).
 */
export const TOUR_ACTIONS = ['start', 'later', 'next', 'skip'] as const;
export type TourAction = (typeof TOUR_ACTIONS)[number];

/** A route that takes no parameter: anything sent is refused, not ignored. */
export class NoTourQueryDto {}

export class TourActionDto {
  @ApiProperty({
    enum: TOUR_ACTIONS, example: 'next',
    description: '`start` — *Mulai*, from the popup or Home’s strip; `later` — *Nanti*; `next` — *Lanjut ›* on the guide '
      + 'bar, which ends the tour on its last step; `skip` — *Lewati*, which ends it.',
  })
  @IsIn(TOUR_ACTIONS, { message: field(TOUR_REFUSALS.VALIDATION_FAILED.action) })
  action!: TourAction;
}
