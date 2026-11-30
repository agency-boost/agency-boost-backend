import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import {
  InvalidRequestException, NoMembershipException, NotFoundException, PermissionDeniedException,
} from '@/common/errors/domain.exception';
import { FNA, type FnaPatokan } from '@/domain/constants/fna';
import { AuditService } from '@/modules/audit/audit.service';
import { LeadRepository } from '@/modules/leads/lead.repository';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { ProductOffer } from '@/modules/products/product-offer';
import { can, type Permission } from '@/modules/rbac/permissions';
import { Kpm, type KpmDocument } from '@/modules/tenants/kpm.schema';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { User, type UserDocument } from '@/modules/users/user.schema';
import { FnaPatokanService } from './fna-patokan.service';
import { FnaPdfBuilder } from './fna-pdf.builder';
import { fnaFileName } from './fna-pdf.layout';
import { FnaRatesService } from './fna-rates.service';
import {
  allocationOf, analyse, DEFAULT_PLAN, NO_RATES, type FnaAllocation, type FnaAnalysis, type FnaAnswers, type FnaPlan,
} from './fna.formulas';
import { FNA_REFUSALS } from './fna.messages';
import { FnaRepository } from './fna.repository';
import type { FnaRecordDocument } from './fna.schema';

/** **`POST /fna/calculate`**'s answer. */
export interface FnaCalculation {
  patokan: FnaPatokan;
  analysis: FnaAnalysis | null;
  allocation: FnaAllocation;
}

/** **A saved analysis**: what reopening restores, worked out again with today's patokan and tables. */
export interface FnaSaved extends FnaCalculation {
  leadId: string;
  version: number;
  savedAt: string;
  answers: FnaAnswers;
  plan: FnaPlan;
}

/** The PDF: the bytes and the `Content-Disposition` its name answers with. */
export interface FnaFile { bytes: Buffer; name: { name: string; ascii: string } }

/**
 * **The Financial Needs Analysis** (P19.39; ADR-0298; R8 with every *Update 27 Nov*): an agent's neutral personal-finance
 * analysis for one of their leads — or the *Kalkulator alokasi* alone — saved on the lead or shared as three pages.
 *
 * - **`calculate`** — the questions' *Bisa disisihkan*, the result and every sheet, the Strategi and the Kalkulator,
 *   **worked out on the server** (`analyse`, the one place): the patokan from `FnaPatokanService.current()`, the
 *   protection premiums from the office's company's offered products and tables (`FnaRatesService`). Nothing is
 *   written. `fna:read`.
 * - **`read` / `save`** — *Simpan di lead*: one live analysis per lead, **the lead's current owner's alone** (`fna:read`,
 *   `fna:save`, `own`); another member's lead — a leader's downline's included — and another office's are `404`
 *   (invariant §1). Keyed by the lead, so a lead reassigned takes its analysis to its new owner.
 *   Audited as `fna.saved`.
 * - **`pdf`** — always three A4 pages, the KPM's name, the client's (the lead's) and the agent's (`fna:download`, a
 *   verb no view-only session holds). Audited as `fna.pdf_built`.
 */
@Injectable()
export class FnaService {
  constructor(
    private readonly records: FnaRepository,
    private readonly leads: LeadRepository,
    private readonly patokan: FnaPatokanService,
    private readonly rates: FnaRatesService,
    private readonly offer: ProductOffer,
    private readonly days: TenantDay,
    private readonly builder: FnaPdfBuilder,
    private readonly memberships: MembershipRepository,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    // Global identity and the office: read for a few words on the PDF, never written.
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(Kpm.name) private readonly kpms: Model<KpmDocument>,
  ) {}

  /** **`POST /fna/calculate`**: the analysis of the answers (none: the Kalkulator alone) and the plan. */
  async calculate(ctx: RequestContext, answers: FnaAnswers | null, plan: FnaPlan = DEFAULT_PLAN): Promise<FnaCalculation> {
    this.require(ctx, 'fna:read');
    this.member(ctx);
    if (answers) this.check(answers);
    return this.work(ctx, answers, plan);
  }

  /** **`GET /fna/leads/:leadId`**: the analysis saved on one of the caller's leads. */
  async read(ctx: RequestContext, leadId: string): Promise<FnaSaved> {
    this.require(ctx, 'fna:read');
    const me = this.member(ctx);
    await this.ownLead(ctx, me, leadId);
    // The analysis is the lead's (the permission review of Phases 19.32–19.41, finding 7): its current owner reads it.
    const row = await this.records.findOne(ctx, { leadId });
    if (!row) throw new NotFoundException('Financial Needs Analysis');
    return this.savedView(ctx, row);
  }

  /** **`PUT /fna/leads/:leadId`** — *Simpan di lead*: the answers, the plan and the result, replacing any saved before. */
  async save(ctx: RequestContext, leadId: string, answers: FnaAnswers, plan: FnaPlan): Promise<FnaSaved> {
    this.require(ctx, 'fna:save');
    const me = this.member(ctx);
    await this.ownLead(ctx, me, leadId);
    this.check(answers);
    const worked = await this.work(ctx, answers, plan);
    const now = this.clock.now();
    /*
     * **Keyed by the lead, as its unique index is** (`{ kpmId, leadId }`; the permission review of Phases 19.32–19.41,
     * finding 7): one live analysis per lead, whoever made it. Keyed by the owner too, a lead reassigned since would find
     * no row for its new owner and insert a second — a duplicate key, `500`. The rule who may write is `ownLead` above,
     * the lead's current owner, so the new owner inherits the analysis and the old one no longer reaches it (`404`).
     * `ownerMembershipId` becomes whoever saved it last.
     */
    const before = await this.records.findOne(ctx, { leadId });
    const row = await this.records.upsertOne(
      ctx,
      { leadId },
      {
        $set: { ownerMembershipId: me, answers, plan, result: worked.analysis, patokan: worked.patokan, savedAt: now },
        $inc: { version: 1 },
      } as never,
    );
    await this.audit.record(ctx, {
      action: 'fna.saved', targetCollection: 'fnaAnalyses', targetId: String(row._id),
      before: before ? { version: before.version, savedAt: before.savedAt.toISOString() } : null,
      after: { leadId, version: row.version, ladder: worked.analysis?.ladder.reached ?? 0 },
    });
    return { ...worked, leadId, version: row.version, savedAt: row.savedAt.toISOString(), answers: row.answers, plan: row.plan };
  }

  /** **`POST /fna/pdf`**: the three pages for one of the caller's leads. */
  async pdf(ctx: RequestContext, leadId: string, answers: FnaAnswers, plan: FnaPlan): Promise<FnaFile> {
    this.require(ctx, 'fna:download');
    const me = this.member(ctx);
    const lead = await this.ownLead(ctx, me, leadId);
    this.check(answers);
    const [worked, day, agent, kpm, education] = await Promise.all([
      this.work(ctx, answers, plan),
      this.days.for(ctx),
      this.agentOf(ctx, me),
      this.kpms.findOne({ _id: ctx.kpmId }, { branchName: 1 }).lean().exec(),
      this.educationProduct(ctx),
    ]);
    const built = await this.builder.build({
      kpmName: kpm?.branchName ?? '', day: day.today, clientName: lead.name, agent, answers,
      analysis: worked.analysis as FnaAnalysis, patokan: worked.patokan, educationProduct: education,
    }, this.clock.now());
    await this.audit.record(ctx, {
      action: 'fna.pdf_built', targetCollection: 'leads', targetId: leadId, before: null,
      after: { pages: built.pages, density: built.density },
    });
    return { bytes: built.bytes, name: fnaFileName(lead.name, day.today) };
  }

  // ---------------------------------------------------------------------------------------------- parts

  private async work(ctx: RequestContext, answers: FnaAnswers | null, plan: FnaPlan): Promise<FnaCalculation> {
    const [patokan, office] = await Promise.all([this.patokan.current(), this.days.office(ctx)]);
    const rates = answers
      ? await this.rates.ratesFor(office.companyId, { age: answers.client.age, gender: answers.client.gender, smoker: answers.client.smoker }, office.today)
      : NO_RATES;
    if (!answers) return { patokan, analysis: null, allocation: allocationOf(null, plan.allocation, rates, patokan) };
    const analysis = analyse(answers, plan, rates, patokan);
    return { patokan, analysis, allocation: analysis.allocation };
  }

  /** What the shape check cannot see: a retirement age after the client's age; an income to analyse. */
  private check(answers: FnaAnswers): void {
    const { client, pension, cashflow } = answers;
    if (pension.retireAge <= client.age || pension.retireAge > FNA.RETIRE_AGE_MAX) {
      throw new InvalidRequestException(FNA_REFUSALS.VALIDATION_FAILED.retireAge, { field: 'answers.pension.retireAge' });
    }
    if (cashflow.incomeMinor <= 0) {
      throw new InvalidRequestException(FNA_REFUSALS.VALIDATION_FAILED.income, { field: 'answers.cashflow.incomeMinor' });
    }
  }

  private require(ctx: RequestContext, permission: Permission): void {
    if (!can(ctx, permission)) throw new PermissionDeniedException(permission);
  }

  private member(ctx: RequestContext): string {
    if (!ctx.kpmId || !ctx.membershipId) throw new NoMembershipException();
    return ctx.membershipId;
  }

  /** One of the caller's own live leads, or `404 Lead` — another member's and another office's alike. */
  private async ownLead(ctx: RequestContext, me: string, leadId: string): Promise<{ name: string }> {
    const lead = isValidObjectId(leadId) ? await this.leads.findOne(ctx, { _id: leadId, ownerMembershipId: me }) : null;
    if (!lead) throw new NotFoundException('Lead');
    return { name: lead.name };
  }

  private async savedView(ctx: RequestContext, row: FnaRecordDocument): Promise<FnaSaved> {
    const worked = await this.work(ctx, row.answers, row.plan ?? DEFAULT_PLAN);
    return { ...worked, leadId: row.leadId, version: row.version, savedAt: row.savedAt.toISOString(), answers: row.answers, plan: row.plan };
  }

  /** The agent, as their profile holds them now: the name and phone the PDF's page 3 prints. */
  private async agentOf(ctx: RequestContext, me: string): Promise<{ name: string | null; phone: string | null }> {
    const membership = await this.memberships.findOne(ctx, { _id: me });
    const userId = membership?.userId ?? ctx.userId;
    const user = isValidObjectId(userId) ? await this.users.findOne({ _id: userId }, { fullName: 1, phone: 1 }).lean().exec() : null;
    return { name: user?.fullName?.trim() || null, phone: user?.phone?.trim() || null };
  }

  /** The company's first offered education product, for Tujuan's saran (*"mis. PRUFuture untuk dana pendidikan"*). */
  private async educationProduct(ctx: RequestContext): Promise<string | null> {
    const office = await this.days.office(ctx);
    if (!office.companyId) return null;
    return (await this.offer.offeredProducts(office.companyId)).find((p) => p.category === 'education')?.name ?? null;
  }
}
