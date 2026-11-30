import {
  PREMIUM_FREQUENCIES, PREMIUM_PACKAGE,
  type PremiumFrequency, type PremiumQuoteState, type PremiumTableKind,
} from '@/domain/constants/premium-tables';
import type { ProductCurrency } from '@/domain/constants';
import {
  derivedPremium, sortTerms, termKeyOfYears, termOf,
  type FrequencyRule, type PackageRow, type PackageRules, type PackageSummary,
} from './package-table';
import { unitOf } from './premium-engine';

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
 * - **Exact.** Integer minor units; a derived *Cara bayar* is `derivedPremium` (*÷ 11*), half up to Rp1.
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
  payTerm?: string | null;
  frequency?: PremiumFrequency | null;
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
  smokerRated: boolean;
  ages: { min: number; max: number };
  /**
   * **Every choice, with what is available**: variants, plans, options and UPs from the table; *Masa bayar* the four
   * buttons (5 · 10 · 15 · 20 th) and the table's terms to an age; *Cara bayar* always the four.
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

  // *Masa bayar*: the four buttons and the table's terms to an age; a table with no term needs none.
  const keys = sortTerms([...PREMIUM_PACKAGE.TERM_BUTTONS.map(termKeyOfYears), ...summary.terms]);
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
      premium = derivedPremium(annualRow.premiumMinor, derivedBy!, unitOf(currency));
    }
    if (premium === null) fail('combination_missing');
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
    smokerRated: summary.smokerRated,
    ages: summary.ages,
    choices: {
      variants: variant.choices, plans: plan.choices, options: option.choices, ups, payTerms, frequencies,
    },
  };
}
