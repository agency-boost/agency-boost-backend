import { DateTime } from 'luxon';
import { PUSH_RULES } from '@/domain/constants';

/**
 * **The office's clock for push** (invariant §9: the tenant's zone, `kpms.timezone`, never the server's). Every "07.30",
 * "21.00 to 07.00" and "today" a notice reads is worked out here.
 */

function local(at: Date, timezone: string): DateTime {
  return DateTime.fromJSDate(at, { zone: 'utc' }).setZone(timezone);
}

/** `HH:MM` as minutes after the office's midnight. */
export function minuteOf(hhmm: string): number {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}

/** The office day of an instant, `YYYY-MM-DD`. */
export function officeDay(at: Date, timezone: string): string {
  return local(at, timezone).toFormat('yyyy-MM-dd');
}

/** Minutes after the office's midnight. */
export function officeMinute(at: Date, timezone: string): number {
  const t = local(at, timezone);
  return t.hour * 60 + t.minute;
}

/** The day of the month on the office's calendar. */
export function officeDayOfMonth(at: Date, timezone: string): number {
  return local(at, timezone).day;
}

/** The instant an office day reaches `HH:MM`. */
export function atOfficeTime(day: string, hhmm: string, timezone: string): Date {
  return DateTime.fromFormat(`${day} ${hhmm}`, 'yyyy-MM-dd HH:mm', { zone: timezone }).toUTC().toJSDate();
}

/**
 * **Whether a scheduled notice is due on this run**: the office's clock has reached its time, and not by more than
 * `PUSH_RULES.CATCH_UP_MINUTES`. Each run every five minutes inside that hour asks again; the notice's key makes the
 * second ask write nothing.
 */
export function isDue(now: Date, timezone: string, hhmm: string): boolean {
  const minute = officeMinute(now, timezone);
  const at = minuteOf(hhmm);
  return minute >= at && minute < at + PUSH_RULES.CATCH_UP_MINUTES;
}

/** Inside quiet hours: from 21:00, before 07:00 (R12). */
export function inQuietHours(at: Date, timezone: string): boolean {
  const minute = officeMinute(at, timezone);
  return minute >= minuteOf(PUSH_RULES.QUIET_FROM) || minute < minuteOf(PUSH_RULES.QUIET_UNTIL);
}

/** **When a notice due inside quiet hours goes**: 07:00 the next morning — today's, before 07:00; tomorrow's, after 21:00. */
export function afterQuietHours(at: Date, timezone: string): Date {
  const t = local(at, timezone);
  const day = officeMinute(at, timezone) >= minuteOf(PUSH_RULES.QUIET_FROM) ? t.plus({ days: 1 }) : t;
  return atOfficeTime(day.toFormat('yyyy-MM-dd'), PUSH_RULES.QUIET_UNTIL, timezone);
}
