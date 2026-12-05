import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { DomainException, InvalidRequestException, NotFoundException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import type { FileUpload } from '@/common/spreadsheet/file-upload.interceptor';
import { PRODUCT_DATA } from '@/domain/constants';
import type { PremiumTableKind } from '@/domain/constants/premium-tables';
import {
  diffOf, questionsOf, readPackage, rulesFromAnswers, samplesOf, sortTerms, termKeyOfYears, withPayTermYears,
  type PackageAnswers, type PackageDiff, type PackageFindings, type PackageQuestion, type PackageRow,
  type PackageRules, type PackageSample, type PackageSummary,
} from './package-table';
import { PREMIUM_TABLES_REFUSALS } from './premium-tables.messages';
import { PRODUCT_DATA_REFUSALS } from './product-data.messages';
import { RateRow, RateTable, type RateRowDocument, type RateTableDocument } from './rate-table.schema';
import {
  catalogueRulesOf, checkedDates, NO_FACTORS, RateTableService, readTable, type RateTableView,
} from './rate-table.service';

const SAY = PREMIUM_TABLES_REFUSALS;

/** **What *Baca file* answers** (P19.37-T1 AC-3; the stop motion's C frame 4): *lama → baru* and the questions. */
export interface PremiumImportPreview {
  /** The draft the file became: *Terapkan* activates it, *Batal* deletes it. */
  rateTableId: string;
  version: number;
  effectiveFrom: string;
  fileName: string;
  /** The product, and the name the file's rows give it. */
  product: { id: string; name: string; fileName: string };
  kind: PremiumTableKind;
  summary: PackageSummary;
  /** *Lama*: the version in force on the new one's *Berlaku mulai*, or `null`. */
  old: { id: string; version: number; effectiveFrom: string; format: 'template' | 'package'; summary: PackageSummary | null } | null;
  samples: PackageSample[];
  /** Cell by cell against *lama*, where it is in the package format too. */
  diff: PackageDiff | null;
  questions: PackageQuestion[];
}

/**
 * **A premium table in the package's long format, uploaded and applied** (P19.37-T1 AC-3, T2 AC-1; ADR-0296 §3, §4; R7's
 * *"Unggah → file + Berlaku mulai → lama → baru → asks anything not in the file → Terapkan. Nothing applies before
 * confirmation; nothing assumed. Old versions kept."*):
 *
 * 1. **`preview`** reads the file (Excel or CSV; a PDF answers *"File belum bisa dibaca, coba Excel/CSV"* — OD-497),
 *    refuses every cell it cannot read, and keeps the rows as a **draft version** — numbered like any other, read by
 *    nothing that calculates — answering *lama → baru* and the questions.
 * 2. **`apply`** (*Terapkan*) checks every answer, writes what the file lacked (the pay term it is sold with) and
 *    activates it: in force from its *Berlaku mulai* at 00:00 Asia/Jakarta (ADR-0258 §2), the version before kept.
 *
 * Company data like every version (ADR-0033): the access check is the controller's; here the product and the version
 * are found within the company. Audited `rate_table.uploaded` and `rate_table.activated`, as ADR-0258's.
 */
@Injectable()
export class PremiumImportService {
  constructor(
    @InjectModel(RateTable.name) private readonly tables: Model<RateTableDocument>,
    @InjectModel(RateRow.name) private readonly rows: Model<RateRowDocument>,
    private readonly rateTables: RateTableService,
    private readonly clock: Clock,
  ) {}

  /** ***Baca file***: the file read, kept as a draft, compared with *lama*, its questions asked. */
  async preview(
    ctx: RequestContext, companyId: string, productId: string, file: FileUpload | undefined, input: { effectiveFrom?: string },
  ): Promise<PremiumImportPreview> {
    const product = await this.rateTables.productOf(companyId, productId);
    if (!file || file.size === 0) throw new InvalidRequestException(SAY.VALIDATION_FAILED.noFile, { field: 'file' });
    if (isPdf(file)) throw unreadable();
    const { effectiveFrom } = checkedDates(input.effectiveFrom, null);
    const { raw, type } = await readTable(file);
    const read = readPackage(raw);
    if ('missing' in read) {
      throw new DomainException(ErrorCode.PREMIUM_TABLE_FORMAT, SAY.PREMIUM_TABLE_FORMAT.columns({ missing: read.missing.join(', ') }),
        HttpStatus.UNPROCESSABLE_ENTITY, { missing: read.missing });
    }
    if (read.products.length > 1) {
      throw new DomainException(ErrorCode.PREMIUM_TABLE_FORMAT, SAY.PREMIUM_TABLE_FORMAT.products, HttpStatus.UNPROCESSABLE_ENTITY,
        { products: read.products });
    }
    if (read.problemCount > 0) {
      throw new DomainException(ErrorCode.PREMIUM_TABLE_FORMAT, SAY.PREMIUM_TABLE_FORMAT.cells({ count: read.problemCount }),
        HttpStatus.UNPROCESSABLE_ENTITY, { count: read.problemCount, problems: read.problems });
    }
    if (read.rows.length === 0) {
      throw new DomainException(ErrorCode.PREMIUM_TABLE_FORMAT, SAY.PREMIUM_TABLE_FORMAT.empty, HttpStatus.UNPROCESSABLE_ENTITY);
    }

    const before = await this.rateTables.inForce(productId, effectiveFrom);
    const oldRows = before?.format === 'package' ? await this.rowsOf(String(before._id)) : null;
    // A file without terms is compared as sold with the term the old version was given (PRUCinta's 10 th).
    const oldTerm = (before?.packageRules as PackageRules | null | undefined)?.payTermYears ?? null;
    const compared = read.findings.termsMissing ? withPayTermYears(read.rows, oldTerm) : read.rows;
    const actor = ctx.auditActors.actorUserId;
    const created = await this.tables.create({
      companyId,
      productId,
      version: await this.rateTables.nextVersion(productId),
      effectiveFrom,
      effectiveTo: null,
      source: { fileName: file.originalname.slice(0, PRODUCT_DATA.FILE_NAME_MAX), type, assetKey: null, intakeItemId: null },
      uploadedBy: actor,
      uploadedAt: this.clock.now(),
      columnMap: {},
      mappedAt: this.clock.now(),
      raw: null,
      basis: read.kind === 'fixed_premium' ? 'fixed_premium' : 'package_premium',
      rowCount: read.rows.length,
      rules: catalogueRulesOf(product.toObject() as unknown as Record<string, unknown>),
      frequencies: NO_FACTORS,
      rulesSource: 'catalogue',
      rulesConfirmed: true,
      format: 'package',
      packageSummary: read.summary,
      packageFindings: read.findings,
      packageProduct: read.products[0] ?? null,
      updatedBy: actor,
    });
    const id = String(created._id);
    await this.writeRows(id, read.kind, read.rows);
    await this.rateTables.record(ctx, 'rate_table.uploaded', created, null, {
      productId, version: created.version, fileName: created.source.fileName, rows: read.rows.length, effectiveFrom,
      format: 'package', kind: read.kind,
    });
    return {
      rateTableId: id,
      version: created.version,
      effectiveFrom,
      fileName: created.source.fileName,
      product: { id: productId, name: product.name, fileName: read.products[0] ?? '' },
      kind: read.kind,
      summary: read.summary,
      old: before ? {
        id: String(before._id), version: before.version, effectiveFrom: before.effectiveFrom, format: before.format ?? 'template',
        summary: (before.packageSummary as PackageSummary | null) ?? null,
      } : null,
      samples: samplesOf(compared, oldRows, read.summary),
      diff: oldRows ? diffOf(oldRows, compared) : null,
      questions: questionsOf(read, product),
    };
  }

  /**
   * ***Terapkan***: every question answered as it takes, the pay term the file lacked written on its rows, the version
   * activated. A question unanswered or declined answers `422 PREMIUM_ANSWERS_INVALID` and the draft stays a draft.
   */
  async apply(ctx: RequestContext, companyId: string, rateTableId: string, answers: PackageAnswers): Promise<RateTableView> {
    const table = await this.draftOf(companyId, rateTableId);
    const product = await this.rateTables.productOf(companyId, table.productId);
    const summary = table.packageSummary as unknown as PackageSummary;
    const questions = questionsOf({
      kind: summary.kind, findings: table.packageFindings as unknown as PackageFindings, products: [table.packageProduct ?? ''],
    }, product);
    const checked = rulesFromAnswers(questions, answers ?? {});
    if ('fault' in checked) {
      const { key, reason } = checked.fault;
      throw new DomainException(ErrorCode.PREMIUM_ANSWERS_INVALID, SAY.PREMIUM_ANSWERS_INVALID[reason], HttpStatus.UNPROCESSABLE_ENTITY,
        { key, reason });
    }
    const rules: PackageRules = checked.rules;
    let written = summary;
    if (rules.payTermYears !== null) {
      const key = termKeyOfYears(rules.payTermYears);
      await this.rows.updateMany({ rateTableId, deletedAt: null, payTerm: null }, { $set: { payTerm: key } }).exec();
      written = { ...summary, terms: sortTerms([...summary.terms, key]) };
    }
    const actor = ctx.auditActors.actorUserId;
    const activated = await this.tables.findOneAndUpdate(
      { _id: rateTableId, companyId, activatedAt: null, deletedAt: null },
      {
        $set: {
          activatedAt: this.clock.now(), activatedBy: actor, packageRules: rules, packageSummary: written, updatedBy: actor,
        },
      },
      { new: true },
    ).exec();
    if (!activated) throw new NotFoundException('Premium table');
    await this.rateTables.point(companyId, table.productId);
    await this.rateTables.record(ctx, 'rate_table.activated', activated, null, {
      productId: table.productId, version: activated.version, effectiveFrom: activated.effectiveFrom,
      effectiveTo: activated.effectiveTo, format: 'package', answers: rules,
    });
    return this.rateTables.view(activated);
  }

  /** **A version's rows** (every age, or one), as the calculation reads them. */
  async rowsOf(rateTableId: string, age?: number): Promise<PackageRow[]> {
    const rows = await this.rows.find({ rateTableId, deletedAt: null, ...(age === undefined ? {} : { age }) }).lean().exec();
    return rows.map(packageRowOf);
  }

  /** A package-format draft of the company, or `404` / `409`. */
  private async draftOf(companyId: string, id: string): Promise<RateTableDocument> {
    const table = isValidObjectId(id) ? await this.tables.findOne({ _id: id, companyId, deletedAt: null }).exec() : null;
    if (!table) throw new NotFoundException('Premium table');
    if (table.format !== 'package') {
      throw new DomainException(ErrorCode.PREMIUM_ANSWERS_INVALID, SAY.PREMIUM_ANSWERS_INVALID.notPackage, HttpStatus.UNPROCESSABLE_ENTITY,
        { reason: 'not_package' });
    }
    if (table.activatedAt !== null) {
      throw new DomainException(ErrorCode.RATE_TABLE_NOT_EDITABLE, PRODUCT_DATA_REFUSALS.RATE_TABLE_NOT_EDITABLE.notDraft({ status: 'active' }),
        HttpStatus.CONFLICT, { status: 'active' });
    }
    return table;
  }

  private async writeRows(rateTableId: string, kind: PremiumTableKind, rows: readonly PackageRow[]): Promise<void> {
    const basis = kind === 'fixed_premium' ? 'fixed_premium' : 'package_premium';
    for (let i = 0; i < rows.length; i += 1000) {
      await this.rows.insertMany(rows.slice(i, i + 1000).map((r) => ({
        rateTableId, age: r.age, gender: r.gender, smoker: r.smoker, plan: r.plan, payTerm: r.payTerm, currency: r.currency,
        frequency: r.frequency, basis, rate: r.premiumMinor, bandMin: null, bandMax: null, variant: r.variant,
        option: r.option, upMinor: r.upMinor, deletedAt: null,
      })));
    }
  }
}

/** A stored row, read back. */
export function packageRowOf(r: Pick<RateRow, 'age' | 'gender' | 'smoker' | 'plan' | 'payTerm' | 'currency' | 'frequency' | 'rate' | 'variant' | 'option' | 'upMinor'>): PackageRow {
  return {
    variant: r.variant ?? null, plan: r.plan ?? null, option: r.option ?? null, currency: r.currency,
    gender: r.gender ?? null, smoker: r.smoker ?? null, age: r.age ?? 0, upMinor: r.upMinor ?? null,
    payTerm: r.payTerm ?? null, frequency: (r.frequency as PackageRow['frequency']) ?? null, premiumMinor: r.rate,
  };
}

/** A PDF, by its signature, its name or its type: not read while reading files with Claude is on hold (OD-497). */
export function isPdf(file: { buffer: Buffer; originalname?: string; mimetype?: string }): boolean {
  const b = file.buffer;
  return (b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46)
    || /\.pdf$/i.test(file.originalname ?? '') || file.mimetype === 'application/pdf';
}

function unreadable(): DomainException {
  return new DomainException(ErrorCode.PREMIUM_FILE_UNREADABLE, SAY.PREMIUM_FILE_UNREADABLE.tryExcel, HttpStatus.UNPROCESSABLE_ENTITY);
}
