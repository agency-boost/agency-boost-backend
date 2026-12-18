/**
 * **Langganan & akses: the price and every number the calculator works with** (ADR-0279 §1–§4, amended by *Pricing
 * Simple*, the client's spec of 17 December 2026, which replaces §9's four tiers; the metric registry, *Langganan*).
 *
 * **One price for every KPM**, of any size: Rp 350.000 per leader per month, agents never billed. The Super Admin
 * types **one Diskon** per deal (a percent or an amount); *Tahunan* then takes 5% off what is left. No tier, no
 * *Harga standar*, no *Harga khusus*: a team of 101 leaders pays the same price and is given a Diskon.
 *
 * **Held once, here** (invariant §7). `GET /admin/billing/prices` serves it to the Super Admin alone, and the browser's
 * calculator reads it from there, never from a copy of its own. A price change is a release (*Harga baru berlaku di
 * periode berikutnya*: a confirmed package keeps the price it was confirmed at, ADR-0279 §3).
 */

/** The currency every figure below is in. Not an office's `currency`: these are AgencyBoost's prices. */
export const BILLING_CURRENCY = 'IDR' as const;

/** Rupiah to sen, for the figures below only: the client writes whole rupiah. */
const rupiah = (major: number) => major * 100;

/** **The price**: *Rp 350.000 / leader / bulan*, for every KPM, in integer IDR minor units (invariant §9). */
export const BILLING_PRICE_PER_LEADER_MINOR = rupiah(350_000);

/**
 * **The annual discount, in percent** — *Tahunan · HEMAT 5%*. Taken off what is left **after** the Diskon (17 Dec 2026:
 * *"The yearly 5% is taken from the amount after Diskon"*), rounded half up to the whole rupiah.
 */
export const BILLING_ANNUAL_DISCOUNT_PCT = 5;

/**
 * **The recommended Diskon** (the ***bulb*** beside *Diskon*; 17 Dec 2026, *Volume discount*): a hint for the Super
 * Admin alone, never prefilled and never on the PDF, the WhatsApp text or a page a KPM reads. Up to 10 leaders the
 * price; above, `price − (price − floor) × ln(leaders ÷ 10) ÷ ln(400 ÷ 10)` — the client's *350.000 − 54.217 ×
 * ln(n ÷ 10)* — rounded to Rp 100 and never under the floor, reached at 400 leaders. The Diskon is `1 − that ÷ price`.
 * Smooth so that more leaders never pay more per leader and adding one never lowers the bill.
 */
export const BILLING_RECOMMENDATION = Object.freeze({
  /** Up to this many leaders, no Diskon is recommended. */
  FROM_LEADERS: 10,
  /** The lowest recommended price per leader per month, before the annual discount. */
  FLOOR_MINOR: rupiah(150_000),
  /** The leaders at which the curve reaches the floor. */
  FLOOR_AT_LEADERS: 400,
  /** The recommended price is rounded to this (Rp 100: a coarser step makes the bill drop as a leader is added). */
  ROUNDING_MINOR: rupiah(100),
});

/**
 * **A subscription's plan** (ADR-0211 §1): *6 bulan* or *Tahunan*, on `kpms.subscription.plan`, `null` for none — a
 * trial has none (ADR-0279 §4).
 */
export const SUBSCRIPTION_PLANS = ['six_months', 'annual'] as const;
export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];

/** **The months a plan runs**: the calculator's period, and what choosing one proposes for the end date. */
export const SUBSCRIPTION_PLAN_MONTHS: Readonly<Record<SubscriptionPlan, 6 | 12>> = {
  six_months: 6,
  annual: 12,
};

/**
 * **The subscription's clock and the calculator's derived figures** (ADR-0279 §2, §4, §5). Every number the client named
 * in §9 that is not a price.
 */
export const BILLING = Object.freeze({
  /** *Trial 30 hari untuk KPM baru*: a new KPM's subscription runs 30 office days, its creation day the first. */
  TRIAL_DAYS: 30,
  /**
   * *Tidak diperpanjang 7 hari setelah berakhir = KPM otomatis ditangguhkan*: the office days after the end date its
   * members are still served. The daily run suspends the KPM on the eighth.
   */
  GRACE_DAYS: 7,
  /** *Berakhir ≤ 30 hari*: an end date within this many days of the office's today needs a renewal. */
  ENDING_SOON_DAYS: 30,
  /** *Per leader / hari = total ÷ bulan ÷ 30 ÷ leader*: the days a month is counted as for the per-day figures. */
  DAYS_PER_MONTH: 30,
  /** The per-leader and per-day figures are rounded half up to the nearest Rp 100 (*Rp 291.900*, *Rp 9.700*). */
  PER_DAY_ROUNDING_MINOR: rupiah(100),
  /** *Diskon* in percent: from 0 to 100, at most one decimal (*12,2%*). */
  DISCOUNT_PERCENT_MAX: 100,
  /** *Catatan*: at most this many characters. */
  NOTE_MAX: 500,
  /** *Nama KPM* typed for a KPM that does not exist yet (the offer's PDF), at most this many characters. */
  KPM_NAME_MAX: 120,
  /** *Jumlah leader* and *Jumlah agent*: a whole number up to this. */
  COUNT_MAX: 10_000,
});

/**
 * **Balik modal jika 1 KPM jual tambahan** (§9; §13.2): the policies a KPM sells to pay for its subscription — the
 * period's total ÷ the income one policy brings: APE Rp 20.000.000 × (komisi 20% + overriding 10% + bonus 10%) =
 * Rp 8.000.000.
 *
 * **Overriding 10% and bonus 10% are placeholders** the owner accepted *"for now"* (§13.2; OD-425): change them here
 * and every figure follows.
 */
export const BILLING_BREAK_EVEN = Object.freeze({
  /** One policy's APE. */
  POLICY_APE_MINOR: rupiah(20_000_000),
  COMMISSION_PCT: 20,
  /** Placeholder (§13.2). */
  OVERRIDING_PCT: 10,
  /** Placeholder (§13.2). */
  BONUS_PCT: 10,
});

/** The income one policy brings: APE × (komisi + overriding + bonus) — Rp 8.000.000. */
export const BILLING_INCOME_PER_POLICY_MINOR = BILLING_BREAK_EVEN.POLICY_APE_MINOR
  * (BILLING_BREAK_EVEN.COMMISSION_PCT + BILLING_BREAK_EVEN.OVERRIDING_PCT + BILLING_BREAK_EVEN.BONUS_PCT) / 100;

/**
 * **The reason the daily run writes on a KPM it suspends** (ADR-0279 §5). A KPM suspended with exactly this reason is
 * reactivated by the next confirmed package; one the Super Admin suspended themselves is not.
 */
export const BILLING_LAPSE_SUSPENSION_REASON = 'Langganan tidak diperpanjang';
