import mongoose, { type Model } from 'mongoose';
import type { Clock } from '@/common/clock/clock.port';
import { DEFAULT_TENANT_TIMEZONE } from '@/domain/constants';
import { AuditLog, AuditLogSchema } from '@/modules/audit/audit-log.schema';
import { AuditService } from '@/modules/audit/audit.service';
import { FnaRecord, FnaRecordSchema } from '@/modules/fna/fna.schema';
import { LeadStatus, LeadStatusSchema } from '@/modules/config/lead-status.schema';
import { Lead, LeadSchema, type LeadNote } from '@/modules/leads/lead.schema';
import { NO_PACKAGE_RULES, type PackageRules, type PackageSummary } from '@/modules/product-data/package-table';
import { PremiumImportService } from '@/modules/product-data/premium-import.service';
import { quote } from '@/modules/product-data/premium-quote';
import { RateRow, RateRowSchema, RateTable, RateTableSchema } from '@/modules/product-data/rate-table.schema';
import { RateTableService } from '@/modules/product-data/rate-table.service';
import { Product, ProductSchema } from '@/modules/products/product.schema';
import { EMPTY_CLIENT_DETAILS } from '@/modules/proposals/proposal-client';
import { clientWith, itemInsuredOf, type ProposalInsured } from '@/modules/proposals/proposal-insured';
import { itemName, newItem, type StoredItem } from '@/modules/proposals/proposal-items';
import { NO_SELECTION, withQuote, type QuoteSelection } from '@/modules/proposals/proposal-quote';
import { Proposal, ProposalSchema } from '@/modules/proposals/proposal.schema';
import { User, UserSchema } from '@/modules/users/user.schema';
import { seedObjectId } from './coaching-fixture';

/**
 * **The lead card's document icon and its sheet, as the 2 December package draws them** (P19.43-T4 AC-1; ADR-0303;
 * `revisions/2026-12-02/mockups/leads-fna-proposal-2026-12-02.html`, `prototype-proposal-fna-leads-2026-12-02.html`).
 * Rina's leads, after the premium tables, Proposal's and the Financial Needs Analysis' fixtures — every product priced by
 * the table in force through the module's own functions, as `proposal-flow-fixture.ts` prices them.
 *
 * | Lead | What it has | What `rina@kpm0417.test` sees at `/leads` |
 * |---|---|---|
 * | **MICHAEL** (Sales › Belum didekati) | a saved Financial Needs Analysis and **five proposals** — four drafts, one sent | three rows; the document icon before WhatsApp; its sheet: *Laporan <date> · Tangga n dari 5 · <layer>*, the three newest proposals and *Lihat semua (5)*; the lead sheet's two sections above *Riwayat*, whose lines say each save and the send |
 * | **ALIF** (Sales › Polis diajukan) | one proposal, sent | the icon; the sheet: *Belum ada analisa untuk lead ini.* + *Analisa baru*, the proposal *Terkirim* |
 * | **JONI** (Sales › Dibayar dan diterbitkan) | a Financial Needs Analysis only | the icon; the sheet: the report, *Belum ada proposal untuk lead ini.* + *Buat proposal* |
 * | **SALIM** (Sales › Follow-up), **SITI** (Recruit) | neither | WhatsApp only |
 * | **MICHAEL's empty draft** — on a fresh database only | a proposal with no product, as step ①'s *Lanjut* made them before 19.43 | listed nowhere; migration 0086 deletes it (`pnpm migrate`) |
 *
 * The analyses are Ibu Kartika Dewanti's seeded record (`fna-fixture.ts`) copied onto MICHAEL and JONI, his age and
 * gender over hers — so the stored result is one the server worked out. **Written once, by derived ids**: a walk that
 * saved or sent over them is never undone.
 */
export interface LeadToolsFixture { leads: number; proposals: number; analyses: number; guide: string }

const RECOMPILE = { overwriteModels: true } as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const rp = (rupiah: number) => rupiah * 100;
const JT = 1_000_000;

interface LeadPlan {
  key: string;
  name: string;
  type: 'sales' | 'recruitment';
  stage: string;
  /** The next action's note; `null` — none (*Isi tindakan*). No date is written (see below). */
  note: string | null;
}

const LEADS: readonly LeadPlan[] = [
  { key: 'michael', name: 'MICHAEL', type: 'sales', stage: 'NOT_YET_APPROACHED', note: 'Follow up' },
  { key: 'siti', name: 'SITI', type: 'recruitment', stage: 'NOT_APPROACHED', note: 'Atur tanggal meeting' },
  { key: 'alif', name: 'ALIF', type: 'sales', stage: 'POLICY_SUBMITTED', note: 'Follow up pak Alif' },
  { key: 'salim', name: 'SALIM', type: 'sales', stage: 'FOLLOW_UP', note: null },
  { key: 'joni', name: 'JONI', type: 'sales', stage: 'PAID_AND_ISSUED', note: 'Coba untuk follow up' },
];

interface ProposalPlan {
  key: string;
  lead: 'michael' | 'alif';
  products: { code: string; asked: Partial<QuoteSelection> }[];
  daysAgo: number;
  sent: boolean;
}

const CINTA_YEAR = { code: 'PRUCINTA', asked: { upMinor: rp(500 * JT), frequency: 'annual' as const } };
const CINTA_MONTH = { code: 'PRUCINTA', asked: { upMinor: rp(500 * JT), frequency: 'monthly' as const } };
const WELL_GOLD = { code: 'PRUWELL_MEDICAL', asked: { variant: 'Konvensional', plan: 'Gold', option: 'Tanpa ownrisk', frequency: 'monthly' as const } };
const WELL_SILVER = { code: 'PRUWELL_MEDICAL', asked: { variant: 'Konvensional', plan: 'Silver', option: 'Tanpa ownrisk', frequency: 'monthly' as const } };

/** Newest first, as the sheet lists them. */
const PROPOSALS: readonly ProposalPlan[] = [
  { key: 'michael-1', lead: 'michael', products: [CINTA_YEAR], daysAgo: 3, sent: false },
  { key: 'michael-2', lead: 'michael', products: [WELL_GOLD], daysAgo: 4, sent: false },
  { key: 'michael-3', lead: 'michael', products: [CINTA_MONTH], daysAgo: 12, sent: true },
  { key: 'michael-4', lead: 'michael', products: [WELL_SILVER], daysAgo: 16, sent: false },
  { key: 'michael-5', lead: 'michael', products: [CINTA_MONTH, WELL_GOLD], daysAgo: 18, sent: false },
  { key: 'alif-1', lead: 'alif', products: [WELL_GOLD], daysAgo: 17, sent: true },
];

/** MICHAEL's ② (*Diri sendiri*, 36, Laki-laki, Tidak merokok) — kept on his lead, as Proposal ② keeps it (OD-618). */
const MICHAEL_INSURED = { relation: 'client' as const, name: null, age: 36, birthDate: null, gender: 'male' as const, smoker: false };
const ALIF_INSURED = { relation: 'client' as const, name: null, age: 41, birthDate: null, gender: 'male' as const, smoker: false };

export async function seedLeadToolsFixture(deps: {
  clock: Clock;
  companyId: string;
  kpm0417: string;
  /** Rina's membership id. */
  rina: string;
}): Promise<LeadToolsFixture> {
  const { clock } = deps;
  const model = (name: string, schema: mongoose.Schema): never => mongoose.model(name, schema, undefined, RECOMPILE) as never;
  const Leads: Model<Lead> = model(Lead.name, LeadSchema);
  const Statuses: Model<LeadStatus> = model(LeadStatus.name, LeadStatusSchema);
  const Proposals: Model<Proposal> = model(Proposal.name, ProposalSchema);
  const Products: Model<Product> = model(Product.name, ProductSchema);
  const Records: Model<FnaRecord> = model(FnaRecord.name, FnaRecordSchema);
  const tables: Model<RateTable> = model(RateTable.name, RateTableSchema);
  const rows: Model<RateRow> = model(RateRow.name, RateRowSchema);
  const audit = new AuditService(model(AuditLog.name, AuditLogSchema));
  const rateTables = new RateTableService(tables as never, rows as never, Products as never, model(User.name, UserSchema), audit, clock);
  const imports = new PremiumImportService(tables as never, rows as never, rateTables, clock);
  const today = clock.localDateFor(DEFAULT_TENANT_TIMEZONE);
  const ago = (days: number) => new Date(clock.now().getTime() - days * DAY_MS);
  const idOf = (kind: string, key: string) => new mongoose.Types.ObjectId(seedObjectId('lead-tools-fixture', kind, deps.kpm0417, key));

  // ------------------------------------------------------------------------------------------------ the five leads
  let leads = 0;
  const first = await Leads.findOne({ kpmId: deps.kpm0417, ownerMembershipId: deps.rina, position: { $ne: null }, deletedAt: null })
    .sort({ position: 1 }).select({ position: 1 }).lean().exec() as { position: number | null } | null;
  let place = typeof first?.position === 'number' ? first.position - 1 : 0;
  for (const plan of [...LEADS].reverse()) {
    const _id = idOf('lead', plan.key);
    if (await Leads.exists({ _id }).exec()) continue;
    const status = await Statuses.findOne({ kpmId: deps.kpm0417, code: plan.stage }).lean().exec() as { _id: unknown } | null;
    const registered = ago(20);
    await Leads.create({
      _id, position: place, kpmId: deps.kpm0417, ownerMembershipId: deps.rina, name: plan.name, type: plan.type,
      contact: { phone: null, email: null }, statusCode: plan.stage, statusId: status ? String(status._id) : null,
      // No date, as BUDI CONTOH has none: a dated next action written after the coaching fixture would move what a re-run
      // of it reads (its `'as-they-stand'` lead actions). The note stays — the card's third row reads *Isi tanggal · …*.
      commitments: [], remarks: null, nextActionDate: null, nextActionNote: plan.note,
      outcome: null, outcomeAt: null, dateRegistered: registered, source: null, joinedMembershipId: null, version: 2,
      transitions: [{ fromStatusCode: null, toStatusCode: plan.stage, at: registered, byMembershipId: deps.rina }],
      historyNotes: [], deletedAt: null, createdBy: deps.rina, updatedBy: deps.rina,
    });
    place -= 1;
    leads += 1;
  }
  const leadId = (key: string) => String(idOf('lead', key));
  /** A *Riwayat* line, as `LeadRepository.addNote` writes it — once: a second run finds it there. */
  const note = async (key: string, line: Omit<LeadNote, 'byMembershipId'>) => {
    await Leads.updateOne(
      { _id: idOf('lead', key), historyNotes: { $not: { $elemMatch: { kind: line.kind, proposalId: line.proposalId, at: line.at } } } },
      { $push: { historyNotes: { ...line, byMembershipId: deps.rina } } },
      { timestamps: false },
    ).exec();
  };

  // ------------------------------------------------------------------------------------------------ the proposals
  const pricedItem = async (code: string, insured: ProposalInsured, asked: QuoteSelection, key: string): Promise<StoredItem | null> => {
    const product = await Products.findOne({ companyId: deps.companyId, code, deletedAt: null }).exec();
    if (!product) return null;
    const productId = String(product._id);
    const version = await rateTables.inForce(productId, today);
    if (!version || version.format !== 'package') return null;
    const table = { id: String(version._id), version: version.version, effectiveFrom: version.effectiveFrom };
    const result = quote({
      ...table,
      summary: version.packageSummary as unknown as PackageSummary,
      rules: (version.packageRules as unknown as PackageRules | null) ?? NO_PACKAGE_RULES,
      rows: await imports.rowsOf(table.id, insured.age),
    }, { ...asked, age: insured.age, gender: insured.gender, smoker: insured.smoker });
    const made = newItem(seedObjectId('lead-tools-fixture', 'item', deps.kpm0417, key), product as never, product.name, insured.age);
    return withQuote({ ...made, insured: itemInsuredOf(insured) }, asked, { ...result, productId, table }, insured.age);
  };

  let proposals = 0;
  for (const plan of PROPOSALS) {
    const _id = idOf('proposal', plan.key);
    if (await Proposals.exists({ _id }).exec()) continue;
    const insured: ProposalInsured = { ...(plan.lead === 'michael' ? MICHAEL_INSURED : ALIF_INSURED), ageSetOn: today };
    const items: StoredItem[] = [];
    for (const [i, p] of plan.products.entries()) {
      const item = await pricedItem(p.code, insured, { ...NO_SELECTION, ...p.asked }, `${plan.key}-${i}`);
      if (item) items.push(item);
    }
    if (items.length === 0) continue;
    const at = ago(plan.daysAgo);
    const sentAt = plan.sent ? new Date(at.getTime() + 60 * 60 * 1000) : null;
    const lead = LEADS.find((l) => l.key === plan.lead)!;
    const client = clientWith({ name: lead.name, age: null, ageSetOn: null, gender: null, details: { ...EMPTY_CLIENT_DETAILS, needs: [] } }, insured);
    const products = items.map((item) => itemName(item.snapshot));
    await Proposals.create({
      _id, kpmId: deps.kpm0417, ownerMembershipId: deps.rina, leadId: leadId(plan.lead), client, insured, showTotal: false,
      status: sentAt ? 'done' : 'draft', doneAt: sentAt, firstDoneAt: sentAt, firstDoneProducts: sentAt ? products : [],
      sentAt, firstSentAt: sentAt, items, duplicatedFrom: null, version: 1, createdBy: deps.rina, updatedBy: deps.rina,
      createdAt: at, updatedAt: sentAt ?? at,
    });
    proposals += 1;
    await note(plan.lead, { kind: 'proposal_made', at, proposalId: String(_id), products });
    if (sentAt) await note(plan.lead, { kind: 'proposal_sent', at: sentAt, proposalId: String(_id), products: [] });
  }
  // MICHAEL's ② kept on his lead (OD-618): his Financial Needs Analysis and his next proposal start from it.
  await Leads.updateOne({ _id: idOf('lead', 'michael'), clientAnswers: null }, {
    $set: { clientAnswers: { age: 36, ageSetOn: today, birthDate: null, gender: 'male', smoker: false, setAt: ago(3), from: 'proposal' } },
  }, { timestamps: false }).exec();

  /*
   * MICHAEL's empty draft — step ①'s *Lanjut* before 19.43 (`/proposal/6b0f5c86c191fadef43647bc` on staging) — on a fresh
   * database only, so the cleanup has one to remove: found by its id deleted or not, so once migration 0086 has removed
   * it, it never comes back.
   */
  let empty = 0;
  const emptyId = idOf('proposal', 'michael-empty');
  if (!(await Proposals.exists({ _id: emptyId }).exec())) {
    await Proposals.create({
      _id: emptyId, kpmId: deps.kpm0417, ownerMembershipId: deps.rina, leadId: leadId('michael'),
      client: { name: 'MICHAEL', age: null, ageSetOn: null, gender: null, details: { ...EMPTY_CLIENT_DETAILS, needs: [] } },
      insured: null, showTotal: false, status: 'draft', doneAt: null, firstDoneAt: null, firstDoneProducts: [], sentAt: null,
      firstSentAt: null, items: [], duplicatedFrom: null, version: 1, createdBy: deps.rina, updatedBy: deps.rina,
      createdAt: ago(3), updatedAt: ago(3),
    });
    empty = 1;
  }

  // ------------------------------------------------------------------------------------------------ the analyses
  let analyses = 0;
  const kartikaLead = await Leads.findOne({ kpmId: deps.kpm0417, ownerMembershipId: deps.rina, name: 'Ibu Kartika Dewanti', deletedAt: null })
    .lean().exec() as { _id: unknown } | null;
  const kartika = kartikaLead
    ? await Records.findOne({ kpmId: deps.kpm0417, leadId: String(kartikaLead._id), deletedAt: null }).lean().exec() as (FnaRecord & { _id: unknown }) | null
    : null;
  for (const [key, daysAgo, client] of [['michael', 4, { age: 36, gender: 'male', married: false, children: 0, dependants: false }], ['joni', 7, { age: 33, gender: 'male' }]] as const) {
    if (!kartika) break;
    if (await Records.exists({ kpmId: deps.kpm0417, leadId: leadId(key), deletedAt: null }).exec()) continue;
    const savedAt = ago(daysAgo);
    const answers = { ...kartika.answers, client: { ...kartika.answers.client, ...client } };
    await Records.create({
      _id: idOf('fna', key), kpmId: deps.kpm0417, ownerMembershipId: deps.rina, leadId: leadId(key), answers, plan: kartika.plan,
      result: kartika.result, patokan: kartika.patokan, savedAt, version: 1, createdBy: deps.rina, updatedBy: deps.rina, deletedAt: null,
      createdAt: savedAt, updatedAt: savedAt,
    });
    await note(key, { kind: 'fna_saved', at: savedAt, proposalId: null, products: [] });
    analyses += 1;
  }

  return {
    leads,
    proposals,
    analyses,
    guide: `  lead card and its sheet (P19.43): rina@kpm0417.test at /leads — MICHAEL (an analysis and ${proposals ? 5 : 'his'} `
      + 'proposals: the document icon, its sheet with “Lihat semua (5)”), ALIF (a proposal only), JONI (an analysis only), '
      + `SALIM and SITI (WhatsApp only); their Riwayat lines in the lead sheet${empty ? '; MICHAEL\'s empty draft for migration 0086 (pnpm migrate)' : ''}`,
  };
}
