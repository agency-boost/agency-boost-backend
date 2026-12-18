import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Ctx, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { DomainException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { DEVICE_ID, DeviceOpenedDto, PushSettingsDto, PushStateQueryDto, PushSubscribeDto } from './push.dto';
import { PUSH_REFUSALS } from './push.messages';
import { PushService } from './push.service';

/** A device id in the path, refused before anything is read when it is not one. */
function deviceIdOf(raw: string): string {
  if (!DEVICE_ID.test(raw)) {
    throw new DomainException(ErrorCode.VALIDATION_FAILED, PUSH_REFUSALS.VALIDATION_FAILED.device, HttpStatus.BAD_REQUEST);
  }
  return raw;
}

/**
 * **Push notifications: the reader's own** (P19.41-T2, T3; ADR-0300 §3). The state the ask sheet, the Home cards and
 * *Profil › Notifikasi* read; the switches and quiet hours; and this device's subscription. Every route reads
 * `ctx.membershipId` and nothing else: there is no id a caller can send to reach another member's devices or switches,
 * so the isolation tests assert the absence of a door.
 */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications/push')
export class PushController {
  constructor(private readonly push: PushService) {}

  @Get()
  @RequirePermission('notification:read_inbox')
  @ApiOperation({
    summary: 'Push: on or off, the switches, quiet hours, and this device',
    description:
      '`push: off` when the deployment has no VAPID keys — the screens then ask nothing. The switches are those this '
      + 'member can receive (*Tim belum lapor* for a leader, *Data bulanan* for the Owner and an Admin). `?device=` adds '
      + 'that device’s subscription state.',
  })
  async state(@Ctx() ctx: RequestContext, @Query() query: PushStateQueryDto) {
    return this.push.state(ctx, query.device);
  }

  @Put('settings')
  @RequirePermission('notification_preference:manage')
  @ApiOperation({
    summary: 'Turn notifications on or off by kind, and quiet hours',
    description: 'A switch named is set; one not named is left. `VALIDATION_FAILED` for a switch that does not exist.',
  })
  async saveSettings(@Ctx() ctx: RequestContext, @Body() body: PushSettingsDto) {
    return this.push.saveSettings(ctx, body);
  }

  @Put('devices/:deviceId')
  @RequirePermission('push_subscription:manage')
  @ApiOperation({
    summary: 'This device allowed notifications: keep its subscription',
    description:
      'Replaces the device’s earlier subscription and any other with the same endpoint in this KPM. `confirm` sends the '
      + 'confirmation push at once. `PUSH_OFF` (503) without VAPID keys; `VALIDATION_FAILED` for an endpoint that is not '
      + 'a browser’s push service, or keys that cannot be used.',
  })
  async subscribe(@Ctx() ctx: RequestContext, @Param('deviceId') deviceId: string, @Body() body: PushSubscribeDto) {
    return this.push.subscribe(ctx, deviceIdOf(deviceId), body);
  }

  @Put('devices/:deviceId/opened')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('push_subscription:manage')
  @ApiOperation({
    summary: 'The app started on this device',
    description:
      'Keeps when the device was last opened, and last opened from the Home Screen icon, and why it has no notifications: '
      + 'what *Home screen* and *Notifikasi* on the KPM Overview count. A blocked permission ends the device’s subscription.',
  })
  async opened(@Ctx() ctx: RequestContext, @Param('deviceId') deviceId: string, @Body() body: DeviceOpenedDto): Promise<void> {
    await this.push.opened(ctx, deviceIdOf(deviceId), body);
  }

  @Delete('devices/:deviceId')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('push_subscription:manage')
  @ApiOperation({
    summary: 'This device stopped notifications',
    description: 'Ends the device’s subscription (`turned_off`); answers its state. Ending one already ended changes nothing.',
  })
  async unsubscribe(@Ctx() ctx: RequestContext, @Param('deviceId') deviceId: string) {
    return this.push.unsubscribe(ctx, deviceIdOf(deviceId));
  }
}
