import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean, IsDateString, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { PUSH_ASK } from '@/domain/constants';
import { DEVICE_PERMISSIONS, type DevicePermission } from './device-session.schema';
import { PUSH_PLATFORMS, type PushPlatform } from './push.schema';

/** A device's own id, made once by `lib/push.ts`: 8 to 64 letters, digits, `-` and `_`. */
export const DEVICE_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** `GET /notifications/push?device=` — the device asking, so its subscription's state comes back with the rest. */
export class PushStateQueryDto {
  @ApiPropertyOptional({ type: String, description: 'This device’s id (`lib/push.ts`), 8–64 of A–Z a–z 0–9 - _.' })
  @IsOptional()
  @Matches(DEVICE_ID)
  device?: string;
}

/**
 * `PUT /notifications/push/settings` — *Profil › Notifikasi*'s switches and quiet hours. Either or both; a switch named
 * is set, a switch not named is left as it is.
 */
export class PushSettingsDto {
  @ApiPropertyOptional({
    type: 'object', additionalProperties: { type: 'boolean' },
    example: { evening: false }, description: 'Switch codes (`PUSH_SWITCHES`) to turn on (`true`) or off (`false`).',
  })
  @IsOptional()
  @IsObject()
  switches?: Record<string, unknown>;

  @ApiPropertyOptional({ type: Boolean, description: '*Jam tenang* 21.00–07.00: notices due inside wait to 07.00.' })
  @IsOptional()
  @IsBoolean()
  quietHours?: boolean;
}

/** The two keys a browser's subscription carries (`PushSubscription.toJSON().keys`), base64url. */
export class PushKeysDto {
  @ApiProperty({ type: String, description: 'The device’s P-256 public key, uncompressed, base64url (87 characters).' })
  @IsString()
  @MaxLength(100)
  p256dh!: string;

  @ApiProperty({ type: String, description: 'The 16-octet authentication secret, base64url (22 characters).' })
  @IsString()
  @MaxLength(40)
  auth!: string;
}

/**
 * `PUT /notifications/push/devices/:deviceId` — **this device allowed notifications**: the subscription the browser made
 * with the API's public key, what kind of device it is, and the ask's state to keep with it (R12).
 */
export class PushSubscribeDto {
  @ApiProperty({ type: String, description: 'The push service’s endpoint (`PushSubscription.endpoint`), HTTPS.' })
  @IsString()
  @MaxLength(1000)
  endpoint!: string;

  @ApiProperty({ type: () => PushKeysDto })
  @ValidateNested()
  @Type(() => PushKeysDto)
  keys!: PushKeysDto;

  @ApiProperty({ enum: PUSH_PLATFORMS })
  @IsIn(PUSH_PLATFORMS)
  platform!: PushPlatform;

  @ApiProperty({ type: Boolean, description: 'Opened from the Home Screen icon (R11).' })
  @IsBoolean()
  standalone!: boolean;

  @ApiPropertyOptional({ type: Number, minimum: 0, maximum: PUSH_ASK.MAX_ASKS })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(PUSH_ASK.MAX_ASKS)
  askedCount?: number;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'When the sheet may ask again, ISO.' })
  @IsOptional()
  @IsDateString()
  nextAskAt?: string | null;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  neverAsk?: boolean;

  @ApiPropertyOptional({
    type: Boolean, description: 'Send the confirmation push (R12: *Notifikasi AgencyBoost aktif ✓*) — after the system prompt.',
  })
  @IsOptional()
  @IsBoolean()
  confirm?: boolean;
}

/** `PUT /notifications/push/devices/:deviceId/opened` — **the app started on this device**. */
export class DeviceOpenedDto {
  @ApiProperty({ enum: PUSH_PLATFORMS })
  @IsIn(PUSH_PLATFORMS)
  platform!: PushPlatform;

  @ApiProperty({ type: Boolean, description: 'Opened from the Home Screen icon (R11).' })
  @IsBoolean()
  standalone!: boolean;

  @ApiProperty({ enum: DEVICE_PERMISSIONS, description: 'What the browser says of notifications.' })
  @IsIn(DEVICE_PERMISSIONS)
  permission!: DevicePermission;

  @ApiProperty({ type: Number, minimum: 0, maximum: PUSH_ASK.MAX_ASKS, description: 'How many times *Nanti saja* was chosen.' })
  @IsInt()
  @Min(0)
  @Max(PUSH_ASK.MAX_ASKS)
  askedCount!: number;

  @ApiProperty({ type: Boolean, description: '*Jangan tanya lagi* was chosen.' })
  @IsBoolean()
  neverAsk!: boolean;
}
