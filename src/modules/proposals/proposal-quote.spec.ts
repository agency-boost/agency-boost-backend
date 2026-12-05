import { InvalidRequestException } from '@/common/errors/domain.exception';
import type { QuoteResult } from '@/modules/product-data/premium-quote';
import type { PremiumQuoteView } from '@/modules/product-data/premium-quote.service';
import { missingOf, planOf, totalPaidOf, totalsOf, type StoredItem } from './proposal-items';
import { NO_SELECTION, packagePlanOf, payYearsOf, selectionAfter, withQuote } from './proposal-quote';

const rp = (rupiah: number) => rupiah * 100;
const TABLE = { id: 't1', version: 2, effectiveFrom: '2026-11-26' };

const choices = (over: Partial<QuoteResult['choices']> = {}): QuoteResult['choices'] => ({
  variants: [], plans: [], options: [], ups: [], payTerms: [], frequencies: [], ...over,
});
const view = (over: Partial<QuoteResult>): QuoteResult & PremiumQuoteView => ({
  state: 'ok', missing: null, kind: 'up_options', currency: 'IDR', premiumMinor: rp(558_000), annualPremiumMinor: rp(6_138_000),
  upMinor: rp(500_000_000), variant: null, plan: null, option: null, payTerm: '10', frequency: 'monthly', derivedBy: null, estimate: null,
  smokerRated: false, ages: { min: 21, max: 60 }, choices: choices(), productId: 'p1', table: TABLE, ...over,
});
const item = (): StoredItem => ({
  itemId: 'i1', productId: 'p1', productCode: 'PRUCINTA', productVersion: 1,
  snapshot: {
    name: 'PRUCinta', syariahName: null, typeLabel: 'JIWA', category: 'life', needTag: 'FAMILY', isSyariah: true,
    calcType: 'up_premium', currencies: ['IDR'], fields: [{ key: 'x', label: 'X', labelSyariah: null, type: 'chips', options: [], default: null, quickAmounts: [], minMinor: null, showOnPdf: true, showOnSummary: false, paymentYears: false, plan: false, currency: false } as never],
    planRule: null, payTerms: [{ key: 'y10', label: '10 tahun', years: 10, toAge: null, single: false, maxEntryAge: null, default: true }],
    frequencies: ['monthly', 'annual'], smokerRated: false, entryAge: null,
    limits: { upStep: null, upMin: null, upMax: null, premiumMin: null, premiumMax: null }, benefits: [], pdfDetail: [],
  },
  insured: { relation: 'client', name: null, age: null, gender: null }, smoker: null, fieldValues: {}, payTerm: 'y10',
  payFrequency: 'monthly', up: null, premium: null, fixedField: 'none', rateTableVersionId: null, rateTableEffectiveFrom: null,
  calcNote: null, calc: null, choice: null,
});

/**
 * **③ *Produk*: an item priced by a package table** (P19.38-T2 AC-3, AC-4; ADR-0297 §6; R3): the choices asked, the
 * answer kept with its version, the UP always the input and the premium the result; complete only when priced.
 */
describe('P19.38 proposal-quote', () => {
  it('P19.38-T2 AC-3 lays a selection over the one asked before; a null clears; the shape is checked', () => {
    const one = selectionAfter(NO_SELECTION, { upMinor: rp(500_000_000), frequency: 'monthly' });
    expect(one).toEqual({ ...NO_SELECTION, upMinor: rp(500_000_000), frequency: 'monthly' });
    expect(selectionAfter(one, { frequency: 'annual', upMinor: null })).toEqual({ ...NO_SELECTION, frequency: 'annual' });
    for (const bad of [{ frequency: 'weekly' }, { upMinor: -1 }, { upMinor: 1.5 }, { payTerm: '10 tahun' }, { plan: '' }, { colour: 'red' }]) {
      expect(() => selectionAfter(NO_SELECTION, bad)).toThrow(InvalidRequestException);
    }
    expect(() => selectionAfter(NO_SELECTION, null)).toThrow(InvalidRequestException);
    expect(selectionAfter(NO_SELECTION, { payTerm: 'to60' }).payTerm).toBe('to60');
  });

  it('P19.38-T2 AC-4 keeps what was asked, what was answered and the version; the UP is the input (R3)', () => {
    const asked = { ...NO_SELECTION, upMinor: rp(500_000_000), frequency: 'monthly' as const };
    const priced = withQuote(item(), asked, view({}), 36);
    expect(priced).toMatchObject({
      premium: { amountMinor: rp(558_000), currency: 'IDR' }, up: { amountMinor: rp(500_000_000) }, payTerm: '10',
      payFrequency: 'monthly', fixedField: 'up', rateTableVersionId: 't1', rateTableEffectiveFrom: '2026-11-26', calc: null,
    });
    expect(priced.quote).toMatchObject({ asked, state: 'ok', table: TABLE, payYears: 10 });
    expect(missingOf(priced)).toEqual([]);
    expect(totalPaidOf(priced)).toEqual({ amountMinor: rp(558_000) * 12 * 10, years: 10 });
  });

  it('P19.38-T2 AC-3 a choice still to make leaves no premium, and the proposal cannot be finished', () => {
    const open = withQuote(item(), NO_SELECTION, view({ state: 'needs_choice', missing: 'up', premiumMinor: null, upMinor: null }), 36);
    expect(open.premium).toBeNull();
    expect(missingOf(open)).toEqual(['premium']);
  });

  it('P19.38 an inverted table whose Cara bayar is not stated prints no period and sums with nothing (PCB88)', () => {
    const fixed = withQuote(item(), NO_SELECTION, view({
      kind: 'fixed_premium', premiumMinor: rp(500_000), upMinor: rp(144_000_000), frequency: null, payTerm: null,
    }), 36);
    expect(fixed.premium).toMatchObject({ amountMinor: rp(500_000) });
    expect(totalPaidOf(fixed)).toBeNull();
    expect(totalsOf([fixed])).toEqual([]);
  });

  it('P19.38 a term to an age is that age plus one less the insured’s (ADR-0296 §3)', () => {
    expect(payYearsOf('10', 40)).toBe(10);
    expect(payYearsOf('to60', 36)).toBe(25);
    expect(payYearsOf('to99', 40)).toBe(60);
    expect(payYearsOf(null, 40)).toBeNull();
  });

  it('P19.38 a package item’s plan is the table’s — Gold · Tanpa ownrisk — else its Jenis where there are two', () => {
    const gold = withQuote(item(), NO_SELECTION, view({ kind: 'plans', plan: 'Gold', option: 'Tanpa ownrisk' }), 42);
    expect(planOf(gold)).toBe('Gold · Tanpa ownrisk');
    const basic = withQuote(item(), NO_SELECTION, view({
      variant: 'Basic', choices: choices({ variants: [{ value: 'Basic', available: true }, { value: 'Waiver', available: true }] }),
    }), 36);
    expect(packagePlanOf(basic.quote!)).toBe('Basic');
    expect(planOf(withQuote(item(), NO_SELECTION, view({ variant: 'Essential', choices: choices({ variants: [{ value: 'Essential', available: true }] }) }), 36))).toBeNull();
  });
});
