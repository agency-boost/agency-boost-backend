import { Injectable } from '@nestjs/common';
import { Clock } from '@/common/clock/clock.port';
import { FNA, FNA_LAYER_NEEDS, FNA_LAYER_PRODUCTS, FNA_PENSION_PAY_UNTIL } from '@/domain/constants/fna';
import { termOf } from '@/modules/product-data/package-table';
import type { QuoteRequest } from '@/modules/product-data/premium-quote';
import { PremiumQuoteService, type PremiumQuoteView } from '@/modules/product-data/premium-quote.service';
import { ProductOffer } from '@/modules/products/product-offer';
import type { FnaLayerRate, FnaRates } from './fna.formulas';

/** The client the tables are read for: the age (the tables' own column), gender and smoker status. */
export interface RateClient { age: number; gender: 'male' | 'female'; smoker: boolean }

/** **Which category answers which layer** (R8: a Kesehatan — the health table, b Penghasilan — critical illness, c Jiwa — life). */
const LAYERS = [['health', 'health'], ['income', 'ci'], ['life', 'life']] as const;

/** The pay term an estimate prefers where a table asks and the layer names none (R8's example: *"PCA 10-yr pay rate"*). */
const PREFERRED_TERM_YEARS = 10;

/** What a layer prefers when the table asks: the plan, the option, the term (`FNA_LAYER_PRODUCTS`). */
interface Preference { plan: string | null; option: string | null; payTermYears: number | null }

/**
 * **Protection premiums, estimated from the company's own tables** (P19.39-T2 AC-3; ADR-0298 §5; R8 *Proteksi sheet*:
 * *"premium estimate per layer = santunan × the company's rate per Rp for the client's age next birthday, gender and
 * smoker status, taken from the uploaded tabel premi"*).
 *
 * - **The products are the company's offered ones** (`ProductOffer`, *Aktif*), in the catalogue's order: the first of the
 *   layer's category whose table in force prices this client answers. The suggestions never name a product that is off.
 * - **Through the one calculation** (`PremiumQuoteService.quoteFor`), the version in force on the office's day. Where a
 *   table asks a choice the analysis does not make, the first the table offers is taken — a 10-year term where there is
 *   one — and **always *Bulanan***, as the calculation prices it (printed, or *÷ 11* rounded to Rp 1.000). *Since
 *   P19.42-T1 AC-1 (ADR-0302 §2):* a table with no monthly premium is not read for a layer — the yearly premium ÷ 12 it
 *   fell back to (OD-574) was a second formula, and the one premium source has none.
 * - **b and c are read at every santunan column**, and the santunan priced by the calculation's estimate mode
 *   (`premiumForCover` → `estimateFromColumns`; OD-575) — an estimate, prefixed *±*, never a proposal's exact premium.
 * - *Since P19.44 (P0-6, ADR-0304 §5):* **each layer's own product first** (`FNA_LAYER_PRODUCTS`: a PRUWell Medical
 *   *Bronze B · Tanpa ownrisk*, b PRUCritical Amanah *Basic · bayar 10 th*, c PRUCinta — the profile check's), by its
 *   stable code. **Where the company offers it and its table does not price the client** (PRUCritical Amanah and
 *   PRUCinta stop at 60), **the layer has none** — *Tidak ada produk untuk usia ini* (P0-2), never another product.
 *   Where the company does not offer it, the category's first offered product priced for the client stands in, its
 *   first plan (OD-641). The product's *UP maks* comes with it: **the company's maximum santunan** (P0-10 point 5).
 * - A layer the company has no priced product for is `null` (no 10% budget stands in since P0-6).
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
    if (!companyId) return { health: null, income: null, life: null, pension: null };
    const key = `${companyId}|${day}|${client.age}|${client.gender}|${client.smoker}`;
    const now = this.clock.now().getTime();
    const held = this.cache.get(key);
    if (held && now - held.at < FNA.RATE_CACHE_MS) return held.rates;
    const products = await this.offer.offeredProducts(companyId);
    const rates: FnaRates = { health: null, income: null, life: null, pension: null };
    const tagged = (need: string) => products.filter((p) => ((p as { primaryNeeds?: string[] }).primaryNeeds ?? []).includes(need));
    for (const [layer, category] of LAYERS) {
      const wanted = FNA_LAYER_PRODUCTS[layer];
      const ask = (p: (typeof products)[number], prefer: Preference) => this.layerRate(
        companyId, String(p._id), p.name, layer === 'health', client, day, prefer, (p as { upMax?: number | null }).upMax ?? null,
      );
      // *Since the 14 Dec flow fixes (R13):* the need tag picks the product — the layer's own first where it carries the
      // tag (its plan and pay term kept), then the catalogue's order; the category only where no product is tagged.
      const withTag = tagged(FNA_LAYER_NEEDS[layer]);
      const own = products.find((p) => p.code === wanted.code);
      if (own && (withTag.length === 0 || withTag.includes(own))) {
        // The layer's own product is offered: it prices this client, or the layer has none (P0-2).
        rates[layer] = await ask(own, wanted);
        continue;
      }
      for (const product of withTag.length > 0 ? withTag : products.filter((p) => p.category === category)) {
        const found = await ask(product, { plan: null, option: null, payTermYears: null });
        if (found) { rates[layer] = found; break; }
      }
    }
    // R13: the pension's product — the first DANA PENSIUN product; premium-first, so no table is read.
    const pension = tagged(FNA_LAYER_NEEDS.pension)[0];
    rates.pension = pension
      ? { productId: String(pension._id), productName: pension.name, payUntilAge: FNA_PENSION_PAY_UNTIL[pension.code ?? ''] ?? null }
      : null;
    if (this.cache.size >= FNA.RATE_CACHE_SIZE) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(key, { at: now, rates });
    return rates;
  }

  /** One product's rate for this client, or `null` where its table does not price them. */
  private async layerRate(
    companyId: string, productId: string, productName: string, flat: boolean, client: RateClient, day: string,
    prefer: Preference, maxCoverMinor: number | null,
  ): Promise<FnaLayerRate | null> {
    const req: QuoteRequest = { age: client.age, gender: client.gender, smoker: client.smoker, frequency: 'monthly' };
    let view: PremiumQuoteView | null = null;
    for (let turn = 0; turn < 8; turn += 1) {
      view = await this.quotes.quoteFor(companyId, productId, req, { day });
      if (view.state === 'no_table' || view.kind === 'fixed_premium') return null;
      if (view.state === 'ok') break;
      if (view.state !== 'needs_choice' || !view.missing) return null;
      const c = view.choices;
      const first = <T>(list: { value: T; available: boolean }[], wanted: T | null = null) =>
        (wanted !== null ? list.find((x) => x.available && x.value === wanted)?.value : undefined)
        ?? list.find((x) => x.available)?.value ?? null;
      switch (view.missing) {
        case 'variant': req.variant = first(c.variants); break;
        case 'plan': req.plan = first(c.plans, prefer.plan); break;
        case 'option': req.option = first(c.options, prefer.option); break;
        case 'up': req.upMinor = first(c.ups); break;
        case 'payTerm': {
          const open = c.payTerms.filter((t) => t.available);
          req.payTerm = (open.find((t) => t.years === (prefer.payTermYears ?? PREFERRED_TERM_YEARS)) ?? open[0])?.key ?? null;
          break;
        }
        case 'frequency': return null;
      }
      if (req[view.missing === 'up' ? 'upMinor' : view.missing] === null) return null;
    }
    if (!view || view.state !== 'ok' || view.premiumMinor === null) return null;
    // The calculation's *Bulanan*, as it answers it: never worked out here.
    const monthlyOf = (v: PremiumQuoteView): number | null => (v.state === 'ok' && v.frequency === 'monthly' ? v.premiumMinor : null);
    const base = {
      productId, productName, plan: view.plan ?? view.option ?? view.variant ?? null,
      payTermYears: view.payTerm ? termOf(view.payTerm).years : null,
      maxCoverMinor: maxCoverMinor !== null && maxCoverMinor > 0 ? maxCoverMinor : null,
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
