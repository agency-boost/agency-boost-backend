import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { field } from '@/common/validation/violations';
import { PASSWORD, STAFF_INVITES } from '@/domain/constants';
import { STAFF_ADMINS_REFUSALS } from './staff-admins.messages';

const SAY = STAFF_ADMINS_REFUSALS.VALIDATION_FAILED;
const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const lowered = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

/** ***Undang via email*** (ADR-0291 §4; UI-221 (24 Nov)): *Nama* and *Email* — nothing an insurer issues. */
export class InviteStaffAdminDto {
  @ApiProperty({ example: 'Rina Kartika', maxLength: STAFF_INVITES.NAME_MAX })
  @Transform(trimmed)
  @IsString()
  @MinLength(1, { message: field(SAY.fullNameEmpty) })
  @MaxLength(STAFF_INVITES.NAME_MAX)
  fullName!: string;

  @ApiProperty({ example: 'rina.admin@gmail.com', description: 'Lower-cased and trimmed, as registration does.' })
  @Transform(lowered)
  @IsEmail({}, { message: field(SAY.emailShape) })
  email!: string;
}

/**
 * ***Buat akun admin*** (ADR-0291 §4; UI-221): the four fields the staff member fills — *Nama lengkap*, *Email* (locked:
 * the invitation's, never sent), *Kata sandi* and *Konfirmasi kata sandi* (checked on the page, never sent).
 */
export class AcceptStaffInviteDto {
  @ApiProperty({ description: 'The token from the emailed link, `/staff-invite/<token>`.' })
  @IsString()
  @MinLength(1)
  token!: string;

  @ApiProperty({ example: 'Rina Kartika', maxLength: STAFF_INVITES.NAME_MAX })
  @Transform(trimmed)
  @IsString()
  @MinLength(1, { message: field(SAY.fullNameEmpty) })
  @MaxLength(STAFF_INVITES.NAME_MAX)
  fullName!: string;

  @ApiProperty({ example: 'correct horse battery', minLength: PASSWORD.MIN_LENGTH })
  @IsString()
  @MinLength(PASSWORD.MIN_LENGTH)
  password!: string;
}

/** One waiting invitation, as *KPM admins* draws its *Menunggu* row. Never its link: only the token's hash is kept. */
export class StaffInvitationViewDto {
  @ApiProperty() invitationId!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ enum: ['pending', 'expired'], description: '*Menunggu*, or past its 14 days (*Kirim ulang* revives it).' })
  status!: 'pending' | 'expired';
  @ApiProperty() invitedAt!: string;
  @ApiProperty() expiresAt!: string;
}

/** What the emailed link opens on, before anybody is signed in: the KPM, and whom it is for. */
export class StaffInviteBannerDto {
  @ApiProperty({ description: 'The KPM’s name (its branch name): *Buat akun admin · KaiZen Family*.' })
  kpmName!: string;

  @ApiProperty() kpmCode!: string;
  @ApiProperty({ description: 'The name the owner typed: *Nama lengkap* starts from it.' }) fullName!: string;
  @ApiProperty({ description: 'The account’s address — *Email*, locked.' }) email!: string;
  @ApiProperty() expiresAt!: string;
}
