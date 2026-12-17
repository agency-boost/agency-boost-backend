import mongoose from 'mongoose';
import type { Clock } from '@/common/clock/clock.port';
import { FNA, FNA_PATOKAN_DEFAULTS } from '@/domain/constants/fna';
import { LeadStatus, LeadStatusSchema } from '@/modules/config/lead-status.schema';
import { Lead, LeadSchema } from '@/modules/leads/lead.schema';
import {
  analyse, DEFAULT_PLAN, NO_INSTALLMENTS, type FnaAnswers, type FnaClient, type FnaPlan, type FnaRates,
} from '@/modules/fna/fna.formulas';
import { FnaRecord, FnaRecordSchema } from '@/modules/fna/fna.schema';
import { seedObjectId } from './coaching-fixture';

const JT = FNA.JT_MINOR;
const DAY_MS = 24 * 60 * 60 * 1000;
const RECOMPILE = { overwriteModels: true } as const;

const client = (c: Partial<FnaClient> & Pick<FnaClient, 'age' | 'gender'>): FnaClient => ({
  smoker: false, married: true, children: 0, job: 'employee', dependants: true, ...c,
});
const jtOrNull = (x: number | null) => (x === null ? null : x * JT);
/** Each row as `[per bulan, years left]`; the years become *Sisa utang* = per bulan × 12 × years (R4, 14 Dec). */
const installments = (rows: Partial<Record<'mortgage' | 'vehicle' | 'card' | 'other', [number, number | null]>>): FnaAnswers['cashflow']['installments'] => ({
  ...NO_INSTALLMENTS,
  ...Object.fromEntries(Object.entries(rows).map(([k, [amount, years]]) => [k, { amountMinor: amount * JT, debtMinor: years === null ? null : amount * years * 12 * JT }])),
});

/**
 * **IBU KARTIKA DEWANTI, as the 2 Dec stop motion asks her** (the package's FNA stop motion;
 * P19.44-T6 AC-1; P19.44-T7 AC-1): ***Umur* 43** (*Ulang tahun berikutnya*), perempuan, tidak merokok, menikah, 2 anak,
 * ***Karyawan***, ***ada tanggungan***; penghasilan keluarga 15 jt − hidup 10 jt − ***KPR* 3 jt, sisa 12 th** (*ada
 * asuransi kredit*); dana darurat 40 jt; Kesehatan only; pendidikan anak 300 jt in 8 years with 25 jt, rumah 500 jt in 5;
 * deposito 50 jt, emas (no amount), properti 900 jt (*sisa utang* not given); pensiun at 55 with 60 jt; no will. The
 * specs reproduce the spec's *old → new* table from these.
 */
export const KARTIKA_FNA_ANSWERS: FnaAnswers = {
  client: client({ age: 43, gender: 'female', children: 2 }),
  cashflow: { incomeMinor: 15 * JT, livingMinor: 10 * JT, installments: installments({ mortgage: [3, 12] }), creditCover: 'yes' },
  emergency: { savedMinor: 40 * JT },
  protection: { health: true, income: false, life: false },
  goals: [
    { type: 'education', label: null, targetMinor: 300 * JT, years: 8, savedMinor: 25 * JT, loan: null },
    { type: 'house', label: null, targetMinor: 500 * JT, years: 5, savedMinor: 0, loan: null },
  ],
  assets: [
    { type: 'deposit', amountMinor: 50 * JT, debtMinor: null }, { type: 'gold', amountMinor: null, debtMinor: null },
    { type: 'property', amountMinor: 900 * JT, debtMinor: null },
  ],
  pension: { retireAge: 55, fundMinor: 60 * JT, incomeMinor: 0 },
  legacy: { prepared: false },
};

/**
 * **The mockup's premium rates** (`KR` in the stop motion: b 1,3 jt per 540 jt · c 2,2 jt per 1.800 jt; a 1,0 jt) — the
 * snapshot the seeded records hold as *"the result as shown"*. Reopening works the result out again with the company's
 * own tables (`FnaRatesService`): KARTIKA's PCA and PRUCinta cells give ±1,4 and ±2,1 jt, the same ±3,5 jt in total.
 */
export const KARTIKA_MOCKUP_RATES: FnaRates = {
  health: { productId: 'seed', productName: 'PRUWell Medical', plan: 'Bronze B', payTermYears: null, monthlyMinor: 1 * JT, columns: [], maxCoverMinor: null },
  income: { productId: 'seed', productName: 'PRUCritical Amanah', plan: 'Basic', payTermYears: 10, monthlyMinor: null, columns: [{ coverMinor: 540 * JT, monthlyMinor: 1.3 * JT }], maxCoverMinor: null },
  life: { productId: 'seed', productName: 'PRUCinta', plan: null, payTermYears: 10, monthlyMinor: null, columns: [{ coverMinor: 1800 * JT, monthlyMinor: 2.2 * JT }], maxCoverMinor: null },
};

/** A profile: its lead's name and its answers, ages at the next birthday (the tables' — the profile check's *"woman 26"*). */
export interface FnaProfile { key: string; name: string; phone: string; answers: FnaAnswers; plan: FnaPlan }

const goal = (type: FnaAnswers['goals'][number]['type'], target: number, years: number, saved: number, label: string | null = null) =>
  ({ type, label, targetMinor: target * JT, years, savedMinor: saved * JT, loan: null });
const asset = (type: FnaAnswers['assets'][number]['type'], amount: number | null, debt: number | null = null) =>
  ({ type, amountMinor: jtOrNull(amount), debtMinor: jtOrNull(debt) });

/**
 * **The acceptance profiles of the 2 Dec spec, and the owner's own case** (the spec's profile check;
 * the owner's case of Stefan Kurniawan; P19.44-T6 AC-2, AC-3; P19.44-T7 AC-1), as the agent would answer them with
 * P0's questions. Each is a lead of Rina's with a saved analysis, so a reviewer opens every state. **Their surnames are the
 * seed's alone** — the spec's first names with a surname no other fixture uses (*Pak Slamet Riyadi* is a lead of 19.39's,
 * *Budi Santoso* and *Dewi Lestari* members of 0417), so no name-keyed fixture or spec finds two.
 */
export const FNA_PROFILES: readonly FnaProfile[] = [
  {
    key: 'rina', name: 'Rina Pranoto', phone: '+6281200440001', plan: DEFAULT_PLAN,
    // RINA, 25 (26 next birthday): lajang, no tanggungan, first job.
    answers: {
      client: client({ age: 26, gender: 'female', married: false, dependants: false }),
      cashflow: { incomeMinor: 6 * JT, livingMinor: 4 * JT, installments: installments({ other: [0.5, null] }), creditCover: null },
      emergency: { savedMinor: 2 * JT }, protection: { health: true, income: false, life: false },
      goals: [goal('wedding', 80, 3, 5)], assets: [], pension: { retireAge: 55, fundMinor: 5 * JT, incomeMinor: 0 }, legacy: { prepared: false },
    },
  },
  {
    key: 'budi', name: 'Budi Nainggolan', phone: '+6281200440002', plan: DEFAULT_PLAN,
    // BUDI, 34: sole earner, sisa −1, cicilan 42% (KPR 3,5 + mobil 1,5); Kesehatan selain BPJS: Belum.
    answers: {
      client: client({ age: 35, gender: 'male', smoker: true, children: 2 }),
      cashflow: { incomeMinor: 12 * JT, livingMinor: 8 * JT, installments: installments({ mortgage: [3.5, null], vehicle: [1.5, null] }), creditCover: null },
      emergency: { savedMinor: 5 * JT }, protection: { health: false, income: false, life: false },
      goals: [goal('education', 200, 12, 0)], assets: [], pension: { retireAge: 55, fundMinor: 15 * JT, incomeMinor: 0 }, legacy: { prepared: false },
    },
  },
  {
    key: 'hendra', name: 'Pak Hendra Surbakti', phone: '+6281200440003', plan: DEFAULT_PLAN,
    // PAK HENDRA, 45: shop owner, Wiraswasta; emas 100 jt, properti 800 jt.
    answers: {
      client: client({ age: 46, gender: 'male', children: 3, job: 'self_employed' }),
      cashflow: { incomeMinor: 25 * JT, livingMinor: 12 * JT, installments: installments({}), creditCover: null },
      emergency: { savedMinor: 60 * JT }, protection: { health: false, income: false, life: true },
      goals: [goal('education', 400, 5, 0), goal('business', 300, 3, 0)],
      assets: [asset('gold', 100), asset('property', 800)], pension: { retireAge: 60, fundMinor: 0, incomeMinor: 0 }, legacy: { prepared: false },
    },
  },
  {
    key: 'margaretha', name: 'Ibu Margaretha Tjahjadi', phone: '+6281200440004', plan: DEFAULT_PLAN,
    // IBU MARGARETHA, 52: wealthy, close to retirement; 1 M invested, properti 2 M.
    answers: {
      client: client({ age: 53, gender: 'female', children: 2 }),
      cashflow: { incomeMinor: 40 * JT, livingMinor: 15 * JT, installments: installments({}), creditCover: null },
      emergency: { savedMinor: 200 * JT }, protection: { health: true, income: true, life: true },
      goals: [goal('worship', 100, 2, 100)],
      assets: [asset('deposit', 500), asset('mutual_fund', 300), asset('stocks', 200), asset('property', 2000)],
      pension: { retireAge: 58, fundMinor: 600 * JT, incomeMinor: 0 }, legacy: { prepared: false },
    },
  },
  {
    key: 'slamet', name: 'Pak Slamet Wahyudi', phone: '+6281200440005', plan: DEFAULT_PLAN,
    // PAK SLAMET, 63: Sudah pensiun — pension 5 + the children's 2 = 7 jt a month; tabungan untuk hari tua 150 jt.
    answers: {
      client: client({ age: 64, gender: 'male', children: 3, job: 'retired' }),
      cashflow: { incomeMinor: 7 * JT, livingMinor: 6.5 * JT, installments: installments({}), creditCover: null },
      emergency: { savedMinor: 30 * JT }, protection: { health: false, income: false, life: false },
      goals: [], assets: [], pension: { retireAge: 64, fundMinor: 150 * JT, incomeMinor: 7 * JT }, legacy: { prepared: false },
    },
  },
  {
    key: 'dewi', name: 'Ibu Dewi Sihombing', phone: '+6281200440006', plan: DEFAULT_PLAN,
    // IBU DEWI, 38: dana darurat 150 jt, 11,5 months.
    answers: {
      client: client({ age: 39, gender: 'female', children: 1 }),
      cashflow: { incomeMinor: 20 * JT, livingMinor: 11 * JT, installments: installments({ other: [2, null] }), creditCover: null },
      emergency: { savedMinor: 150 * JT }, protection: { health: true, income: false, life: false },
      goals: [goal('education', 250, 10, 20)], assets: [], pension: { retireAge: 55, fundMinor: 40 * JT, incomeMinor: 0 }, legacy: { prepared: false },
    },
  },
  {
    key: 'stefan', name: 'Stefan Rumondor', phone: '+6281200440007',
    // STEFAN KURNIAWAN, 30 (31 next birthday), the owner's case — the extra moved to the DP by *Pakai saran ini*.
    plan: { ...DEFAULT_PLAN, strategy: { ...DEFAULT_PLAN.strategy, target: 4 }, emergencyMove: 'goals' },
    answers: {
      client: client({ age: 31, gender: 'male', smoker: true, married: false, dependants: false }),
      cashflow: { incomeMinor: 140 * JT, livingMinor: 40 * JT, installments: installments({ mortgage: [40, null] }), creditCover: null },
      emergency: { savedMinor: 500 * JT }, protection: { health: true, income: false, life: false },
      goals: [goal('house', 500, 3, 0, 'DP rumah kedua')],
      assets: [asset('stocks', 1400), asset('bonds', 200)], pension: { retireAge: 45, fundMinor: 200 * JT, incomeMinor: 0 }, legacy: { prepared: false },
    },
  },
];

export interface FnaFixture { saved: number; guide: string }

/**
 * **The Financial Needs Analysis, seeded** (P19.39-T4 AC-1; P19.44-T7 AC-1; ADR-0298, ADR-0304;
 * the Financial Needs Analysis spec, *Seed*).
 *
 * | What | Who to sign in as, and what they see |
 * |---|---|
 * | **Ibu Kartika Dewanti's analysis on P0's answers** — *Umur* 43, Karyawan, tanggungan, KPR 3 jt sisa 12 th | `rina@kpm0417.test` at `/leads`: her card's document icon reopens the result — *Tangga 1 dari 5*, proteksi ±3,5 jt everywhere, Strategi +4,7 / +15,9 / +31,2, Langkah 4 *Atur rencana pensiun · Usia 60 → ±Rp 10,1 jt*, an ⓘ on each number; *PDF* makes the three pages |
 * | **The six acceptance profiles and Stefan Kurniawan**, each a lead with a saved analysis | the same account: *Budi Nainggolan* (Langkah 0, *Minus Rp 1 jt / bln*, the Kalkulator's red *Minus 1 jt*), *Ibu Dewi Sihombing* (*Lebih Rp 72 jt*, *Pindahkan kelebihan dana darurat*), *Pak Slamet Wahyudi* (the retired path), *Rina Pranoto* (c *Belum perlu*), *Pak Hendra Surbakti* (9 months), *Ibu Margaretha Tjahjadi* (±32,8 jt), *Stefan Rumondor* (the extra moved to the DP, *Semua kebutuhan tertutup ✓*) |
 * | **The patokan** — the defaults, nothing stored | `superadmin@agencyboost.test` at `/admin/platform/settings` → *Patokan Financial Needs Analysis* |
 *
 * **KARTIKA's record is re-seeded on P0's answers** when the one held is the 19.39 seed's (its *Umur* 42, no *Pekerjaan*)
 * — one a walk saved since is never undone. The profiles' leads and records are written once, by derived ids.
 */
export async function seedFnaFixture(deps: { clock: Clock; kpm0417: string; rina: string }): Promise<FnaFixture> {
  const Leads = mongoose.model(Lead.name, LeadSchema, undefined, RECOMPILE);
  const Statuses = mongoose.model(LeadStatus.name, LeadStatusSchema, undefined, RECOMPILE);
  const Records = mongoose.model(FnaRecord.name, FnaRecordSchema, undefined, RECOMPILE);
  const now = deps.clock.now().getTime();
  let saved = 0;
  const notes: string[] = [];

  const save = async (leadId: string, answers: FnaAnswers, plan: FnaPlan, daysAgo: number, replaceSeed: boolean) => {
    const id = seedObjectId('fna-fixture', 'record', deps.kpm0417, leadId);
    const held = await Records.findOne({ kpmId: deps.kpm0417, leadId, deletedAt: null }).lean().exec() as
      { _id: unknown; answers?: { client?: { job?: string } } } | null;
    // The 19.39 seed's own record (no *Pekerjaan*) is replaced; anything else held — a walk's save — is kept.
    if (held && !(replaceSeed && String(held._id) === id && !held.answers?.client?.job)) return false;
    const savedAt = new Date(now - daysAgo * DAY_MS);
    const result = analyse(answers, plan, KARTIKA_MOCKUP_RATES, FNA_PATOKAN_DEFAULTS);
    if (held) {
      // The seed's own record, rewritten in place (never deleted, invariant §6): its version moves on.
      await Records.updateOne({ _id: held._id }, {
        $set: { answers, plan, result, patokan: { ...FNA_PATOKAN_DEFAULTS }, savedAt, updatedBy: deps.rina }, $inc: { version: 1 },
      }).exec();
    } else {
      await Records.create({
        _id: new mongoose.Types.ObjectId(id),
        kpmId: deps.kpm0417, ownerMembershipId: deps.rina, leadId, answers, plan, result,
        patokan: { ...FNA_PATOKAN_DEFAULTS }, savedAt, version: 1, createdBy: deps.rina, updatedBy: deps.rina, deletedAt: null,
        createdAt: savedAt, updatedAt: savedAt,
      });
    }
    saved += 1;
    return true;
  };

  const kartika = await Leads.findOne({ kpmId: deps.kpm0417, ownerMembershipId: deps.rina, name: 'Ibu Kartika Dewanti', deletedAt: null })
    .lean().exec() as { _id: unknown } | null;
  if (kartika) {
    notes.push(await save(String(kartika._id), KARTIKA_FNA_ANSWERS, DEFAULT_PLAN, 3, true) ? 'Ibu Kartika Dewanti saved on P0’s answers' : 'Ibu Kartika Dewanti’s analysis kept');
  } else {
    notes.push('Ibu Kartika Dewanti not found');
  }

  const status = await Statuses.findOne({ kpmId: deps.kpm0417, code: 'NOT_YET_APPROACHED' }).lean().exec() as { _id: unknown } | null;
  for (const [i, profile] of FNA_PROFILES.entries()) {
    const leadId = seedObjectId('fna-fixture', 'lead', deps.kpm0417, profile.key);
    if (!(await Leads.exists({ _id: new mongoose.Types.ObjectId(leadId) }).exec())) {
      const registered = new Date(now - (10 + i) * DAY_MS);
      const first = await Leads.findOne({ kpmId: deps.kpm0417, ownerMembershipId: deps.rina, position: { $ne: null }, deletedAt: null })
        .sort({ position: 1 }).select({ position: 1 }).lean().exec() as { position: number | null } | null;
      await Leads.create({
        position: typeof first?.position === 'number' ? first.position - 1 : 0,
        _id: new mongoose.Types.ObjectId(leadId),
        kpmId: deps.kpm0417, ownerMembershipId: deps.rina, name: profile.name, type: 'sales',
        contact: { phone: profile.phone, email: null },
        statusCode: 'NOT_YET_APPROACHED', statusId: status ? String(status._id) : null,
        commitments: [], remarks: null, nextActionDate: null, nextActionNote: null,
        outcome: null, outcomeAt: null, dateRegistered: registered, source: null, joinedMembershipId: null,
        version: 2, transitions: [{ fromStatusCode: null, toStatusCode: 'NOT_YET_APPROACHED', at: registered, byMembershipId: deps.rina }],
        deletedAt: null, createdBy: deps.rina, updatedBy: deps.rina,
      });
    }
    await save(leadId, profile.answers, profile.plan, 1, false);
  }

  return {
    saved,
    guide: `  Financial Needs Analysis (P19.39, P19.44): rina@kpm0417.test — ${notes.join('; ')}; `
      + 'the acceptance profiles Rina Pranoto, Budi Nainggolan (Langkah 0, Minus Rp 1 jt), Pak Hendra Surbakti, Ibu Margaretha Tjahjadi, '
      + 'Pak Slamet Wahyudi (sudah pensiun), Ibu Dewi Sihombing (Lebih Rp 72 jt) and Stefan Rumondor (the owner’s case), each a lead with a saved analysis',
  };
}
