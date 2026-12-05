import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { DomainException, InvalidRequestException, NotFoundException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { ILLUSTRATION_MATERIAL, KEY_BENEFITS } from '@/domain/constants/premium-tables';
import { StoragePort } from '@/modules/assets/storage.port';
import { AuditService } from '@/modules/audit/audit.service';
import { Product, type ProductDocument } from '@/modules/products/product.schema';
import { isPdf } from './premium-import.service';
import { PREMIUM_TABLES_REFUSALS } from './premium-tables.messages';

const SAY = PREMIUM_TABLES_REFUSALS;

/** The product's *Ilustrasi manfaat* material, as the page reads it. */
export interface IllustrationMaterial {
  label: string;
  bytes: number;
}

/**
 * **The product page's own writes** (P19.37-T1 AC-2, AC-3; ADR-0296 §2, §6; R7): ***Aktif*** — on at once for every KPM
 * of the company, no *Terbitkan* — and ***Ilustrasi & manfaat*** — the illustration file kept as the product's material
 * *Ilustrasi manfaat* (the company document slot every office reads, ADR-0032), and three to five benefit bullets typed
 * by hand while reading files is on hold (ADR-0262 §4). **Live, not drafted** (ADR-0278 §4's draft is the catalogue's
 * words; these are the company's product data). The access check is the controller's (`ProductDataAccess.assertManage`):
 * the Super Admin, and a holder of *Kelola data produk* for the company. Every write audited for the company.
 */
@Injectable()
export class ProductPageService {
  constructor(
    @InjectModel(Product.name) private readonly products: Model<ProductDocument>,
    private readonly storage: StoragePort,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** ***Aktif***, on or off — the same value again changes and records nothing. */
  async setOffered(ctx: RequestContext, companyId: string, productId: string, offered: boolean): Promise<{ productId: string; offered: boolean }> {
    const product = await this.productOf(companyId, productId);
    const was = product.offered !== false;
    if (was === offered) return { productId, offered };
    const by = ctx.auditActors.actorUserId;
    await this.products.updateOne(
      { _id: productId, companyId },
      { $set: { offered, offeredChangedAt: this.clock.now(), offeredChangedBy: by, updatedBy: by } },
    ).exec();
    await this.audit.recordForCompany(ctx, {
      action: 'product_offer.changed', targetCollection: 'products', targetId: productId,
      before: { companyId, productId, offered: was }, after: { companyId, productId, offered },
    });
    return { productId, offered };
  }

  /** ***Ilustrasi & manfaat*'s bullets**: three to five, each one line, or none. */
  async setKeyBenefits(ctx: RequestContext, companyId: string, productId: string, benefits: unknown): Promise<{ productId: string; keyBenefits: string[] }> {
    const product = await this.productOf(companyId, productId);
    const lines = Array.isArray(benefits) ? benefits : [];
    const clean = lines.map((b) => (typeof b === 'string' ? b.replace(/\s+/g, ' ').trim() : '')).filter((b) => b !== '');
    if (!Array.isArray(benefits) || clean.length !== lines.length
      || (clean.length > 0 && (clean.length < KEY_BENEFITS.MIN || clean.length > KEY_BENEFITS.MAX))) {
      throw new InvalidRequestException(SAY.VALIDATION_FAILED.benefitsCount({ min: KEY_BENEFITS.MIN, max: KEY_BENEFITS.MAX }), { field: 'benefits' });
    }
    if (clean.some((b) => b.length > KEY_BENEFITS.LENGTH_MAX)) {
      throw new InvalidRequestException(SAY.VALIDATION_FAILED.benefitLength({ max: KEY_BENEFITS.LENGTH_MAX }), { field: 'benefits' });
    }
    const before = [...(product.keyBenefits ?? [])];
    if (before.join('\n') !== clean.join('\n')) {
      await this.products.updateOne({ _id: productId, companyId }, { $set: { keyBenefits: clean, updatedBy: ctx.auditActors.actorUserId } }).exec();
      await this.audit.recordForCompany(ctx, {
        action: 'product_material.benefits', targetCollection: 'products', targetId: productId,
        before: { companyId, productId, keyBenefits: before }, after: { companyId, productId, keyBenefits: clean },
      });
    }
    return { productId, keyBenefits: clean };
  }

  /**
   * ***Ilustrasi & manfaat*'s file**: a PDF, kept in the company's folder as the product's *Ilustrasi manfaat* — the
   * `illustration` document every office's agents open (R7). A new upload replaces it; the file before stays stored.
   */
  async uploadIllustration(
    ctx: RequestContext, companyId: string, productId: string, file: { originalname: string; buffer: Buffer; mimetype?: string; size: number } | undefined,
  ): Promise<{ productId: string; illustration: IllustrationMaterial }> {
    await this.productOf(companyId, productId);
    if (!file || file.size === 0) throw new InvalidRequestException(SAY.VALIDATION_FAILED.noFile, { field: 'file' });
    if (!isPdf(file)) {
      throw new DomainException(ErrorCode.ASSET_TYPE_NOT_ALLOWED, SAY.ASSET_TYPE_NOT_ALLOWED.illustrationIsPdf, HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        { allowed: ['application/pdf'] });
    }
    if (file.size > ILLUSTRATION_MATERIAL.MAX_BYTES) {
      throw new DomainException(ErrorCode.ASSET_TOO_LARGE, SAY.ASSET_TOO_LARGE.illustration({ mb: ILLUSTRATION_MATERIAL.MAX_BYTES / 1024 / 1024 }),
        HttpStatus.PAYLOAD_TOO_LARGE);
    }
    const stored = await this.storage.putObject({
      owner: { kind: 'company', companyId }, folder: `${ILLUSTRATION_MATERIAL.FOLDER}/${productId}`,
      name: safeName(file.originalname), mimeType: 'application/pdf', body: file.buffer,
    });
    const material = {
      storageKey: stored.storageKey, label: ILLUSTRATION_MATERIAL.LABEL, mimeType: 'application/pdf', bytes: stored.bytes,
    };
    await this.products.updateOne(
      { _id: productId, companyId },
      { $set: { [`defaultDocuments.${ILLUSTRATION_MATERIAL.SLOT}`]: material, updatedBy: ctx.auditActors.actorUserId } },
    ).exec();
    await this.audit.recordForCompany(ctx, {
      action: 'product_material.illustration', targetCollection: 'products', targetId: productId,
      after: { companyId, productId, fileName: file.originalname, storageKey: stored.storageKey, bytes: stored.bytes },
    });
    return { productId, illustration: { label: material.label, bytes: material.bytes } };
  }

  /** ***Ilustrasi manfaat***, through a short-lived link. */
  async illustrationLink(companyId: string, productId: string): Promise<{ url: string }> {
    const product = await this.productOf(companyId, productId);
    const doc = materialOf(product);
    if (!doc) throw new NotFoundException('Illustration');
    return { url: await this.storage.createSignedUrl(doc.storageKey, 600, 'application/pdf') };
  }

  /** A base product of the company, live, or `404`. */
  private async productOf(companyId: string, productId: string): Promise<ProductDocument> {
    const product = isValidObjectId(productId)
      ? await this.products.findOne({ _id: productId, companyId, deletedAt: null, kind: { $ne: 'rider' } }).exec()
      : null;
    if (!product) throw new NotFoundException('Product');
    return product;
  }
}

/** The product's *Ilustrasi manfaat*, wherever the document map is read from (a `Map` or a plain object). */
export function materialOf(product: { defaultDocuments?: unknown }): { storageKey: string; label: string; bytes: number } | null {
  const docs = product.defaultDocuments;
  const entry = docs instanceof Map ? docs.get(ILLUSTRATION_MATERIAL.SLOT) : (docs as Record<string, unknown> | undefined)?.[ILLUSTRATION_MATERIAL.SLOT];
  if (!entry || typeof entry !== 'object' || !('storageKey' in entry)) return null;
  return entry as { storageKey: string; label: string; bytes: number };
}

/** A file name a bucket keeps as it is: letters, digits, dot, dash and underscore. */
function safeName(name: string): string {
  const cleaned = name.normalize('NFC').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return (cleaned || 'ilustrasi-manfaat.pdf').slice(0, 120);
}
