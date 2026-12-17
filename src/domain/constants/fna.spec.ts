import {
  FNA, FNA_ASSET_TYPES, FNA_CREDIT_COVER, FNA_GOAL_TYPES, FNA_INSTALLMENT_TYPES, FNA_JOBS, FNA_LAYER_PRODUCTS, FNA_LIMITS, FNA_MOVE_TARGETS,
  FNA_PATOKAN_BOUNDS, FNA_PATOKAN_DEFAULTS, FNA_PATOKAN_KEYS, FNA_PATOKAN_RETIRED_KEYS, FNA_PENSION_ASSET_TYPES, FNA_TANGGA,
} from './index';

/**
 * **The Financial Needs Analysis' numbers, pinned** (the metric registry §B.53; ADR-0298; R8 with every *Update
 * 27 Nov*). The patokan are the Super Admin's settings and these their defaults: a drift here is a drift in every client's
 * analysis that the Super Admin did not make.
 */
describe('FNA — the numbers of Phase 19.39 (ADR-0298; metrics §B.53)', () => {
  it('the patokan defaults are 14 Dec’s: 50% · 30% · 10% sisa (10–20%) · 12 bulan · one 3-month dana darurat, 1 awal · 70% × 25 · 7% − 3% · sakit kritis 5× · KPR 8% — no 10% premium budget', () => {
    expect(FNA_PATOKAN_DEFAULTS).toEqual({
      livingMaxPct: 50, installmentMaxPct: 30, savingMinPct: 10, savingMaxPct: 20,
      emergencyFillMonths: 12, emergencyMonths: 3, emergencyStarterMonths: 1, pensionIncomePct: 70, pensionYears: 25,
      investReturnPct: 7, inflationPct: 3, ciCoverYears: 5, mortgageRatePct: 8,
    });
    expect([...FNA_PATOKAN_RETIRED_KEYS]).toEqual([
      'premiumBudgetPct', 'emergencyMonthsSelfEmployedMax', 'emergencyMonthsSingle', 'emergencyMonthsFamily',
      'emergencyMonthsSelfEmployed', 'emergencyMonthsRetired', 'ciCoverYearsMax', 'lifeCoverYears',
    ]);
    for (const retired of FNA_PATOKAN_RETIRED_KEYS) expect(retired in FNA_PATOKAN_DEFAULTS).toBe(false);
    expect(FNA_PATOKAN_BOUNDS.mortgageRatePct).toEqual({ min: 0, max: 30, step: 0.5 });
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
      JT_MINOR: 100_000_000, ROUND_JT: 0.1, AGE_MIN: 17, AGE_MAX: 80, RETIRE_AGE_MAX: 75,
      RETIRE_AGE_DEFAULT: 55, RETIRE_LATER_YEARS: 5, PENSION_LEANER_PCT: 60, GOALS_MAX: 10, NEXT_STEPS_MAX: 5,
      STRATEGY_TARGET_DEFAULT: 4, STRATEGY_MIN_LIVING_JT: 5, PDF_PAGES: 3, PDF_GOALS: 3, PDF_OPTIONS: 3,
      // P19.44: the extra's one month, the first year's twelve, the jt guard's 1.000, the new KPR's 30 years.
      EMERGENCY_EXTRA_MIN_MONTHS: 1, FIRST_YEAR_MONTHS: 12, JT_CONFIRM_ABOVE: 1000, LOAN_YEARS_MAX: 30, LOAN_YEARS_DEFAULT: 15,
      AGE_DEFAULT: 40, GOAL_YEARS_DEFAULT: 5, GOAL_NEED_DEFAULT_JT: 100,
      // The question bounds and the engineering numbers, §B.53.
      CHILDREN_MAX: 10, GOAL_YEARS_MAX: 40, GOAL_LABEL_MAX: 40, AMOUNT_MAX_MINOR: 10_000_000_000_000,
      PDF_CONCURRENCY: 2, RATE_CACHE_MS: 300_000, RATE_CACHE_SIZE: 200,
    });
    expect([...FNA.EMERGENCY_FILL_OPTIONS]).toEqual([12, 18, 24]);
    expect([...FNA.STRATEGY_TARGETS]).toEqual([2, 3, 4, 5]);
  });

  it('the kinds, in the order the screens draw them', () => {
    expect([...FNA_GOAL_TYPES]).toEqual(['education', 'house', 'vehicle', 'wedding', 'worship', 'holiday', 'business', 'other']);
    expect([...FNA_ASSET_TYPES]).toEqual(['savings', 'deposit', 'mutual_fund', 'bonds', 'stocks', 'crypto', 'gold', 'property', 'other']);
    expect([...FNA_TANGGA]).toEqual(['emergency', 'protection', 'goals', 'pension', 'legacy']);
    expect([...FNA_JOBS]).toEqual(['employee', 'self_employed', 'retired']);
    expect([...FNA_INSTALLMENT_TYPES]).toEqual(['mortgage', 'vehicle', 'card', 'other']);
    expect([...FNA_CREDIT_COVER]).toEqual(['yes', 'no', 'unknown']);
    expect([...FNA_MOVE_TARGETS]).toEqual(['goals', 'pension', 'protection']);
    expect([...FNA_PENSION_ASSET_TYPES]).toEqual(['deposit', 'mutual_fund', 'bonds', 'stocks', 'crypto', 'gold', 'other']);
  });

  it('P19.44 invariant §7 the controls’ bounds the API sends (`limits`) are these constants, never the frontend’s own', () => {
    expect(FNA_LIMITS).toEqual({
      confirmAboveJt: 1000, ageMin: 17, ageMax: 80, ageDefault: 40, retireAgeMax: 75, retireAgeDefault: 55, childrenMax: 10,
      goalsMax: 10, goalYearsMax: 40, goalYearsDefault: 5, goalNeedDefaultJt: 100, loanYearsMax: 30, loanYearsDefault: 15, loanRateMaxPct: 30, returnMaxPct: 30,
      emergencyFillOptions: [12, 18, 24], strategyTargets: [2, 3, 4, 5],
    });
  });

  it('P19.44-T2 AC-6 each protection layer’s product, by code, as the profile check prices them', () => {
    expect(FNA_LAYER_PRODUCTS).toEqual({
      health: { code: 'PRUWELL_MEDICAL', plan: 'Bronze B', option: 'Tanpa ownrisk', payTermYears: null },
      income: { code: 'PRUCRITICAL_AMANAH', plan: 'Basic', option: null, payTermYears: 10 },
      life: { code: 'PRUCINTA', plan: null, option: null, payTermYears: null },
    });
  });
});
