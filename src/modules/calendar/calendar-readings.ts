import { Injectable } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import { CalendarEventRepository } from './calendar-event.repository';

/**
 * **Who added a Calendar item themselves**, for *Calendar* on the KPM Overview (2026-12-17): how many each member
 * organises, and when the latest was added. A count and a time, never an entry: the stewards read no calendar (ADR-0094).
 * The KPM's events are another collection, so neither one nor an answer to one is counted.
 */
@Injectable()
export class CalendarReadings {
  constructor(private readonly entries: CalendarEventRepository) {}

  async addedByMany(ctx: RequestContext, membershipIds: readonly string[]): Promise<Map<string, { added: number; lastAt: Date }>> {
    if (membershipIds.length === 0) return new Map();
    const rows = await this.entries.aggregate(ctx, [
      { $match: { organiserMembershipId: { $in: [...membershipIds] } } },
      { $group: { _id: '$organiserMembershipId', added: { $sum: 1 }, lastAt: { $max: '$createdAt' } } },
    ]);
    return new Map(rows.map((r) => [String(r._id), { added: r.added as number, lastAt: r.lastAt as Date }]));
  }
}
