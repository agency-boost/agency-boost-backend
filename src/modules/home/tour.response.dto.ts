import { ApiProperty } from '@nestjs/swagger';
import { TOUR_STATES, TOUR_STEPS, type TourState, type TourStep } from '@/domain/constants/home';
import type { TourView } from './tour.service';

/** Declared for OpenAPI. The wire shape lives on `TourService`'s `TourView`. */
export class TourDto implements TourView {
  @ApiProperty({
    enum: TOUR_STATES,
    description: '`none` — not offered (Home shows nothing); `offered` — the popup *Selamat datang di tim …*; `later` — '
      + '*Nanti* was chosen, Home’s strip offers it again; `running` — the guide bar is on `step`; `skipped`, `done` — ended.',
  })
  state!: TourState;
  @ApiProperty({ type: Number, nullable: true, example: 2, description: '1-based while `running`; the step it stopped on once `skipped`; otherwise `null`.' })
  step!: number | null;
  @ApiProperty({
    enum: TOUR_STEPS, isArray: true, example: ['goal', 'activity', 'leads', 'calendar', 'activation'],
    description: 'The steps by code, in order: four, or five with the 90-Day Activation for a new agent whose activation runs '
      + '(R10). Fixed by *Mulai*; empty for `none`.',
  })
  steps!: TourStep[];
  @ApiProperty({ type: String, nullable: true, example: 'Stefan Kurniawan', description: 'The leader whose team it welcomes to; `null` for `none`.' })
  leaderName!: string | null;
}
