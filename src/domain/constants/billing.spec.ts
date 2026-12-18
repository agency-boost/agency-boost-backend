import {
  BILLING, BILLING_ANNUAL_DISCOUNT_PCT, BILLING_BREAK_EVEN, BILLING_CURRENCY, BILLING_INCOME_PER_POLICY_MINOR,
  BILLING_LAPSE_SUSPENSION_REASON, BILLING_PRICE_PER_LEADER_MINOR, BILLING_RECOMMENDATION, MINOR_UNITS_PER_MAJOR,
  SUBSCRIPTION_PLAN_MONTHS, SUBSCRIPTION_PLANS,
} from './index';

/**
 * **The price and the subscription's numbers, pinned** (P19.23-T5 AC-2, AC-3, AC-5; ADR-0279 §1–§5, as *Pricing Simple*
 * of 17 December 2026 reads them).
 *
 * Every figure is the client's, in whole rupiah there and in IDR sen here. A price change is a release, and it starts by
 * failing this.
 */
const rp = (major: number) => major * MINOR_UNITS_PER_MAJOR;

describe('the price (Pricing Simple, 17 Dec 2026)', () => {
  it('one price for every KPM: Rp 350.000 / leader / bulan, in whole rupiah and integer sen', () => {
    expect(BILLING_CURRENCY).toBe('IDR');
    expect(BILLING_PRICE_PER_LEADER_MINOR).toBe(rp(350_000));
    expect(BILLING_PRICE_PER_LEADER_MINOR % MINOR_UNITS_PER_MAJOR).toBe(0);
  });

  it('the annual discount is 5% (Tahunan · HEMAT 5%)', () => {
    expect(BILLING_ANNUAL_DISCOUNT_PCT).toBe(5);
  });

  it('the recommended Diskon: none up to 10 leaders, a floor of Rp 150.000 reached at 400, rounded to Rp 100', () => {
    expect(BILLING_RECOMMENDATION).toEqual({
      FROM_LEADERS: 10, FLOOR_MINOR: rp(150_000), FLOOR_AT_LEADERS: 400, ROUNDING_MINOR: rp(100),
    });
  });
});

describe('the subscription’s clock and the derived figures (P19.23-T5)', () => {
  it('P19.23-T5 AC-3 a new KPM has a 30-day trial', () => {
    expect(BILLING.TRIAL_DAYS).toBe(30);
  });

  it('P19.23-T5 AC-5 a period that ends without renewal is suspended after 7 days', () => {
    expect(BILLING.GRACE_DAYS).toBe(7);
    expect(BILLING_LAPSE_SUSPENSION_REASON).toBe('Langganan tidak diperpanjang');
  });

  it('P19.23-T5 AC-4 Berakhir ≤ 30 hari reads 30 days ahead', () => {
    expect(BILLING.ENDING_SOON_DAYS).toBe(30);
  });

  it('P19.23-T5 AC-2 the per-leader and per-day figures divide by 30 days a month and round to Rp 100', () => {
    expect(BILLING.DAYS_PER_MONTH).toBe(30);
    expect(BILLING.PER_DAY_ROUNDING_MINOR).toBe(rp(100));
  });

  it('P19.23-T5 AC-2 bounds the Diskon percent, the note, the KPM name and the counts', () => {
    expect([BILLING.DISCOUNT_PERCENT_MAX, BILLING.NOTE_MAX, BILLING.KPM_NAME_MAX, BILLING.COUNT_MAX]).toEqual([100, 500, 120, 10_000]);
  });

  it('P19.23-T5 AC-2 Balik modal: APE Rp 20.000.000 × (komisi 20% + overriding 10% + bonus 10%) = Rp 8.000.000', () => {
    expect(BILLING_BREAK_EVEN).toEqual({ POLICY_APE_MINOR: rp(20_000_000), COMMISSION_PCT: 20, OVERRIDING_PCT: 10, BONUS_PCT: 10 });
    expect(BILLING_INCOME_PER_POLICY_MINOR).toBe(rp(8_000_000));
  });

  it('P19.4-T3 AC-10 a plan is six months or annual, and runs 6 or 12 months', () => {
    expect(SUBSCRIPTION_PLANS).toEqual(['six_months', 'annual']);
    expect(SUBSCRIPTION_PLAN_MONTHS).toEqual({ six_months: 6, annual: 12 });
  });
});
