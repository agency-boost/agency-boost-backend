import mongoose, { type Model } from 'mongoose';
import type { Clock } from '@/common/clock/clock.port';
import { DEFAULT_TENANT_TIMEZONE } from '@/domain/constants';
import { AuditLog, AuditLogSchema } from '@/modules/audit/audit-log.schema';
import { AuditService } from '@/modules/audit/audit.service';
import { LeadStatus, LeadStatusSchema } from '@/modules/config/lead-status.schema';
import { Lead, LeadSchema } from '@/modules/leads/lead.schema';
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
 * **Proposal and Simulasi premi, as Rina walks them** (P19.38-T4 AC-1; ADR-0297; the 26 Nov package's Cases 1, 2b, 8, 9,
 * 10). After the package's premium tables (`premium-tables-fixture.ts`), so every product here is **priced by the
 * table in force, through the module's own functions** (`newItem`, the one `quote`, `withQuote`) — the seed stores
 * exactly what the API would. **Agency-made tables, not Prudential's** (OD-498).
 *
 * | What | Who to sign in as, and what they see |
 * |---|---|
 * | **BUDI CONTOH**, a Sales lead with a number and no next action | `rina@kpm0417.test`: *Proposal* → *+ Proposal baru*: the first lead card, *Isi tindakan* in red |
 * | **Case 8: a *Draf* left at ③** — BUDI CONTOH, *Diri sendiri*, 36, Laki-laki, Tidak merokok, PRUCinta UP 500 jt *Bulanan* (Rp 558.000) | *Proposal saya* › *Draf*: the row opens at ③ *Produk*; **Case 1**: *+ Proposal baru* › BUDI CONTOH › ② starts from it |
 * | **A *Terkirim* proposal** — IBU KARTIKA DEWANTI, 42, Perempuan, PRUWell Medical Konvensional Gold, tanpa ownrisk, *Bulanan* | *Proposal saya* › *Terkirim*: the row opens the PDF with *Kirim ulang*; her lead card's pill |
 * | **Case 2b / Case 9: a proposal made from Simulasi premi for a child** — PAK SURYA DHARMA the policy holder, *Anak* ALYA, 8, Perempuan, PRUFuture Basic UP 1 M, 10 th, *Tahunan* | *Draf*: ③ with the numbers; its PDF names both |
 * | **Case 10** — Rina's *Premi tidak sesuai?* report on PRUCinta | written by `premium-tables-fixture.ts`: Super Admin › *Laporan agen* |
 *
 * **Written once, by derived ids**: a walk that edited or sent them is never undone.
 */
export interface ProposalFlowFixture { leads: number; proposals: number; guide: string }

const RECOMPILE = { overwriteModels: true } as const;
const rp = (rupiah: number) => rupiah * 100;
const JT = 1_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

interface Plan {
  key: string;
  lead: string;
  insured: Omit<ProposalInsured, 'ageSetOn'>;
  product: string;
  asked: Partial<QuoteSelection>;
  /** Days ago it was sent; `null` — a draft. */
  sentDaysAgo: number | null;
  from: 'proposal' | 'simulasi';
}

export const PROPOSAL_FLOW_PLANS: readonly Plan[] = [
  {
    key: 'p1938-budi-draft', lead: 'Budi Contoh', from: 'proposal', sentDaysAgo: null, product: 'PRUCINTA',
    insured: { relation: 'client', name: null, age: 36, birthDate: null, gender: 'male', smoker: false },
    asked: { upMinor: rp(500 * JT), frequency: 'monthly' },
  },
  {
    key: 'p1938-kartika-sent', lead: 'Ibu Kartika Dewanti', from: 'proposal', sentDaysAgo: 5, product: 'PRUWELL_MEDICAL',
    insured: { relation: 'client', name: null, age: 42, birthDate: null, gender: 'female', smoker: false },
    asked: { variant: 'Konvensional', plan: 'Gold', option: 'Tanpa ownrisk', frequency: 'monthly' },
  },
  {
    key: 'p1938-surya-child', lead: 'Pak Surya Dharma', from: 'simulasi', sentDaysAgo: null, product: 'PRUFUTURE',
    insured: { relation: 'child', name: 'ALYA', age: 8, birthDate: null, gender: 'female', smoker: false },
    asked: { variant: 'Basic', upMinor: rp(1000 * JT), payTerm: '10', frequency: 'annual' },
  },
];

/** BUDI CONTOH, the package's own example lead (Cases 1, 2c): a number for *Kirim*, no next action yet. */
const BUDI = { name: 'Budi Contoh', phone: '+6281234567890', stage: 'NOT_YET_APPROACHED' } as const;

export async function seedProposalFlowFixture(deps: {
  clock: Clock;
  companyId: string;
  kpm0417: string;
  /** Rina's membership id. */
  rina: string;
}): Promise<ProposalFlowFixture> {
  const { clock } = deps;
  const model = (name: string, schema: mongoose.Schema): never => mongoose.model(name, schema, undefined, RECOMPILE) as never;
  const Leads: Model<Lead> = model(Lead.name, LeadSchema);
  const Statuses: Model<LeadStatus> = model(LeadStatus.name, LeadStatusSchema);
  const Proposals: Model<Proposal> = model(Proposal.name, ProposalSchema);
  const Products: Model<Product> = model(Product.name, ProductSchema);
  const tables: Model<RateTable> = model(RateTable.name, RateTableSchema);
  const rows: Model<RateRow> = model(RateRow.name, RateRowSchema);
  const audit = new AuditService(model(AuditLog.name, AuditLogSchema));
  const rateTables = new RateTableService(tables as never, rows as never, Products as never, model(User.name, UserSchema), audit, clock);
  const imports = new PremiumImportService(tables as never, rows as never, rateTables, clock);
  const today = clock.localDateFor(DEFAULT_TENANT_TIMEZONE);

  // BUDI CONTOH, once by his derived id.
  let leads = 0;
  const budiId = seedObjectId('proposal-flow-fixture', 'lead', deps.kpm0417, 'budi-contoh');
  if (!(await Leads.exists({ _id: new mongoose.Types.ObjectId(budiId) }).exec())) {
    const status = await Statuses.findOne({ kpmId: deps.kpm0417, code: BUDI.stage }).lean().exec() as { _id: unknown } | null;
    const registered = new Date(clock.now().getTime() - 3 * DAY_MS);
    // The place a new lead takes, as `LeadService.firstPlace` gives it: one before Rina's first, the top of her list.
    const first = await Leads.findOne({ kpmId: deps.kpm0417, ownerMembershipId: deps.rina, position: { $ne: null }, deletedAt: null })
      .sort({ position: 1 }).select({ position: 1 }).lean().exec() as { position: number | null } | null;
    await Leads.create({
      position: typeof first?.position === 'number' ? first.position - 1 : 0,
      _id: new mongoose.Types.ObjectId(budiId),
      kpmId: deps.kpm0417, ownerMembershipId: deps.rina, name: BUDI.name, type: 'sales',
      contact: { phone: BUDI.phone, email: null },
      statusCode: BUDI.stage, statusId: status ? String(status._id) : null,
      commitments: [], remarks: null, nextActionDate: null, nextActionNote: null,
      outcome: null, outcomeAt: null, dateRegistered: registered, source: null, joinedMembershipId: null,
      version: 2, transitions: [{ fromStatusCode: null, toStatusCode: BUDI.stage, at: registered, byMembershipId: deps.rina }],
      deletedAt: null, createdBy: deps.rina, updatedBy: deps.rina,
    });
    leads += 1;
  }

  /** A product's item, priced by its package table in force today — as `ProposalService.priced` prices it. */
  const pricedItem = async (code: string, insured: ProposalInsured, asked: QuoteSelection): Promise<StoredItem | null> => {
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
    const made = newItem(seedObjectId('proposal-flow-fixture', 'item', deps.kpm0417, code), product as never, product.name, insured.age);
    return withQuote({ ...made, insured: itemInsuredOf(insured) }, asked, { ...result, productId, table }, insured.age);
  };

  let proposals = 0;
  for (const plan of PROPOSAL_FLOW_PLANS) {
    const id = seedObjectId('proposal-flow-fixture', 'proposal', deps.kpm0417, plan.key);
    if (await Proposals.exists({ _id: new mongoose.Types.ObjectId(id) }).exec()) continue;
    const lead = await Leads.findOne({ kpmId: deps.kpm0417, ownerMembershipId: deps.rina, name: plan.lead, deletedAt: null }).lean().exec() as
      { _id: unknown; name: string } | null;
    if (!lead) continue;
    const insured: ProposalInsured = { ...plan.insured, ageSetOn: today };
    const item = await pricedItem(plan.product, insured, { ...NO_SELECTION, ...plan.asked });
    if (!item) continue;
    const sent = plan.sentDaysAgo === null ? null : new Date(clock.now().getTime() - plan.sentDaysAgo * DAY_MS);
    const at = sent ?? new Date(clock.now().getTime() - 2 * 60 * 60 * 1000);
    const client = clientWith(
      { name: lead.name, age: null, ageSetOn: null, gender: null, details: { ...EMPTY_CLIENT_DETAILS, needs: [] } }, insured,
    );
    await Proposals.create({
      _id: new mongoose.Types.ObjectId(id),
      kpmId: deps.kpm0417, ownerMembershipId: deps.rina, leadId: String(lead._id),
      client, insured, showTotal: false,
      status: sent ? 'done' : 'draft', doneAt: sent, firstDoneAt: sent,
      firstDoneProducts: sent ? [itemName(item.snapshot)] : [],
      sentAt: sent, firstSentAt: sent,
      items: [item], duplicatedFrom: null, version: 1, createdBy: deps.rina, updatedBy: deps.rina,
      createdAt: at, updatedAt: at,
    });
    proposals += 1;
    /*
     * P19.42-T4 AC-3, T5 AC-1 (OD-618): ② answered for *Diri sendiri* is kept on the lead, as `ProposalService` keeps it —
     * BUDI CONTOH's Financial Needs Analysis opens on 36 · Laki-laki · Tidak merokok. A child insured writes nothing.
     */
    if (insured.relation === 'client') {
      await Leads.updateOne({ _id: lead._id, clientAnswers: null }, {
        $set: {
          clientAnswers: {
            age: insured.age, ageSetOn: today, birthDate: null, gender: insured.gender, smoker: insured.smoker, setAt: at, from: 'proposal',
          },
        },
      }, { timestamps: false }).exec();
    }
  }

  return {
    leads,
    proposals,
    guide: `  proposal and Simulasi premi (P19.38): BUDI CONTOH; ${proposals} proposals for rina@kpm0417.test — a Draf at ③ `
      + '(Budi, PRUCinta), a Terkirim (Ibu Kartika, PRUWell Medical Gold), one from Simulasi for a child (Pak Surya → ALYA, PRUFuture); '
      + 'Budi\'s and Ibu Kartika\'s answers kept on their leads (P19.42, OD-618) — Budi\'s Financial Needs Analysis opens on 36 · Laki-laki',
  };
}
