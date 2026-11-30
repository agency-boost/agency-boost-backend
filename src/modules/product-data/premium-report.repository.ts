import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, isValidObjectId, Model } from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { MissingTenantContextError } from '@/common/tenancy/tenant-scope.error';
import { TenantScopedRepository } from '@/common/tenancy/tenant-scoped.repository';
import { holdsGrant } from '@/modules/rbac/permissions';
import { PremiumReport, type PremiumReportDocument } from './premium-report.schema';

/**
 * ***Laporan agen*'s reports, through the chokepoint** (invariant §1; P19.37-T3; the permission review of Phases
 * 19.32–19.41, finding 1). A report is **written in the agent's KPM** — `kpmId` injected from the request, as every
 * office record is — through the inherited scoped `create`.
 *
 * **It is read across KPMs, by name, and only for one company** (ADR-0296 §8): *Laporan agen* is the insurer's tab, read
 * and answered by the Super Admin and by the holders of *Kelola data produk* for that company, who sit in one KPM and
 * read every KPM's reports about the company's tables. Each read below is an explicitly named cross-tenant method
 * (`…AcrossTenants`), registered in `named-cross-tenant-reads.tenancy.spec.ts`; **the company is named, never absent**
 * (`companyId` is written last, so nothing in a filter widens it), soft-deleted rows stay out, and **anybody but the
 * Super Admin or a holder of *Kelola data produk* for that company is refused** as an unscoped read is — the controller's
 * `ProductDataAccess.assertManage` asks first; this is the second answer, in the repository, so no other caller can read
 * the reports by forgetting the first.
 */
@Injectable()
export class PremiumReportRepository extends TenantScopedRepository<PremiumReportDocument> {
  constructor(@InjectModel(PremiumReport.name) model: Model<PremiumReportDocument>) {
    super(model, 'premiumReports');
  }

  /**
   * **ADR-0296 §8: who reads a company's reports across KPMs** — the Super Admin, and an active KPM Owner or Admin whose
   * live *Kelola data produk* grant ticks the company (`holdsGrant`, the `grant` grantee's own test). A view-as session
   * reads nothing here: it manages nothing (ADR-0206 §4). Anybody else, `MissingTenantContextError`.
   */
  private requireCompanyReader(ctx: RequestContext, companyId: string, operation: string): void {
    const reader = !ctx.isImpersonating && !ctx.impersonationReadOnly && isValidObjectId(companyId)
      && (ctx.isSuperAdmin || (holdsGrant(ctx, 'product_data') && ctx.productDataCompanyIds.includes(companyId)));
    if (!reader) throw new MissingTenantContextError(this.collectionName, operation);
  }

  /** The company named last, the live rows only: the filter every read below shares. */
  private ofCompany(companyId: string, filter: FilterQuery<PremiumReportDocument> = {}): FilterQuery<PremiumReportDocument> {
    return { ...filter, companyId, deletedAt: null } as FilterQuery<PremiumReportDocument>;
  }

  /** ***Laporan agen***: the company's reports from every KPM, newest first, at most `limit` (ADR-0296 §8). */
  async listForCompanyAcrossTenants(ctx: RequestContext, companyId: string, limit: number): Promise<PremiumReportDocument[]> {
    this.requireCompanyReader(ctx, companyId, 'listForCompanyAcrossTenants');
    return this.model.find(this.ofCompany(companyId)).sort({ createdAt: -1, _id: -1 }).limit(limit).exec();
  }

  /** The tab's number: the company's reports still open, from every KPM — a count, never a row (ADR-0296 §8). */
  async countOpenForCompanyAcrossTenants(ctx: RequestContext, companyId: string): Promise<number> {
    this.requireCompanyReader(ctx, companyId, 'countOpenForCompanyAcrossTenants');
    return this.model.countDocuments(this.ofCompany(companyId, { status: 'open' })).exec();
  }

  /** One of the company's reports, in whichever KPM it was made — *Lihat* and the answer (ADR-0296 §8). */
  async findForCompanyAcrossTenants(ctx: RequestContext, companyId: string, id: string): Promise<PremiumReportDocument | null> {
    this.requireCompanyReader(ctx, companyId, 'findForCompanyAcrossTenants');
    if (!isValidObjectId(id)) return null;
    return this.model.findOne(this.ofCompany(companyId, { _id: id })).exec();
  }

  /**
   * ***Sudah benar*** or ***Perbaiki tabel***, **while the report is still open** — of two answers at once, exactly one
   * matches. The company's report in whichever KPM it was made (ADR-0296 §8); `null` when it was not open.
   */
  async resolveForCompanyAcrossTenants(
    ctx: RequestContext, companyId: string, id: string, set: { status: string; resolvedAt: Date; resolvedBy: string | null },
  ): Promise<PremiumReportDocument | null> {
    this.requireCompanyReader(ctx, companyId, 'resolveForCompanyAcrossTenants');
    if (!isValidObjectId(id)) return null;
    return this.model
      .findOneAndUpdate(this.ofCompany(companyId, { _id: id, status: 'open' }), { $set: set }, { new: true })
      .exec();
  }
}
