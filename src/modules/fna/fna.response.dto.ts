import { ApiProperty } from '@nestjs/swagger';
import type { FnaLimits, FnaPatokan } from '@/domain/constants/fna';
import type { FnaWhys } from './fna-explain';
import type { FnaAllocation, FnaAnalysis, FnaAnswers, FnaPlan } from './fna.formulas';

const ANALYSIS = 'The analysis in jt (numbers, never words): `FnaAnalysis` in `fna.formulas.ts` — ladder, cashflow, emergency, '
  + 'protection (with each layer’s product and estimated premium), goals, pension, legacy, assets, good, flow, strategy, '
  + 'steps and allocation. The screens write the words.';

/** **`POST /fna/calculate`**. */
export class FnaCalculationDto {
  @ApiProperty({ type: 'object', additionalProperties: true, description: 'The patokan in force (`FnaPatokan`), for the words that quote them.' })
  patokan!: FnaPatokan;

  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true, description: `${ANALYSIS} Null for the Kalkulator alone.` })
  analysis!: FnaAnalysis | null;

  @ApiProperty({ type: 'object', additionalProperties: true, description: 'The Kalkulator alokasi (`FnaAllocation`).' })
  allocation!: FnaAllocation;

  @ApiProperty({
    type: 'object', additionalProperties: { type: 'object', additionalProperties: true },
    description: 'R7 (14 Dec): each calculated number’s explanation by key (`finding.pension`, `premium.income`, `flow.protection`, '
      + '`calc.pension` …), in four parts `{ result, story, words, numbers }` — `words` and `numbers` null where there is no '
      + 'formula — written for the reader with the client’s numbers and the patokan in force.',
  })
  why!: FnaWhys;

  @ApiProperty({
    type: 'object', additionalProperties: true,
    description: 'What the controls are bounded by (`FNA_LIMITS`): `confirmAboveJt` (a jt box above it asks *"Maksud Anda Rp '
      + '1,4 M?"*), `ageMin`, `ageMax`, `ageDefault`, `retireAgeMax`, `retireAgeDefault`, `childrenMax`, `goalsMax`, '
      + '`goalYearsMax`, `loanYearsMax`, `loanYearsDefault`, `loanRateMaxPct`, `returnMaxPct`, `emergencyFillOptions`.',
  })
  limits!: FnaLimits;

  @ApiProperty({
    type: 'array', items: { type: 'array', items: { type: 'object', additionalProperties: true } },
    description: '*Kesimpulan* (R16): three sentences for the reader, each a list of `{ text, strong?, bad? }` pieces — numbers bold, the gap red. Empty for the Kalkulator alone.',
  })
  conclusion!: { text: string; strong?: boolean; bad?: boolean }[][];

  @ApiProperty({ type: String, nullable: true, description: 'The agent’s company: *Belum ada produk … di katalog {company}* (R13).' })
  companyName!: string | null;
}

/** **`GET` and `PUT /fna/leads/:leadId`**: the saved analysis, worked out again. */
export class FnaSavedDto extends FnaCalculationDto {
  @ApiProperty({ type: String }) leadId!: string;
  @ApiProperty({ type: Number, minimum: 1 }) version!: number;
  @ApiProperty({ type: String, format: 'date-time', description: '*Financial Needs Analysis · <date>*.' }) savedAt!: string;
  @ApiProperty({ type: 'object', additionalProperties: true, description: '② as saved (`FnaAnswers`), money in minor units — one saved before P0 read in its shape.' })
  answers!: FnaAnswers;

  @ApiProperty({ type: 'object', additionalProperties: true, description: 'The strategy and the Kalkulator’s values (`FnaPlan`).' })
  plan!: FnaPlan;

  @ApiProperty({ type: Boolean, description: 'Saved before the 14 Dec flow: show `stored`’s numbers until the agent edits; `analysis` is today’s rules.' })
  before!: boolean;

  @ApiProperty({ type: 'object', additionalProperties: true, description: 'The result and the patokan as saved: `{ result, patokan }`.' })
  stored!: { result: Record<string, unknown>; patokan: Record<string, number> };
}

/** **`GET /fna/leads/:leadId/draft`** (R1). */
export class FnaDraftDto extends FnaCalculationDto {
  @ApiProperty({ type: String }) leadId!: string;
  @ApiProperty({ type: String, format: 'date-time', description: '*Tersimpan otomatis · {tanggal}, {jam}*.' }) savedAt!: string;
  @ApiProperty({ enum: ['pertanyaan', 'hasil'] }) step!: 'pertanyaan' | 'hasil';
  @ApiProperty({ type: 'object', additionalProperties: true }) answers!: FnaAnswers;
  @ApiProperty({ type: 'object', additionalProperties: true }) plan!: FnaPlan;
}

/** **`PUT /fna/leads/:leadId/draft`**'s answer. */
export class FnaDraftSavedDto {
  @ApiProperty({ type: String }) leadId!: string;
  @ApiProperty({ type: String, format: 'date-time' }) savedAt!: string;
}

/** **`GET` and `PUT /admin/platform/fna-patokan`**. */
export class FnaPatokanDto {
  @ApiProperty({ type: 'object', additionalProperties: { type: 'number' }, description: 'In force.' }) values!: FnaPatokan;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'number' }, description: 'R8’s.' }) defaults!: FnaPatokan;
  @ApiProperty({ type: 'object', additionalProperties: true, description: 'Each key’s min, max and step.' })
  bounds!: Record<string, { min: number; max: number; step: number }>;

  @ApiProperty({ type: String, format: 'date-time', nullable: true }) updatedAt!: string | null;
}
