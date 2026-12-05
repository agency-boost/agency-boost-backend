import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { DomainException, InvalidRequestException, NotFoundException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import {
  PREMIUM_REPORT, PREMIUM_REPORT_RESOLUTIONS,
  type PremiumReportResolution, type PremiumReportStatus,
} from '@/domain/constants/premium-tables';
import { SNIFF_SAMPLE_BYTES, sniffedContentType } from '@/modules/assets/content-sniff';
import { StoragePort } from '@/modules/assets/storage.port';
import { AuditService } from '@/modules/audit/audit.service';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { Product, type ProductDocument } from '@/modules/products/product.schema';
import { Kpm, type KpmDocument } from '@/modules/tenants/kpm.schema';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { User, type UserDocument } from '@/modules/users/user.schema';
import { PremiumReportRepository } from './premium-report.repository';
import { type PremiumReportDocument, type PremiumReportInputs } from './premium-report.schema';
import { PREMIUM_TABLES_REFUSALS } from './premium-tables.messages';
import { RateTable, type RateTableDocument } from './rate-table.schema';
import { RateTableService } from './rate-table.service';

const SAY = PREMIUM_TABLES_REFUSALS;

/** **What the agent's sheet sends** (R6; the sheet is 19.38's): the card's product, version and inputs, and the two amounts. */
export interface PremiumReportInput {
  productId: string;
  rateTableId?: string | null;
  inputs: PremiumReportInputs;
  appPremiumMinor?: number | null;
  officialPremiumMinor: number;
}

/** **One row of *Laporan agen*** (the stop motion's C frame 8): agent, product and inputs, *Di app*, *Ilustrasi*, *Foto*. */
export interface PremiumReportView {
  id: string;
  product: { id: string; name: string };
  rateTable: { id: string; version: number | null } | null;
  agent: { membershipId: string; name: string | null };
  kpm: { id: string; code: string | null; name: string | null };
  inputs: PremiumReportInputs;
  appPremiumMinor: number | null;
  officialPremiumMinor: number;
  currency: string;
  hasPhoto: boolean;
  status: PremiumReportStatus;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: { id: string; name: string | null } | null;
}

/**
 * ***Laporan agen*** (P19.37-T3 AC-1; ADR-0296 §8; R6; OD-494): the store and the tab.
 *
 * - **`create`** — the agent's *Premi tidak sesuai?* (19.38's sheet; this route waits for it): the product of their own
 *   office's company, the version the app used (or the one in force), every input, *Di app*, *Di ilustrasi resmi* and the
 *   photo. Audited in the agent's office.
 * - **`list`** — the company's reports, newest first, and the open ones counted: the tab's number (no push, OD-494).
 * - **`resolve`** — *Sudah benar* or *Perbaiki tabel* (which also opens the upload on the screen), once. Audited for the
 *   company.
 *
 * Read and answered by the Super Admin and the holders of *Kelola data produk* for the company — the controller asks
 * `ProductDataAccess`. An agent's name is resolved through the membership's named unscoped read the audit log uses.
 *
 * **Through `PremiumReportRepository`** (invariant §1; the permission review of Phases 19.32–19.41, finding 1): the
 * agent's report is written in their own KPM by the scoped `create`; the tab reads the company's reports from every KPM
 * through the repository's named cross-tenant reads (`…ForCompanyAcrossTenants`, ADR-0296 §8), which refuse anybody but
 * the Super Admin and the company's *Kelola data produk* holders.
 */
@Injectable()
export class PremiumReportService {
  constructor(
    private readonly reports: PremiumReportRepository,
    @InjectModel(Product.name) private readonly products: Model<ProductDocument>,
    @InjectModel(RateTable.name) private readonly tables: Model<RateTableDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(Kpm.name) private readonly kpms: Model<KpmDocument>,
    private readonly memberships: MembershipRepository,
    private readonly rateTables: RateTableService,
    private readonly days: TenantDay,
    private readonly storage: StoragePort,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** **The agent's report**: their office's company's product only (another's `404`). */
  async create(
    ctx: RequestContext, input: PremiumReportInput, photo?: { originalname: string; buffer: Buffer; mimetype?: string; size: number },
  ): Promise<PremiumReportView> {
    const membershipId = ctx.membership?.membershipId;
    if (!ctx.kpmId || !membershipId) throw new NotFoundException('Product');
    const office = await this.days.office(ctx);
    const product = isValidObjectId(input.productId)
      ? await this.products.findOne({ _id: input.productId, companyId: office.companyId, deletedAt: null }).lean().exec()
      : null;
    if (!product || !office.companyId) throw new NotFoundException('Product');
    if (!Number.isInteger(input.officialPremiumMinor) || input.officialPremiumMinor <= 0 || !input.inputs
      || !Number.isInteger(input.inputs.age) || (input.inputs.gender !== 'male' && input.inputs.gender !== 'female')) {
      throw new InvalidRequestException(SAY.VALIDATION_FAILED.reportInputs, { field: 'inputs' });
    }
    const version = input.rateTableId
      ? (isValidObjectId(input.rateTableId)
        ? await this.tables.findOne({ _id: input.rateTableId, productId: input.productId, deletedAt: null }).select('-raw').exec()
        : null)
      : await this.rateTables.inForce(input.productId, office.today);

    let photoKey: string | null = null;
    let photoType: string | null = null;
    if (photo && photo.size > 0) {
      /*
       * **The bytes decide the type**, never the browser's claim (the permission review of Phases 19.32–19.41, finding 1;
       * `assets/content-sniff.ts`): a file renamed `.jpg` that is no JPEG, PNG, WebP or PDF is refused before it is
       * stored, and one whose bytes are another accepted type is kept as what it is.
       */
      const type = sniffedContentType(photo.mimetype ?? '', photo.buffer.subarray(0, SNIFF_SAMPLE_BYTES));
      if (!(PREMIUM_REPORT.PHOTO_TYPES as readonly string[]).includes(type)) {
        throw new DomainException(ErrorCode.ASSET_TYPE_NOT_ALLOWED, SAY.ASSET_TYPE_NOT_ALLOWED.photoType, HttpStatus.UNSUPPORTED_MEDIA_TYPE,
          { allowed: PREMIUM_REPORT.PHOTO_TYPES });
      }
      if (photo.size > PREMIUM_REPORT.PHOTO_MAX_BYTES) {
        throw new DomainException(ErrorCode.ASSET_TOO_LARGE, SAY.ASSET_TOO_LARGE.photo({ mb: PREMIUM_REPORT.PHOTO_MAX_BYTES / 1024 / 1024 }),
          HttpStatus.PAYLOAD_TOO_LARGE);
      }
      const stored = await this.storage.putObject({
        owner: { kind: 'company', companyId: office.companyId }, folder: `${PREMIUM_REPORT.FOLDER}/${input.productId}`,
        name: `foto-${this.clock.now().getTime()}`, mimeType: type, body: photo.buffer,
      });
      photoKey = stored.storageKey;
      photoType = type;
    }

    const inputs = input.inputs;
    // The agent's own KPM, injected by the repository (invariant §1).
    const created = await this.reports.create(ctx, {
      companyId: office.companyId,
      productId: input.productId,
      rateTableId: version ? String(version._id) : null,
      rateTableVersion: version?.version ?? null,
      membershipId,
      inputs: {
        variant: inputs.variant ?? null, plan: inputs.plan ?? null, option: inputs.option ?? null, age: inputs.age,
        gender: inputs.gender, smoker: inputs.smoker ?? null, upMinor: inputs.upMinor ?? null, payTerm: inputs.payTerm ?? null,
        frequency: inputs.frequency ?? null,
      },
      appPremiumMinor: input.appPremiumMinor ?? null,
      officialPremiumMinor: input.officialPremiumMinor,
      currency: 'IDR',
      photoKey,
      photoType,
      status: 'open',
    } as Partial<PremiumReportDocument>);
    await this.audit.record(ctx, {
      action: 'premium_report.created', targetCollection: 'premiumReports', targetId: String(created._id),
      after: { companyId: office.companyId, productId: input.productId, rateTableId: created.rateTableId, officialPremiumMinor: input.officialPremiumMinor },
    });
    return (await this.viewsOf([created]))[0];
  }

  /** **The tab**: the company's reports from every KPM (ADR-0296 §8), newest first, and how many are still open. */
  async list(ctx: RequestContext, companyId: string): Promise<{ openCount: number; reports: PremiumReportView[] }> {
    const [openCount, rows] = await Promise.all([
      this.reports.countOpenForCompanyAcrossTenants(ctx, companyId),
      this.reports.listForCompanyAcrossTenants(ctx, companyId, PREMIUM_REPORT.LIST_MAX),
    ]);
    return { openCount, reports: await this.viewsOf(rows) };
  }

  /** The open count alone — the tab's number on the product list. */
  async openCount(ctx: RequestContext, companyId: string): Promise<number> {
    return this.reports.countOpenForCompanyAcrossTenants(ctx, companyId);
  }

  /** ***Sudah benar*** or ***Perbaiki tabel***, once; `409 PREMIUM_REPORT_DECIDED` after. */
  async resolve(ctx: RequestContext, companyId: string, reportId: string, resolution: PremiumReportResolution): Promise<PremiumReportView> {
    if (!(PREMIUM_REPORT_RESOLUTIONS as readonly string[]).includes(resolution)) {
      throw new InvalidRequestException(SAY.VALIDATION_FAILED.resolution, { field: 'resolution' });
    }
    const report = await this.find(ctx, companyId, reportId);
    if (report.status !== 'open') {
      throw new DomainException(ErrorCode.PREMIUM_REPORT_DECIDED, SAY.PREMIUM_REPORT_DECIDED.decided, HttpStatus.CONFLICT, { status: report.status });
    }
    const by = ctx.auditActors.actorUserId;
    const done = await this.reports.resolveForCompanyAcrossTenants(ctx, companyId, reportId, {
      status: resolution, resolvedAt: this.clock.now(), resolvedBy: by,
    });
    if (!done) {
      throw new DomainException(ErrorCode.PREMIUM_REPORT_DECIDED, SAY.PREMIUM_REPORT_DECIDED.decided, HttpStatus.CONFLICT, { status: 'decided' });
    }
    await this.audit.recordForCompany(ctx, {
      action: 'premium_report.resolved', targetCollection: 'premiumReports', targetId: reportId,
      before: { companyId, productId: report.productId, status: 'open' }, after: { companyId, productId: report.productId, status: resolution },
    });
    return (await this.viewsOf([done]))[0];
  }

  /** ***Lihat***: the photo through a short-lived link. */
  async photoLink(ctx: RequestContext, companyId: string, reportId: string): Promise<{ url: string }> {
    const report = await this.find(ctx, companyId, reportId);
    if (!report.photoKey) throw new NotFoundException('Report photo');
    return { url: await this.storage.createSignedUrl(report.photoKey, PREMIUM_REPORT.PHOTO_LINK_SECONDS, report.photoType ?? undefined) };
  }

  private async find(ctx: RequestContext, companyId: string, id: string): Promise<PremiumReportDocument> {
    const report = await this.reports.findForCompanyAcrossTenants(ctx, companyId, id);
    if (!report) throw new NotFoundException('Agent report');
    return report;
  }

  /** The rows, named: product, agent (through the membership), office, who answered. */
  private async viewsOf(rows: readonly PremiumReportDocument[]): Promise<PremiumReportView[]> {
    if (rows.length === 0) return [];
    const productIds = [...new Set(rows.map((r) => r.productId))].filter((id) => isValidObjectId(id));
    const products = await this.products.find({ _id: { $in: productIds } }, { name: 1 }).lean().exec();
    const productName = new Map(products.map((p) => [String(p._id), p.name]));
    const members = await this.memberships.byIdsAnywhereForAudit([...new Set(rows.map((r) => r.membershipId))].filter((id) => isValidObjectId(id)));
    const userOf = new Map(members.map((m) => [m._id, m.userId]));
    const userIds = [...new Set([...members.map((m) => m.userId), ...rows.map((r) => r.resolvedBy ?? '')])].filter((id) => isValidObjectId(id));
    const people = await this.users.find({ _id: { $in: userIds } }, { fullName: 1 }).lean().exec();
    const nameOf = new Map(people.map((u) => [String(u._id), (u as { fullName?: string }).fullName ?? null]));
    const kpmIds = [...new Set(rows.map((r) => r.kpmId))].filter((id) => isValidObjectId(id));
    const offices = await this.kpms.find({ _id: { $in: kpmIds } }, { code: 1, branchName: 1 }).lean().exec();
    const office = new Map(offices.map((k) => [String(k._id), k as unknown as { code?: string; branchName?: string }]));
    return rows.map((r) => {
      const kpm = office.get(r.kpmId);
      return {
        id: String(r._id),
        product: { id: r.productId, name: productName.get(r.productId) ?? '' },
        rateTable: r.rateTableId ? { id: r.rateTableId, version: r.rateTableVersion } : null,
        agent: { membershipId: r.membershipId, name: nameOf.get(userOf.get(r.membershipId) ?? '') ?? null },
        kpm: { id: r.kpmId, code: kpm?.code ?? null, name: kpm?.branchName ?? null },
        inputs: r.inputs,
        appPremiumMinor: r.appPremiumMinor,
        officialPremiumMinor: r.officialPremiumMinor,
        currency: r.currency,
        hasPhoto: r.photoKey !== null,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        resolvedAt: r.resolvedAt?.toISOString() ?? null,
        resolvedBy: r.resolvedBy ? { id: r.resolvedBy, name: nameOf.get(r.resolvedBy) ?? null } : null,
      };
    });
  }
}
