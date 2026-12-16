import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import {
  InvalidRequestException, NoMembershipException, NotFoundException, PermissionDeniedException,
} from '@/common/errors/domain.exception';
import { FNA, FNA_LIMITS, type FnaLimits, type FnaPatokan } from '@/domain/constants/fna';
import { AuditService } from '@/modules/audit/audit.service';
import { LeadRepository } from '@/modules/leads/lead.repository';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { ProductOffer } from '@/modules/products/product-offer';
import { can, type Permission } from '@/modules/rbac/permissions';
import { Company, type CompanyDocument } from '@/modules/tenants/company.schema';
import { Kpm, type KpmDocument } from '@/modules/tenants/kpm.schema';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { User, type UserDocument } from '@/modules/users/user.schema';
import { FnaPatokanService } from './fna-patokan.service';
import { FnaPdfBuilder } from './fna-pdf.builder';
import { fnaFileName } from './fna-pdf.layout';
import { FnaRatesService } from './fna-rates.service';
import { explain, explainAllocation, renderWhy } from './fna-explain';
import { conclusionWords, type FnaSegment } from './fna-words';
import {
  allocationOf, analyse, DEFAULT_PLAN, NO_RATES, normaliseAnswers, normalisePlan,
  type FnaAllocation, type FnaAnalysis, type FnaAnswers, type FnaPlan,
} from './fna.formulas';
import { readerIn } from '@/common/i18n/reader';
import { FNA_REFUSALS } from './fna.messages';
import { FnaRepository } from './fna.repository';
import type { FnaRecordDocument } from './fna.schema';

/** **`POST /fna/calculate`**'s answer. */
export interface FnaCalculation {
  patokan: FnaPatokan;
  analysis: FnaAnalysis | null;
  allocation: FnaAllocation;
  /**
   * **Every calculated number's *Cara hitung*** (P0-8; ADR-0304 §7), by key (`fna-explain.ts`), written for the request's
   * reader: the formula in words with the client's numbers and the patokan in force, then the table it came from.
   */
  why: Record<string, string>;
  /**
   * **What the screens' controls are bounded by** (`FNA_LIMITS`): the jt guard (*"Maksud Anda Rp 1,4 M?"* above
   * `confirmAboveJt`, P0-10 point 7), the ages, years, tenors and rates, *Penuh dalam*'s choices, the starting values.
   */
  limits: FnaLimits;
  /**
   * ***Kesimpulan*** (R16, 14 Dec): its three sentences for the reader, each a list of pieces (numbers bold, the gap
   * red) — the PDF prints the same words. Empty for the Kalkulator alone.
   */
  conclusion: FnaSegment[][];
  /** The agent's company's name: *Belum ada produk dana pensiun di katalog {company}* (R13). */
  companyName: string | null;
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
    @InjectModel(Company.name) private readonly companies: Model<CompanyDocument>,
  ) {}

  /** **`POST /fna/calculate`**: the analysis of the answers (none: the Kalkulator alone) and the plan. */
  async calculate(ctx: RequestContext, answers: FnaAnswers | null, plan: FnaPlan = DEFAULT_PLAN): Promise<FnaCalculation> {
    this.require(ctx, 'fna:read');
    this.member(ctx);
    if (answers) this.check(answers);
    return this.work(ctx, answers ? normaliseAnswers(answers) : null, normalisePlan(plan));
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
    this.check(answers, true);
    answers = normaliseAnswers(answers);
    plan = normalisePlan(plan);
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
    await this.leads.addNote(ctx, leadId, { kind: 'fna_saved', at: now, byMembershipId: me }); // P19.43-T3 AC-4: Riwayat
    return { ...worked, leadId, version: row.version, savedAt: row.savedAt.toISOString(), answers: normaliseAnswers(row.answers), plan: normalisePlan(row.plan) };
  }

  /** **`POST /fna/pdf`**: the three pages for one of the caller's leads. */
  async pdf(ctx: RequestContext, leadId: string, answers: FnaAnswers, plan: FnaPlan): Promise<FnaFile> {
    this.require(ctx, 'fna:download');
    const me = this.member(ctx);
    const lead = await this.ownLead(ctx, me, leadId);
    this.check(answers, true);
    answers = normaliseAnswers(answers);
    // The file is the client's copy, in Bahasa Indonesia: its *Hitungan ·* lines are the ⓘ texts in Indonesian (P0-8).
    const [worked, day, agent, kpm, education] = await Promise.all([
      this.work(ctx, answers, normalisePlan(plan), readerIn('id')),
      this.days.for(ctx),
      this.agentOf(ctx, me),
      this.kpms.findOne({ _id: ctx.kpmId }, { branchName: 1 }).lean().exec(),
      this.educationProduct(ctx),
    ]);
    const built = await this.builder.build({
      kpmName: kpm?.branchName ?? '', day: day.today, clientName: lead.name, agent, answers,
      analysis: worked.analysis as FnaAnalysis, patokan: worked.patokan, educationProduct: education, why: worked.why,
    }, this.clock.now());
    await this.audit.record(ctx, {
      action: 'fna.pdf_built', targetCollection: 'leads', targetId: leadId, before: null,
      after: { pages: built.pages, density: built.density },
    });
    return { bytes: built.bytes, name: fnaFileName(lead.name, day.today) };
  }

  // ---------------------------------------------------------------------------------------------- parts

  private async work(ctx: RequestContext, answers: FnaAnswers | null, plan: FnaPlan, reader = ctx.reader): Promise<FnaCalculation> {
    const [patokan, office] = await Promise.all([this.patokan.current(), this.days.office(ctx)]);
    const rates = answers
      ? await this.rates.ratesFor(office.companyId, { age: answers.client.age, gender: answers.client.gender, smoker: answers.client.smoker }, office.today)
      : NO_RATES;
    const limits: FnaLimits = FNA_LIMITS;
    const company = office.companyId ? await this.companies.findOne({ _id: office.companyId }, { name: 1 }).lean().exec() : null;
    const companyName = company?.name ?? null;
    if (!answers) {
      const allocation = allocationOf(null, plan.allocation, rates, patokan);
      return { patokan, analysis: null, allocation, why: renderWhy(explainAllocation(allocation, patokan), reader), limits, conclusion: [], companyName };
    }
    const analysis = analyse(answers, plan, rates, patokan);
    const why = renderWhy({ ...explain(answers, analysis, patokan), ...explainAllocation(analysis.allocation, patokan) }, reader);
    const conclusion = conclusionWords(analysis.conclusion, reader.language === 'en' ? 'en' : 'id');
    return { patokan, analysis, allocation: analysis.allocation, why, limits, conclusion, companyName };
  }

  /**
   * What the shape check cannot see: a retirement age from the client's *Umur* (`usia pensiun − umur + 1` ≥ 1 year,
   * P0-1) — not asked on the retired path (P0-3); an income to analyse. **A report** (saved or a PDF) also needs the
   * living costs above 0 (UI-288, 14 Dec): with 0 the dana darurat and the pension read *Cukup*. The questions' live
   * *Bisa disisihkan* is still worked out while the box is empty.
   */
  private check(answers: FnaAnswers, report = false): void {
    const { client, pension, cashflow } = answers;
    const retired = client.job === 'retired';
    if (!retired && (pension.retireAge < client.age || pension.retireAge > FNA.RETIRE_AGE_MAX)) {
      throw new InvalidRequestException(FNA_REFUSALS.VALIDATION_FAILED.retireAge, { field: 'answers.pension.retireAge' });
    }
    if (cashflow.incomeMinor <= 0) {
      throw new InvalidRequestException(FNA_REFUSALS.VALIDATION_FAILED.income, { field: 'answers.cashflow.incomeMinor' });
    }
    if (report && cashflow.livingMinor <= 0) {
      throw new InvalidRequestException(FNA_REFUSALS.VALIDATION_FAILED.living, { field: 'answers.cashflow.livingMinor' });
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

  /** **A saved analysis reopened** — one saved before P19.44 read in P0's shape (ADR-0304 §6), never refused. */
  private async savedView(ctx: RequestContext, row: FnaRecordDocument): Promise<FnaSaved> {
    const answers = normaliseAnswers(row.answers);
    const plan = normalisePlan(row.plan ?? DEFAULT_PLAN);
    const worked = await this.work(ctx, answers, plan);
    return { ...worked, leadId: row.leadId, version: row.version, savedAt: row.savedAt.toISOString(), answers, plan };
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
