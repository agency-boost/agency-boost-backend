import { ApiProperty } from '@nestjs/swagger';
import { PUSH_SWITCHES, type PushSwitch } from '@/domain/constants';
import type { PushDeviceView, PushStateView, PushSwitchView } from './push.service';

/** One switch in *Profil › Notifikasi* (P19.41-T2). */
export class PushSwitchDto implements PushSwitchView {
  @ApiProperty({ enum: PUSH_SWITCHES })
  code!: PushSwitch;

  @ApiProperty({ type: Boolean })
  on!: boolean;

  @ApiProperty({ type: String, nullable: true, example: '07:30', description: 'Office time it is sent, where it has one.' })
  at!: string | null;

  @ApiProperty({ type: Number, nullable: true, example: 5, description: 'Day of the month, where it has one (N10).' })
  dayOfMonth!: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 30, description: 'Minutes before the thing it reminds of (N3).' })
  minutesBefore!: number | null;
}

/** This device's subscription, as the server holds it. */
export class PushDeviceDto implements PushDeviceView {
  @ApiProperty({ type: Boolean })
  subscribed!: boolean;

  @ApiProperty({ type: Number })
  askedCount!: number;

  @ApiProperty({ type: String, nullable: true })
  nextAskAt!: string | null;

  @ApiProperty({ type: Boolean })
  neverAsk!: boolean;
}

class QuietHoursDto {
  @ApiProperty({ type: Boolean })
  on!: boolean;

  @ApiProperty({ type: String, example: '21:00' })
  from!: string;

  @ApiProperty({ type: String, example: '07:00' })
  until!: string;
}

/** `GET /notifications/push` (P19.41-T2, T3; ADR-0300 §3). */
export class PushStateDto implements PushStateView {
  @ApiProperty({ enum: ['on', 'off'], description: '`off` without VAPID keys: nothing is asked or sent (OD-499).' })
  push!: 'on' | 'off';

  @ApiProperty({ type: String, nullable: true, description: 'The VAPID public key, base64url, or `null` when push is off.' })
  publicKey!: string | null;

  @ApiProperty({ type: Boolean, description: 'In a KPM. A person in none has no switches.' })
  member!: boolean;

  @ApiProperty({ type: () => PushSwitchDto, isArray: true, description: 'The switches this member can receive, in order.' })
  switches!: PushSwitchView[];

  @ApiProperty({ type: () => QuietHoursDto })
  quietHours!: { on: boolean; from: string; until: string };

  @ApiProperty({ type: () => PushDeviceDto, nullable: true, description: 'The device `?device=` named, or `null`.' })
  device!: PushDeviceView | null;
}
