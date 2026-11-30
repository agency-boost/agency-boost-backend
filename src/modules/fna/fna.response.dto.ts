import { ApiProperty } from '@nestjs/swagger';
import type { FnaPatokan } from '@/domain/constants/fna';
import type { FnaAllocation, FnaAnalysis, FnaAnswers, FnaPlan } from './fna.formulas';

const ANALYSIS = 'The analysis in jt (numbers, never words): `FnaAnalysis` in `fna.formulas.ts` — ladder, cashflow, emergency, '
  + 'protection (with each layer’s product and estimated premium), goals, pension, legacy, assets, good, flow, strategy, '
  + 'steps and allocation. The screens write the words (`functional/financial-needs-analysis.md`, *Data contract*).';

/** **`POST /fna/calculate`**. */
export class FnaCalculationDto {
  @ApiProperty({ type: 'object', additionalProperties: true, description: 'The patokan in force (`FnaPatokan`), for the words that quote them.' })
  patokan!: FnaPatokan;

  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true, description: `${ANALYSIS} Null for the Kalkulator alone.` })
  analysis!: FnaAnalysis | null;

  @ApiProperty({ type: 'object', additionalProperties: true, description: 'The Kalkulator alokasi (`FnaAllocation`).' })
  allocation!: FnaAllocation;
}

/** **`GET` and `PUT /fna/leads/:leadId`**: the saved analysis, worked out again. */
export class FnaSavedDto extends FnaCalculationDto {
  @ApiProperty({ type: String }) leadId!: string;
  @ApiProperty({ type: Number, minimum: 1 }) version!: number;
  @ApiProperty({ type: String, format: 'date-time', description: '*Financial Needs Analysis · <date>*.' }) savedAt!: string;
  @ApiProperty({ type: 'object', additionalProperties: true, description: '② as saved (`FnaAnswers`), money in minor units.' })
  answers!: FnaAnswers;

  @ApiProperty({ type: 'object', additionalProperties: true, description: 'The strategy and the Kalkulator’s values (`FnaPlan`).' })
  plan!: FnaPlan;
}

/** **`GET` and `PUT /admin/platform/fna-patokan`**. */
export class FnaPatokanDto {
  @ApiProperty({ type: 'object', additionalProperties: { type: 'number' }, description: 'In force.' }) values!: FnaPatokan;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'number' }, description: 'R8’s.' }) defaults!: FnaPatokan;
  @ApiProperty({ type: 'object', additionalProperties: true, description: 'Each key’s min, max and step.' })
  bounds!: Record<string, { min: number; max: number; step: number }>;

  @ApiProperty({ type: String, format: 'date-time', nullable: true }) updatedAt!: string | null;
}
