import { FixedClock } from '@/common/clock/clock.port';
import { FNA, FNA_PATOKAN_DEFAULTS } from '@/domain/constants/fna';
import type { QuoteRequest } from '@/modules/product-data/premium-quote';
import type { PremiumQuoteService, PremiumQuoteView } from '@/modules/product-data/premium-quote.service';
import type { ProductOffer } from '@/modules/products/product-offer';
import { quote } from '@/modules/product-data/premium-quote';
import { KARTIKA, PRUDENTIAL_TABLES, realRatesFor, realRatesService, tableOf } from '../../../test/fna';
import { FnaRatesService } from './fna-rates.service';
import { analyse, DEFAULT_PLAN, premiumForCover } from './fna.formulas';

const RP = 100;
const JT = FNA.JT_MINOR;

/** A quote's answer with nothing chosen; each case overrides what its table says. */
function view(over: Partial<PremiumQuoteView> & Record<string, unknown>): PremiumQuoteView {
  return {
    state: 'ok', missing: null, kind: 'up_based', currency: 'IDR', premiumMinor: null, annualPremiumMinor: null, upMinor: null,
    variant: null, plan: null, option: null, payTerm: null, frequency: 'monthly', derivedBy: null, smokerRated: true,
    ages: { min: 1, max: 70 }, productId: 'x', table: { id: 't', version: 1, effectiveFrom: '2026-11-26' },
    choices: { variants: [], plans: [], options: [], ups: [], payTerms: [], frequencies: [] }, ...over,
  } as unknown as PremiumQuoteView;
}

/**
 * The package's own figures for a woman of 42 who does not smoke (`rate-tables/`): PCA Basic 10 th Rp 26.697.000 a year
 * per Rp 1 M (*Bulanan* ÷ 11); PRUCinta *Bulanan* Rp 385.000 · 693.000 · 1.232.000 · 2.695.000 at 250 jt · 500 jt · 1 M ·
 * 2,5 M; PRUWell Medical Konvensional Bronze A Rp 12.265.000 a year (÷ 11). PCB88 is inverted, and never read.
 */
function quoteFor(_company: string, productId: string, req: QuoteRequest): Promise<PremiumQuoteView> {
  if (productId === 'pcb88') return Promise.resolve(view({ kind: 'fixed_premium' }));
  if (productId === 'pca') {
    if (!req.plan) return Promise.resolve(view({ state: 'needs_choice', missing: 'plan', choices: { variants: [], plans: [{ value: 'Basic', available: true }, { value: 'Plus', available: true }], options: [], ups: [], payTerms: [], frequencies: [] } } as never));
    if (!req.payTerm) {
      return Promise.resolve(view({
        state: 'needs_choice', missing: 'payTerm', plan: req.plan,
        choices: { variants: [], plans: [], options: [], ups: [], payTerms: [5, 10, 15, 20].map((y) => ({ key: String(y), years: y, toAge: null, available: y !== 20 })), frequencies: [] },
      } as never));
    }
    const annual = req.payTerm === '10' ? 26_697_000 : 44_891_000;
    return Promise.resolve(view({
      plan: req.plan, payTerm: req.payTerm, upMinor: 1000 * JT, premiumMinor: Math.round((annual * RP) / 11),
      choices: { variants: [], plans: [], options: [], ups: [{ value: 1000 * JT, available: true }], payTerms: [], frequencies: [] },
    } as never));
  }
  if (productId === 'prucinta') {
    const ups = [[250, 385_000], [500, 693_000], [1000, 1_232_000], [2500, 2_695_000]] as const;
    const choices = { variants: [], plans: [], options: [], ups: ups.map(([u]) => ({ value: u * JT, available: true })), payTerms: [], frequencies: [] };
    if (!req.upMinor) return Promise.resolve(view({ state: 'needs_choice', missing: 'up', choices } as never));
    const row = ups.find(([u]) => u * JT === req.upMinor)!;
    return Promise.resolve(view({ upMinor: req.upMinor, payTerm: '10', premiumMinor: row[1] * RP, choices } as never));
  }
  if (productId === 'pruwell') {
    if (!req.variant) return Promise.resolve(view({ state: 'needs_choice', missing: 'variant', choices: { variants: [{ value: 'Konvensional', available: true }, { value: 'Syariah', available: true }], plans: [], options: [], ups: [], payTerms: [], frequencies: [] } } as never));
    if (!req.plan) return Promise.resolve(view({ state: 'needs_choice', missing: 'plan', variant: req.variant, choices: { variants: [], plans: [{ value: 'Bronze A | Tanpa ownrisk', available: true }], options: [], ups: [], payTerms: [], frequencies: [] } } as never));
    return Promise.resolve(view({ variant: req.variant, plan: req.plan, premiumMinor: Math.round((12_265_000 * RP) / 11) } as never));
  }
  return Promise.resolve(view({ state: 'no_table' } as never));
}

const products = [
  { _id: 'link', name: 'PRULink NextGen', category: 'life' },
  { _id: 'pcb88', name: 'PRUCritical Benefit 88', category: 'ci' },
  { _id: 'pca', name: 'PRUCritical Amanah', category: 'ci' },
  { _id: 'prucinta', name: 'PRUCinta', category: 'life' },
  { _id: 'pruwell', name: 'PRUWell Medical', category: 'health' },
];

/**
 * **P19.39-T2 AC-3 — protection premiums from the company's active tables** (ADR-0298 §5; R8 *Proteksi sheet*): the
 * first offered product of each layer's category whose table prices the client; the choices a table asks taken in its
 * order, a 10-year term preferred; *Bulanan* as the table prices or derives it. KARTIKA (P, 42, tidak merokok): b Rp 540 jt
 * ≈ ±Rp 1,3 jt (PCA 10-yr pay rate), c Rp 1,8 M ≈ ±Rp 2,2 jt (PRUCinta's 1 M rate).
 */
describe('P19.39-T2 AC-3 FnaRatesService', () => {
  const quotes = { quoteFor: jest.fn(quoteFor) } as unknown as PremiumQuoteService & { quoteFor: jest.Mock };
  const offer = { offeredProducts: jest.fn(async () => products) } as unknown as ProductOffer;
  const clock = new FixedClock(new Date('2026-11-27T03:00:00Z'));
  const client = { age: 42, gender: 'female' as const, smoker: false };

  it('reads each layer from the company’s offered catalogue, skipping a product without a table and an inverted one', async () => {
    const rates = await new FnaRatesService(offer, quotes, clock).ratesFor('co', client, '2026-11-27');
    expect(rates.health).toMatchObject({ productName: 'PRUWell Medical', plan: 'Bronze A | Tanpa ownrisk', monthlyMinor: Math.round((12_265_000 * RP) / 11) });
    expect(rates.income).toMatchObject({ productName: 'PRUCritical Amanah', plan: 'Basic', payTermYears: 10, columns: [{ coverMinor: 1000 * JT }] });
    expect(rates.life?.columns.map((c) => c.coverMinor / JT)).toEqual([250, 500, 1000, 2500]);
    expect(premiumForCover(rates.income, 540)).toBeCloseTo(1.31, 2);
    // P19.42-T1 AC-1: the calculation's estimate mode, half up to Rp 1.000 (Rp 2.217.600 → Rp 2.218.000; OD-612).
    expect(premiumForCover(rates.life, 1800)).toBeCloseTo(2.218, 4);
    const r = analyse(KARTIKA, DEFAULT_PLAN, rates, FNA_PATOKAN_DEFAULTS);
    expect(r.protection.layers.map((l) => l.premiumJt)).toEqual([1.1, 2.2, 3.2]);
    // P19.44-T2 AC-6: one need — the layers needed and not yet *Sudah* (a is): b 2,2 + c 3,2.
    expect(r.protection.needJt).toBe(5.4);
  });

  it('keeps a client’s rates five minutes: the questions recalculate without reading the tables again', async () => {
    const service = new FnaRatesService(offer, quotes, clock);
    await service.ratesFor('co', client, '2026-11-27');
    const calls = quotes.quoteFor.mock.calls.length;
    await service.ratesFor('co', client, '2026-11-27');
    expect(quotes.quoteFor.mock.calls.length).toBe(calls);
    clock.set(new Date(clock.now().getTime() + FNA.RATE_CACHE_MS + 1));
    await service.ratesFor('co', client, '2026-11-27');
    expect(quotes.quoteFor.mock.calls.length).toBeGreaterThan(calls);
  });

  it('P19.42-T1 AC-1 asks the one calculation for Bulanan only: a table with no monthly premium is not read for a layer — never ÷ 12 here', async () => {
    const annualOnly = { offeredProducts: jest.fn(async () => [{ _id: 'yearly', name: 'Yearly Health', category: 'health' }, ...products]) } as unknown as ProductOffer;
    const asked: QuoteRequest[] = [];
    const yearly = {
      quoteFor: jest.fn((company: string, productId: string, req: QuoteRequest) => {
        asked.push({ ...req });
        return productId === 'yearly' ? Promise.resolve(view({ state: 'frequency_unavailable', missing: 'frequency', frequency: 'monthly' } as never)) : quoteFor(company, productId, req);
      }),
    } as unknown as PremiumQuoteService;
    const rates = await new FnaRatesService(annualOnly, yearly, clock).ratesFor('co', client, '2026-11-28');
    expect(rates.health).toMatchObject({ productName: 'PRUWell Medical' });
    expect(asked.every((req) => req.frequency === 'monthly')).toBe(true);
  });

  it('an office with no company, or a company with nothing offered, has no rates (no 10% budget stands in since P0-6)', async () => {
    const none = { offeredProducts: jest.fn(async () => []) } as unknown as ProductOffer;
    expect(await new FnaRatesService(none, quotes, clock).ratesFor('co', client, '2026-11-27')).toEqual({ health: null, income: null, life: null, pension: null });
    expect(await new FnaRatesService(offer, quotes, clock).ratesFor(null, client, '2026-11-27')).toEqual({ health: null, income: null, life: null, pension: null });
  });
});

/**
 * **P19.44-T2 AC-6, T6 AC-5 — each layer's own product, through the one calculation, on the 2 Dec tables** (P0-6 (2 Dec);
 * §1.5's *Check* (2 Dec); `To fix 4 (2 Dec)`; the tabel-premi README's *Check after loading* box 3): a PRUWell Medical
 * *Bronze B · Tanpa ownrisk*, b PRUCritical Amanah *Basic · bayar 10 th*, c PRUCinta — found by code where the life
 * category lists PRUFuture, PRUAnugerah and PRUHeritage first — and the same rupiah a Proposal prices.
 */
describe('P19.44 the layers’ own products on the 2 Dec tables', () => {
  it('P19.44-T2 AC-6 a PRUWell Medical Bronze B · Tanpa ownrisk, b PRUCritical Amanah Basic · 10 th, c PRUCinta — by code, not by place', async () => {
    const rates = await realRatesFor(KARTIKA);
    expect(rates.health).toMatchObject({ productName: 'PRUWell Medical', plan: 'Bronze B', payTermYears: null });
    expect(rates.income).toMatchObject({ productName: 'PRUCritical Amanah', plan: 'Basic', payTermYears: 10 });
    expect(rates.life).toMatchObject({ productName: 'PRUCinta' });
  });

  it('P19.44-T6 AC-5 MICHAEL (36, Laki-laki, Tidak merokok): PRUCritical Amanah at Rp 1 M — Rp 20.438.000 a year and Rp 1.858.000 a month, in a Proposal and in Lihat pilihan, both the CSV’s row', async () => {
    const michael = { age: 36, gender: 'male' as const, smoker: false };
    const table = await tableOf('pca.csv');
    const ask = { ...michael, plan: 'Basic', payTerm: '10', upMinor: 1000 * JT };
    // A Proposal's ③ asks the calculation for the UP on the table's column.
    expect(quote(table, { ...ask, frequency: 'annual' })).toMatchObject({ state: 'ok', premiumMinor: 20_438_000 * RP });
    expect(quote(table, { ...ask, frequency: 'monthly' })).toMatchObject({ state: 'ok', premiumMinor: 1_858_000 * RP });
    // The analysis reads the same table through the same calculation: its santunan on the column is the same rupiah.
    const rates = await realRatesService().ratesFor('prudential', michael, '2026-12-05');
    expect(rates.income!.columns).toEqual([{ coverMinor: 1000 * JT, monthlyMinor: 1_858_000 * RP }]);
    expect(premiumForCover(rates.income, 1000)).toBe(1.858);
  });

  it('P19.44-T6 AC-5 one case per product of the seven: the analysis’ path to a premium is the calculation’s monthly, to the rupiah', async () => {
    const who = { age: 40, gender: 'female' as const, smoker: false };
    for (const product of PRUDENTIAL_TABLES) {
      const category = { life: 'life', health: 'health', ci: 'ci' }[product.category];
      const alone = { offeredProducts: async () => [{ ...product, code: `ALONE_${product.code}`, upMax: null }] } as unknown as ProductOffer;
      const service = new FnaRatesService(alone, (realRatesService() as unknown as { quotes: PremiumQuoteService }).quotes, new FixedClock(new Date('2026-12-05T03:00:00Z')));
      const rates = await service.ratesFor('prudential', who, '2026-12-05');
      const layer = category === 'health' ? rates.health : category === 'ci' ? rates.income : rates.life;
      expect([product.code, layer?.productName]).toEqual([product.code, product.name]);
      const table = await tableOf(product.file);
      const direct = quote(table, {
        ...who, frequency: 'monthly', variant: (layer as unknown as { variant?: string }).variant ?? table.summary.variants[0] ?? null,
        plan: table.summary.plans.length > 0 ? (layer!.plan ?? null) : null, option: table.summary.options[0] ?? null,
        payTerm: layer!.payTermYears ? String(layer!.payTermYears) : null, upMinor: layer!.columns[0]?.coverMinor ?? null,
      });
      const analysed = layer!.columns[0]?.monthlyMinor ?? layer!.monthlyMinor;
      expect([product.code, direct.state, analysed]).toEqual([product.code, 'ok', direct.premiumMinor]);
    }
  });

  it('P19.44-T2 AC-2 the layer’s own product offered but not pricing the age: none — Tidak ada produk untuk usia ini — never another product', async () => {
    const rates = await realRatesService().ratesFor('prudential', { age: 62, gender: 'male', smoker: false }, '2026-12-05');
    expect(rates.income).toBeNull();
    expect(rates.life).toBeNull();
    expect(rates.health).toMatchObject({ productName: 'PRUWell Medical' });
  });

  it('P19.44-T4 AC-4 the product’s UP maks comes with the layer: the company’s maximum santunan', async () => {
    const rates = await realRatesFor(KARTIKA, { PRUCRITICAL_AMANAH: 2000 * JT });
    expect(rates.income!.maxCoverMinor).toBe(2000 * JT);
    expect(rates.life!.maxCoverMinor).toBeNull();
  });
});
