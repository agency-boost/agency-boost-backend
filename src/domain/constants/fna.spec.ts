import { FNA, FNA_ASSET_TYPES, FNA_GOAL_TYPES, FNA_PATOKAN_BOUNDS, FNA_PATOKAN_DEFAULTS, FNA_PATOKAN_KEYS, FNA_TANGGA } from './index';

/**
 * **The Financial Needs Analysis' numbers, pinned** (`metrics-and-definitions.md` §B.53; ADR-0298; R8 with every *Update
 * 27 Nov*). The patokan are the Super Admin's settings and these their defaults: a drift here is a drift in every client's
 * analysis that the Super Admin did not make.
 */
describe('FNA — the numbers of Phase 19.39 (ADR-0298; metrics §B.53)', () => {
  it('the patokan defaults are R8’s: 50% · 30% · 10% (10–20%) · 12 bulan · 3/6/9–12× · 70% × 25 · 7% − 4% · 10× · 3–5×', () => {
    expect(FNA_PATOKAN_DEFAULTS).toEqual({
      livingMaxPct: 50, installmentMaxPct: 30, premiumBudgetPct: 10, savingMinPct: 10, savingMaxPct: 20,
      emergencyFillMonths: 12, emergencyMonthsSingle: 3, emergencyMonthsFamily: 6, emergencyMonthsSelfEmployed: 9,
      emergencyMonthsSelfEmployedMax: 12, pensionIncomePct: 70, pensionYears: 25, investReturnPct: 7, inflationPct: 4,
      lifeCoverYears: 10, ciCoverYears: 3, ciCoverYearsMax: 5,
    });
  });

  it('every patokan has one key, one range, and its default inside it', () => {
    expect([...FNA_PATOKAN_KEYS].sort()).toEqual(Object.keys(FNA_PATOKAN_DEFAULTS).sort());
    for (const key of FNA_PATOKAN_KEYS) {
      const { min, max } = FNA_PATOKAN_BOUNDS[key];
      expect([key, FNA_PATOKAN_DEFAULTS[key] >= min && FNA_PATOKAN_DEFAULTS[key] <= max]).toEqual([key, true]);
    }
  });

  it('the shape: one jt, the 0,1 jt rounding, the ages, the goals and the PDF’s three pages', () => {
    expect(FNA).toMatchObject({
      JT_MINOR: 100_000_000, ROUND_JT: 0.1, ESTIMATE_ROUND_FROM_JT: 1, AGE_MIN: 17, AGE_MAX: 80, RETIRE_AGE_MAX: 75,
      RETIRE_AGE_DEFAULT: 55, RETIRE_AGE_LATER: 60, PENSION_LEANER_PCT: 60, GOALS_MAX: 10, NEXT_STEPS_MAX: 4,
      STRATEGY_TARGET_DEFAULT: 2, STRATEGY_MIN_LIVING_JT: 5, PARTIAL_COVER_MIN_PCT: 25, PDF_PAGES: 3, PDF_GOALS: 3,
      PDF_OPTIONS: 3,
      // The question bounds and the engineering numbers, §B.53.
      CHILDREN_MAX: 10, GOAL_YEARS_MAX: 40, GOAL_LABEL_MAX: 40, AMOUNT_MAX_MINOR: 10_000_000_000_000, COVER_ROUND_JT: 10,
      PDF_CONCURRENCY: 2, RATE_CACHE_MS: 300_000, RATE_CACHE_SIZE: 200,
    });
    expect([...FNA.EMERGENCY_FILL_OPTIONS]).toEqual([12, 18, 24]);
    expect([...FNA.STRATEGY_TARGETS]).toEqual([2, 3, 4]);
  });

  it('the kinds, in the order the screens draw them', () => {
    expect([...FNA_GOAL_TYPES]).toEqual(['education', 'house', 'vehicle', 'wedding', 'worship', 'holiday', 'business', 'other']);
    expect([...FNA_ASSET_TYPES]).toEqual(['savings', 'deposit', 'mutual_fund', 'bonds', 'stocks', 'crypto', 'gold', 'property', 'other']);
    expect([...FNA_TANGGA]).toEqual(['emergency', 'protection', 'goals', 'pension', 'legacy']);
  });
});
