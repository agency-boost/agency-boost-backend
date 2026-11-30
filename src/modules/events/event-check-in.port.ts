import { Injectable, Logger } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import type { EventCheckInMethod } from '@/domain/constants';

/**
 * **One check-in, as everything that counts it reads it** (P19.34-T2 AC-5; ADR-0293 §5). Its stable shape: a check-in is
 * the `eventRsvps` row of `(eventId, membershipId)` with `checkedInAt` set, written once and never cleared, so this is
 * the same record whether it is handed over the moment it is written or read back later.
 *
 * - `sourceKey` — `event_check_in:{eventId}:{membershipId}`: **the idempotency key** a reader writes its own record
 *   under (Phase 19.35's points ledger: +5 once per event and person, R5), the same key Activity's credit uses.
 * - `localDate` — the office day the check-in counts on: the event's start, in the office's zone.
 */
export interface EventCheckInRecord {
  kpmId: string;
  eventId: string;
  membershipId: string;
  checkedInAt: Date;
  method: EventCheckInMethod;
  /** The member for `qr`; the steward for `manual`; `null` for the Super Admin inside the KPM. */
  byMembershipId: string | null;
  localDate: string;
  sourceKey: string;
}

/** The idempotency key of one member's check-in at one event. */
export function checkInSourceKey(eventId: string, membershipId: string): string {
  return `event_check_in:${eventId}:${membershipId}`;
}

/** What hears a check-in: given the request it was written in and the record. */
export type EventCheckInListener = (ctx: RequestContext, record: EventCheckInRecord) => Promise<void>;

const logger = new Logger('EventCheckInHooks');

/**
 * **The hook a check-in calls once it is written** (ADR-0293 §5) — synchronously, in the request that wrote it, since
 * the API runs no event bus and no scheduler. A module that counts check-ins (Phase 19.35's points) subscribes once, in
 * its `onModuleInit`, with `listen`; nothing in the events module imports it.
 *
 * **It fails open**, as `signalActivation` does: the check-in has happened and still answers; a listener's failure is
 * logged. A listener must be idempotent by `sourceKey` — a check-in is handed over once, but a reader that missed it
 * (a failure, a deploy in between) heals by reading the check-ins back (`EventCheckInService.checkInsBetween`).
 */
@Injectable()
export class EventCheckInHooks {
  private readonly listeners: EventCheckInListener[] = [];

  /** Subscribe; answers the way to unsubscribe (tests). */
  listen(listener: EventCheckInListener): () => void {
    this.listeners.push(listener);
    return () => {
      const at = this.listeners.indexOf(listener);
      if (at >= 0) this.listeners.splice(at, 1);
    };
  }

  /** Hand a new check-in to every listener, each failure logged and swallowed. */
  async checkedIn(ctx: RequestContext, record: EventCheckInRecord): Promise<void> {
    for (const listener of this.listeners) {
      try {
        await listener(ctx, record);
      } catch (err) {
        logger.error({ err, sourceKey: record.sourceKey }, 'a check-in listener failed; it heals from the check-ins read back');
      }
    }
  }
}
