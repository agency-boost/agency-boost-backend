import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import { TANYA_BOOST } from '@/domain/constants';

/**
 * **`POST /tanya`** (P19.40-T3; R10): one question to Boost. Its bounds are the service's (`400 VALIDATION_FAILED`, its
 * own sentence), so the pipe takes any string up to a ceiling. **Nothing of it is stored** (ADR-0299 §6).
 */
export class AskBoostDto {
  @ApiProperty({ example: 'Closing saya bulan ini?', maxLength: TANYA_BOOST.QUESTION_MAX_LENGTH })
  @IsString() @MaxLength(2000)
  question!: string;
}
