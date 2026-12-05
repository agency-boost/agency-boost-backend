import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { DomainException, NotFoundException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import type { PremiumFrequency } from '@/domain/constants/premium-tables';
import { isOffered } from '@/modules/products/product-offer';
import { Product, type ProductDocument } from '@/modules/products/product.schema';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { NO_PACKAGE_RULES, type PackageRules, type PackageSummary } from './package-table';
import { PremiumImportService } from './premium-import.service';
import { quote, type QuoteRequest, type QuoteResult } from './premium-quote';
import { PREMIUM_TABLES_REFUSALS } from './premium-tables.messages';
import { ProductDataAccess } from './product-data-access.service';
import { RateTable, type RateTableDocument } from './rate-table.schema';
import { RateTableService } from './rate-table.service';

/** **What `POST /premiums/calculate` takes** (ADR-0296 §5): the product, the insured, the choices so far. */
export interface CalculateInput extends QuoteRequest {
  productId: string;
  /** Calculate with this version of the product (a saved proposal's), rather than the one in force today. */
  rateTableId?: string | null;
}

/**
 * **What it answers**: the calculation, and the version it used — every proposal stores `table.id` and never
 * recalculates (R3). `table: null` and `state: 'no_table'` where no version is in force — the card shows *"Belum ada
 * tabel premi"* and the premium is typed — or where the one in force is a template-format version (`reason:
 * 'template'`), which ADR-0258's card still reads.
 */
export type PremiumQuoteView = (QuoteResult | NoTable) & {
  productId: string;
  table: { id: string; version: number; effectiveFrom: string } | null;
};

interface NoTable {
  state: 'no_table';
  reason: 'none' | 'template';
}

/**
 * **The premium calculation, for whoever may ask** (P19.37; ADR-0296 §5). Proposal and Simulasi premi (19.38), the
 * Financial Needs Analysis' premium per layer (19.39) and Tanya Boost (19.40) call `calculate` or `quoteFor`; the
 * Super Admin's *Uji coba* calls the same route.
 *
 * **Who may ask what.** A member asks about a product of their own KPM's company that is offered (*Aktif*, `isOffered`)
 * — another company's is `404`, one not offered `409 PRODUCT_NOT_OFFERED`. The Super Admin and a holder of *Kelola data
 * produk* for the company may try any of its products, offered or not (to try a table before switching *Aktif* on).
 *
 * **Which version.** The one in force on the asker's day (Asia/Jakarta, the office's zone) — or the version named, a
 * saved proposal's, of this product only.
 */
@Injectable()
export class PremiumQuoteService {
  constructor(
    @InjectModel(Product.name) private readonly products: Model<ProductDocument>,
    @InjectModel(RateTable.name) private readonly tables: Model<RateTableDocument>,
    private readonly rateTables: RateTableService,
    private readonly imports: PremiumImportService,
    private readonly access: ProductDataAccess,
    private readonly days: TenantDay,
  ) {}

  /** **`POST /premiums/calculate`**: who may ask is checked, then `quoteFor`. */
  async calculate(ctx: RequestContext, input: CalculateInput): Promise<PremiumQuoteView> {
    const product = isValidObjectId(input.productId)
      ? await this.products.findOne({ _id: input.productId, deletedAt: null }).lean().exec()
      : null;
    if (!product) throw new NotFoundException('Product');
    const companyId = String(product.companyId);
    let day: string;
    if (await this.access.canManage(ctx, companyId)) {
      day = ctx.kpmId ? (await this.days.for(ctx)).today : this.rateTables.today();
    } else {
      // A member: their own office's company only, the product offered.
      const office = ctx.kpmId ? await this.days.office(ctx) : null;
      if (!office || office.companyId !== companyId) throw new NotFoundException('Product');
      if (!isOffered(product)) {
        throw new DomainException(ErrorCode.PRODUCT_NOT_OFFERED, PREMIUM_TABLES_REFUSALS.PRODUCT_NOT_OFFERED.off, HttpStatus.CONFLICT,
          { productId: input.productId });
      }
      day = office.today;
    }
    return this.quoteFor(companyId, input.productId, input, { rateTableId: input.rateTableId ?? null, day });
  }

  /**
   * **The calculation for one product of a company**, no access check — for the services that have made theirs (the
   * Financial Needs Analysis, Tanya Boost): the version named, else the one in force on `day`.
   */
  async quoteFor(
    companyId: string, productId: string, req: QuoteRequest, opts: { rateTableId?: string | null; day?: string },
  ): Promise<PremiumQuoteView> {
    const version = opts.rateTableId
      ? await this.named(companyId, productId, opts.rateTableId)
      : await this.rateTables.inForce(productId, opts.day ?? this.rateTables.today());
    if (!version || version.companyId !== companyId) return { productId, table: null, state: 'no_table', reason: 'none' };
    if (version.format !== 'package') {
      return {
        productId, table: { id: String(version._id), version: version.version, effectiveFrom: version.effectiveFrom },
        state: 'no_table', reason: 'template',
      };
    }
    const rows = await this.imports.rowsOf(String(version._id), req.age);
    const result = quote({
      id: String(version._id),
      version: version.version,
      effectiveFrom: version.effectiveFrom,
      summary: version.packageSummary as unknown as PackageSummary,
      rules: (version.packageRules as unknown as PackageRules | null) ?? NO_PACKAGE_RULES,
      rows,
    }, req);
    return {
      ...result,
      productId,
      table: { id: String(version._id), version: version.version, effectiveFrom: version.effectiveFrom },
    };
  }

  /** A version of this product, activated (in force, scheduled, old or off): what a saved proposal names. */
  private async named(companyId: string, productId: string, id: string): Promise<RateTableDocument | null> {
    if (!isValidObjectId(id)) return null;
    return this.tables.findOne({ _id: id, companyId, productId, deletedAt: null, activatedAt: { $ne: null } }).select('-raw').exec();
  }
}

/** The four *Cara bayar*, for the DTO. */
export const QUOTE_FREQUENCIES: readonly PremiumFrequency[] = ['monthly', 'quarterly', 'semiannual', 'annual'];
