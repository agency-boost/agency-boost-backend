import mongoose from 'mongoose';
import type { Clock } from '@/common/clock/clock.port';
import { FNA, FNA_PATOKAN_DEFAULTS } from '@/domain/constants/fna';
import { Lead, LeadSchema } from '@/modules/leads/lead.schema';
import { analyse, DEFAULT_PLAN, type FnaAnswers, type FnaRates } from '@/modules/fna/fna.formulas';
import { FnaRecord, FnaRecordSchema } from '@/modules/fna/fna.schema';
import { seedObjectId } from './coaching-fixture';

const JT = FNA.JT_MINOR;
const DAY_MS = 24 * 60 * 60 * 1000;
const RECOMPILE = { overwriteModels: true } as const;

/**
 * **IBU KARTIKA DEWANTI, as the stop motion asks her** (`revisions/2026-11-26-Proposal/mockups/2-fna-stopmotion-2026-11-26.html`;
 * UI-258 (26 Nov)): 42, menikah, 2 anak, tidak merokok; penghasilan keluarga 15 jt − hidup 10 jt − cicilan 3 jt; dana
 * darurat 40 jt; Kesehatan only; pendidikan anak 300 jt in 8 years with 25 jt, rumah 500 jt in 5; deposito 50 jt and emas
 * (no amount); pensiun at 55 with 60 jt; no will. The specs reproduce the mockup's numbers from these.
 */
export const KARTIKA_FNA_ANSWERS: FnaAnswers = {
  client: { age: 42, gender: 'female', smoker: false, married: true, children: 2, selfEmployed: false },
  cashflow: { incomeMinor: 15 * JT, livingMinor: 10 * JT, installmentMinor: 3 * JT },
  emergency: { savedMinor: 40 * JT },
  protection: { health: true, income: false, life: false },
  goals: [
    { type: 'education', label: null, targetMinor: 300 * JT, years: 8, savedMinor: 25 * JT },
    { type: 'house', label: null, targetMinor: 500 * JT, years: 5, savedMinor: 0 },
  ],
  assets: [{ type: 'deposit', amountMinor: 50 * JT }, { type: 'gold', amountMinor: null }],
  pension: { retireAge: 55, fundMinor: 60 * JT },
  legacy: { prepared: false },
};

/**
 * **The mockup's premium rates** (`KR` in the stop motion: a 1,0 jt · b 1,3 jt per 540 jt · c 2,2 jt per 1.800 jt) — the
 * snapshot the seeded record holds as *"the result as shown"*. Reopening it works the result out again with the
 * company's own tables (`FnaRatesService`), whose PCA and PRUCinta rates give the same ±1,3 and ±2,2 jt.
 */
export const KARTIKA_MOCKUP_RATES: FnaRates = {
  health: { productId: 'seed', productName: 'PRUWell Medical', plan: 'Bronze A', payTermYears: null, monthlyMinor: 1 * JT, columns: [] },
  income: { productId: 'seed', productName: 'PRUCritical Amanah', plan: 'Basic', payTermYears: 10, monthlyMinor: null, columns: [{ coverMinor: 540 * JT, monthlyMinor: 1.3 * JT }] },
  life: { productId: 'seed', productName: 'PRUCinta', plan: null, payTermYears: 10, monthlyMinor: null, columns: [{ coverMinor: 1800 * JT, monthlyMinor: 2.2 * JT }] },
};

export interface FnaFixture { saved: number; guide: string }

/**
 * **The Financial Needs Analysis, seeded** (P19.39-T4 AC-1; ADR-0298; `functional/financial-needs-analysis.md`, *Seed*).
 *
 * | What | Who to sign in as, and what they see |
 * |---|---|
 * | **Ibu Kartika Dewanti's analysis, saved three days ago** — the stop motion's answers, Strategi at Tangga 2, the Kalkulator on its automatic split | `rina@kpm0417.test` at `/leads`: her card's *Financial Needs Analysis · <date>*; tapping it reopens the result at `/fna/analisa/<lead>?step=hasil` — *Tangga 1 dari 5*, Temuan, Alur uang, Strategi (+Rp 2,7 jt), Langkah berikutnya, the Kalkulator (*Belum tangga 1*) — and *PDF* makes the three pages |
 * | **The patokan** — R8's defaults, nothing stored | `superadmin@agencyboost.test` at `/admin/platform/settings` → *Patokan Financial Needs Analysis* |
 * | **Every other lead has none** | Lainnya › Aktivitas › *Financial Needs Analysis* → *Analisa untuk klien* → any other lead starts empty; *Kalkulator alokasi* starts empty |
 *
 * **Written once, by a derived id**: a walk that saved over it is never undone.
 */
export async function seedFnaFixture(deps: { clock: Clock; kpm0417: string; rina: string }): Promise<FnaFixture> {
  const Leads = mongoose.model(Lead.name, LeadSchema, undefined, RECOMPILE);
  const Records = mongoose.model(FnaRecord.name, FnaRecordSchema, undefined, RECOMPILE);
  const lead = await Leads.findOne({ kpmId: deps.kpm0417, ownerMembershipId: deps.rina, name: 'Ibu Kartika Dewanti', deletedAt: null })
    .lean().exec() as { _id: unknown } | null;
  if (!lead) return { saved: 0, guide: '  Financial Needs Analysis (P19.39): Ibu Kartika Dewanti not found — nothing saved' };
  const leadId = String(lead._id);
  const id = seedObjectId('fna-fixture', 'record', deps.kpm0417, leadId);
  const held = await Records.exists({ kpmId: deps.kpm0417, leadId, deletedAt: null }).exec();
  if (held) return { saved: 0, guide: '  Financial Needs Analysis (P19.39): Ibu Kartika Dewanti’s analysis already saved' };
  const savedAt = new Date(deps.clock.now().getTime() - 3 * DAY_MS);
  await Records.create({
    _id: new mongoose.Types.ObjectId(id),
    kpmId: deps.kpm0417, ownerMembershipId: deps.rina, leadId,
    answers: KARTIKA_FNA_ANSWERS, plan: DEFAULT_PLAN,
    result: analyse(KARTIKA_FNA_ANSWERS, DEFAULT_PLAN, KARTIKA_MOCKUP_RATES, FNA_PATOKAN_DEFAULTS),
    patokan: { ...FNA_PATOKAN_DEFAULTS }, savedAt, version: 1, createdBy: deps.rina, updatedBy: deps.rina, deletedAt: null,
    createdAt: savedAt, updatedAt: savedAt,
  });
  return {
    saved: 1,
    guide: '  Financial Needs Analysis (P19.39): rina@kpm0417.test — Ibu Kartika Dewanti’s card shows “Financial Needs Analysis · <date>”; '
      + 'tap it for the result (Tangga 1 dari 5, Strategi +Rp 2,7 jt, Kalkulator: Belum tangga 1) and PDF for the three pages',
  };
}
