import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { Product, type ProductDocument } from './product.schema';

/**
 * ***Aktif*, the one visibility switch of the sales tools** (P19.37-T1 AC-2; ADR-0296 §2; R7; UI-252): whether a
 * company's product is offered in **Proposal, Simulasi premi, the Financial Needs Analysis' suggestions and Tanya
 * Boost**, for every KPM of the company at once. **The one predicate**: every one of those reads it, here and nowhere
 * else, so the Super Admin's count of *Aktif* products and the agent's count are the same number.
 *
 * Offered = a base (a rider is never sold alone, ADR-0209 §1), not withdrawn or deleted (those are off the product page
 * too), and *Aktif* on. **Nothing else decides it**: not the KPM's own switch on its shelf (ADR-0033), not the template's
 * release to a KPM (ADR-0278 §4), not *Ditutup* — they keep their other meanings and no longer hide a product from the
 * sales tools. A proposal already saved keeps its items whatever the switch says.
 */
export interface OfferFacts {
  offered?: boolean | null;
  kind?: string | null;
  lifecycle?: string | null;
  deletedAt?: Date | null;
}

export function isOffered(product: OfferFacts): boolean {
  return product.offered !== false
    && product.kind !== 'rider'
    && product.lifecycle !== 'withdrawn'
    && !product.deletedAt;
}

/** The same rule as a query, laid over a company filter. A row written before the switch (no `offered`) is on. */
export const OFFERED_FILTER: Readonly<Record<string, unknown>> = {
  deletedAt: null,
  kind: { $ne: 'rider' },
  lifecycle: { $ne: 'withdrawn' },
  offered: { $ne: false },
};

/**
 * **The predicate, for the services that read it** — 19.38's product cards, 19.39's suggestions, 19.40's answers, and
 * the premium calculation. Company data (`products`, ADR-0033): read by the company the caller's office belongs to.
 */
@Injectable()
export class ProductOffer {
  constructor(@InjectModel(Product.name) private readonly products: Model<ProductDocument>) {}

  /** **The company's offered products**, in its order. */
  async offeredProducts(companyId: string): Promise<ProductDocument[]> {
    return this.products.find({ companyId, ...OFFERED_FILTER }).sort({ sortOrder: 1 }).exec();
  }

  /** **The ids of the company's offered products**: what a list filters by. */
  async offeredIds(companyId: string): Promise<Set<string>> {
    const rows = await this.products.find({ companyId, ...OFFERED_FILTER }, { _id: 1 }).lean().exec();
    return new Set(rows.map((r) => String(r._id)));
  }

  /** **Whether one product of this company is offered**; another company's, or an unknown id, is not. */
  async isOffered(companyId: string, productId: string): Promise<boolean> {
    if (!isValidObjectId(productId)) return false;
    return (await this.products.exists({ _id: productId, companyId, ...OFFERED_FILTER }).exec()) !== null;
  }
}
