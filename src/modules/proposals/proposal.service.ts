import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import {
  DomainException, InvalidRequestException, NoMembershipException, NotFoundException, VersionConflictException,
} from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { localDayOf } from '@/common/time/local-day';
import {
  PROPOSAL, type ProductCurrency, type ProposalBox, type ProposalRefusalReason, type ProposalResumeStep, type ProposalStatus,
} from '@/domain/constants';
import { AuditService } from '@/modules/audit/audit.service';
import { goalKeyOf, type ItemCalc } from '@/modules/product-data/item-calculation';
import { PremiumCalculator } from '@/modules/product-data/premium-calculator.service';
import type { FixedAmount } from '@/modules/product-data/premium-engine';
import { PremiumQuoteService } from '@/modules/product-data/premium-quote.service';
import type { PackageSummary } from '@/modules/product-data/package-table';
import { RateTableService } from '@/modules/product-data/rate-table.service';
import { LeadRepository } from '@/modules/leads/lead.repository';
import type { LeadDocument } from '@/modules/leads/lead.schema';
import { KpmProductService, type OfficeShelfEntry } from '@/modules/products/kpm-product.service';
import { Product, type ProductDocument } from '@/modules/products/product.schema';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import {
  checkClientDetails, clientAfter, clientPrefillOf, detailsOf, type ClientInput, type ProposalClient,
} from './proposal-client';
import {
  clientWith, insuredAfter, insuredOfProposal, insuredPrefillOf, itemInsuredOf, sameInsured,
  type InsuredInput, type ProposalInsured,
} from './proposal-insured';
import { ProposalLinkSigner } from './proposal-link';
import { catalogOf, offeredToAgents, refusalOf, type CatalogProductView, type CatalogTableView } from './proposal-offer';
import { WITH_A_PRODUCT } from './proposal-readings';
import { clientAnswersView, sameClientAnswers, type LeadClientAnswers } from '@/modules/leads/lead-client-answers';
import {
  isPackageAnswer, NO_SELECTION, selectionAfter, withQuote, type ItemQuote, type QuoteSelection,
} from './proposal-quote';
import { proposalFileName } from './proposal-pdf.layout';
import {
  applyItemPatch, currencyOf, itemName, missingOf, newItem, perYearOf, planOf, settlePayTerm, totalPaidOf, totalsOf,
  type ItemPatch, type ItemSnapshot, type ProposalTotal, type ProposalYearTotal, type StoredItem,
} from './proposal-items';
import { ProposalRepository } from './proposal.repository';
import type { ProposalDocument } from './proposal.schema';
import { PROPOSAL_REFUSALS } from './proposals.messages';

/** One item, as every route answers it: what is stored, with what is derived from it. */
export interface ProposalItemView {
  itemId: string;
  productId: string;
  productCode: string;
  productVersion: number;
  /** The product's name (ADR-0255 §1). */
  name: string;
  plan: string | null;
  currency: ProductCurrency;
  snapshot: ItemSnapshot;
  insured: StoredItem['insured'];
  smoker: boolean | null;
  fieldValues: Record<string, string | number>;
  payTerm: string | null;
  payFrequency: StoredItem['payFrequency'];
  up: StoredItem['up'];
  premium: StoredItem['premium'];
  fixedField: StoredItem['fixedField'];
  rateTableVersionId: string | null;
  rateTableEffectiveFrom: string | null;
  calcNote: string | null;
  /** **What the card shows of its calculation** (P19.15-T1; ADR-0258 §5), or `null` on a typed (`manual`) item. */
  calc: ItemCalc | null;
  /** **The package calculation** (P19.38; ADR-0297 §6): the choices, the table's answer and its version — or `null`. */
  quote: ItemQuote | null;
  /** *Total dibayar* (§B.34), computed here and never on the screen. */
  totalPaid: { amountMinor: number; years: number } | null;
  choice: null;
}

/** The proposal, as every route answers it (the proposal spec, *The proposal, as every route answers it*). */
export interface ProposalView {
  id: string;
  version: number;
  leadId: string;
  leadDeleted: boolean;
  client: ProposalClient;
  /**
   * **② *Data*: the *Tertanggung*** (P19.38; ADR-0297 §4), as ② entered them; `null` until it is — on a draft made at ①,
   * and on a proposal made before P19.38, whose products each carry their own *Tertanggung* (ADR-0255 §2).
   */
  insured: ProposalInsured | null;
  /**
   * **What ② starts from** while `insured` is `null`: a proposal made before P19.38, its own client; else the lead's last
   * proposal's insured, the age today (Case 1).
   */
  prefill: ProposalInsured | null;
  showTotal: boolean;
  status: ProposalStatus;
  doneAt: string | null;
  firstDoneAt: string | null;
  /** The last *Kirim* (P19.38-T3; R2 *Send*): *Terkirim* while `status` is `done`. */
  sentAt: string | null;
  firstSentAt: string | null;
  /** Where a tap on it in *Proposal saya* opens it (R4): ② *Data*, ③ *Produk*, or its PDF. */
  resumeStep: ProposalResumeStep;
  /** `YYYY-MM-DD`, the KPM's calendar: the day of `doneAt`, else today. The PDF's date and its file name's (ADR-0222 §6). */
  date: string;
  /** **The PDF's file name**, `Proposal-{Nama klien}-{date}.pdf` (ADR-0222 §6): the one the screen saves it as. */
  fileName: string;
  items: ProposalItemView[];
  /** Per currency and per *Cara bayar* (ADR-0255 §7). */
  totals: ProposalTotal[];
  /** **③'s bar, per year** (P19.43-T1 AC-8): monthly × 12, plus yearly, per currency — worked out here (`perYearOf`). */
  perYear: ProposalYearTotal[];
  duplicatedFrom: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One line of *Riwayat*, and of the lead sheet's *Proposal* section (ADR-0221 §5; ADR-0257 §3). */
export interface ProposalRowView {
  id: string;
  version: number;
  client: { name: string };
  date: string;
  /** The PDF's file name on `date` (ADR-0222 §6): *Riwayat*'s *Unduh lagi* saves the file under it. */
  fileName: string;
  products: { name: string; plan: string | null }[];
  status: ProposalStatus;
  totals: ProposalTotal[];
  leadId: string;
  leadDeleted: boolean;
  /** P19.38-T3 (R4): the last *Kirim*, and where a tap resumes it. */
  sentAt: string | null;
  resumeStep: ProposalResumeStep;
  updatedAt: string;
}

export interface ProposalQuery {
  search?: string;
  status?: ProposalStatus;
  /** *Proposal saya*'s tab (R4): `draft` — not sent since its last change; `sent` — *Terkirim*. */
  box?: ProposalBox;
  leadId?: string;
  page?: number;
  pageSize?: number;
}

export interface ProposalSettingsPatch {
  expectedVersion: number;
  showTotal?: boolean;
  leadId?: string;
  client?: ClientInput;
  /** ② *Data* (P19.38-T2 AC-2). */
  insured?: InsuredInput;
}

/** **What `POST /proposals` may carry** (P19.38): the lead, and — from Simulasi premi's *Jadikan proposal* — the data and one product. */
export interface CreateProposalInput {
  client?: ClientInput;
  insured?: InsuredInput;
  items?: { productId: string; quote?: unknown }[];
  /** Where it was made: Simulasi premi's *Jadikan proposal* (R5) is audited as such. */
  from?: 'simulasi';
}

/** *Proposal saya*'s two tabs as a filter (R4): *Terkirim* is a finished proposal sent since; *Draf* every other. */
export function boxFilter(box: ProposalBox): Record<string, unknown> {
  return box === 'sent'
    ? { status: 'done', sentAt: { $ne: null } }
    : { $or: [{ status: 'draft' }, { sentAt: null }] };
}

/** **Where a proposal opens again** (R4): its PDF once finished; ③ once the insured is entered; else ②. */
export function resumeStepOf(doc: { status: ProposalStatus; insured?: unknown; client: { age: number | null; gender: unknown } }): ProposalResumeStep {
  if (doc.status === 'done') return 'pdf';
  return doc.insured || (doc.client.age !== null && doc.client.age !== undefined && doc.client.gender) ? 'product' : 'data';
}

/**
 * **The simple proposal: the agent's own record, saved on every change** (P19.7-T2; ADR-0221; ADR-0225 §6–§8;
 * the proposal spec).
 *
 * - **Owned by one membership and answered to nobody else.** Every route finds the proposal by its id **and its owner**,
 *   in the caller's office, so another member's — a leader's downline's included — another KPM's, a deleted one and an
 *   id that is nobody's are all `404 PROPOSAL_NOT_FOUND`, the same answer (ADR-0221 §2).
 * - **Every write is pinned** (`expectedVersion`) and made in one operation with the check (`ProposalRepository.writeAt`):
 *   a stale one is `409 VERSION_CONFLICT` and nothing is written (§3).
 * - **What is offered is one rule** (`proposal-offer.ts`), read off the office's shelf as the catalogue reads it
 *   (`KpmProductService.shelfOf`). Each item keeps a snapshot of its product, never refreshed (ADR-0225 §6).
 * - **No audit entry copies a name, an age or a premium** (§12): ids and counts only.
 * - **Nothing is sent and nothing is public** (§10): no notification, no token.
 */
@Injectable()
export class ProposalService {
  constructor(
    private readonly proposals: ProposalRepository,
    private readonly leads: LeadRepository,
    private readonly shelf: KpmProductService,
    private readonly days: TenantDay,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    /**
     * Read once, for one question: is a product that is not on the office's shelf **its own company's, deleted** — a
     * withdrawn product taken off the catalogue (ADR-0209 §10) — so the refusal says `withdrawn` rather than
     * `not_on_shelf` (ADR-0225 §7). Company-filtered, as `KpmProductService.productsOf` is; never written.
     */
    @InjectModel(Product.name) private readonly products: Model<ProductDocument>,
    /**
     * **The premium tables' calculation** (P19.15-T1; ADR-0258 §5): each item's amounts worked out with the version in
     * force on the KPM's day, on every write that touches it and on a draft re-opened after another version took effect.
     * Optional so a spec about something else builds the service without it: every product is then typed.
     */
    @Optional() private readonly calculator?: PremiumCalculator,
    /**
     * **The package calculation** (P19.38-T2; ADR-0296 §5, ADR-0297 §6): an item of a product whose table in force is in
     * the package format is priced by it. Optional, as the calculator is.
     */
    @Optional() private readonly quotes?: PremiumQuoteService,
    @Optional() config?: ConfigService,
    /** The versions in force, for the catalogue's *Tabel premi* and *Ketentuan* (P19.38-T2 AC-3). */
    @Optional() private readonly rateTables?: RateTableService,
  ) {
    const secret = config?.get<string>('JWT_ACCESS_SECRET') ?? '';
    this.links = secret.length >= 32 ? new ProposalLinkSigner(secret) : null;
    this.appOrigin = (config?.get<string>('APP_ORIGIN') ?? 'http://localhost:3000').replace(/\/+$/, '');
  }

  /** *Kirim*'s short link (ADR-0297 §7); `null` where the API runs without a signing secret (a spec). */
  private readonly links: ProposalLinkSigner | null;
  private readonly appOrigin: string;

  // ------------------------------------------------------------------------------------------------ reads

  /**
   * `GET /proposals`: *Riwayat* — the caller's own live proposals, newest change first (ADR-0221 §5). **`status=done`
   * orders by the last *Simpan PDF*** (`doneAt`, P19.11-T3 AC-7; UXQ3), so the lead sheet's one finished proposal is the
   * first row of `?leadId=…&status=done&pageSize=1`. A finished proposal's last change is that save, so *Riwayat*'s
   * *Selesai* filter reads in the same order as before.
   */
  async list(ctx: RequestContext, query: ProposalQuery = {}): Promise<{ rows: ProposalRowView[]; total: number; page: number; pageSize: number }> {
    const me = this.me(ctx);
    // P19.43-T3 AC-2 (ADR-0303 §4): no list shows a proposal without a product — none is saved since, 0086 removed the rest.
    const filter: Record<string, unknown> = { ownerMembershipId: me, ...WITH_A_PRODUCT };
    const all: Record<string, unknown>[] = [];
    if (query.status) filter.status = query.status;
    if (query.leadId) filter.leadId = query.leadId;
    // P19.38-T3 AC-1 (R4): *Proposal saya*'s tabs.
    if (query.box) all.push(boxFilter(query.box));
    if (query.search?.trim()) {
      // Escaped: a client's name is typed text, and `(` in a pattern is not a bracket.
      const needle = new RegExp(query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      all.push({ $or: [{ 'client.name': needle }, { 'items.snapshot.name': needle }, { 'items.snapshot.syariahName': needle }] });
    }
    if (all.length > 0) filter.$and = all;
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(Math.max(1, query.pageSize ?? PROPOSAL.LIST_PAGE_SIZE), PROPOSAL.LIST_PAGE_SIZE_MAX);
    const [total, rows, day] = await Promise.all([
      this.proposals.count(ctx, filter),
      this.proposals.find(ctx, filter, {
        sort: query.box === 'sent' ? { sentAt: -1, _id: -1 } : query.status === 'done' ? { doneAt: -1, _id: -1 } : { updatedAt: -1, _id: -1 },
        skip: (page - 1) * pageSize,
        limit: pageSize,
      }),
      this.days.for(ctx),
    ]);
    const live = await this.liveLeads(ctx, rows.map((row) => row.leadId));
    return {
      rows: rows.map((row) => {
        const date = localDayOf(row.status === 'done' && row.doneAt ? row.doneAt : row.updatedAt, day.timezone);
        return {
          id: String(row._id),
          version: row.version,
          client: { name: row.client.name },
          date,
          fileName: proposalFileName(row.client.name, row.status === 'done' && row.doneAt ? date : day.today).name,
          products: (row.items ?? []).map((item) => ({ name: itemName(item.snapshot), plan: planOf(item) })),
          status: row.status,
          totals: totalsOf(row.items ?? []),
          leadId: row.leadId,
          leadDeleted: !live.has(row.leadId),
          sentAt: row.sentAt ? row.sentAt.toISOString() : null,
          resumeStep: resumeStepOf(row),
          updatedAt: row.updatedAt.toISOString(),
        };
      }),
      total,
      page,
      pageSize,
    };
  }

  /** `GET /proposals/:proposalId`. */
  async read(ctx: RequestContext, id: string): Promise<ProposalView> {
    return this.answer(ctx, await this.refreshed(ctx, await this.owned(ctx, id)));
  }

  /**
   * `GET /proposals/catalog`: **what step 2 may add** (ADR-0225 §7; ADR-0255 §8; P19.14-T2 AC-2): every product on the
   * office's shelf on sale, a base, **each with `outOfAge` for this client's age** — listed and greyed, never hidden. A
   * KPM with nothing to offer gets an empty list, which the screen says in its own words — never an error.
   *
   * *Since P19.42-T2 AC-1 (ADR-0302 §3; OD-616):* **only products whose package table is in force on the office's day**
   * (`offeredToAgents`): Proposal ③ and Simulasi premi read this list, and a product without a table is no longer typed.
   */
  async catalog(ctx: RequestContext, age: number | null): Promise<{ products: CatalogProductView[] }> {
    this.me(ctx);
    const { companyId, entries } = await this.shelf.salesShelfOf(ctx);
    const products = catalogOf(entries, age, await this.tablesInForce(ctx, companyId));
    return { products: this.rateTables ? products.filter(offeredToAgents) : products };
  }

  // ------------------------------------------------------------------------------------------------ writes

  /**
   * **A draft with no product yet, for the specs alone — never routed** (P19.7-T2's `create`, kept as the fixture path the
   * service's specs fill in step by step). *Since P19.43-T3 AC-2 (ADR-0303 §4; §4.4 (2 Dec): "No empty drafts")* the API
   * saves no proposal without a product — `POST /proposals` is `start`, which refuses one — so nothing a person does
   * reaches this. The lead and the client are checked as `start` checks them: another member's or another KPM's lead
   * `404 NOT_FOUND` (*Lead*), a Recruit lead `400`, a client without an age or a gender `400`.
   */
  async create(ctx: RequestContext, leadId: string, client: ClientInput): Promise<ProposalView> {
    return this.open(ctx, leadId, { client }, false);
  }

  /**
   * **`POST /proposals`: a proposal is saved with its first product** (P19.43-T3 AC-2; ADR-0303 §4, superseding ADR-0297
   * §3's draft at ① *Lanjut* and the empty-draft reuse ADR-0241 §3 kept). ① *Klien* and ② *Data* save nothing; ③'s first
   * product sends the lead, ② and that product in one call, and the draft is written **once, with the product in it** —
   * priced and checked before anything is written, so a refused product (`422 PROPOSAL_PRODUCT_WITHDRAWN`, `no_table`
   * among them) leaves nothing behind. Without `items` it is `400 VALIDATION_FAILED`, `details.field: "items"`; more than
   * one, the same. Simulasi premi's *Jadikan proposal* (R5) is the same call. The lead's *Riwayat* gains *"Proposal dibuat
   * · <produk>"* (`LeadRepository.addNote`), and ② answered for *Diri sendiri* is kept on the lead (OD-618).
   */
  async start(ctx: RequestContext, leadId: string, input: CreateProposalInput = {}): Promise<ProposalView> {
    if ((input.items ?? []).length === 0) {
      throw new InvalidRequestException(PROPOSAL_REFUSALS.VALIDATION_FAILED.needsProduct, { field: 'items' });
    }
    return this.open(ctx, leadId, input, true);
  }

  /** `start`, and the specs' `create`: the lead checked, the client and ② laid down, the first product priced, one write. */
  private async open(ctx: RequestContext, leadId: string, input: CreateProposalInput, routed: boolean): Promise<ProposalView> {
    const me = this.me(ctx);
    const lead = await this.salesLead(ctx, me, leadId);
    const day = await this.days.for(ctx);
    const wanted = input.items ?? [];
    if (wanted.length > 1) {
      throw new InvalidRequestException(PROPOSAL_REFUSALS.VALIDATION_FAILED.tooManyItemsAtOnce, { field: 'items' });
    }
    // P19.38-T2 AC-2 (ADR-0297 §4): ② *Data* comes with the draft — ③'s first product, Simulasi premi's *Jadikan proposal*.
    const insured = input.insured !== undefined ? insuredAfter(null, input.insured, day.today) : null;
    if (wanted.length > 0 && insured === null && input.client === undefined) {
      throw new InvalidRequestException(PROPOSAL_REFUSALS.VALIDATION_FAILED.insuredNeedsAgeAndGender, { field: 'insured' });
    }
    const sent = input.client as Record<string, unknown> | undefined;
    const detailsOnly = insured !== null && sent !== undefined && sent !== null && typeof sent === 'object'
      && sent.age === undefined && sent.gender === undefined;
    let client: ProposalClient = detailsOnly
      // P19.43 (ADR-0297 §4; OD-567): ② with *+ Detail klien* — the policy holder's details, the age and gender ②'s.
      ? { name: lead.name, age: null, ageSetOn: null, gender: null, details: sent!.details === undefined ? detailsOf(null) : checkClientDetails(sent!.details) }
      : input.client !== undefined
        ? clientAfter(null, input.client, lead.name, day.today)
        : { name: lead.name, age: null, ageSetOn: null, gender: null, details: detailsOf((await this.lastOf(ctx, me, leadId, null))?.client.details) };
    if (insured) client = clientWith(client, insured);
    const items: StoredItem[] = wanted.length > 0
      ? [await this.itemFor(ctx, { items: [], insured, client }, wanted[0].productId, wanted[0].quote)]
      : [];
    const doc = await this.proposals.create(ctx, {
      ownerMembershipId: me,
      leadId,
      client,
      insured,
      showTotal: false,
      status: 'draft',
      doneAt: null,
      firstDoneAt: null,
      firstDoneProducts: [],
      sentAt: null,
      firstSentAt: null,
      items,
      duplicatedFrom: null,
      version: 1,
      createdBy: me,
      updatedBy: me,
    } as Partial<ProposalDocument>);
    await this.record(ctx, 'proposal.created', String(doc._id), {
      leadId, items: items.length, ...(input.from ? { from: input.from } : {}), ...(routed ? {} : { fixture: true }),
    });
    if (items.length > 0) await this.noteMade(ctx, doc);
    // ② started from the lead's own answers (OD-635): only what the agent changed from them is written back.
    if (insured) await this.shareWithLead(ctx, leadId, me, insured, await this.leadAnswersPrefill(ctx, leadId, me, day.today));
    return this.answer(ctx, doc, false);
  }

  /**
   * `PATCH /proposals/:proposalId`: *Tampilkan total*, and step 1 — the lead and the client (ADR-0221 §3; ADR-0254 §2).
   *
   * - **A `leadId` takes that lead's name**, the same lead or another of the caller's own Sales leads.
   * - **`client` lays the age, the gender and the details over what is stored** — never onto the lead.
   * - **A change of the client's age removes the items whose entry ages it leaves**, in the same write, and answers
   *   their ids (`removedItemIds`): the screen asked first. **Each client-insured item's pay term is held to the new age**,
   *   moving to the longest it allows (ADR-0255 §2).
   */
  async update(ctx: RequestContext, id: string, body: ProposalSettingsPatch): Promise<ProposalView & { removedItemIds: string[] }> {
    const me = this.me(ctx);
    const doc = await this.pinned(ctx, id, body.expectedVersion);
    const set: Record<string, unknown> = {};
    const changed: string[] = [];
    let items: StoredItem[] = [...(doc.items ?? [])];

    if (body.showTotal !== undefined && body.showTotal !== doc.showTotal) {
      set.showTotal = body.showTotal;
      changed.push('showTotal');
    }
    let name = doc.client.name;
    if (body.leadId !== undefined) {
      name = (await this.salesLead(ctx, me, body.leadId)).name;
      set.leadId = body.leadId;
      changed.push('leadId');
      // P19.38 (ADR-0297 §4): another lead keeps ② — the name follows the lead.
      if (body.client === undefined) set.client = { ...doc.client, name };
    }
    let removedItemIds: string[] = [];
    const client0 = body.client as Record<string, unknown> | undefined;
    if (client0 !== undefined && client0 !== null && typeof client0 === 'object'
      && client0.age === undefined && client0.gender === undefined && client0.details !== undefined) {
      /*
       * P19.38 (ADR-0297 §4; OD-567): *Detail klien* alone, under ② — the policy holder's, whose own age is not asked
       * where somebody else is insured, so it is laid over the client as it is.
       */
      const current = (set.client as ProposalClient | undefined) ?? doc.client;
      const next: ProposalClient = { ...current, details: checkClientDetails(client0.details) };
      if (!sameClient(doc.client, next)) {
        set.client = next;
        changed.push('client');
      }
    } else if (body.client !== undefined) {
      const day = await this.days.for(ctx);
      const client = clientAfter(doc.client, body.client ?? {}, name, day.today);
      if (!sameClient(doc.client, client)) {
        set.client = client;
        changed.push('client');
      }
      if (client.age !== doc.client.age && items.length > 0) {
        const { entries } = await this.shelf.salesShelfOf(ctx);
        const fits = (item: StoredItem) => {
          const entry = entries.find((e) => String(e.product._id) === item.productId);
          return entry !== undefined && refusalOf(entry, client.age) === null;
        };
        removedItemIds = items.filter((item) => !fits(item)).map((item) => item.itemId);
        // P19.43-T3 AC-2 (ADR-0303 §4): an age that would leave no product is refused, and nothing is written.
        if (removedItemIds.length === items.length) {
          throw new InvalidRequestException(PROPOSAL_REFUSALS.VALIDATION_FAILED.lastProduct, { field: 'client.age' });
        }
        items = items.filter(fits).map((item) => settlePayTerm(item, client.age));
        set.items = items;
      }
      // P19.15-T1 (ADR-0258 §5): a *Klien* item is priced by the client's age and gender — calculated again.
      if ((client.age !== doc.client.age || client.gender !== doc.client.gender) && items.length > 0 && this.calculator) {
        const day = (await this.days.for(ctx)).today;
        items = await Promise.all(items.map((item) => (item.insured.relation === 'client'
          ? this.calculator!.calculate(item, { clientAge: client.age, clientGender: client.gender }, day)
          : item)));
        set.items = items;
      }
    }

    /*
     * P19.38-T2 AC-2, AC-4 (ADR-0297 §4, §6): ② *Data*. The insured is the proposal's, every product priced for them; a
     * change of age, gender, *Merokok* or *Tertanggung* **prices every product again and clears none** (R2: *"going back
     * never clears later steps: product cards keep their choices and recalculate"*) — an age a table has no row for
     * reads `age_outside` on its card.
     */
    let insuredBefore: ProposalInsured | null = null;
    if (body.insured !== undefined) {
      const day = await this.days.for(ctx);
      const before = insuredOfProposal({ insured: doc.insured, client: (set.client as ProposalClient | undefined) ?? doc.client });
      insuredBefore = before;
      const insured = insuredAfter(doc.insured ?? null, body.insured, day.today);
      if (!sameInsured(doc.insured ?? null, insured)) {
        set.insured = insured;
        changed.push('insured');
      }
      const client = clientWith((set.client as ProposalClient | undefined) ?? doc.client, insured);
      if (!sameClient(doc.client, client)) set.client = client;
      if (items.length > 0 && !sameInsured(before, insured)) {
        const company = await this.companyOf(ctx);
        items = await Promise.all(items.map((item) => this.priced(ctx, company, insured, { ...item, insured: itemInsuredOf(insured) },
          item.quote ? item.quote.asked : undefined, {})));
        set.items = items;
      }
    }

    const written = await this.write(ctx, doc, { ...set, status: 'draft' });
    await this.record(ctx, 'proposal.updated', id, { fields: changed, removedItems: removedItemIds.length });
    if (set.insured) await this.shareWithLead(ctx, written.leadId, me, set.insured as ProposalInsured, insuredBefore);
    return { ...(await this.answer(ctx, written)), removedItemIds };
  }

  /**
   * `POST /proposals/:proposalId/items`: **adds a product** (ADR-0221 §3; ADR-0225 §6, §7; ADR-0255 §2), with its
   * snapshot, every `chips` field preselected, the `derived` one worked out, the product's own *Tertanggung*, its default
   * pay term the client's age allows and *Cara bayar* *Bulanan* where offered. A product already in, or a sixth, is
   * `400`; one not offered — the client outside its entry ages among them — `422 PROPOSAL_PRODUCT_WITHDRAWN` with the
   * reason.
   */
  async addItem(ctx: RequestContext, id: string, expectedVersion: number, productId: string, quote?: unknown): Promise<ProposalView> {
    const doc = await this.pinned(ctx, id, expectedVersion);
    const items = doc.items ?? [];
    const item = await this.itemFor(ctx, { items, insured: doc.insured ?? null, client: doc.client }, productId, quote);
    const written = await this.write(ctx, doc, { items: [...items, item], status: 'draft' });
    await this.record(ctx, 'proposal.updated', id, { fields: ['items'], added: item.productId, items: items.length + 1 });
    // A specs' draft (`create`) is first saved with its first product: *Proposal dibuat* then (ADR-0303 §5).
    if (items.length === 0) await this.noteMade(ctx, written);
    return this.answer(ctx, written);
  }

  /**
   * **A product made into an item for a proposal, or refused** (ADR-0225 §6; ADR-0255 §2; P19.38; P19.42-T2 AC-1): a
   * product already in, or a sixth, `400`; one not offered — the insured outside its entry ages, or no package table in
   * force (`no_table`) among them — `422 PROPOSAL_PRODUCT_WITHDRAWN`; else its snapshot priced for the insured. **Nothing
   * is written here**, so `start` prices its first product before the draft exists (P19.43-T3 AC-2).
   */
  private async itemFor(
    ctx: RequestContext, held: { items: readonly StoredItem[]; insured: ProposalInsured | null; client: ProposalClient },
    productId: string, quote?: unknown,
  ): Promise<StoredItem> {
    // P19.38 (ADR-0297 §6): a selection carried over — *Urungkan*, *Jadikan proposal* — checked before anything is read.
    const asked = quote === undefined ? undefined : selectionAfter(NO_SELECTION, quote);
    const items = held.items;
    if (items.some((item) => item.productId === productId)) {
      throw new InvalidRequestException(PROPOSAL_REFUSALS.VALIDATION_FAILED.alreadyAdded, { field: 'productId' });
    }
    if (items.length >= PROPOSAL.ITEMS_MAX) {
      throw new InvalidRequestException(PROPOSAL_REFUSALS.VALIDATION_FAILED.tooManyItems({ max: PROPOSAL.ITEMS_MAX }), { field: 'productId' });
    }
    const { companyId, entries } = await this.shelf.salesShelfOf(ctx);
    const entry = entries.find((e) => String(e.product._id) === productId);
    const stored = held.insured;
    let reason = entry ? refusalOf(entry, stored?.age ?? held.client.age) : await this.offShelf(companyId, productId);
    // P19.42-T2 AC-1 (OD-616): a product with no package table in force is refused here as on the screen — not typed.
    if (reason === null && !(await this.packageTableInForce(ctx, productId))) reason = 'no_table';
    if (reason !== null) {
      throw new DomainException(
        ErrorCode.PROPOSAL_PRODUCT_WITHDRAWN,
        PROPOSAL_REFUSALS.PROPOSAL_PRODUCT_WITHDRAWN.notOffered({ reason }),
        HttpStatus.UNPROCESSABLE_ENTITY,
        { reason },
      );
    }
    const { product, view } = entry as OfficeShelfEntry;
    const made = newItem(new Types.ObjectId().toHexString(), product, view.displayName.value, stored?.age ?? held.client.age);
    /*
     * P19.38 (ADR-0297 §6): priced for the proposal's insured — a package table at once (its one-value choices made,
     * the rest greyed or asked), else, P19.15-T1, a template-format table once an amount is typed, else typed. A
     * proposal made before ② existed keeps each product's own *Tertanggung* (ADR-0255 §2): priced for the client only
     * where the product insures the client.
     */
    const insured = stored ?? (made.insured.relation === 'client' ? insuredOfProposal(held) : null);
    return this.priced(ctx, companyId, insured, stored ? { ...made, insured: itemInsuredOf(stored) } : made, asked, {});
  }

  /** ***"Proposal dibuat · <produk>"*** in the lead's *Riwayat* (P19.43-T3 AC-4; ADR-0303 §5): when it is first saved. */
  private async noteMade(ctx: RequestContext, doc: ProposalDocument): Promise<void> {
    await this.leads.addNote(ctx, doc.leadId, {
      kind: 'proposal_made', at: this.clock.now(), byMembershipId: doc.ownerMembershipId, proposalId: String(doc._id),
      products: (doc.items ?? []).map((item) => itemName(item.snapshot)),
    });
  }

  /**
   * `PATCH /proposals/:proposalId/items/:itemId`: *Tertanggung*, the fields, *Merokok?*, the pay term, *Cara bayar*, the
   * sum assured and the premium, each checked against the item's own snapshot (ADR-0255 §2).
   */
  async updateItem(ctx: RequestContext, id: string, itemId: string, expectedVersion: number, patch: ItemPatch): Promise<ProposalView> {
    const doc = await this.pinned(ctx, id, expectedVersion);
    const items = [...(doc.items ?? [])];
    const at = this.itemAt(items, itemId);
    const before = items[at];
    /*
     * P19.38-T2 AC-3 (ADR-0297 §6): **a package item takes its choices only** — *Jenis*, *Plan*, *Ownrisk*, the UP,
     * *Masa bayar*, *Cara bayar* — and the table prices them; its insured is ② *Data*'s. A product with no package table
     * takes no choices (`400`): its premium is typed.
     */
    if (patch.quote !== undefined) {
      const others = (['insured', 'fieldValues', 'smoker', 'payTerm', 'payFrequency', 'up', 'premium'] as const).find((key) => patch[key] !== undefined);
      if (others) throw new InvalidRequestException(PROPOSAL_REFUSALS.VALIDATION_FAILED.quoteShape({ field: others }), { field: others });
      const asked = selectionAfter(before.quote?.asked ?? NO_SELECTION, patch.quote);
      const insured = insuredOfProposal(doc);
      if (!insured) {
        throw new InvalidRequestException(PROPOSAL_REFUSALS.VALIDATION_FAILED.insuredNeedsAgeAndGender, { field: 'insured' });
      }
      const priced = await this.priced(ctx, await this.companyOf(ctx), insured, before, asked, {}, true);
      items[at] = priced;
      const written = await this.write(ctx, doc, { items, status: 'draft' });
      await this.record(ctx, 'proposal.updated', id, { fields: (['quote'] as const).map((f) => `items.${f}`), itemId });
      return this.answer(ctx, written);
    }
    if (before.quote) {
      const sent = (['insured', 'fieldValues', 'smoker', 'payTerm', 'payFrequency', 'up', 'premium'] as const).find((key) => patch[key] !== undefined);
      if (sent) throw new InvalidRequestException(PROPOSAL_REFUSALS.VALIDATION_FAILED.quoteShape({ field: sent }), { field: sent });
    }
    const applied = applyItemPatch(before, patch, doc.client.age);
    /*
     * P19.15-T1 AC-5 (ADR-0258 §5): **the server calculates on every save**, so the rates never leave it. The amount just
     * typed becomes the fixed one — the UP, the premium, or the goal's field — and a change of *Cara bayar* keeps the UP.
     */
    const goalKey = goalKeyOf(before.snapshot);
    const typed: FixedAmount | undefined = patch.up !== undefined ? 'up' : patch.premium !== undefined ? 'premium'
      : goalKey !== null && patch.fieldValues !== undefined && goalKey in patch.fieldValues ? 'goal' : undefined;
    items[at] = await this.calculated(ctx, doc, applied, {
      typed, frequencyChanged: applied.payFrequency !== before.payFrequency, touched: true,
    });
    const written = await this.write(ctx, doc, { items, status: 'draft' });
    const fields = (['insured', 'fieldValues', 'smoker', 'payTerm', 'payFrequency', 'up', 'premium'] as const)
      .filter((key) => patch[key] !== undefined);
    await this.record(ctx, 'proposal.updated', id, { fields: fields.map((f) => `items.${f}`), itemId });
    return this.answer(ctx, written);
  }

  /** `DELETE /proposals/:proposalId/items/:itemId`. */
  async removeItem(ctx: RequestContext, id: string, itemId: string, expectedVersion: number): Promise<ProposalView> {
    const doc = await this.pinned(ctx, id, expectedVersion);
    const items = [...(doc.items ?? [])];
    const at = this.itemAt(items, itemId);
    // P19.43-T3 AC-2 (ADR-0303 §4): a proposal keeps a product — ③'s ⇄ swaps the last one (add, then remove).
    if (items.length === 1) throw new InvalidRequestException(PROPOSAL_REFUSALS.VALIDATION_FAILED.lastProduct, { field: 'itemId' });
    items.splice(at, 1);
    const written = await this.write(ctx, doc, { items, status: 'draft' });
    await this.record(ctx, 'proposal.updated', id, { fields: ['items'], removed: itemId, items: items.length });
    return this.answer(ctx, written);
  }

  /**
   * `POST /proposals/:proposalId/done`: ***Simpan PDF*'s first half** (ADR-0221 §4; T2 AC-11; T3 calls it from step 3).
   *
   * - **It needs a complete proposal** — a product at least; each premium above zero; a name and an age for anyone but
   *   *Klien*; a value for every `chips` and `derived` field; a pay term where the product has any — else `422
   *   PROPOSAL_INCOMPLETE`, `details.items` naming each gap.
   * - **Every product still offered**, else `422 PROPOSAL_PRODUCT_WITHDRAWN`, `details.itemIds`.
   * - **It writes `status: 'done'` and `doneAt`**, and the first time only `firstDoneAt` and `firstDoneProducts` — the
   *   lead's *"Proposal dibuat · …"* note and `PROPOSALS_MADE` read those, and nothing is written to the lead.
   */
  async done(ctx: RequestContext, id: string, expectedVersion: number): Promise<ProposalView> {
    return this.answer(ctx, await this.finish(ctx, await this.pinned(ctx, id, expectedVersion), expectedVersion));
  }

  /**
   * `POST /proposals/:proposalId/send`: ***Kirim*** (P19.38-T3 AC-2; ADR-0297 §7; R2 *Send*) — the proposal moves to
   * ***Terkirim***. A draft is finished first, by *Simpan PDF*'s own checks (`422 PROPOSAL_INCOMPLETE`,
   * `PROPOSAL_PRODUCT_WITHDRAWN`); **a proposal already finished is sent as it is** — *Kirim ulang* of an old one whose
   * product was since switched off works (Case 12). `link: true` — the phone cannot share the file — also answers the
   * short link for the WhatsApp message, alive `PROPOSAL_LINK.DAYS` days. Nothing is sent by AgencyBoost: the agent's
   * own WhatsApp carries it.
   */
  async send(
    ctx: RequestContext, id: string, expectedVersion: number, opts: { link?: boolean } = {},
  ): Promise<ProposalView & { link: { url: string; expiresAt: string } | null }> {
    const pinned = await this.pinned(ctx, id, expectedVersion);
    const doc = pinned.status === 'done' ? pinned : await this.finish(ctx, pinned, expectedVersion);
    const now = this.clock.now();
    const set: Record<string, unknown> = { sentAt: now };
    if (!doc.firstSentAt) set.firstSentAt = now;
    const written = await this.write(ctx, doc, set);
    let link: { url: string; expiresAt: string } | null = null;
    if (opts.link) {
      if (!this.links || !written.doneAt) throw new Error('The proposal link has no signing secret.');
      const made = this.links.sign({ kpmId: written.kpmId, proposalId: String(written._id), doneAt: written.doneAt }, now);
      link = { url: `${this.appOrigin}/p/${made.token}`, expiresAt: made.expiresAt.toISOString() };
    }
    await this.record(ctx, 'proposal.sent', id, { items: (doc.items ?? []).length, first: !doc.firstSentAt, link: link !== null });
    // P19.43-T3 AC-4 (ADR-0303 §5): every *Kirim* is a line in the lead's *Riwayat*, *Kirim ulang* included.
    await this.leads.addNote(ctx, written.leadId, {
      kind: 'proposal_sent', at: now, byMembershipId: written.ownerMembershipId, proposalId: id,
    });
    return { ...(await this.answer(ctx, written)), link };
  }

  /**
   * **A proposal a short link names, as its owner reads it** (ADR-0297 §7), for the PDF: the link whole and alive, the
   * office in it (the read is scoped by it), the proposal live, *Terkirim*, and finished at the moment the link was made.
   * Anything else is `null` — the route answers one sentence for all of them.
   */
  async linked(token: string): Promise<{ kpmId: string; proposalId: string; ownerMembershipId: string } | null> {
    const claims = this.links?.open(token, this.clock.now()) ?? null;
    if (!claims) return null;
    const scoped = RequestContext.forJob(claims.kpmId, 'proposal-link');
    const doc = await this.proposals.findOne(scoped, { _id: claims.proposalId, status: 'done', sentAt: { $ne: null } });
    if (!doc || !doc.doneAt || doc.doneAt.getTime() !== claims.doneAtMs) return null;
    return { kpmId: claims.kpmId, proposalId: claims.proposalId, ownerMembershipId: doc.ownerMembershipId };
  }

  /** *Simpan PDF*'s checks and write, for `done` and for a draft's *Kirim*. */
  private async finish(ctx: RequestContext, pinned: ProposalDocument, expectedVersion: number): Promise<ProposalDocument> {
    /*
     * P19.15-T1 AC-6: **stale numbers never print.** Where another version took effect since the draft was read, it is
     * calculated again and written, and the save is a `409` — the screen reads the draft again and shows *"Premi
     * diperbarui ke tarif {date}"* before anyone saves it.
     */
    const doc = await this.refreshed(ctx, pinned);
    if (doc.version !== pinned.version) throw new VersionConflictException(expectedVersion, doc.version);
    const items = doc.items ?? [];
    if (items.length === 0) {
      throw new DomainException(
        ErrorCode.PROPOSAL_INCOMPLETE, PROPOSAL_REFUSALS.PROPOSAL_INCOMPLETE.noProduct, HttpStatus.UNPROCESSABLE_ENTITY, { items: [] },
      );
    }
    const gaps = items.map((item) => ({ itemId: item.itemId, missing: missingOf(item) })).filter((gap) => gap.missing.length > 0);
    if (gaps.length > 0) {
      throw new DomainException(
        ErrorCode.PROPOSAL_INCOMPLETE, PROPOSAL_REFUSALS.PROPOSAL_INCOMPLETE.fillGaps, HttpStatus.UNPROCESSABLE_ENTITY, { items: gaps },
      );
    }
    const { entries } = await this.shelf.salesShelfOf(ctx);
    const insuredAge = insuredOfProposal(doc)?.age ?? doc.client.age;
    const unoffered = items.filter((item) => {
      const entry = entries.find((e) => String(e.product._id) === item.productId);
      return !entry || refusalOf(entry, insuredAge) !== null;
    }).map((item) => item.itemId);
    if (unoffered.length > 0) {
      throw new DomainException(
        ErrorCode.PROPOSAL_PRODUCT_WITHDRAWN,
        PROPOSAL_REFUSALS.PROPOSAL_PRODUCT_WITHDRAWN.noLongerOffered({ count: unoffered.length }),
        HttpStatus.UNPROCESSABLE_ENTITY,
        { itemIds: unoffered },
      );
    }
    /*
     * P19.38 (ADR-0297 §7): **every finish moves `doneAt` on** — by a millisecond where the clock has not — so a short link
     * made for the PDF finished before never opens the one finished after an edit.
     */
    const clock = this.clock.now();
    const now = doc.doneAt && doc.doneAt.getTime() >= clock.getTime() ? new Date(doc.doneAt.getTime() + 1) : clock;
    const set: Record<string, unknown> = { status: 'done', doneAt: now };
    if (!doc.firstDoneAt) {
      set.firstDoneAt = now;
      set.firstDoneProducts = items.map((item) => itemName(item.snapshot));
    }
    const written = await this.write(ctx, doc, set);
    await this.record(ctx, 'proposal.done', String(doc._id), { items: items.length, first: !doc.firstDoneAt });
    return written;
  }

  /**
   * `POST /proposals/:proposalId/duplicate`: **a new *Draf* for the same lead** (ADR-0221 §5; ADR-0254 §4): the lead's
   * name again, the source's client with the age moved up by the years since it was entered, the items copied with their
   * snapshots and values — each pay term held to the age — and any product no longer offered left out
   * (`droppedProductIds`). A deleted lead's proposal is `404 NOT_FOUND` (*Lead*).
   */
  async duplicate(ctx: RequestContext, id: string): Promise<ProposalView & { droppedProductIds: string[] }> {
    const me = this.me(ctx);
    const source = await this.owned(ctx, id);
    const lead = await this.ownLead(ctx, me, source.leadId);
    const day = await this.days.for(ctx);
    const prefill = clientPrefillOf(source.client, day.today);
    // P19.38: a copy made before ② was entered has no client age yet — it is copied as it is.
    let client: ProposalClient = source.client.age !== null && source.client.gender
      ? clientAfter(null, prefill, lead.name, day.today)
      : { ...source.client, name: lead.name, details: detailsOf(source.client.details) };
    const sourceInsured = insuredOfProposal(source);
    const insured = sourceInsured ? insuredPrefillOf(sourceInsured, day.today) : null;
    if (insured) client = clientWith(client, insured);
    const insuredAge = insured?.age ?? client.age;
    const { companyId, entries } = await this.shelf.salesShelfOf(ctx);
    const kept: StoredItem[] = [];
    const droppedProductIds: string[] = [];
    for (const item of source.items ?? []) {
      const entry = entries.find((e) => String(e.product._id) === item.productId);
      // P19.42-T2 AC-1 (OD-616): a copy is a new proposal — a product with no package table in force is left out too.
      if (entry && refusalOf(entry, insuredAge) === null && await this.packageTableInForce(ctx, item.productId)) {
        const copy = settlePayTerm({ ...item, itemId: new Types.ObjectId().toHexString() }, client.age);
        // P19.15-T1: a new draft calculates with today's version, never the source's (ADR-0258 §5); P19.38 a package
        // item is priced again with the choices it asked.
        kept.push(await this.priced(ctx, companyId, insured, insured ? { ...copy, insured: itemInsuredOf(insured) } : copy,
          item.quote ? item.quote.asked : undefined, {}));
      } else {
        droppedProductIds.push(item.productId);
      }
    }
    // P19.43-T3 AC-2 (ADR-0303 §4): a copy is saved only with a product — nothing left to copy is refused, nothing written.
    if (kept.length === 0) {
      throw new DomainException(
        ErrorCode.PROPOSAL_PRODUCT_WITHDRAWN, PROPOSAL_REFUSALS.PROPOSAL_PRODUCT_WITHDRAWN.noneLeftToCopy,
        HttpStatus.UNPROCESSABLE_ENTITY, { productIds: droppedProductIds },
      );
    }
    const created = await this.proposals.create(ctx, {
      ownerMembershipId: me,
      leadId: source.leadId,
      client,
      insured: source.insured ? insured : null,
      showTotal: source.showTotal,
      status: 'draft',
      doneAt: null,
      firstDoneAt: null,
      firstDoneProducts: [],
      sentAt: null,
      firstSentAt: null,
      items: kept,
      duplicatedFrom: String(source._id),
      version: 1,
      createdBy: me,
      updatedBy: me,
    } as Partial<ProposalDocument>);
    await this.record(ctx, 'proposal.created', String(created._id), {
      leadId: source.leadId, duplicatedFrom: String(source._id), items: kept.length, dropped: droppedProductIds.length,
    });
    await this.noteMade(ctx, created);
    return { ...(await this.answer(ctx, created, false)), droppedProductIds };
  }

  /**
   * `DELETE /proposals/:proposalId`: **soft** (`deletedAt`, `deletedBy`; invariant §6). It leaves *Riwayat*, the lead's
   * pill and its *Proposal* section; the lead's *"Proposal dibuat"* note stays, unlinked.
   */
  async remove(ctx: RequestContext, id: string, expectedVersion: number): Promise<void> {
    const doc = await this.pinned(ctx, id, expectedVersion);
    await this.write(ctx, doc, { deletedAt: this.clock.now(), deletedBy: ctx.membershipId });
    await this.record(ctx, 'proposal.deleted', id, { items: (doc.items ?? []).length });
  }

  // ------------------------------------------------------------------------------------------------ internals

  /**
   * **An item priced for the insured** (P19.38; ADR-0297 §6): by the product's package table in force today where it
   * has one (`PremiumQuoteService.quoteFor`, ADR-0296 §5) — the selection asked, else the one the item asked before —
   * else as P19.15 prices it (a template-format table once an amount is typed), else typed. `strict`: the card asked
   * for a package choice, so a product without a package table is `400` — its premium is typed instead.
   */
  private async priced(
    ctx: RequestContext, companyId: string | null, insured: ProposalInsured | null, item: StoredItem,
    asked: QuoteSelection | undefined, opts: Parameters<PremiumCalculator['calculate']>[3], strict = false,
  ): Promise<StoredItem> {
    if (this.quotes && companyId && insured) {
      const selection = asked ?? item.quote?.asked ?? NO_SELECTION;
      const day = (await this.days.for(ctx)).today;
      const view = await this.quotes.quoteFor(companyId, item.productId, {
        ...selection, age: insured.age, gender: insured.gender, smoker: insured.smoker,
      }, { day });
      if (isPackageAnswer(view)) return withQuote({ ...item, smoker: insured.smoker }, selection, view, insured.age);
      if (strict) throw new InvalidRequestException(PROPOSAL_REFUSALS.VALIDATION_FAILED.noPremiumTable, { field: 'quote' });
      if (item.quote) {
        // Its table is gone (turned off, none in force): the choices stay, the premium is typed from here on.
        item = { ...item, quote: null, premium: null, up: null, rateTableVersionId: null, rateTableEffectiveFrom: null, fixedField: 'none' };
      }
    }
    const client = insured
      ? { age: insured.relation === 'client' ? insured.age : null, gender: insured.relation === 'client' ? insured.gender : null }
      : null;
    if (!this.calculator) return item;
    const day = (await this.days.for(ctx)).today;
    return this.calculator.calculate(item, {
      clientAge: client?.age ?? null, clientGender: client?.gender ?? null,
    }, day, opts);
  }

  /**
   * **Each product's premium table in force on the office's day** (P19.38-T2 AC-3): one read of the company's versions,
   * the state worked out as the product page works it out (`RateTableService.statusOf`).
   */
  private async tablesInForce(ctx: RequestContext, companyId: string): Promise<Map<string, CatalogTableView>> {
    const out = new Map<string, CatalogTableView>();
    if (!this.rateTables) return out;
    const today = (await this.days.for(ctx)).today;
    const versions = await this.rateTables.versionsOfCompany(companyId);
    const byProduct = new Map<string, typeof versions>();
    for (const v of versions) byProduct.set(String(v.productId), [...(byProduct.get(String(v.productId)) ?? []), v]);
    for (const [productId, siblings] of byProduct) {
      const active = siblings.find((v) => this.rateTables!.statusOf(v, today, siblings) === 'active');
      if (!active) continue;
      const summary = active.format === 'package' ? (active.packageSummary as unknown as PackageSummary | null) : null;
      out.set(productId, {
        id: String(active._id),
        version: active.version,
        effectiveFrom: active.effectiveFrom,
        format: active.format === 'package' ? 'package' : 'template',
        ages: summary?.ages ?? null,
        ups: summary && summary.ups.length > 0 ? { min: summary.ups[0], max: summary.ups[summary.ups.length - 1] } : null,
        smokerRated: summary ? summary.smokerRated : null,
        kind: summary?.kind ?? null,
      });
    }
    return out;
  }

  /**
   * **② *Data* answered for *Diri sendiri*, kept on the lead** (P19.42-T4 AC-3; ADR-0302 §6; OD-618; §3 (2 Dec):
   * *"Answering in one fills in the other"*): the age with its day or the date of birth, the gender and *Merokok*, as the
   * client's answers the Financial Needs Analysis reads — the latest wins. **An insured who is not the lead writes nothing
   * to the lead**; the proposal keeps its own insured either way (the 11 Nov rule). The owner's own lead only, scoped;
   * no lead `version` moves.
   */
  private async shareWithLead(
    ctx: RequestContext, leadId: string, owner: string, insured: ProposalInsured, before: ProposalInsured | null,
  ): Promise<void> {
    if (insured.relation !== 'client') return;
    const lead = await this.leads.findOne(ctx, { _id: leadId, ownerMembershipId: owner, deletedAt: null });
    if (!lead) return;
    const stored = lead.clientAnswers ?? null;
    /*
     * **Only what ② changed** (OD-618, OD-624: *"the latest answer wins"*, per answer): against what ② started from —
     * the proposal's insured before this write, or the lead's own answers for a new one — the age (with its day or birth
     * date), the gender and *Merokok* each written only where ② changed it. An answer the Financial Needs Analysis gave
     * since ② was drawn is kept: changing the age alone never takes back a newer *Merokok*. With nothing stored, or ② for
     * somebody else before, every answer is ②'s.
     */
    const fresh = stored === null || before === null || before.relation !== 'client';
    const ageChanged = fresh || before!.age !== insured.age || (before!.birthDate ?? null) !== (insured.birthDate ?? null);
    const genderChanged = fresh || before!.gender !== insured.gender;
    const smokerChanged = fresh || (before!.smoker ?? false) !== insured.smoker;
    if (!ageChanged && !genderChanged && !smokerChanged) return;
    const next: LeadClientAnswers = {
      age: ageChanged ? insured.age : stored!.age,
      ageSetOn: ageChanged ? insured.ageSetOn || null : stored!.ageSetOn,
      birthDate: ageChanged ? insured.birthDate ?? null : stored!.birthDate,
      gender: genderChanged ? insured.gender : stored!.gender,
      smoker: smokerChanged ? insured.smoker : stored!.smoker,
      // *Tentang klien*'s other four are the analysis' alone (R2, 14 Dec): ② keeps what is stored.
      married: stored?.married ?? null, children: stored?.children ?? null, job: stored?.job ?? null, dependants: stored?.dependants ?? null,
      setAt: this.clock.now(), from: 'proposal',
    };
    if (sameClientAnswers(stored, next)) return;
    await this.leads.setClientAnswers(ctx, leadId, owner, next);
  }

  /**
   * **② starts from the client's answers on the lead** (P19.42-T4 AC-3; OD-618), where the lead holds an age and a
   * gender: *Diri sendiri*, the age as it is today. `null` otherwise — ② then starts from the lead's last proposal.
   */
  private async leadAnswersPrefill(ctx: RequestContext, leadId: string, owner: string, today: string): Promise<ProposalInsured | null> {
    const lead = await this.leads.findOne(ctx, { _id: leadId, ownerMembershipId: owner, deletedAt: null });
    const view = clientAnswersView(lead?.clientAnswers ?? null, today);
    if (!view || view.age === null || view.gender === null) return null;
    return {
      relation: 'client', name: null, age: view.age, ageSetOn: today, birthDate: view.birthDate, gender: view.gender,
      smoker: view.smoker ?? false,
    };
  }

  /**
   * **Whether a product's package table is in force on the office's day** (P19.42-T2 AC-1; OD-616) — what an agent may
   * add. A service built without the tables (a spec about something else) answers yes, as every product was typed then.
   */
  private async packageTableInForce(ctx: RequestContext, productId: string): Promise<boolean> {
    if (!this.rateTables) return true;
    const version = await this.rateTables.inForce(productId, (await this.days.for(ctx)).today);
    return version?.format === 'package';
  }

  /** The caller's office's company: whose package tables price its proposals. */
  private async companyOf(ctx: RequestContext): Promise<string | null> {
    return (await this.days.office(ctx)).companyId;
  }

  /** **The lead's last proposal of the caller's** — updated last, any status — `except` one. */
  private async lastOf(ctx: RequestContext, me: string, leadId: string, except: string | null): Promise<ProposalDocument | null> {
    const filter: Record<string, unknown> = { ownerMembershipId: me, leadId };
    if (except) filter._id = { $ne: except };
    const [last] = await this.proposals.find(ctx, filter, { sort: { updatedAt: -1, _id: -1 }, limit: 1 });
    return last ?? null;
  }

  /** **An item calculated** with the version in force on the KPM's day (P19.15-T1); as it is without the calculator. */
  private async calculated(
    ctx: RequestContext, doc: Pick<ProposalDocument, 'client'>, item: StoredItem,
    opts: Parameters<PremiumCalculator['calculate']>[3],
  ): Promise<StoredItem> {
    if (!this.calculator) return item;
    const day = (await this.days.for(ctx)).today;
    return this.calculator.calculate(item, { clientAge: doc.client.age ?? null, clientGender: doc.client.gender ?? null }, day, opts);
  }

  /**
   * **A draft re-opened after another version took effect, calculated again** (P19.15-T1 AC-6; P1b *Versions*): each item
   * calculated with a version that is no longer the one in force on the KPM's day is calculated with the one that is —
   * *"Premi diperbarui ke tarif {date}"* — or, with none in force, its calculated amount emptied (*table_off*); the draft
   * is written once, audited by field. **A saved proposal is never touched**: it keeps the version it was calculated
   * with. Nor is a view-only session's read, which writes nothing; nor a write that lost a race, which is answered as read.
   */
  private async refreshed(ctx: RequestContext, doc: ProposalDocument): Promise<ProposalDocument> {
    if (!this.calculator || doc.status !== 'draft' || ctx.impersonationReadOnly || !(doc.items ?? []).length) return doc;
    const day = (await this.days.for(ctx)).today;
    let changed = 0;
    const items: StoredItem[] = [];
    for (const item of doc.items) {
      // P19.38 (R3; ADR-0297 §6): a package item keeps the version it was priced with — a read never prices it again.
      if (item.quote) {
        items.push(item);
        continue;
      }
      const was = item.calc?.mode === 'table' ? item.calc.tableId : item.rateTableVersionId;
      if (was === null || was === undefined) {
        items.push(item);
        continue;
      }
      const now = await this.calculator.inForceId(item.productId, day);
      if (now === was) {
        items.push(item);
        continue;
      }
      changed += 1;
      items.push(await this.calculated(ctx, doc, item, { refreshed: item.rateTableVersionId !== null }));
    }
    if (changed === 0) return doc;
    try {
      const written = await this.write(ctx, doc, { items });
      await this.record(ctx, 'proposal.updated', String(doc._id), { fields: ['items.premium'], recalculated: changed, reason: 'rate_table' });
      return written;
    } catch (err) {
      if (err instanceof VersionConflictException) return doc;
      throw err;
    }
  }

  /** The caller's own membership; the guard has already refused anybody without a grant. */
  private me(ctx: RequestContext): string {
    if (!ctx.membershipId) throw new NoMembershipException();
    return ctx.membershipId;
  }

  private notFound(): DomainException {
    return new DomainException(
      ErrorCode.PROPOSAL_NOT_FOUND, PROPOSAL_REFUSALS.PROPOSAL_NOT_FOUND.notYours, HttpStatus.NOT_FOUND,
    );
  }

  /** **One of the caller's own live proposals, or `404 PROPOSAL_NOT_FOUND`** — whoever's else it is (ADR-0221 §2). */
  private async owned(ctx: RequestContext, id: string): Promise<ProposalDocument> {
    const doc = await this.proposals.findOne(ctx, { _id: id, ownerMembershipId: this.me(ctx) });
    if (!doc) throw this.notFound();
    return doc;
  }

  /** The caller's own proposal at the version they read — the 404 first, so a stale pin confirms nothing. */
  private async pinned(ctx: RequestContext, id: string, expectedVersion: number): Promise<ProposalDocument> {
    const doc = await this.owned(ctx, id);
    if (doc.version !== expectedVersion) throw new VersionConflictException(expectedVersion, doc.version);
    return doc;
  }

  /** The write, pinned in the same operation: a writer who landed in between makes it a `409`, and a delete a `404`. */
  private async write(ctx: RequestContext, doc: ProposalDocument, set: Record<string, unknown>): Promise<ProposalDocument> {
    const id = String(doc._id);
    const written = await this.proposals.writeAt(ctx, id, doc.ownerMembershipId, doc.version, set);
    if (written) return written;
    const now = await this.proposals.findOne(ctx, { _id: id, ownerMembershipId: doc.ownerMembershipId });
    if (!now) throw this.notFound();
    throw new VersionConflictException(doc.version, now.version);
  }

  private itemAt(items: readonly StoredItem[], itemId: string): number {
    const at = items.findIndex((item) => item.itemId === itemId);
    if (at < 0) throw new InvalidRequestException(PROPOSAL_REFUSALS.VALIDATION_FAILED.noSuchItem, { field: 'itemId' });
    return at;
  }

  /** One of the caller's own live leads, or `404 NOT_FOUND` (*Lead*) — another member's and another KPM's alike. */
  private async ownLead(ctx: RequestContext, me: string, leadId: string): Promise<LeadDocument> {
    const lead = await this.leads.findOne(ctx, { _id: leadId, ownerMembershipId: me });
    if (!lead) throw new NotFoundException('Lead');
    return lead;
  }

  /** **One of the caller's own live Sales leads** (ADR-0221 §1): another member's or KPM's `404`, a Recruit lead `400`. */
  private async salesLead(ctx: RequestContext, me: string, leadId: string): Promise<LeadDocument> {
    const lead = await this.ownLead(ctx, me, leadId);
    if (lead.type !== 'sales') {
      throw new InvalidRequestException(PROPOSAL_REFUSALS.VALIDATION_FAILED.notSalesLead, { field: 'leadId' });
    }
    return lead;
  }

  /** **Why a product off the shelf is refused**: its own company's, deleted, is `withdrawn`; anything else `not_on_shelf`. */
  private async offShelf(companyId: string, productId: string): Promise<ProposalRefusalReason> {
    if (!isValidObjectId(productId)) return 'not_on_shelf';
    const deleted = await this.products.exists({ _id: productId, companyId, deletedAt: { $ne: null } }).exec();
    return deleted ? 'withdrawn' : 'not_on_shelf';
  }

  /** The leads among these that are still live. One query. */
  private async liveLeads(ctx: RequestContext, leadIds: readonly string[]): Promise<Set<string>> {
    const ids = [...new Set(leadIds)].filter((id) => isValidObjectId(id));
    if (ids.length === 0) return new Set();
    const live = await this.leads.find(ctx, { _id: { $in: ids } }, { projection: { _id: 1 } });
    return new Set(live.map((lead) => String(lead._id)));
  }

  /** The answer every route gives: the stored proposal with what is derived from it. */
  private async answer(ctx: RequestContext, doc: ProposalDocument, readLead = true): Promise<ProposalView> {
    const day = await this.days.for(ctx);
    const leadDeleted = readLead ? !(await this.liveLeads(ctx, [doc.leadId])).has(doc.leadId) : false;
    const date = doc.status === 'done' && doc.doneAt ? localDayOf(doc.doneAt, day.timezone) : day.today;
    const client = doc.client;
    const insured = doc.insured ?? null;
    /*
     * ② starts from (R2; Case 1), while this one has no insured of its own: a proposal made before ② existed, its own
     * client; else the lead's last proposal's insured, the age today.
     */
    let prefill: ProposalInsured | null = null;
    if (!insured) {
      const own = insuredOfProposal(doc);
      if (own) {
        prefill = own;
      } else if (doc.status === 'draft') {
        // P19.42-T4 AC-3 (OD-618): the client's answers on the lead first — the latest, from either flow.
        prefill = await this.leadAnswersPrefill(ctx, doc.leadId, doc.ownerMembershipId, day.today);
        if (!prefill) {
          const last = await this.lastOf(ctx, doc.ownerMembershipId, doc.leadId, String(doc._id));
          const from = last ? insuredOfProposal(last) : null;
          prefill = from ? insuredPrefillOf(from, day.today) : null;
        }
      }
    }
    return {
      id: String(doc._id),
      version: doc.version,
      leadId: doc.leadId,
      leadDeleted,
      client: {
        name: client.name,
        age: client.age ?? null,
        ageSetOn: client.ageSetOn ?? null,
        gender: client.gender ?? null,
        details: detailsOf(client.details),
      },
      insured,
      prefill,
      showTotal: doc.showTotal,
      status: doc.status,
      doneAt: doc.doneAt ? doc.doneAt.toISOString() : null,
      firstDoneAt: doc.firstDoneAt ? doc.firstDoneAt.toISOString() : null,
      sentAt: doc.sentAt ? doc.sentAt.toISOString() : null,
      firstSentAt: doc.firstSentAt ? doc.firstSentAt.toISOString() : null,
      resumeStep: resumeStepOf(doc),
      date,
      fileName: proposalFileName(client.name, date).name,
      items: (doc.items ?? []).map((item) => ({
        itemId: item.itemId,
        productId: item.productId,
        productCode: item.productCode,
        productVersion: item.productVersion,
        name: itemName(item.snapshot),
        plan: planOf(item),
        currency: item.premium?.currency ?? item.up?.currency ?? currencyFromSnapshot(item),
        snapshot: item.snapshot,
        insured: item.insured,
        smoker: item.smoker ?? null,
        fieldValues: item.fieldValues ?? {},
        payTerm: item.payTerm ?? null,
        payFrequency: item.payFrequency,
        up: item.up ?? null,
        premium: item.premium ?? null,
        fixedField: item.fixedField ?? 'none',
        rateTableVersionId: item.rateTableVersionId ?? null,
        rateTableEffectiveFrom: item.rateTableEffectiveFrom ?? null,
        calcNote: item.calcNote ?? null,
        calc: item.calc ?? null,
        quote: item.quote ?? null,
        totalPaid: totalPaidOf(item),
        choice: null,
      })),
      totals: totalsOf(doc.items ?? []),
      perYear: perYearOf(doc.items ?? []),
      duplicatedFrom: doc.duplicatedFrom ?? null,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
    };
  }

  /** **Ids and counts, never a name, an age or a premium** (ADR-0221 §12). */
  private async record(ctx: RequestContext, action: string, targetId: string, after: Record<string, unknown>): Promise<void> {
    await this.audit.record(ctx, { action, targetCollection: 'proposals', targetId, after });
  }
}

/** Two clients the same, as a write compares them: nothing to write when they are. */
function sameClient(a: ProposalClient, b: ProposalClient): boolean {
  return JSON.stringify([a.name, a.age, a.ageSetOn ?? null, a.gender, a.details ?? null])
    === JSON.stringify([b.name, b.age, b.ageSetOn, b.gender, b.details]);
}

/** An item's currency where it holds no amount yet: the snapshot's rule (ADR-0225 §8). */
function currencyFromSnapshot(item: StoredItem): ProductCurrency {
  return currencyOf(item.snapshot, item.fieldValues);
}
