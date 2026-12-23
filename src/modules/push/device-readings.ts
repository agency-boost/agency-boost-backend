import { Injectable } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import type { DevicePermission } from './device-session.schema';
import { DeviceSessionRepository, PushSubscriptionRepository } from './push.repositories';
import type { PushPlatform } from './push.schema';

/** One device a member opened the app on. */
export interface DeviceReading {
  platform: PushPlatform;
  lastStandaloneAt: Date | null;
  permission: DevicePermission;
  askedCount: number;
  neverAsk: boolean;
}

/** A member's subscriptions: how many work now, and when they last turned one off themselves. */
export interface SubscriptionReading {
  live: number;
  turnedOffAt: Date | null;
}

/**
 * **What the KPM Overview reads of members' devices** (2026-12-17, the Compliance spec §2): *Home screen* and
 * *Notifikasi*. Two reads for the whole list, never one per member; no endpoint, no key and no device id leaves here.
 */
@Injectable()
export class DeviceReadings {
  constructor(
    private readonly devices: DeviceSessionRepository,
    private readonly subscriptions: PushSubscriptionRepository,
  ) {}

  async devicesOfMany(ctx: RequestContext, membershipIds: readonly string[]): Promise<Map<string, DeviceReading[]>> {
    const out = new Map<string, DeviceReading[]>();
    if (membershipIds.length === 0) return out;
    const rows = await this.devices.find(ctx, { membershipId: { $in: [...membershipIds] } }, {
      projection: { membershipId: 1, platform: 1, lastStandaloneAt: 1, permission: 1, askedCount: 1, neverAsk: 1 },
    });
    for (const { membershipId, platform, lastStandaloneAt, permission, askedCount, neverAsk } of rows) {
      const own = out.get(membershipId);
      const reading = { platform, lastStandaloneAt, permission, askedCount, neverAsk };
      if (own) own.push(reading); else out.set(membershipId, [reading]);
    }
    return out;
  }

  /** Ended subscriptions are read too: their reason is why a member has none now. */
  async subscriptionsOfMany(ctx: RequestContext, membershipIds: readonly string[]): Promise<Map<string, SubscriptionReading>> {
    if (membershipIds.length === 0) return new Map();
    const rows = await this.subscriptions.aggregate(ctx, [
      { $match: { membershipId: { $in: [...membershipIds] } } },
      {
        $group: {
          _id: '$membershipId',
          live: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$deletedAt', null] }, null] }, 1, 0] } },
          turnedOffAt: { $max: { $cond: [{ $eq: ['$removedReason', 'turned_off'] }, '$deletedAt', null] } },
        },
      },
    ], true);
    return new Map(rows.map((r) => [String(r._id), { live: r.live as number, turnedOffAt: (r.turnedOffAt as Date | null) ?? null }]));
  }
}
