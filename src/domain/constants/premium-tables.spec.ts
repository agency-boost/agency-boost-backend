import {
  DERIVED_FREQUENCIES, ILLUSTRATION_MATERIAL, KEY_BENEFITS, PACKAGE_BASES, PREMIUM_FREQUENCIES, PREMIUM_PACKAGE,
  PREMIUM_DERIVED, PREMIUM_PACKAGE_COLUMNS, PREMIUM_QUOTE_STATES, PREMIUM_REPORT, PREMIUM_REPORT_STATUSES, PREMIUM_TABLE_KINDS,
  RATE_TABLE_FORMATS,
} from './premium-tables';

/**
 * **`metrics-and-definitions.md` §B.47, pinned** (P19.37; ADR-0296): each number the package's reading, the calculation
 * and the product page read, once — a change here fails until the document changes with it.
 */
describe('§B.47 the package premium tables’ constants', () => {
  it('reads the package’s eleven columns', () => {
    expect(PREMIUM_PACKAGE_COLUMNS).toEqual([
      'product', 'variant', 'currency', 'gender', 'smoker', 'age_next_birthday', 'up', 'plan', 'premium_term_years',
      'frequency', 'premium_idr',
    ]);
  });

  it('offers the four Cara bayar and the four Masa bayar buttons', () => {
    expect(PREMIUM_FREQUENCIES).toEqual(['monthly', 'quarterly', 'semiannual', 'annual']);
    expect(DERIVED_FREQUENCIES).toEqual(['monthly', 'quarterly', 'semiannual']);
    expect(PREMIUM_PACKAGE.TERM_BUTTONS).toEqual([5, 10, 15, 20]);
  });

  it('pins the reading’s thresholds and lama → baru’s samples', () => {
    expect(PREMIUM_PACKAGE).toMatchObject({
      OPTION_SEPARATOR: '|', LITERAL_TERM_MIN_AGES: 3, LITERAL_TERM_MIN_SHARE: 0.25, TO_AGE_TERM_MIN_AGES: 3,
      SMOKER_SAME_MAX_SHARE: 0.02, SAMPLE_UP_RUPIAH: 500_000_000, SAMPLE_TERM_YEARS: 10, DIVISOR_MIN: 1, DIVISOR_MAX: 52,
      FACTOR_MAX: 2, TERM_YEARS_MAX: 99,
    });
    expect(PREMIUM_PACKAGE.SAMPLE_PROFILES).toEqual([{ gender: 'male', age: 36 }, { gender: 'female', age: 42 }]);
  });

  /**
   * **§B.58 — P19.42-T1 AC-2 (OD-612): the monthly divisor and its rounding, each registered once.** *Bulanan = tahunan
   * ÷ 11*, rounded half up to the nearest Rp 1.000 (a dollar premium to the cent). A change fails here until §B.58 moves.
   */
  it('P19.42-T1 AC-2 pins the monthly divisor (÷ 11) and the rounding (Rp 1.000, half up) — §B.58', () => {
    expect(PREMIUM_DERIVED.MONTHLY_DIVISOR).toBe(11);
    expect(PREMIUM_DERIVED.ROUND_TO_MINOR).toEqual({ IDR: 100_000, USD: 1 });
  });

  it('pins the product page’s limits', () => {
    expect(KEY_BENEFITS).toEqual({ MIN: 3, MAX: 5, LENGTH_MAX: 160 });
    expect(ILLUSTRATION_MATERIAL).toEqual({ SLOT: 'illustration', LABEL: 'Ilustrasi manfaat', MAX_BYTES: 10 * 1024 * 1024, FOLDER: 'materials' });
    expect(PREMIUM_REPORT).toMatchObject({ PHOTO_MAX_BYTES: 5 * 1024 * 1024, LIST_MAX: 200, PHOTO_LINK_SECONDS: 600 });
  });

  it('names the kinds, the formats, the bases, the states', () => {
    expect(PREMIUM_TABLE_KINDS).toEqual(['up_options', 'plans', 'fixed_premium']);
    expect(RATE_TABLE_FORMATS).toEqual(['template', 'package']);
    expect(PACKAGE_BASES).toEqual(['package_premium', 'fixed_premium']);
    expect(PREMIUM_REPORT_STATUSES).toEqual(['open', 'correct', 'fix']);
    expect(PREMIUM_QUOTE_STATES).toEqual([
      'ok', 'needs_choice', 'no_table', 'age_outside', 'up_not_in_table', 'combination_missing', 'term_unavailable',
      'frequency_unavailable',
    ]);
  });
});
