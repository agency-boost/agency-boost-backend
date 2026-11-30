import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { AGENCY_UPDATE } from '@/domain/constants';

/**
 * **`POST /agency-updates`** (P19.40-T1 AC-1; R9): *Kirim* — a title and the key of the one PDF just uploaded. The title's
 * bounds are the service's (`400 VALIDATION_FAILED`, its own sentence), so the pipe takes any string up to a ceiling.
 */
export class PostAgencyUpdateDto {
  @ApiProperty({ example: 'Kontes Q4 · Trip Bali', maxLength: AGENCY_UPDATE.TITLE_MAX_LENGTH })
  @IsString() @MaxLength(1000)
  title!: string;

  @ApiProperty({
    maxLength: 300,
    description: 'A key this office was signed by `POST /agency-updates/uploads`, its bytes sent: a PDF, or `415`.',
  })
  @IsString() @MaxLength(300)
  storageKey!: string;
}

/** **`PATCH /agency-updates/:id`** (R9 *"Ganti judul atau PDF"*): a new title, a new PDF's key, or both. */
export class ChangeAgencyUpdateDto {
  @ApiPropertyOptional({ maxLength: AGENCY_UPDATE.TITLE_MAX_LENGTH })
  @IsOptional() @IsString() @MaxLength(1000)
  title?: string;

  @ApiPropertyOptional({ maxLength: 300, description: 'A new PDF, signed by `POST /agency-updates/uploads`.' })
  @IsOptional() @IsString() @MaxLength(300)
  storageKey?: string;
}
