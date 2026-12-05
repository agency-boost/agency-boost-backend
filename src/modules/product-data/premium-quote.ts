import {
  PREMIUM_DERIVED, PREMIUM_FREQUENCIES, PREMIUM_PACKAGE,
  type PremiumFrequency, type PremiumQuoteState, type PremiumTableKind,
} from '@/domain/constants/premium-tables';
import type { ProductCurrency } from '@/domain/constants';
import {
  derivedPremium, sortTerms, termKeyOfYears, termOf,
  type FrequencyRule, type PackageRow, type PackageRules, type PackageSummary,
} from './package-table';

/**
 * **The premium calculation over a package-format table** (P19.37; ADR-0296 §5; R3): who is insured and what they
 * choose → the premium, or, for the inverted table, the UP the fixed premium buys. **Pure, and the one place it is
 * worked out** — `POST /premiums/calculate` (the agent's product card in Proposal and Simulasi premi, the Super Admin's
 * *Uji coba*), and the Financial Needs Analysis' premium per layer, all call it through `PremiumQuoteService`.
 *
 * - **Never interpolated.** A UP is one of the table's columns or it has no premium (`up_not_in_table`): premiums are
 *   not proportional to UP (PRUCinta, a man of 36: Rp1.240 per Rp1 jt at 250 jt, Rp868 at 2,5 M).
 * - **Nothing estimated.** A *Cara bayar* the table neither prices nor has a rule for is not offered (greyed); a pay
 *   term it does not have is greyed. Every choice is answered with what is available for this person, so a card can
 *   grey what it cannot price.
 * - **Exact.** Integer minor units; a derived *Cara bayar* is `derivedPremium` (*÷ 11*), **half up to the nearest Rp
 *   1.000** (*since 2026-12-04, P19.42-T1 AC-2, ADR-0302 §1, OD-612*: it was Rp1; `PREMIUM_DERIVED.ROUND_TO_MINOR`). A
 *   premium the file prints (PRUCinta's *Bulanan*) is read as printed, never derived.
 * - **One calculation for every flow** (P19.42-T1 AC-1; README *Shared rules*, *One premium source*): Proposal ③,
 *   Simulasi premi and the Financial Needs Analysis' protection premiums all read it, with the same inputs — age next
 *   birthday, gender, smoker, UP or plan, *Masa bayar* — so one client and one product give one rupiah in all three. No
 *   flow declares a rate, a divisor or a formula of its own (`premium-source.spec.ts` scans for one).
 * - **The santunan estimate is a mode of it** (P19.42-T1 AC-1; OD-575; P0-10 (2 Dec) point 5): asked with `coverMinor`
 *   in place of a UP, it prices the table's column at or below the santunan (the smallest, below every column) and
 *   scales that premium to the santunan — flagged `estimate`, `aboveTable` past the largest column. The Financial Needs
 *   Analysis asks for it; Proposal and Simulasi never do: their UP is one of the table's columns or none.
 */

/** A version in force (or named), with its rows for the asked age. */
export interface QuoteTable {
  id: string;
  version: number;
  effectiveFrom: string;
  summary: PackageSummary;
  rules: PackageRules;
  /** Every row for the asked age — every gender, smoker and choice; the calculation narrows them. */
  rows: readonly PackageRow[];
}

/** **What the card sends** (ADR-0296 §5): the insured, and the choices made so far. */
export interface QuoteRequest {
  variant?: string | null;
  plan?: string | null;
  option?: string | null;
  /** The age at the next birthday. */
  age: number;
  gender: 'male' | 'female';
  /** Ignored by a table without smoker rates (Case 7: the non-smoker's premium). */
  smoker?: boolean | null;
  upMinor?: number | null;
  /**
   * **A santunan, not a column** (P19.42-T1 AC-1; OD-575): the estimate mode — the Financial Needs Analysis' alone. Read
   * only where `upMinor` is not sent, by a table of UP columns.
   */
  coverMinor?: number | null;
  payTerm?: string | null;
  frequency?: PremiumFrequency | null;
}

/**
 * **An estimate, said so** (P19.42-T1 AC-1; OD-575; P0-10 (2 Dec) point 5): the santunan asked, the column whose premium
 * was scaled to it, and whether the santunan is past the table's largest column (*"± perkiraan · di atas tabel, perlu
 * cek underwriting"*). `null` on every exact answer — a UP the table has.
 */
export interface QuoteEstimate {
  coverMinor: number;
  columnMinor: number;
  aboveTable: boolean;
}

export interface QuoteChoice<T> {
  value: T;
  /** Whether the table prices it for this person and the choices before it. */
  available: boolean;
}

export interface TermChoice {
  /** `'10'`, `'to60'`. */
  key: string;
  years: number | null;
  toAge: number | null;
  available: boolean;
}

/** The dimension still to choose, or the one whose value the table does not have. */
export type QuoteDimension = 'variant' | 'plan' | 'option' | 'up' | 'payTerm' | 'frequency';

export interface QuoteResult {
  state: PremiumQuoteState;
  missing: QuoteDimension | null;
  kind: PremiumTableKind;
  currency: ProductCurrency;
  /** The premium for `frequency`, minor units; `null` unless `ok`. */
  premiumMinor: number | null;
  /** The annual premium where the table states one. */
  annualPremiumMinor: number | null;
  /** The UP priced — or, inverted, the UP the fixed premium buys (also when the UP asked is not it). */
  upMinor: number | null;
  variant: string | null;
  plan: string | null;
  option: string | null;
  payTerm: string | null;
  /** `null` for an inverted table whose premium's *Cara bayar* is not stated. */
  frequency: PremiumFrequency | null;
  /** How a *Cara bayar* not in the file was worked out from the annual premium (*÷ 11*), or `null`. */
  derivedBy: FrequencyRule | null;
  /** The santunan estimate's facts where `coverMinor` was priced off the table's columns; `null` for an exact answer. */
  estimate: QuoteEstimate | null;
  smokerRated: boolean;
  ages: { min: number; max: number };
  /**
   * **Every choice, with what is available**: variants, plans, options and UPs from the table; *Masa bayar* the four
   * buttons (5 · 10 · 15 · 20 th) and the table's terms to an age — **none at all for a table with no term** (*since
   * P19.42-T2 AC-4, `To fix 2 (2 Dec)`*: PRUWell Medical's card hides the row rather than greying four buttons); *Cara
   * bayar* always the four.
   */
  choices: {
    variants: QuoteChoice<string>[];
    plans: QuoteChoice<string>[];
    options: QuoteChoice<string>[];
    ups: QuoteChoice<number>[];
    payTerms: TermChoice[];
    frequencies: QuoteChoice<PremiumFrequency>[];
  };
}

export function quote(table: QuoteTable, req: QuoteRequest): QuoteResult {
  const { summary, rules } = table;
  const kind = summary.kind;
  let state: PremiumQuoteState = 'ok';
  let missing: QuoteDimension | null = null;
  const fail = (next: PremiumQuoteState, dim: QuoteDimension | null = null) => {
    if (state !== 'ok') return;
    state = next;
    missing = dim;
  };

  const smoker = summary.smokerRated ? (req.smoker ?? false) : null;
  const ageRows = table.rows.filter((r) => r.age === req.age);
  if (ageRows.length === 0) fail('age_outside');
  let rows = ageRows.filter((r) => (r.gender === null || r.gender === req.gender) && (smoker === null || r.smoker === null || r.smoker === smoker));
  if (ageRows.length > 0 && rows.length === 0) fail('combination_missing');

  /** A dimension of plain values: chosen, the only one available, or still to choose. */
  const choose = (dim: 'variant' | 'plan' | 'option', all: readonly string[], asked: string | null | undefined) => {
    const present = new Set(rows.map((r) => r[dim]));
    const choices = all.map((value) => ({ value, available: present.has(value) }));
    if (all.length === 0) return { value: null, choices };
    let value = asked ?? null;
    if (value === null) {
      const open = choices.filter((c) => c.available);
      if (open.length === 1) value = open[0].value;
      else fail('needs_choice', dim);
    } else if (!present.has(value)) {
      fail('combination_missing', dim);
    }
    if (value !== null) rows = rows.filter((r) => r[dim] === value);
    return { value, choices };
  };
  const variant = choose('variant', summary.variants, req.variant);
  const plan = choose('plan', summary.plans, req.plan);
  const option = choose('option', summary.options, req.option);

  // The UP: one of the table's columns, exactly (never between two). Inverted: the table gives it.
  const ups = summary.ups.map((value) => ({ value, available: rows.some((r) => r.upMinor === value) }));
  let up: number | null = req.upMinor ?? null;
  let estimate: QuoteEstimate | null = null;
  if (kind !== 'fixed_premium' && summary.ups.length > 0 && up === null && req.coverMinor != null && req.coverMinor > 0) {
    // The estimate mode (OD-575): the santunan's column for this person, priced below and scaled to it at the end.
    const at = columnFor(ups.filter((c) => c.available).map((c) => c.value), req.coverMinor);
    if (at) {
      up = at.columnMinor;
      if (at.columnMinor !== req.coverMinor) estimate = { coverMinor: req.coverMinor, columnMinor: at.columnMinor, aboveTable: at.aboveTable };
    }
  }
  if (kind !== 'fixed_premium' && summary.ups.length > 0) {
    if (up === null) {
      const open = ups.filter((c) => c.available);
      if (open.length === 1) up = open[0].value;
      else fail('needs_choice', 'up');
    } else if (!summary.ups.includes(up)) {
      fail('up_not_in_table', 'up');
    } else if (!rows.some((r) => r.upMinor === up)) {
      fail('combination_missing', 'up');
    }
    if (up !== null && summary.ups.includes(up)) rows = rows.filter((r) => r.upMinor === up);
  } else if (kind !== 'fixed_premium') {
    up = null;
  }

  // *Masa bayar*: the four buttons and the table's terms to an age; a table with no term needs none, and offers none.
  const keys = summary.terms.length === 0 ? [] : sortTerms([...PREMIUM_PACKAGE.TERM_BUTTONS.map(termKeyOfYears), ...summary.terms]);
  const payTerms = keys.map((key) => ({ key, ...termOf(key), available: rows.some((r) => r.payTerm === key) }));
  let payTerm: string | null = null;
  if (summary.terms.length > 0) {
    payTerm = req.payTerm ?? null;
    if (payTerm === null) {
      const open = payTerms.filter((t) => t.available);
      if (open.length === 1) payTerm = open[0].key;
      else fail('needs_choice', 'payTerm');
    } else if (!rows.some((r) => r.payTerm === payTerm)) {
      fail('term_unavailable', 'payTerm');
    }
    if (payTerm !== null) rows = rows.filter((r) => r.payTerm === payTerm);
  }

  // *Cara bayar*: what the rows price, or the annual premium and a rule; inverted, the one the upload stated.
  const base = rows.filter((r) => r.frequency === null);
  const offered = (f: PremiumFrequency): boolean => {
    if (kind === 'fixed_premium') return rules.fixedPremiumFrequency === f && rows.length > 0;
    if (f === 'annual') return base.length > 0;
    return rows.some((r) => r.frequency === f) || (base.length > 0 && rules.frequencies[f] !== null);
  };
  const frequencies = PREMIUM_FREQUENCIES.map((value) => ({ value, available: offered(value) }));
  let frequency: PremiumFrequency | null = req.frequency ?? null;
  if (kind === 'fixed_premium') {
    if (frequency !== null && frequency !== rules.fixedPremiumFrequency) fail('frequency_unavailable', 'frequency');
    frequency = rules.fixedPremiumFrequency;
  } else if (frequency === null) {
    const open = frequencies.filter((f) => f.available);
    if (open.length === 1) frequency = open[0].value;
    else fail('needs_choice', 'frequency');
  } else if (!offered(frequency)) {
    fail('frequency_unavailable', 'frequency');
  }

  const currency: ProductCurrency = rows[0]?.currency ?? table.rows[0]?.currency ?? 'IDR';
  let premium: number | null = null;
  let annual: number | null = null;
  let derivedBy: FrequencyRule | null = null;
  if (kind === 'fixed_premium') {
    const row = rows.length === 1 ? rows[0] : null;
    if (row) {
      if (req.upMinor !== null && req.upMinor !== undefined && req.upMinor !== row.upMinor) fail('up_not_in_table', 'up');
      up = row.upMinor;
      if (state === 'ok') {
        premium = row.premiumMinor;
        annual = rules.fixedPremiumFrequency === 'annual' ? row.premiumMinor : null;
      }
    } else if (state === 'ok') {
      fail('combination_missing');
    }
  } else if (state === 'ok' && frequency !== null) {
    const annualRow = base.length === 1 ? base[0] : null;
    annual = annualRow?.premiumMinor ?? null;
    const direct = frequency === 'annual' ? annualRow : rows.find((r) => r.frequency === frequency) ?? null;
    if (direct) premium = direct.premiumMinor;
    else if (annualRow && frequency !== 'annual' && rules.frequencies[frequency]) {
      derivedBy = rules.frequencies[frequency];
      premium = derivedPremium(annualRow.premiumMinor, derivedBy!, PREMIUM_DERIVED.ROUND_TO_MINOR[currency]);
    }
    if (premium === null) fail('combination_missing');
    // The estimate mode: the column's premium, and its annual one, scaled to the santunan — rounded as a derived one is.
    if (estimate !== null && premium !== null) {
      const unit = PREMIUM_DERIVED.ROUND_TO_MINOR[currency];
      premium = scaledPremium(premium, estimate.columnMinor, estimate.coverMinor, unit);
      annual = annual === null ? null : scaledPremium(annual, estimate.columnMinor, estimate.coverMinor, unit);
    }
  }

  return {
    state,
    missing,
    kind,
    currency,
    premiumMinor: state === 'ok' ? premium : null,
    annualPremiumMinor: state === 'ok' ? annual : null,
    upMinor: up,
    variant: variant.value,
    plan: plan.value,
    option: option.value,
    payTerm,
    frequency,
    derivedBy: state === 'ok' ? derivedBy : null,
    estimate: state === 'ok' ? estimate : null,
    smokerRated: summary.smokerRated,
    ages: summary.ages,
    choices: {
      variants: variant.choices, plans: plan.choices, options: option.choices, ups, payTerms, frequencies,
    },
  };
}

/**
 * **The santunan's column** (OD-575): among the UP columns a table prices for this person (ascending), the largest at or
 * below the santunan — or the smallest, below every column. `aboveTable` past the largest (P0-10 (2 Dec) point 5: the
 * company's maximum caps it, which the Financial Needs Analysis applies). `null` where no column is priced.
 */
export function columnFor(columns: readonly number[], coverMinor: number): { columnMinor: number; aboveTable: boolean } | null {
  const open = [...columns].sort((a, b) => a - b);
  if (open.length === 0) return null;
  const below = open.filter((c) => c <= coverMinor);
  return { columnMinor: below.length > 0 ? below[below.length - 1] : open[0], aboveTable: coverMinor > open[open.length - 1] };
}

/** `num / den`, half up, both non-negative. */
function roundDiv(num: bigint, den: bigint): bigint {
  return (num * 2n + den) / (den * 2n);
}

/**
 * **A column's premium scaled to a santunan** — `premium × santunan ÷ column`, half up to `unitMinor` (Rp 1.000), in
 * integer arithmetic. The estimate's one formula: written here, in the calculation, and nowhere in a flow.
 */
export function scaledPremium(premiumMinor: number, columnMinor: number, coverMinor: number, unitMinor: number): number {
  if (columnMinor <= 0) return premiumMinor;
  const whole = (n: number) => BigInt(Math.round(n));
  const unit = whole(unitMinor);
  return Number(roundDiv(whole(premiumMinor) * whole(coverMinor), whole(columnMinor) * unit) * unit);
}

/**
 * **The estimate over columns already read** (P19.42-T1 AC-1; OD-575) — for a caller holding each column's premium for
 * one person (`FnaRatesService`'s rates, read through `quoteFor`): the santunan's column by `columnFor`, its premium
 * scaled by `scaledPremium`. The same two steps `quote` takes in the estimate mode, so the two cannot disagree.
 */
export function estimateFromColumns(
  columns: readonly { coverMinor: number; monthlyMinor: number }[], coverMinor: number, currency: ProductCurrency = 'IDR',
): { premiumMinor: number; estimate: QuoteEstimate | null } | null {
  const at = columnFor(columns.map((c) => c.coverMinor), coverMinor);
  if (!at) return null;
  const column = columns.find((c) => c.coverMinor === at.columnMinor)!;
  if (at.columnMinor === coverMinor) return { premiumMinor: column.monthlyMinor, estimate: null };
  return {
    premiumMinor: scaledPremium(column.monthlyMinor, at.columnMinor, coverMinor, PREMIUM_DERIVED.ROUND_TO_MINOR[currency]),
    estimate: { coverMinor, columnMinor: at.columnMinor, aboveTable: at.aboveTable },
  };
}
