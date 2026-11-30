import { ApiProperty } from '@nestjs/swagger';
import type { AchievedApe } from '@/domain/metrics/achieved-ape';

/**
 * **`ACHIEVED_APE`** (P19.33-T1; R3, UI-225; ADR-0292 §1): the one *achieved* number Goal Setting, the Personal Summary and
 * the Unit Dashboard read for a member's period, and its label. Shared by the three responses.
 */
export class AchievedApeDto implements AchievedApe {
  @ApiProperty({
    type: Number, example: 50_000_000_00,
    description: 'IDR minor units, **never null**: with nothing typed and nothing uploaded it is 0 (*Rp 0 / 120 Jt*).',
  })
  minor!: number;

  @ApiProperty({
    enum: ['own', 'uploaded'],
    description: '`own` *Angka Anda* — the member’s own number; `uploaded` *Diunggah* — the office’s production upload.',
  })
  source!: 'own' | 'uploaded';

  @ApiProperty({ type: Boolean, description: 'The office holds production for the period, in force or not. `false` is the grey *belum diunggah* tag.' })
  uploaded!: boolean;

  @ApiProperty({ type: Boolean, description: 'The member’s own number over an upload: *Diubah oleh Anda* and *↺ Pakai otomatis*.' })
  edited!: boolean;
}
