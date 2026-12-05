import { ACTIVITY_CREDIT_SOURCES, ACTIVITY_FROM_CALENDAR, EVENT_CHECK_IN, EVENT_CHECK_IN_METHODS } from './index';

/** Every number QR check-in and the Calendar's activity count read, pinned once (invariant §7; ADR-0293). */
describe('the check-in and activity-from-Calendar constants (P19.34)', () => {
  it('P19.34-T2 AC-2 the code rotates every 30 s, one window of grace; check-in opens 15 minutes before the start', () => {
    expect(EVENT_CHECK_IN).toEqual({ ROTATE_SECONDS: 30, GRACE_WINDOWS: 1, OPENS_BEFORE_MINUTES: 15 });
    // Case 9: a screenshot scanned two minutes later is outside every window a code is taken in.
    expect((EVENT_CHECK_IN.GRACE_WINDOWS + 1) * EVENT_CHECK_IN.ROTATE_SECONDS).toBeLessThan(120);
    expect(EVENT_CHECK_IN_METHODS).toEqual(['qr', 'manual']);
  });

  it('P19.34-T3 AC-1 each Calendar item counts as one activity, by code (R11, invariant §4)', () => {
    expect(ACTIVITY_FROM_CALENDAR).toEqual({
      EVENT_CODE: 'DEV_TRAINING_ATTEND',
      CLIENT_CODE: 'SELL_PRESENTATION',
      COACHED_CODE: 'DEV_COACHING_RECEIVED',
      COACH_CODE: 'DEV_TEAM_ACTIVITY',
      ENTRY_TYPES: ['coaching', 'client'],
      SETTLE_LOOKBACK_DAYS: 31,
    });
    expect(ACTIVITY_CREDIT_SOURCES).toEqual(['event_check_in', 'calendar_entry']);
  });
});
