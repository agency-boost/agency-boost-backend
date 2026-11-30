import { InvalidRequestException } from '@/common/errors/domain.exception';
import { PROPOSAL, type ProductCurrency } from '@/domain/constants';
import {
  PREMIUM_FREQUENCIES, type PremiumFrequency, type PremiumQuoteState, type PremiumTableKind,
} from '@/domain/constants/premium-tables';
import type { FrequencyRule } from '@/modules/product-data/package-table';
import { termOf } from '@/modules/product-data/package-table';
import type { QuoteDimension, QuoteResult } from '@/modules/product-data/premium-quote';
import type { PremiumQuoteView } from '@/modules/product-data/premium-quote.service';
import type { StoredItem } from './proposal-items';
import { PROPOSAL_REFUSALS } from './proposals.messages';

/**
 * **③ *Produk*: an item priced by a package premium table** (P19.38-T2 AC-3, AC-4; ADR-0297 §6; R2's product card, R3).
 *
 * The card sends **the choices** — *Jenis* (the table's variant), *Plan*, *Ownrisk* (its option), the UP, *Masa bayar*,
 * *Cara bayar* — and the server asks `PremiumQuoteService.quoteFor` (ADR-0296 §5, the one calculation) for the insured of
 * ② *Data*. The item keeps **what was asked, what was answered, and the version it was answered from**: every proposal
 * stores the table version, and **a read never prices it again** (R3) — only a change the agent makes does, with the
 * version in force that day. Pure, so each rule is a unit test (`proposal-quote.spec.ts`).
 */

/** **What the card chose**: `null` is *not chosen* — a choice with one available value is made by the calculation. */
export interface QuoteSelection {
  variant: string | null;
  plan: string | null;
  option: string | null;
  upMinor: number | null;
  payTerm: string | null;
  frequency: PremiumFrequency | null;
}

/** **What an item keeps of its package calculation** — the answer the card draws, never worked out again on a read. */
export interface ItemQuote {
  /** What the agent asked: what a change of the insured asks again (an inverted table's UP follows the age). */
  asked: QuoteSelection;
  state: PremiumQuoteState;
  missing: QuoteDimension | null;
  kind: PremiumTableKind;
  /** The version it was answered from (R3): kept, and printed as *"Tabel premi {date}"*. */
  table: { id: string; version: number; effectiveFrom: string } | null;
  /** The resolved choices — the asked ones, and those the table had one of. */
  variant: string | null;
  plan: string | null;
  option: string | null;
  payTerm: string | null;
  /** `null` for an inverted table whose premium's *Cara bayar* the upload did not state (PCB88): *"Premi"*, no period. */
  frequency: PremiumFrequency | null;
  annualPremiumMinor: number | null;
  /** *Bulanan = tahunan ÷ 11* where a *Cara bayar* was worked out from the annual premium. */
  derivedBy: FrequencyRule | null;
  smokerRated: boolean;
  ages: { min: number; max: number };
  /** **Every choice, with what is available** — the card greys the rest (R3). */
  choices: QuoteResult['choices'];
  /** The whole years of *Masa bayar* for this insured — *s.d. usia 60* is 61 − the age — or `null`. */
  payYears: number | null;
}

export const NO_SELECTION: QuoteSelection = {
  variant: null, plan: null, option: null, upMinor: null, payTerm: null, frequency: null,
};

const SAY = PROPOSAL_REFUSALS.VALIDATION_FAILED;
const CHOICE_MAX = 80;

function refuse(field: string): never {
  throw new InvalidRequestException(SAY.quoteShape({ field }), { field });
}

function text(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.trim() === '' || value.length > CHOICE_MAX) refuse(field);
  return value;
}

/**
 * **A selection, checked for its shape** — each key optional, an unknown one refused; the values are the table's to
 * judge (a value it does not have is answered `combination_missing`, never refused). Laid over `base` key by key, a
 * `null` clearing one.
 */
export function selectionAfter(base: QuoteSelection, input: unknown): QuoteSelection {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) refuse('quote');
  const o = input as Record<string, unknown>;
  const known = ['variant', 'plan', 'option', 'upMinor', 'payTerm', 'frequency'];
  const unknown = Object.keys(o).find((key) => !known.includes(key) && o[key] !== undefined);
  if (unknown) refuse(`quote.${unknown}`);
  const next = { ...base };
  if (o.variant !== undefined) next.variant = text(o.variant, 'quote.variant');
  if (o.plan !== undefined) next.plan = text(o.plan, 'quote.plan');
  if (o.option !== undefined) next.option = text(o.option, 'quote.option');
  if (o.payTerm !== undefined) {
    const term = text(o.payTerm, 'quote.payTerm');
    if (term !== null && !/^(\d{1,2}|to\d{2,3})$/.test(term)) refuse('quote.payTerm');
    next.payTerm = term;
  }
  if (o.upMinor !== undefined) {
    const up = o.upMinor;
    if (up !== null && (typeof up !== 'number' || !Number.isInteger(up) || up <= 0 || up > PROPOSAL.MONEY_MAX_MINOR)) refuse('quote.upMinor');
    next.upMinor = up as number | null;
  }
  if (o.frequency !== undefined) {
    if (o.frequency !== null && !(PREMIUM_FREQUENCIES as readonly unknown[]).includes(o.frequency)) refuse('quote.frequency');
    next.frequency = o.frequency as PremiumFrequency | null;
  }
  return next;
}

/** **Whether an answer is a package calculation** — anything but *no table*. */
export function isPackageAnswer(view: PremiumQuoteView): view is QuoteResult & PremiumQuoteView {
  return view.state !== 'no_table';
}

/** **An item priced by a package table** (it holds a quote). */
export function isPackageItem(item: Pick<StoredItem, 'quote'>): boolean {
  return !!item.quote;
}

/** *Masa bayar*'s whole years for an insured of `age`: *10 th* is 10, *s.d. usia 60* is 61 − the age (ADR-0296 §3). */
export function payYearsOf(payTerm: string | null, age: number): number | null {
  if (payTerm === null) return null;
  const { years, toAge } = termOf(payTerm);
  if (years !== null) return years;
  return toAge !== null ? Math.max(0, toAge + 1 - age) : null;
}

/**
 * **The item, as the calculation answered it**: the selection asked, the answer kept, and the amounts the rest of the
 * proposal reads — the premium (or none, with the state saying why), the UP priced, *Cara bayar*, *Masa bayar*, the
 * version — so the totals, *Simpan PDF*'s check and the PDF read one item. `fixedField` is `up`: **the UP is always the
 * input, the premium always the result** (R3).
 */
export function withQuote(item: StoredItem, asked: QuoteSelection, view: QuoteResult & PremiumQuoteView, age: number): StoredItem {
  const currency: ProductCurrency = view.currency;
  const ok = view.state === 'ok' && view.premiumMinor !== null;
  const quote: ItemQuote = {
    asked,
    state: view.state,
    missing: view.missing,
    kind: view.kind,
    table: view.table,
    variant: view.variant,
    plan: view.plan,
    option: view.option,
    payTerm: view.payTerm,
    frequency: view.frequency,
    annualPremiumMinor: view.annualPremiumMinor,
    derivedBy: view.derivedBy,
    smokerRated: view.smokerRated,
    ages: view.ages,
    choices: view.choices,
    payYears: payYearsOf(view.payTerm, age),
  };
  return {
    ...item,
    quote,
    smoker: view.smokerRated ? item.smoker ?? false : null,
    payTerm: view.payTerm,
    payFrequency: view.frequency ?? asked.frequency ?? item.payFrequency,
    up: view.upMinor !== null ? { amountMinor: view.upMinor, currency } : null,
    premium: ok ? { amountMinor: view.premiumMinor!, currency } : null,
    fixedField: 'up',
    rateTableVersionId: view.table?.id ?? null,
    rateTableEffectiveFrom: view.table?.effectiveFrom ?? null,
    calcNote: null,
    calc: null,
  };
}

/** **The plan a package item prints** beside its name: *Gold · Tanpa ownrisk*; else its *Jenis* where the table has two. */
export function packagePlanOf(quote: ItemQuote): string | null {
  if (quote.plan) return quote.option ? `${quote.plan} · ${quote.option}` : quote.plan;
  if (quote.variant && quote.choices.variants.length > 1) return quote.variant;
  return null;
}
