import {
  CLOSING_COLUMN, GAMIFICATION_ACTIVITY, LEADERBOARD, NAIK_TIER, POINT_RULES, POINT_SOURCES, POINTS, POINTS_LEDGER,
  RECOGNITIONS, STREAK, STREAK_STATES, TIERS,
} from './index';

/** Every number of the 24 Nov brief's R4–R8, pinned once (invariant §7; ADR-0294). A change here is a product decision. */
describe('the gamification constants (P19.35)', () => {
  it('P19.35-T1 AC-1 R5: the points table, fixed for every KPM — a submission earns nothing', () => {
    expect(POINTS).toEqual({
      ACTIVITY_DAY: 1,
      NEW_LEAD: 2,
      SALES_MEETING: 3,
      COACHING_SESSION: 3,
      EVENT_CHECK_IN: 5,
      TRAINING_MODULE: 5,
      CLOSING: 20,
      RECRUIT: 20,
      POLICY_SUBMISSION: 0,
    });
    expect(POINT_SOURCES).toEqual([
      'activity_day', 'lead', 'sales_meeting', 'coaching', 'event_check_in', 'training_module', 'closing', 'recruit',
    ]);
    expect(POINT_RULES.map((r) => [r.source, r.points, r.per])).toEqual([
      ['activity_day', 1, 'day'], ['lead', 2, 'lead'], ['sales_meeting', 3, 'meeting'], ['coaching', 3, 'session'],
      ['event_check_in', 5, 'event'], ['training_module', 5, 'module'], ['closing', 20, 'closing'], ['recruit', 20, 'recruit'],
    ]);
  });

  it('binds the sales meeting and the recruitment presentation by code, never by position (invariant §4)', () => {
    expect(GAMIFICATION_ACTIVITY).toEqual({
      SALES_MEETING_CODE: 'SELL_PRESENTATION',
      RECRUIT_PRESENTATION_CODE: 'RECRUIT_PRESENTATION',
      SUBMISSION_CODE: 'SELL_SUBMISSION',
    });
    expect(CLOSING_COLUMN).toBe('POLICY_COUNT');
  });

  it('P19.35-T1 AC-3 R6: Bronze 0 · Silver 100 · Gold 500 · Platinum 1.500 · Diamond 3.000 per calendar year', () => {
    expect(TIERS.map((t) => [t.code, t.name, t.min])).toEqual([
      ['BRONZE', 'Bronze', 0], ['SILVER', 'Silver', 100], ['GOLD', 'Gold', 500],
      ['PLATINUM', 'Platinum', 1500], ['DIAMOND', 'Diamond', 3000],
    ]);
  });

  it('P19.35-T1 AC-2 R4: no rest days; the flame grey < 7 · yellow 7+ · orange 14+ · red 30+ · purple 60+; broken blue', () => {
    expect(STREAK.REST_DAYS).toBe(0);
    expect(STREAK.FLAME_BANDS).toEqual([
      { band: 'grey', from: 0 }, { band: 'yellow', from: 7 }, { band: 'orange', from: 14 },
      { band: 'red', from: 30 }, { band: 'purple', from: 60 },
    ]);
    expect(STREAK.BROKEN_BAND).toBe('blue');
    expect(STREAK.KPM_LIST).toBe(10);
    expect(STREAK_STATES).toEqual(['none', 'at_risk', 'safe', 'broken']);
  });

  it('P19.35-T1 AC-4 R7, R8: month or week; a podium of three; six recognitions; four on the Naik tier card', () => {
    expect(LEADERBOARD).toEqual({
      PERIODS: ['week', 'month', 'year'], LIST: 50, PODIUM: 3,
      GRACE_DAYS: 3, FINAL_MINUTE: 5, HISTORY_MONTHS: 12, STARTED_ON: '2026-11-24', STAFF_RANKED: false, CHAMPIONS_UNTIL_DAY: 10,
    });
    expect(RECOGNITIONS).toEqual([
      'MOST_CLOSINGS', 'MOST_PRESENTATIONS', 'MOST_RECRUITS', 'MOST_RECRUIT_PRESENTATIONS', 'BEST_COACH', 'LONGEST_STREAK',
    ]);
    expect(NAIK_TIER.PREVIEW).toBe(4);
  });

  it('ADR-0294 §3: how often a read settles the ledger, and Riwayat’s page', () => {
    expect(POINTS_LEDGER).toEqual({ SELF_SETTLE_MINUTES: 5, OFFICE_SETTLE_MINUTES: 10, HISTORY_DAYS: 14 });
  });
});
