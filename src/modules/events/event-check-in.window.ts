import { EVENT_CHECK_IN } from '@/domain/constants';

/**
 * **When check-in is open** (P19.34-T2 AC-3; ADR-0293 §2; R9: *"from 15 minutes before start (08.45 for 09.00) until the
 * end"*). Instants, so the office's zone never enters: *15 minutes before 09.00 WIB* is the same instant wherever the
 * server runs. Pure.
 */

/** The instant check-in opens: `OPENS_BEFORE_MINUTES` before the start. */
export function checkInOpensAt(startsAt: Date): Date {
  return new Date(startsAt.getTime() - EVENT_CHECK_IN.OPENS_BEFORE_MINUTES * 60_000);
}

/** Check-in has opened — and stays open for a steward's *Check-in manual* after the end, as the roll call does. */
export function checkInOpened(startsAt: Date, now: Date): boolean {
  return now.getTime() >= checkInOpensAt(startsAt).getTime();
}

/** The code is shown and scanned, and the Home card drawn: from the opening up to, not including, the end. */
export function checkInOpen(event: { startsAt: Date; endsAt: Date }, now: Date): boolean {
  return checkInOpened(event.startsAt, now) && now.getTime() < event.endsAt.getTime();
}
