import { afterQuietHours, atOfficeTime, inQuietHours, isDue, officeDay, officeMinute } from './push-time';

const JKT = 'Asia/Jakarta';
/** An instant on Jakarta's clock (UTC+7, no daylight saving). */
const at = (local: string) => new Date(`${local}+07:00`);

describe('the office clock for push (P19.41-T3; invariant §9)', () => {
  it('reads the day and the minute in the KPM’s zone, never the server’s', () => {
    // 23:30 UTC on the 29th is 06:30 on the 30th in Jakarta.
    const instant = new Date('2026-11-29T23:30:00Z');
    expect(officeDay(instant, JKT)).toBe('2026-11-30');
    expect(officeMinute(instant, JKT)).toBe(6 * 60 + 30);
    expect(atOfficeTime('2026-11-30', '07:30', JKT).toISOString()).toBe('2026-11-30T00:30:00.000Z');
  });

  it.each([
    ['2026-11-30T20:59:00', false],
    ['2026-11-30T21:00:00', true],
    ['2026-11-30T23:45:00', true],
    ['2026-11-30T03:00:00', true],
    ['2026-11-30T06:59:00', true],
    ['2026-11-30T07:00:00', false],
    ['2026-11-30T12:00:00', false],
  ])('R12 quiet hours 21.00–07.00: %s is quiet: %s', (local, quiet) => {
    expect(inQuietHours(at(local), JKT)).toBe(quiet);
  });

  it('R12 a notice due in quiet hours waits to 07.00 — the next morning after 21.00, the same morning before 07.00', () => {
    expect(afterQuietHours(at('2026-11-30T22:15:00'), JKT).toISOString()).toBe(at('2026-12-01T07:00:00').toISOString());
    expect(afterQuietHours(at('2026-11-30T05:10:00'), JKT).toISOString()).toBe(at('2026-11-30T07:00:00').toISOString());
    // The last day of a month rolls into the next.
    expect(afterQuietHours(at('2026-12-31T21:00:00'), JKT).toISOString()).toBe(at('2027-01-01T07:00:00').toISOString());
  });

  it('a scheduled notice is due from its minute for an hour, and not before or after', () => {
    expect(isDue(at('2026-11-30T07:29:00'), JKT, '07:30')).toBe(false);
    expect(isDue(at('2026-11-30T07:30:00'), JKT, '07:30')).toBe(true);
    expect(isDue(at('2026-11-30T07:35:00'), JKT, '07:30')).toBe(true);
    expect(isDue(at('2026-11-30T08:29:00'), JKT, '07:30')).toBe(true);
    expect(isDue(at('2026-11-30T08:30:00'), JKT, '07:30')).toBe(false);
    expect(isDue(at('2026-11-30T20:00:00'), JKT, '20:00')).toBe(true);
  });
});
