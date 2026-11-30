import { ApiProperty } from '@nestjs/swagger';
import { TANYA_BOOST_KINDS, type TanyaBoostKind } from '@/domain/constants';

export class BoostLinkDto {
  @ApiProperty({ type: String, example: '/activity/log' })
  href!: string;

  @ApiProperty({ type: String, example: 'Buka Log Activity' })
  label!: string;
}

/** **One answer of Boost** (P19.40-T3; R10): short lines, and always the source line under them. */
export class BoostAnswerDto {
  @ApiProperty({ enum: TANYA_BOOST_KINDS })
  kind!: TanyaBoostKind;

  @ApiProperty({
    type: [String],
    description: 'The answer’s lines, each drawn as a line; `**…**` marks the words drawn bold (the figures), `*…*` an example.',
  })
  lines!: string[];

  @ApiProperty({
    type: String,
    example: 'Data Anda · 26 Nov 2026',
    description: 'Where the answer came from — *Panduan · Leads*, *Tabel premi PRUCinta · 1 Apr 2026*, *Data Anda · …* — '
      + 'or, for the one line that says Boost cannot answer, where it looked. Every answer has one.',
  })
  source!: string;

  @ApiProperty({ type: BoostLinkDto, nullable: true, description: 'The page the answer names, where the app has one.' })
  link!: BoostLinkDto | null;
}

/** **The chat's first open** (R10): the suggested questions for this asker's role. */
export class BoostSuggestionsDto {
  @ApiProperty({ type: [String], example: ['Cara buat proposal?', 'Usia masuk PRUCinta?', 'Closing saya bulan ini?'] })
  suggestions!: string[];
}
