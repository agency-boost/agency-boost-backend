import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsMongoId, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { field } from '@/common/validation/violations';
import { AGENT_CODE_PATTERN, INVITES } from '@/domain/constants';
import { AUTH_REFUSALS } from '@/modules/auth/auth.messages';
import { ONBOARDING_REFUSALS } from './onboarding.messages';

/** The form's own sentences, in both languages (`field`, P18.10-T5 AC-3). */
const SAY = ONBOARDING_REFUSALS.VALIDATION_FAILED;

const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_SHAPE = /^\d{4}-\d{2}$/;
const CODE_DAY_SHAPE = DATE_SHAPE;
/** What a person types for a WhatsApp number: digits, spaces and dashes, a `+` in front at most. */
const PHONE_SHAPE = /^\+?\d[\d -]{7,22}$/;
const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/**
 * **+ Add agent** (ADR-0170 §1, P18.8-T3 AC-1): the one form's four fields, and — the Owner's and an Admin's — whose
 * unit. Shapes only; what the code decides, and whether the date may be used, is the service's.
 */
export class AddAgentDto {
  @ApiProperty({
    example: '80777', minLength: 1, maxLength: 64,
    description: 'Issued by the company. **In the format of the KPM\'s template** (ADR-0214 §7) — its '
      + '`agentCodePattern`, Prudential\'s `^[0-9]{8}$` once published — else digits only, 3 to 32 of them '
      + `(\`${AGENT_CODE_PATTERN.source}\`). Refused \`400 VALIDATION_FAILED\`, the template's example named.`,
  })
  @Transform(trimmed)
  @IsString()
  @MinLength(1, { message: field(SAY.agentCodeTooLong) })
  @MaxLength(64, { message: field(SAY.agentCodeTooLong) })
  agentCode!: string;

  @ApiProperty({ example: 'Hendra Wijaya', maxLength: INVITES.NAME_MAX })
  @Transform(trimmed)
  @IsString()
  @MinLength(1, { message: field(SAY.fullNameEmpty) })
  @MaxLength(INVITES.NAME_MAX)
  fullName!: string;

  @ApiProperty({ example: '0812-3456-7890', description: 'Their WhatsApp number, as typed. The share link reads it.' })
  @Transform(trimmed)
  @IsString()
  @Matches(PHONE_SHAPE, { message: field(SAY.phoneShape) })
  phone!: string;

  @ApiPropertyOptional({
    example: '2026-10-27',
    description: 'The day they joined, an office date. The office’s today when omitted; never after it, never before 1980.',
  })
  @IsOptional()
  @IsString()
  @Matches(DATE_SHAPE, { message: field(SAY.joinDateShape) })
  joinDate?: string;

  @ApiPropertyOptional({
    example: '2026-03',
    description: '`YYYY-MM`: the month the agent code was issued (*Bulan kode agen terbit*). **The system decides new hire '
      + 'or existing agent from it** (`joinedAsFor`), whoever enters the person. Not in the future.',
  })
  @IsOptional()
  @IsString()
  @Matches(MONTH_SHAPE, { message: field(AUTH_REFUSALS.VALIDATION_FAILED.companyJoinMonthShape) })
  companyJoinMonth?: string;

  @ApiPropertyOptional({
    example: '2026-11-03',
    description: '`YYYY-MM-DD`: the day the agent code was issued (*Tanggal kode agen terbit*, owner 24 Dec 2026). **The '
      + 'system decides new hire or existing agent from it** (`joinedAsFor`), before any `companyJoinMonth`. Not after today.',
  })
  @IsOptional()
  @IsString()
  @Matches(CODE_DAY_SHAPE, { message: field(AUTH_REFUSALS.VALIDATION_FAILED.codeIssuedOnShape) })
  codeIssuedOn?: string;

  @ApiPropertyOptional({
    description:
      'The Owner’s or an Admin’s choice of unit: any active member of the office. A leader adds to their own unit, '
      + 'and naming anybody else is 404.',
  })
  @IsOptional()
  @IsMongoId()
  leaderMembershipId?: string;

  @ApiPropertyOptional({
    description:
      'The recruitment lead the form was opened from — *Tambahkan ke unit ›* on the Unit Dashboard’s *Potensi* tab '
      + '(UI-155). A lead marked *Berhasil* that you read and that is linked to nobody yet; anything else is 404. The '
      + 'lead is linked to the membership the form makes: at once when the code links somebody already in the office, or '
      + 'when the invite is accepted.',
  })
  @IsOptional()
  @IsMongoId()
  recruitLeadId?: string;
}

/** Declining a transfer request: the reason, sent to whoever asked. */
export class DeclineTransferDto {
  @ApiPropertyOptional({ example: 'Keep him with Sari until his first case closes.', maxLength: 300 })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(300)
  reason?: string;
}

/** *+ Tambah anggota*'s check of a code before it is saved (owner, 24 Dec 2026): the code, and whose unit as on the form. */
export class CheckAgentCodeQueryDto {
  @ApiProperty({ example: '80777', description: 'The agent code as typed. Its shape is checked as on the form.' })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  agentCode!: string;

  @ApiPropertyOptional({ description: 'The Owner’s or an Admin’s choice of unit, as on the form. A leader’s own when omitted.' })
  @IsOptional()
  @IsMongoId()
  leaderMembershipId?: string;
}
