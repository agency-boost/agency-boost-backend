import {
  BILLING, BILLING_ANNUAL_DISCOUNT_PCT, BILLING_INCOME_PER_POLICY_MINOR, BILLING_PRICE_PER_LEADER_MINOR,
  BILLING_RECOMMENDATION, SUBSCRIPTION_PLAN_MONTHS, type SubscriptionPlan,
} from '@/domain/constants';

/**
 * **The calculator's arithmetic, on the server** (ADR-0279 §2, as *Pricing Simple* of 17 December 2026 reads it): what
 * *Simpan ke KPM* stores and *Buat PDF* prints is priced here, from the price and the calculator's inputs — never from a
 * figure the browser sent. The browser keeps its own copy, `priceOffer` in `frontend/src/lib/billing.ts`, for live
 * feedback; **both are pinned to one fixture**, `price-offer.fixture.json` beside this file (invariant §7).
 *
 * The rules, exactly:
 *
 * - **Harga** is leaders × Rp 350.000 × months — one price for every KPM;
 * - **Diskon dari AgencyBoost** comes off it: a percent, at most one decimal (*12,2%*), rounded half up to the rupiah,
 *   or an amount in rupiah for the whole period, at most the Harga;
 * - **Hemat tahunan 5%** (Tahunan only) comes off **what is left after the Diskon**, rounded half up; that is **the
 *   Total**;
 * - **per bulan** = Total ÷ months, to the rupiah; **per leader / bulan** = Total ÷ months ÷ leaders, **per leader /
 *   hari** the same ÷ 30, and **per agent / hari** over agents (never billed), each to the nearest Rp 100;
 * - ***Balik modal*** = Total ÷ the income one policy brings, per period and per month, in tenths of a policy.
 *
 * Whole rupiah throughout, worked in integers. An input the browser would refuse is refused here by
 * {@link OfferInputError}.
 *
 * Worked example (the spec): 22 leaders, Tahunan, Diskon 12,2% — Harga 92.400.000, Diskon − 11.272.800, Hemat tahunan
 * − 4.056.360, Total 77.070.840; per bulan 6.422.570, per leader / bulan 291.900, per leader / hari 9.700.
 */

/** *Diskon*: a percent (at most one decimal), or an amount in sen (whole rupiah) for the whole period. */
export type OfferDiscount = { type: 'percent'; percent: number } | { type: 'amount'; amountMinor: number };

export interface OfferInput {
  leaders: number;
  /** *Jumlah agent (tidak ditagih)*: only the per-agent figure reads it. `null` or 0 is none. */
  agents: number | null;
  plan: SubscriptionPlan;
  /** `null`, or a zero, is no Diskon. */
  discount: OfferDiscount | null;
}

/** Every figure the calculator, the PDF and a confirmed package carry, in integer IDR minor units. */
export interface OfferPricing {
  leaders: number;
  agents: number | null;
  plan: SubscriptionPlan;
  months: 6 | 12;
  /** *Rp 350.000 / leader / bulan*. */
  priceMinor: number;
  /** **Harga**: leaders × price × months. */
  grossMinor: number;
  /** The Diskon as given, a zero made `null`. */
  discount: OfferDiscount | null;
  /** *Diskon dari AgencyBoost n%*: in tenths of a percent — typed, or the amount's share of the Harga. 0 for none. */
  discountTenths: number;
  /** The Diskon in sen. */
  discountMinor: number;
  /** *Hemat tahunan 5%*; 0 on six months. */
  annualDiscountMinor: number;
  /** **Total**. */
  totalMinor: number;
  perMonthMinor: number;
  /** *per leader / bulan*, to the nearest Rp 100. */
  perLeaderPerMonthMinor: number;
  perLeaderPerDayMinor: number;
  /** `null` without agents. */
  perAgentPerDayMinor: number | null;
  /** *Balik modal*: the income one policy brings, and the policies per period and per month in tenths. */
  breakEven: { incomePerPolicyMinor: number; policiesPerPeriodTenths: number; policiesPerMonthTenths: number };
}

/** The input that cannot be priced, so the refusal can name it. */
export type OfferField = 'leaders' | 'agents' | 'discount.percent' | 'discount.amountMinor';

export class OfferInputError extends Error {
  constructor(readonly field: OfferField) {
    super(`The offer cannot be priced: ${field} is out of bounds.`);
  }
}

const SEN = 100;

/** `a ÷ b`, rounded half up, for non-negative integers. */
const halfUp = (a: number, b: number) => Math.floor((2 * a + b) / (2 * b));

/** A count from `min` to the bound, or the input's refusal. */
function count(value: number, min: number, field: OfferField): number {
  if (!Number.isSafeInteger(value) || value < min || value > BILLING.COUNT_MAX) throw new OfferInputError(field);
  return value;
}

/**
 * A percent as tenths, or `null` when it is not one the calculator takes: from 0 to 100, at most one decimal. `12.2`
 * is 122; `12.25` is refused.
 */
export function percentTenths(percent: number): number | null {
  if (!Number.isFinite(percent) || percent < 0 || percent > BILLING.DISCOUNT_PERCENT_MAX) return null;
  const tenths = Math.round(percent * 10);
  return Math.abs(percent * 10 - tenths) < 1e-6 ? tenths : null;
}

/** **The one pricing function on the server**. Pure; the price is the domain constant. */
export function priceOffer(input: OfferInput): OfferPricing {
  const leaders = count(input.leaders, 1, 'leaders');
  const agents = input.agents === null || input.agents === 0 ? null : count(input.agents, 1, 'agents');
  const months = SUBSCRIPTION_PLAN_MONTHS[input.plan];
  const price = BILLING_PRICE_PER_LEADER_MINOR / SEN;

  // Everything below in whole rupiah.
  const gross = leaders * price * months;

  let discount: OfferDiscount | null = null;
  let off = 0;
  let tenths = 0;
  if (input.discount?.type === 'percent') {
    const t = percentTenths(input.discount.percent);
    if (t === null) throw new OfferInputError('discount.percent');
    if (t > 0) {
      off = halfUp(gross * t, 1000);
      tenths = t;
      discount = { type: 'percent', percent: t / 10 };
    }
  } else if (input.discount?.type === 'amount') {
    const minor = input.discount.amountMinor;
    if (!Number.isSafeInteger(minor) || minor < 0 || minor % SEN !== 0 || minor / SEN > gross) {
      throw new OfferInputError('discount.amountMinor');
    }
    if (minor > 0) {
      off = minor / SEN;
      tenths = amountTenths(minor, leaders, input.plan);
      discount = { type: 'amount', amountMinor: minor };
    }
  }

  const afterDiscount = gross - off;
  const annual = input.plan === 'annual' ? halfUp(afterDiscount * BILLING_ANNUAL_DISCOUNT_PCT, 100) : 0;
  const total = afterDiscount - annual;

  const step = BILLING.PER_DAY_ROUNDING_MINOR / SEN;
  const per = (heads: number, days: number) => halfUp(total, months * days * heads * step) * BILLING.PER_DAY_ROUNDING_MINOR;
  const income = BILLING_INCOME_PER_POLICY_MINOR / SEN;

  return {
    leaders,
    agents,
    plan: input.plan,
    months,
    priceMinor: BILLING_PRICE_PER_LEADER_MINOR,
    grossMinor: gross * SEN,
    discount,
    discountTenths: tenths,
    discountMinor: off * SEN,
    annualDiscountMinor: annual * SEN,
    totalMinor: total * SEN,
    perMonthMinor: halfUp(total, months) * SEN,
    perLeaderPerMonthMinor: per(leaders, 1),
    perLeaderPerDayMinor: per(leaders, BILLING.DAYS_PER_MONTH),
    perAgentPerDayMinor: agents === null ? null : per(agents, BILLING.DAYS_PER_MONTH),
    breakEven: {
      incomePerPolicyMinor: BILLING_INCOME_PER_POLICY_MINOR,
      policiesPerPeriodTenths: halfUp(total * 10, income),
      policiesPerMonthTenths: halfUp(total * 10, income * months),
    },
  };
}

/**
 * The price per leader per month a confirmed package stores (`pricePerLeaderMinor`): Rp 350.000 less the Diskon,
 * before the annual discount, to the rupiah — *307.300* for 12,2%. What a later renewal keeps (*Existing KPMs*).
 */
export function effectiveRateOf(p: OfferPricing): number {
  return halfUp((p.grossMinor - p.discountMinor) / SEN, p.leaders * p.months) * SEN;
}

/**
 * **An amount Diskon as tenths of a percent of the Harga** (leaders × Rp 350.000 × months), half up: what *Diskon n%*
 * shows beside it. **0 for an amount below 0,05%** — a Diskon that is there all the same, so its label drops the
 * percent instead (`discountLabel`).
 */
export function amountTenths(amountMinor: number, leaders: number, plan: SubscriptionPlan): number {
  const gross = leaders * (BILLING_PRICE_PER_LEADER_MINOR / SEN) * SUBSCRIPTION_PLAN_MONTHS[plan];
  return halfUp((amountMinor / SEN) * 1000, gross);
}

/**
 * **A period's total at a price of its own** — a subscription set before *Pricing Simple*, or through *Edit
 * subscription*, that stored a price and no total: leaders × price × months, less the annual discount. `null` on a
 * price that is not whole rupiah.
 */
export function legacyPeriodTotal(leaders: number, rateMinor: number, plan: SubscriptionPlan): number | null {
  if (!Number.isSafeInteger(rateMinor) || rateMinor < 0 || rateMinor % SEN !== 0 || leaders < 1) return null;
  const gross = leaders * (rateMinor / SEN) * SUBSCRIPTION_PLAN_MONTHS[plan];
  const annual = plan === 'annual' ? halfUp(gross * BILLING_ANNUAL_DISCOUNT_PCT, 100) : 0;
  return (gross - annual) * SEN;
}

/**
 * **The recommended Diskon for a number of leaders**, in tenths of a percent (the bulb; `BILLING_RECOMMENDATION`).
 * Served for the record and pinned by the spec; the browser draws it from the same constants.
 */
export function recommendedTenths(leaders: number): number {
  const r = BILLING_RECOMMENDATION;
  const price = BILLING_PRICE_PER_LEADER_MINOR;
  if (leaders <= r.FROM_LEADERS) return 0;
  const raw = price - (price - r.FLOOR_MINOR) * Math.log(leaders / r.FROM_LEADERS) / Math.log(r.FLOOR_AT_LEADERS / r.FROM_LEADERS);
  const rec = Math.max(r.FLOOR_MINOR, Math.round(raw / r.ROUNDING_MINOR) * r.ROUNDING_MINOR);
  return Math.round((1 - rec / price) * 1000);
}

/**
 * **The Diskon that keeps an old price** (17 Dec 2026, *Existing KPMs*), as a row's *Diskon n%*: a KPM that paid less
 * than Rp 350.000 in tenths of a percent (Rp 300.000 → 14,3%; Rp 349.900 → 0, a Diskon too small to show as a percent);
 * `null` at or above, or without a price. The calculator starts a renewal from the gap in rupiah, which keeps the price
 * to the rupiah.
 */
export function keepPriceTenths(rateMinor: number | null): number | null {
  if (rateMinor === null || rateMinor >= BILLING_PRICE_PER_LEADER_MINOR) return null;
  return Math.round((1 - Math.max(rateMinor, 0) / BILLING_PRICE_PER_LEADER_MINOR) * 1000);
}
