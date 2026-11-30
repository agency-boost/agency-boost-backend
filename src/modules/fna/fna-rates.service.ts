import { Injectable } from '@nestjs/common';
import { Clock } from '@/common/clock/clock.port';
import type { PremiumFrequency } from '@/domain/constants/premium-tables';
import { FNA } from '@/domain/constants/fna';
import { termOf } from '@/modules/product-data/package-table';
import type { QuoteRequest } from '@/modules/product-data/premium-quote';
import { PremiumQuoteService, type PremiumQuoteView } from '@/modules/product-data/premium-quote.service';
import { ProductOffer } from '@/modules/products/product-offer';
import type { FnaLayerRate, FnaRates } from './fna.formulas';

/** The client the tables are read for: the age (the tables' own column), gender and smoker status. */
export interface RateClient { age: number; gender: 'male' | 'female'; smoker: boolean }

/** **Which category answers which layer** (R8: a Kesehatan — the health table, b Penghasilan — critical illness, c Jiwa — life). */
const LAYERS = [['health', 'health'], ['income', 'ci'], ['life', 'life']] as const;

/** The pay term an estimate prefers where a table asks (R8's example: *"PCA 10-yr pay rate"*). */
const PREFERRED_TERM_YEARS = 10;

/**
 * **Protection premiums, estimated from the company's own tables** (P19.39-T2 AC-3; ADR-0298 §5; R8 *Proteksi sheet*:
 * *"premium estimate per layer = santunan × the company's rate per Rp for the client's age next birthday, gender and
 * smoker status, taken from the uploaded tabel premi"*).
 *
 * - **The products are the company's offered ones** (`ProductOffer`, *Aktif*), in the catalogue's order: the first of the
 *   layer's category whose table in force prices this client answers. The suggestions never name a product that is off.
 * - **Through the one calculation** (`PremiumQuoteService.quoteFor`), the version in force on the office's day. Where a
 *   table asks a choice the analysis does not make, the first the table offers is taken — a 10-year term where there is
 *   one; *Bulanan* where it prices it (or derives it, *÷ 11*), else the yearly premium ÷ 12 (OD-574).
 * - **b and c are read at every santunan column**, so a santunan between two columns takes the rate of the one below it
 *   (`premiumForCover`; OD-575) — an estimate, prefixed *±*, never a proposal's exact premium.
 * - A layer the company has no priced product for is `null`: the Kalkulator then reads the premium budget.
 * - **Kept five minutes** per (company, day, age, gender, smoker): the questions recalculate as they are typed.
 */
@Injectable()
export class FnaRatesService {
  private readonly cache = new Map<string, { at: number; rates: FnaRates }>();

  constructor(
    private readonly offer: ProductOffer,
    private readonly quotes: PremiumQuoteService,
    private readonly clock: Clock,
  ) {}

  async ratesFor(companyId: string | null, client: RateClient, day: string): Promise<FnaRates> {
    if (!companyId) return { health: null, income: null, life: null };
    const key = `${companyId}|${day}|${client.age}|${client.gender}|${client.smoker}`;
    const now = this.clock.now().getTime();
    const held = this.cache.get(key);
    if (held && now - held.at < FNA.RATE_CACHE_MS) return held.rates;
    const products = await this.offer.offeredProducts(companyId);
    const rates: FnaRates = { health: null, income: null, life: null };
    for (const [layer, category] of LAYERS) {
      for (const product of products.filter((p) => p.category === category)) {
        const found = await this.layerRate(companyId, String(product._id), product.name, layer === 'health', client, day);
        if (found) { rates[layer] = found; break; }
      }
    }
    if (this.cache.size >= FNA.RATE_CACHE_SIZE) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(key, { at: now, rates });
    return rates;
  }

  /** One product's rate for this client, or `null` where its table does not price them. */
  private async layerRate(
    companyId: string, productId: string, productName: string, flat: boolean, client: RateClient, day: string,
  ): Promise<FnaLayerRate | null> {
    const req: QuoteRequest = { age: client.age, gender: client.gender, smoker: client.smoker, frequency: 'monthly' };
    let view: PremiumQuoteView | null = null;
    for (let turn = 0; turn < 8; turn += 1) {
      view = await this.quotes.quoteFor(companyId, productId, req, { day });
      if (view.state === 'no_table' || view.kind === 'fixed_premium') return null;
      if (view.state === 'ok') break;
      if (view.state === 'frequency_unavailable' && req.frequency === 'monthly') { req.frequency = 'annual'; continue; }
      if (view.state !== 'needs_choice' || !view.missing) return null;
      const c = view.choices;
      const first = <T>(list: { value: T; available: boolean }[]) => list.find((x) => x.available)?.value ?? null;
      switch (view.missing) {
        case 'variant': req.variant = first(c.variants); break;
        case 'plan': req.plan = first(c.plans); break;
        case 'option': req.option = first(c.options); break;
        case 'up': req.upMinor = first(c.ups); break;
        case 'payTerm': {
          const open = c.payTerms.filter((t) => t.available);
          req.payTerm = (open.find((t) => t.years === PREFERRED_TERM_YEARS) ?? open[0])?.key ?? null;
          break;
        }
        case 'frequency': req.frequency = c.frequencies.find((f) => f.value === 'monthly' && f.available) ? 'monthly'
          : c.frequencies.find((f) => f.value === 'annual' && f.available) ? 'annual' : first<PremiumFrequency>(c.frequencies);
          break;
      }
      if (req[view.missing === 'up' ? 'upMinor' : view.missing] === null) return null;
    }
    if (!view || view.state !== 'ok' || view.premiumMinor === null) return null;
    const monthlyOf = (v: PremiumQuoteView): number | null => {
      if (v.state !== 'ok' || v.premiumMinor === null) return null;
      return v.frequency === 'monthly' ? v.premiumMinor : v.frequency === 'annual' ? Math.round(v.premiumMinor / 12) : null;
    };
    const base = {
      productId, productName, plan: view.plan ?? view.option ?? view.variant ?? null,
      payTermYears: view.payTerm ? termOf(view.payTerm).years : null,
    };
    if (flat) return { ...base, monthlyMinor: monthlyOf(view), columns: [] };
    const columns: FnaLayerRate['columns'] = [];
    for (const up of view.choices.ups.filter((u) => u.available).map((u) => u.value)) {
      const at = up === view.upMinor ? view : await this.quotes.quoteFor(companyId, productId, {
        ...req, variant: view.variant, plan: view.plan, option: view.option, payTerm: view.payTerm, upMinor: up,
        frequency: view.frequency,
      }, { day });
      const monthly = monthlyOf(at);
      if (monthly !== null && up > 0) columns.push({ coverMinor: up, monthlyMinor: monthly });
    }
    if (columns.length === 0 && view.upMinor) {
      const monthly = monthlyOf(view);
      if (monthly !== null) columns.push({ coverMinor: view.upMinor, monthlyMinor: monthly });
    }
    return columns.length > 0 ? { ...base, monthlyMinor: null, columns: columns.sort((a, b) => a.coverMinor - b.coverMinor) } : null;
  }
}
