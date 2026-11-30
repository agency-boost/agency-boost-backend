import {
  FNA, FNA_TANGGA, type FnaAssetType, type FnaGoalType, type FnaLifeStage, type FnaPatokan, type FnaTangga,
} from '@/domain/constants/fna';

/**
 * **The Financial Needs Analysis, worked out** (P19.39-T2 AC-2; ADR-0298 §3; R8 with every *Update 27 Nov* note — the
 * later note wins, ADR-0290 §2). **Pure, and the one place each number is computed**: the questions' *Bisa disisihkan*,
 * the result (Temuan, Alur uang, Strategi, Langkah berikutnya, Kalkulator alokasi), the sheets and the three-page PDF
 * all read `analyse`. The frontend never re-declares a formula or a patokan: `POST /fna/calculate` answers this.
 *
 * - **In *jt***, as the agent types and reads; money arrives and leaves as integer minor units (invariant §9).
 * - **Every shown figure rounded to 0,1 jt** (`r1`, the stop motion's `Math.round(x*10)/10`), each tangga's monthly
 *   need rounded before it is summed — so *"3,2 + 1,5 + 11,2"* adds up on the page. **The pension's monthly saving is an
 *   estimate with ±** and is rounded to whole jt from 1 jt (`FNA.ESTIMATE_ROUND_FROM_JT`), as the stop motion's `PEN`.
 * - **The patokan come in** (`FnaPatokan`): the Super Admin's settings, never a literal here.
 * - **Protection premiums come in** (`FnaRates`): the company's own tables for the client's age, gender and smoker
 *   status, read by `FnaProtection`; `null` where the company has none.
 */

// ------------------------------------------------------------------------------------------------ inputs

export interface FnaClient {
  age: number;
  gender: 'male' | 'female';
  smoker: boolean;
  married: boolean;
  children: number;
  /** *Usaha sendiri*: the emergency fund's 9–12× patokan (R8 *Cek terhadap patokan*). */
  selfEmployed: boolean;
}

export interface FnaGoal {
  type: FnaGoalType;
  /** What the agent typed for *Lainnya*; `null` names it by its kind. */
  label: string | null;
  targetMinor: number;
  years: number;
  savedMinor: number;
}

export interface FnaAsset {
  type: FnaAssetType;
  /** *opsional* (R8 *Update 27 Nov (4)*): `null` when the client would rather not say; the total counts filled ones. */
  amountMinor: number | null;
}

/** **② Pertanyaan**: the facts, never a self-judgement (R8 *Update 27 Nov (3)*). */
export interface FnaAnswers {
  client: FnaClient;
  /** 0 *Alur uang per bulan*: penghasilan keluarga − pengeluaran hidup − cicilan. */
  cashflow: { incomeMinor: number; livingMinor: number; installmentMinor: number };
  /** 1 *Dana darurat saat ini*. */
  emergency: { savedMinor: number };
  /** 2 *Proteksi*: a Kesehatan · b Penghasilan · c Jiwa, *Belum* or *Sudah*. */
  protection: { health: boolean; income: boolean; life: boolean };
  /** 3a *Tujuan*. */
  goals: FnaGoal[];
  /** 3b *Aset & investasi* — informational; deposito feeds the emergency fund's advice. */
  assets: FnaAsset[];
  /** 4 *Pensiun di usia* and *Dana pensiun saat ini*. */
  pension: { retireAge: number; fundMinor: number };
  /** 5 *Warisan · Sudah disiapkan*. */
  legacy: { prepared: boolean };
}

/** **What the agent changes on the result**, saved with it (*Strategi*'s target and boxes; the *Kalkulator*'s). */
export interface FnaPlan {
  strategy: {
    target: 2 | 3 | 4;
    /** *Ubah biaya hidup*; `null` = the answer. */
    livingMinor: number | null;
    /** *Pensiun di usia* (Tangga 4 only); `null` = the answer. */
    retireAge: number | null;
  };
  allocation: FnaAllocationInput;
}

/** **The Kalkulator alokasi's inputs**: every `null` reads the answers (or, alone, nothing). */
export interface FnaAllocationInput {
  incomeMinor: number | null;
  livingMinor: number | null;
  installmentMinor: number | null;
  /** *Penuh dalam 12 / 18 / 24 bln*. */
  emergencyFillMonths: number | null;
  /** a Kesehatan's premium, typed (*"the agent types its premium directly"*); `null` = the table's estimate. */
  healthPremiumMinor: number | null;
  /** b Penghasilan's and c Jiwa's santunan; `null` = the patokan's target. */
  incomeCoverMinor: number | null;
  lifeCoverMinor: number | null;
  /** The goals as the Kalkulator holds them: *butuh* (net of what is saved) and the years; `null` = the answers'. */
  goals: { type: FnaGoalType; label: string | null; needMinor: number; years: number }[] | null;
  retireAge: number | null;
  /** *Dana dibutuhkan*; `null` = *otomatis* (70% × penghasilan × 12 × 25). */
  pensionTargetMinor: number | null;
  /** *Sudah ada*; `null` = the answer. */
  pensionFundMinor: number | null;
  /** *Hasil investasi % per tahun*; `null` = the patokan. */
  returnPct: number | null;
  /** The amount typed per tangga 1–5; `null` = the automatic in-order split. */
  amountsMinor: number[] | null;
}

/** **A protection layer's rates** from the company's table: the premium per month at each santunan column. */
export interface FnaLayerRate {
  productId: string;
  productName: string;
  /** The plan or option the estimate used — *Bronze A*, *Basic* — or `null`. */
  plan: string | null;
  /** The pay term, in years, or `null`. */
  payTermYears: number | null;
  /** a Kesehatan: the monthly premium. */
  monthlyMinor: number | null;
  /** b and c: each santunan column with its monthly premium, ascending. */
  columns: { coverMinor: number; monthlyMinor: number }[];
}

export interface FnaRates {
  health: FnaLayerRate | null;
  income: FnaLayerRate | null;
  life: FnaLayerRate | null;
}

export const NO_RATES: FnaRates = { health: null, income: null, life: null };

export const EMPTY_ALLOCATION: FnaAllocationInput = {
  incomeMinor: null, livingMinor: null, installmentMinor: null, emergencyFillMonths: null, healthPremiumMinor: null,
  incomeCoverMinor: null, lifeCoverMinor: null, goals: null, retireAge: null, pensionTargetMinor: null,
  pensionFundMinor: null, returnPct: null, amountsMinor: null,
};

export const DEFAULT_PLAN: FnaPlan = {
  strategy: { target: FNA.STRATEGY_TARGET_DEFAULT as 2, livingMinor: null, retireAge: null },
  allocation: EMPTY_ALLOCATION,
};

// ------------------------------------------------------------------------------------------------ numbers

/** Minor units → jt. */
export const jtOf = (minor: number): number => minor / FNA.JT_MINOR;
/** jt → minor units, exact to the sen. */
export const minorOf = (jt: number): number => Math.round(jt * FNA.JT_MINOR);
/** **0,1 jt** — every figure shown. */
export const r1 = (jt: number): number => Math.round(jt * 10) / 10;
/** **An estimate with ±**: whole jt from 1 jt up, 0,1 jt below. */
export const rEstimate = (jt: number): number => (Math.abs(jt) >= FNA.ESTIMATE_ROUND_FROM_JT ? Math.round(jt) : r1(jt));
const pct = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const clampPct = (n: number): number => Math.max(0, Math.min(100, n));

// ------------------------------------------------------------------------------------------------ the parts

/** **Tahap hidup** (R8): from the answers, first rule wins; never shown, kept on the result. */
export function lifeStageOf(client: FnaClient, retireAge: number): FnaLifeStage {
  if (client.age >= retireAge) return 'retired';
  if (retireAge - client.age <= 10) return 'pre_retirement';
  // *"married and/or children, and the youngest child still in school (or age < 45 with children)"*: the questions do
  // not ask the youngest child's age, so the bracket's proxy is the rule (OD-571).
  if (client.children > 0 && client.age < 45) return 'family';
  // *"age 45+ and children grown / no dependants"*.
  if (client.age >= 45) return 'peak';
  if (!client.married && client.children === 0 && client.age < 35) return 'early_career';
  // Nothing matched (married without children under 45, single 35–44): OD-571's default.
  return client.married ? 'family' : 'early_career';
}

/** **The emergency fund's target months**: self-employed, then family (spouse or children), then single. */
export function emergencyMonthsOf(client: FnaClient, p: FnaPatokan): number {
  if (client.selfEmployed) return p.emergencyMonthsSelfEmployed;
  return client.married || client.children > 0 ? p.emergencyMonthsFamily : p.emergencyMonthsSingle;
}

/**
 * **The pension's monthly saving** (R8 *4 Pensiun detail*, *Update 27 Nov (pensiun + status)*): `(target − fund grown) ÷
 * the future-value factor of a monthly annuity` at the **real** return (`(return − inflation) / 12` a month), over the
 * months to that age — at least twelve. Zero when what exists, grown, is enough. Today's money throughout.
 */
export function pensionMonthlyJt(targetJt: number, fundJt: number, months: number, returnPct: number, inflationPct: number): number {
  const n = Math.max(12, months);
  const r = (returnPct - inflationPct) / 1200;
  if (Math.abs(r) < 1e-9) return Math.max(0, (targetJt - fundJt) / n);
  const g = Math.pow(1 + r, n);
  return Math.max(0, (targetJt - fundJt * g) / ((g - 1) / r));
}

/** **A layer's premium for a santunan**: the rate of the largest column not above it, else the smallest (OD-575). */
export function premiumForCover(rate: FnaLayerRate | null, coverJt: number): number | null {
  if (!rate || rate.columns.length === 0 || coverJt <= 0) return rate && coverJt <= 0 ? 0 : null;
  const columns = [...rate.columns].sort((a, b) => a.coverMinor - b.coverMinor);
  const below = columns.filter((c) => jtOf(c.coverMinor) <= coverJt + 1e-9);
  const column = below.length > 0 ? below[below.length - 1] : columns[0];
  return (coverJt * jtOf(column.monthlyMinor)) / jtOf(column.coverMinor);
}

/** **The automatic in-order split** (*"fills tangga 1 → 5 in order, each up to its monthly need"*). */
export function fillInOrder(leftJt: number, needsJt: readonly number[]): number[] {
  let left = Math.max(0, r1(leftJt));
  return needsJt.map((need) => {
    const x = need > 0 ? Math.min(left, need) : 0;
    left = r1(left - x);
    return r1(x);
  });
}

// ------------------------------------------------------------------------------------------------ the result

export type FnaTone = 'ok' | 'warn' | 'bad' | 'none';

export interface FnaCashflow {
  incomeJt: number; livingJt: number; installmentJt: number; spareJt: number;
  livingPct: number; installmentPct: number; sparePct: number;
  /** *Bisa disisihkan*'s colour: green ≥ `savingMinPct`, amber 1–9%, red ≤ 0. */
  spareTone: 'ok' | 'warn' | 'bad';
  /** *✓ Aman*: something can be set aside and cicilan ≤ `installmentMaxPct`; else *Perlu dicek*. */
  safe: boolean;
  installmentOver: boolean;
  livingOver: boolean;
}

export interface FnaEmergency {
  savedJt: number; monthlyCostJt: number; months: number; targetMonths: number; targetMonthsMax: number | null;
  targetJt: number; gapJt: number; progressPct: number; done: boolean; tone: FnaTone;
  /** *Kurang ÷ 12 bulan*, and the sheet's 12 · 18 · 24. */
  fillMonths: number; monthlyJt: number; options: { months: number; monthlyJt: number }[];
  /** Deposito from *Aset*, and whether it covers the gap (*"Pindahkan Rp 38 jt dari deposito"*). */
  depositJt: number; depositCovers: boolean;
}

export interface FnaLayer {
  key: 'health' | 'income' | 'life';
  has: boolean;
  /** Target santunan (b, c); `null` for a Kesehatan (rawat inap). */
  coverJt: number | null;
  coverMaxJt: number | null;
  /** Its monthly premium at the target, from the table; `null` where there is none. */
  premiumJt: number | null;
  rate: { productId: string; productName: string; plan: string | null; payTermYears: number | null } | null;
}

export interface FnaProtection {
  yearlyIncomeJt: number; budgetJt: number; has: number; done: boolean; tone: FnaTone;
  layers: FnaLayer[];
  /** The Proteksi sheet: the missing layers, their total and what the budget buys in order. */
  missing: { key: FnaLayer['key']; coverJt: number | null; premiumJt: number | null }[];
  totalJt: number | null; overJt: number;
  fits: { key: FnaLayer['key']; coverJt: number | null; premiumJt: number; partial: boolean }[];
  later: FnaLayer['key'][];
}

export interface FnaGoalView {
  type: FnaGoalType; label: string | null; targetJt: number; years: number; savedJt: number; monthlyJt: number;
}

export interface FnaGoals {
  goals: FnaGoalView[]; monthlyJt: number; ableJt: number; gapJt: number; progressPct: number;
  done: boolean; tone: FnaTone;
  /** The *Atur ulang tujuan* sheet's options (each the new total per month). */
  options: { kind: 'first' | 'later' | 'smaller'; goal: number; monthlyJt: number; years: number; targetJt: number }[];
}

export interface FnaPension {
  retireAge: number; yearsLeft: number; months: number; incomeJt: number; needMonthlyJt: number; yearlyJt: number;
  fundNeededJt: number; fundJt: number; gapJt: number; flatMonthlyJt: number; monthlyJt: number; progressPct: number;
  done: boolean; tone: FnaTone;
  /** *Pensiun di usia 60* · *Usia 60 + hidup 60%* · *Tambah penghasilan*. */
  later: { retireAge: number; monthlyJt: number; leanerMonthlyJt: number; leanerPct: number } | null;
}

export interface FnaFlowRow { key: 'living' | 'installment' | FnaTangga; nowJt: number; idealJt: number }

export interface FnaFlow {
  incomeJt: number;
  rows: FnaFlowRow[];
  /** Each tangga's monthly need the ideal fills to: 1 kurang ÷ 12, 2 the premium budget while a layer is missing, … */
  needsJt: number[];
  idealLivingJt: number; savingJt: number;
}

export interface FnaStrategyTarget {
  target: 2 | 3 | 4; livingJt: number; retireAge: number;
  rows: { key: 'living' | 'installment' | FnaTangga; jt: number }[];
  requiredJt: number; addJt: number;
  /** *"Atau hemat biaya hidup Rp x jt, jadi Rp z jt"* — `null` when *"Hemat biaya hidup saja tidak cukup"*. */
  saveTo: number | null;
}

export interface FnaStrategy extends FnaStrategyTarget {
  /** All three targets at the same living cost and age, for the PDF's table. */
  all: FnaStrategyTarget[];
}

export interface FnaAllocationRow {
  tangga: FnaTangga; needJt: number; amountJt: number; full: boolean;
}

export interface FnaAllocation {
  incomeJt: number; livingJt: number; installmentJt: number; livingPct: number; installmentPct: number;
  livingOver: boolean; installmentOver: boolean; spareJt: number;
  fillMonths: number; emergencyGapJt: number;
  layers: { key: FnaLayer['key']; coverJt: number | null; premiumJt: number | null; paidJt: number; status: 'full' | 'part' | 'none' }[];
  protectionFromBudget: boolean;
  goals: { type: FnaGoalType; label: string | null; needJt: number; years: number; monthlyJt: number }[];
  pension: { retireAge: number; yearsLeft: number; targetJt: number; autoTargetJt: number; fundJt: number; returnPct: number; monthlyJt: number };
  rows: FnaAllocationRow[];
  automatic: boolean;
  dividedJt: number; leftJt: number; uncoveredJt: number;
  /** *Cukup sampai Tangga n*: the highest n where 1…n are full; 0 = *Belum tangga 1*. */
  fullUpTo: number;
  /** *Penghasilan yang diperlukan per tangga* (PDF page 3): biaya hidup + cicilan + needs of 1…n. */
  incomeFor: { tangga: number; incomeJt: number; addJt: number }[];
}

export interface FnaStep {
  tangga: 1 | 2 | 3 | 4;
  kind: 'emergency' | 'protection' | 'goals' | 'pension';
  /** What fits for this tangga in the ideal split (*Muat Rp x / bulan*). */
  fitsJt: number;
}

export interface FnaAnalysis {
  lifeStage: FnaLifeStage;
  ladder: { done: boolean[]; reached: number; focus: number | null };
  cashflow: FnaCashflow;
  emergency: FnaEmergency;
  protection: FnaProtection;
  goals: FnaGoals;
  pension: FnaPension;
  legacy: { prepared: boolean; tone: FnaTone };
  assets: { items: { type: FnaAssetType; amountJt: number | null }[]; totalJt: number };
  /** *Sudah baik*'s chips, by code. */
  good: ('installment' | 'saving' | 'health' | 'income' | 'life' | 'emergency' | 'goals' | 'pension' | 'legacy' | 'assets')[];
  flow: FnaFlow;
  strategy: FnaStrategy;
  steps: FnaStep[];
  allocation: FnaAllocation;
}

// ------------------------------------------------------------------------------------------------ analyse

function cashflowOf(a: FnaAnswers, p: FnaPatokan): FnaCashflow {
  const incomeJt = jtOf(a.cashflow.incomeMinor);
  const livingJt = jtOf(a.cashflow.livingMinor);
  const installmentJt = jtOf(a.cashflow.installmentMinor);
  const spareJt = r1(incomeJt - livingJt - installmentJt);
  const spareShare = incomeJt > 0 ? (spareJt / incomeJt) * 100 : 0;
  const installmentOver = incomeJt > 0 ? (installmentJt / incomeJt) * 100 > p.installmentMaxPct + 1e-9 : installmentJt > 0;
  return {
    incomeJt: r1(incomeJt), livingJt: r1(livingJt), installmentJt: r1(installmentJt), spareJt,
    livingPct: pct(livingJt, incomeJt), installmentPct: pct(installmentJt, incomeJt), sparePct: pct(spareJt, incomeJt),
    spareTone: spareJt <= 0 ? 'bad' : spareShare + 1e-9 >= p.savingMinPct ? 'ok' : 'warn',
    safe: spareJt > 0 && !installmentOver,
    installmentOver,
    livingOver: incomeJt > 0 && (livingJt / incomeJt) * 100 > p.livingMaxPct + 1e-9,
  };
}

function emergencyOf(a: FnaAnswers, p: FnaPatokan): FnaEmergency {
  const savedJt = jtOf(a.emergency.savedMinor);
  const monthlyCostJt = r1(jtOf(a.cashflow.livingMinor) + jtOf(a.cashflow.installmentMinor));
  const targetMonths = emergencyMonthsOf(a.client, p);
  const targetJt = r1(targetMonths * monthlyCostJt);
  const gapJt = r1(Math.max(0, targetJt - savedJt));
  const done = gapJt <= 0;
  const depositJt = r1(a.assets.filter((x) => x.type === 'deposit').reduce((s, x) => s + jtOf(x.amountMinor ?? 0), 0));
  return {
    savedJt: r1(savedJt), monthlyCostJt,
    months: monthlyCostJt > 0 ? Math.floor((savedJt / monthlyCostJt) * 10) / 10 : 0,
    targetMonths,
    targetMonthsMax: a.client.selfEmployed ? p.emergencyMonthsSelfEmployedMax : null,
    targetJt, gapJt,
    progressPct: targetJt > 0 ? clampPct(pct(savedJt, targetJt)) : 100,
    done, tone: done ? 'ok' : savedJt > 0 ? 'warn' : 'bad',
    fillMonths: p.emergencyFillMonths,
    monthlyJt: r1(gapJt / p.emergencyFillMonths),
    options: FNA.EMERGENCY_FILL_OPTIONS.map((months) => ({ months, monthlyJt: r1(gapJt / months) })),
    depositJt, depositCovers: !done && depositJt >= gapJt,
  };
}

function protectionOf(a: FnaAnswers, rates: FnaRates, p: FnaPatokan): FnaProtection {
  const incomeJt = jtOf(a.cashflow.incomeMinor);
  const yearlyIncomeJt = r1(incomeJt * 12);
  const budgetJt = r1((incomeJt * p.premiumBudgetPct) / 100);
  const ci = r1(yearlyIncomeJt * p.ciCoverYears);
  const life = r1(yearlyIncomeJt * p.lifeCoverYears);
  const rateOf = (r: FnaLayerRate | null) => (r ? { productId: r.productId, productName: r.productName, plan: r.plan, payTermYears: r.payTermYears } : null);
  const healthPremium = rates.health?.monthlyMinor != null ? jtOf(rates.health.monthlyMinor) : null;
  const incomePremium = premiumForCover(rates.income, ci);
  const lifePremium = premiumForCover(rates.life, life);
  const layers: FnaLayer[] = [
    { key: 'health', has: a.protection.health, coverJt: null, coverMaxJt: null, premiumJt: healthPremium === null ? null : r1(healthPremium), rate: rateOf(rates.health) },
    { key: 'income', has: a.protection.income, coverJt: ci, coverMaxJt: r1(yearlyIncomeJt * p.ciCoverYearsMax), premiumJt: incomePremium === null ? null : r1(incomePremium), rate: rateOf(rates.income) },
    { key: 'life', has: a.protection.life, coverJt: life, coverMaxJt: null, premiumJt: lifePremium === null ? null : r1(lifePremium), rate: rateOf(rates.life) },
  ];
  const has = layers.filter((l) => l.has).length;
  const missing = layers.filter((l) => !l.has).map((l) => ({ key: l.key, coverJt: l.coverJt, premiumJt: l.premiumJt }));
  const known = missing.every((m) => m.premiumJt !== null);
  const totalJt = known ? r1(missing.reduce((s, m) => s + (m.premiumJt ?? 0), 0)) : null;
  // *"Yang muat"*: in order, each layer that fits whole; the first that does not, cut to what is left when that is at
  // least `PARTIAL_COVER_MIN_PCT` of it (rounded down to 10 jt); the rest *menyusul* (OD-576).
  const fits: FnaProtection['fits'] = [];
  const later: FnaLayer['key'][] = [];
  let left = budgetJt;
  let stopped = false;
  for (const m of missing) {
    if (stopped || m.premiumJt === null) { later.push(m.key); stopped = stopped || m.premiumJt === null; continue; }
    if (m.premiumJt <= left + 1e-9) {
      fits.push({ key: m.key, coverJt: m.coverJt, premiumJt: m.premiumJt, partial: false });
      left = r1(left - m.premiumJt);
      continue;
    }
    stopped = true;
    const share = m.premiumJt > 0 ? (left / m.premiumJt) * 100 : 0;
    if (m.coverJt !== null && share >= FNA.PARTIAL_COVER_MIN_PCT) {
      const cover = Math.floor((m.coverJt * left) / m.premiumJt / FNA.COVER_ROUND_JT) * FNA.COVER_ROUND_JT;
      const rate = m.key === 'income' ? rates.income : rates.life;
      const premium = premiumForCover(rate, cover);
      if (cover > 0 && premium !== null) {
        fits.push({ key: m.key, coverJt: cover, premiumJt: r1(premium), partial: true });
        continue;
      }
    }
    later.push(m.key);
  }
  return {
    yearlyIncomeJt, budgetJt, has, done: has === 3,
    tone: has === 3 ? 'ok' : has === 2 ? 'warn' : 'bad',
    layers, missing, totalJt, overJt: totalJt === null ? 0 : r1(Math.max(0, totalJt - budgetJt)), fits, later,
  };
}

function goalsOf(a: FnaAnswers, cash: FnaCashflow): FnaGoals {
  const goals: FnaGoalView[] = a.goals.map((g) => {
    const targetJt = jtOf(g.targetMinor);
    const savedJt = jtOf(g.savedMinor);
    const monthly = g.years > 0 ? Math.max(0, targetJt - savedJt) / (g.years * 12) : 0;
    return { type: g.type, label: g.label, targetJt: r1(targetJt), years: g.years, savedJt: r1(savedJt), monthlyJt: r1(monthly) };
  });
  // Each goal rounded, then summed: *"Rp 2,9 + 8,3 = Rp 11,2 jt / bln"* adds up on the page.
  const monthlyJt = r1(goals.reduce((s, g) => s + g.monthlyJt, 0));
  const ableJt = Math.max(0, cash.spareJt);
  const gapJt = r1(Math.max(0, monthlyJt - ableJt));
  const any = goals.length > 0;
  const done = any && gapJt <= 0;
  const options: FnaGoals['options'] = [];
  if (any && !done) {
    const order = goals.map((g, i) => ({ g, i })).sort((x, y) => y.g.monthlyJt - x.g.monthlyJt);
    const biggest = order[0];
    if (goals.length > 1) {
      const smallest = order[order.length - 1];
      options.push({ kind: 'first', goal: smallest.i, monthlyJt: smallest.g.monthlyJt, years: smallest.g.years, targetJt: smallest.g.targetJt });
    }
    const rest = r1(monthlyJt - biggest.g.monthlyJt);
    const net = Math.max(0, biggest.g.targetJt - biggest.g.savedJt);
    const laterYears = Math.min(FNA.GOAL_YEARS_MAX, biggest.g.years * 2);
    options.push({ kind: 'later', goal: biggest.i, years: laterYears, targetJt: biggest.g.targetJt, monthlyJt: r1(rest + r1(net / (laterYears * 12))) });
    // *"Rumah lebih kecil (Rp 300 jt)"*: 60% of the target, to the nearest 50 jt below (OD-577).
    const smaller = Math.max(0, Math.floor((biggest.g.targetJt * 0.6) / 50) * 50) || r1(biggest.g.targetJt * 0.6);
    options.push({ kind: 'smaller', goal: biggest.i, years: biggest.g.years, targetJt: smaller, monthlyJt: r1(rest + r1(Math.max(0, smaller - biggest.g.savedJt) / (biggest.g.years * 12))) });
  }
  return {
    goals, monthlyJt, ableJt, gapJt,
    progressPct: monthlyJt > 0 ? clampPct(pct(ableJt, monthlyJt)) : any ? 100 : 0,
    done, tone: !any ? 'none' : done ? 'ok' : ableJt * 2 >= monthlyJt ? 'warn' : 'bad',
    options: options.slice(0, FNA.PDF_OPTIONS),
  };
}

function pensionAt(
  incomeJt: number, client: FnaClient, retireAge: number, fundJt: number, p: FnaPatokan, incomePct = p.pensionIncomePct,
  returnPct = p.investReturnPct,
) {
  const yearsLeft = Math.max(0, retireAge - client.age);
  const months = yearsLeft * 12;
  const needMonthlyJt = (incomeJt * incomePct) / 100;
  const fundNeededJt = needMonthlyJt * 12 * p.pensionYears;
  return {
    yearsLeft, months, needMonthlyJt, fundNeededJt,
    monthlyJt: pensionMonthlyJt(fundNeededJt, fundJt, months, returnPct, p.inflationPct),
  };
}

function pensionOf(a: FnaAnswers, p: FnaPatokan): FnaPension {
  const incomeJt = jtOf(a.cashflow.incomeMinor);
  const fundJt = jtOf(a.pension.fundMinor);
  const at = pensionAt(incomeJt, a.client, a.pension.retireAge, fundJt, p);
  const gapJt = r1(Math.max(0, at.fundNeededJt - fundJt));
  const monthlyJt = rEstimate(at.monthlyJt);
  const done = at.monthlyJt <= 0;
  const laterAge = Math.min(FNA.RETIRE_AGE_MAX, Math.max(FNA.RETIRE_AGE_LATER, a.pension.retireAge + 5));
  const later = done || laterAge <= a.pension.retireAge ? null : {
    retireAge: laterAge,
    monthlyJt: rEstimate(pensionAt(incomeJt, a.client, laterAge, fundJt, p).monthlyJt),
    leanerMonthlyJt: rEstimate(pensionAt(incomeJt, a.client, laterAge, fundJt, p, FNA.PENSION_LEANER_PCT).monthlyJt),
    leanerPct: FNA.PENSION_LEANER_PCT,
  };
  return {
    retireAge: a.pension.retireAge, yearsLeft: at.yearsLeft, months: at.months, incomeJt: r1(incomeJt),
    needMonthlyJt: r1(at.needMonthlyJt), yearlyJt: r1(at.needMonthlyJt * 12), fundNeededJt: r1(at.fundNeededJt),
    fundJt: r1(fundJt), gapJt,
    flatMonthlyJt: rEstimate(gapJt / Math.max(12, at.months)),
    monthlyJt, progressPct: at.fundNeededJt > 0 ? clampPct(pct(fundJt, at.fundNeededJt)) : 100,
    done, tone: done ? 'ok' : fundJt > 0 ? 'warn' : 'bad', later,
  };
}

/**
 * **Alur uang · sekarang vs ideal** (R8 *Update 27 Nov (5)* item 4, final): *Sekarang* = living, instalments, and what
 * can be set aside filling tangga 1 → 5 in order; *Ideal* = living at most `livingMaxPct` of income, instalments as
 * they are, the money left filling the same tangga in order, each up to its monthly need — 1 *kurang ÷ 12 bulan*, 2 the
 * premium budget while a layer is missing, 3 the goals' monthly saving, 4 the pension's, 5 *ikut proteksi jiwa* (none).
 */
function flowOf(cash: FnaCashflow, em: FnaEmergency, pr: FnaProtection, go: FnaGoals, pe: FnaPension, p: FnaPatokan): FnaFlow {
  const needsJt = [em.monthlyJt, pr.done ? 0 : pr.budgetJt, go.monthlyJt, pe.monthlyJt, 0];
  const idealLivingJt = r1(Math.min(cash.livingJt, (cash.incomeJt * p.livingMaxPct) / 100));
  const now = fillInOrder(cash.spareJt, needsJt);
  const ideal = fillInOrder(cash.incomeJt - idealLivingJt - cash.installmentJt, needsJt);
  return {
    incomeJt: cash.incomeJt,
    rows: [
      { key: 'living', nowJt: cash.livingJt, idealJt: idealLivingJt },
      { key: 'installment', nowJt: cash.installmentJt, idealJt: cash.installmentJt },
      ...FNA_TANGGA.map((key, i) => ({ key, nowJt: now[i], idealJt: ideal[i] })),
    ],
    needsJt, idealLivingJt, savingJt: r1(cash.livingJt - idealLivingJt),
  };
}

function strategyTarget(
  target: 2 | 3 | 4, livingJt: number, retireAge: number, a: FnaAnswers, cash: FnaCashflow, flow: FnaFlow, p: FnaPatokan,
): FnaStrategyTarget {
  const pension = rEstimate(pensionAt(cash.incomeJt, a.client, retireAge, jtOf(a.pension.fundMinor), p).monthlyJt);
  // Strategi's needs: 1 kurang ÷ 12, 2 the premium budget (*"premi ±10% × penghasilan"*), 3 the goals, 4 the pension.
  const needs = [flow.needsJt[0], r1((cash.incomeJt * p.premiumBudgetPct) / 100), flow.needsJt[2], pension];
  const tangga = needs.slice(0, target);
  const sum = r1(tangga.reduce((s, n) => s + n, 0));
  const requiredJt = r1(livingJt + cash.installmentJt + sum);
  const addJt = r1(requiredJt - cash.incomeJt);
  const fitLiving = r1(cash.incomeJt - cash.installmentJt - sum);
  return {
    target, livingJt: r1(livingJt), retireAge,
    rows: [
      { key: 'living', jt: r1(livingJt) }, { key: 'installment', jt: cash.installmentJt },
      ...tangga.map((jt, i) => ({ key: FNA_TANGGA[i], jt })),
    ],
    requiredJt, addJt,
    saveTo: addJt > 0 && fitLiving >= FNA.STRATEGY_MIN_LIVING_JT ? fitLiving : null,
  };
}

function strategyOf(a: FnaAnswers, plan: FnaPlan, cash: FnaCashflow, flow: FnaFlow, p: FnaPatokan): FnaStrategy {
  const livingJt = plan.strategy.livingMinor === null ? cash.livingJt : jtOf(plan.strategy.livingMinor);
  const retireAge = plan.strategy.retireAge ?? a.pension.retireAge;
  const pick = strategyTarget(plan.strategy.target, livingJt, retireAge, a, cash, flow, p);
  return {
    ...pick,
    all: FNA.STRATEGY_TARGETS.map((t) => strategyTarget(t as 2 | 3 | 4, livingJt, retireAge, a, cash, flow, p)),
  };
}

/**
 * **Kalkulator alokasi** (R8 5b with its updates, the latest wins): penghasilan, biaya hidup and cicilan; the money left
 * filled into tangga 1–5 in order up to each need — or the amounts typed per tangga; each tangga's settings recalculate
 * its need. Alone (no answers), it starts from what the agent types.
 */
export function allocationOf(a: FnaAnswers | null, input: FnaAllocationInput, rates: FnaRates, p: FnaPatokan): FnaAllocation {
  const client: FnaClient = a?.client ?? { age: 30, gender: 'female', smoker: false, married: true, children: 0, selfEmployed: false };
  const incomeJt = jtOf(input.incomeMinor ?? a?.cashflow.incomeMinor ?? 0);
  const livingJt = jtOf(input.livingMinor ?? a?.cashflow.livingMinor ?? 0);
  const installmentJt = jtOf(input.installmentMinor ?? a?.cashflow.installmentMinor ?? 0);
  const spareJt = r1(Math.max(0, incomeJt - livingJt - installmentJt));
  // 1 Dana darurat: the target months of (living + instalments) as entered, less what is saved, ÷ *Penuh dalam*.
  const fillMonths = input.emergencyFillMonths ?? p.emergencyFillMonths;
  const emergencyGapJt = r1(Math.max(0, emergencyMonthsOf(client, p) * r1(livingJt + installmentJt) - jtOf(a?.emergency.savedMinor ?? 0)));
  // 2 Proteksi: the three premiums; a typed, b and c from their santunan and the table.
  // The santunan start from the client's own income (the answers'), as the stop motion's boxes do (540 jt, 1.800 jt);
  // alone, from the income typed. *Dana dibutuhkan* follows the income typed (*"70% × entered penghasilan"*).
  const yearly = (a ? jtOf(a.cashflow.incomeMinor) : incomeJt) * 12;
  const healthPremium = input.healthPremiumMinor !== null ? jtOf(input.healthPremiumMinor)
    : rates.health?.monthlyMinor != null ? r1(jtOf(rates.health.monthlyMinor)) : null;
  const incomeCover = input.incomeCoverMinor !== null ? jtOf(input.incomeCoverMinor) : r1(yearly * p.ciCoverYears);
  const lifeCover = input.lifeCoverMinor !== null ? jtOf(input.lifeCoverMinor) : r1(yearly * p.lifeCoverYears);
  const premiums = [
    healthPremium === null ? null : r1(healthPremium),
    premiumForCover(rates.income, incomeCover),
    premiumForCover(rates.life, lifeCover),
  ].map((x) => (x === null ? null : r1(x)));
  const protectionFromBudget = premiums.every((x) => x === null);
  const protectionNeed = protectionFromBudget
    ? r1((incomeJt * p.premiumBudgetPct) / 100)
    : r1(premiums.reduce<number>((s, x) => s + (x ?? 0), 0));
  // 3 Tujuan: each goal's butuh ÷ (years × 12).
  const goals = (input.goals ?? (a?.goals ?? []).map((g) => ({
    type: g.type, label: g.label, needMinor: Math.max(0, g.targetMinor - g.savedMinor), years: g.years,
  }))).map((g) => ({
    type: g.type, label: g.label, needJt: r1(jtOf(g.needMinor)), years: g.years,
    monthlyJt: g.years > 0 ? r1(jtOf(g.needMinor) / (g.years * 12)) : 0,
  }));
  const goalsNeed = r1(goals.reduce((s, g) => s + g.monthlyJt, 0));
  // 4 Pensiun: *Dana dibutuhkan* (otomatis 70% × penghasilan × 12 × 25), *Sudah ada*, *Hasil investasi*.
  const retireAge = input.retireAge ?? a?.pension.retireAge ?? FNA.RETIRE_AGE_DEFAULT;
  const autoTargetJt = r1(((incomeJt * p.pensionIncomePct) / 100) * 12 * p.pensionYears);
  const targetJt = input.pensionTargetMinor !== null ? jtOf(input.pensionTargetMinor) : autoTargetJt;
  const fundJt = jtOf(input.pensionFundMinor ?? a?.pension.fundMinor ?? 0);
  const returnPct = input.returnPct ?? p.investReturnPct;
  const yearsLeft = Math.max(0, retireAge - client.age);
  const pensionNeed = rEstimate(pensionMonthlyJt(targetJt, fundJt, yearsLeft * 12, returnPct, p.inflationPct));
  const needs = [r1(emergencyGapJt / fillMonths), protectionNeed, goalsNeed, pensionNeed, 0];
  const automatic = input.amountsMinor === null || input.amountsMinor.length !== 5;
  const amounts = automatic ? fillInOrder(spareJt, needs) : input.amountsMinor!.map((m) => r1(Math.max(0, jtOf(m))));
  const rows = FNA_TANGGA.map((tangga, i) => ({
    tangga, needJt: needs[i], amountJt: amounts[i], full: needs[i] > 0 && amounts[i] + 1e-9 >= needs[i],
  }));
  let fullUpTo = 0;
  for (let i = 0; i < 4; i += 1) {
    if (needs[i] <= 0 || amounts[i] + 1e-9 >= needs[i]) fullUpTo = i + 1;
    else break;
  }
  // The Proteksi row's amount pays a → b → c in order.
  let paid = amounts[1];
  const layers = (['health', 'income', 'life'] as const).map((key, i) => {
    const premium = premiums[i];
    const x = premium === null ? 0 : Math.min(paid, premium);
    paid = r1(paid - x);
    return {
      key, coverJt: key === 'health' ? null : r1(key === 'income' ? incomeCover : lifeCover), premiumJt: premium,
      paidJt: r1(x), status: (premium !== null && premium > 0 && x + 1e-9 >= premium ? 'full' : x > 0 ? 'part' : 'none') as 'full' | 'part' | 'none',
    };
  });
  const dividedJt = r1(amounts.reduce((s, x) => s + x, 0));
  let cumulative = r1(livingJt + installmentJt);
  const incomeFor = [1, 2, 3, 4].map((tangga) => {
    cumulative = r1(cumulative + needs[tangga - 1]);
    return { tangga, incomeJt: cumulative, addJt: r1(cumulative - incomeJt) };
  });
  return {
    incomeJt: r1(incomeJt), livingJt: r1(livingJt), installmentJt: r1(installmentJt),
    livingPct: pct(livingJt, incomeJt), installmentPct: pct(installmentJt, incomeJt),
    livingOver: incomeJt > 0 && (livingJt / incomeJt) * 100 > p.livingMaxPct + 1e-9,
    installmentOver: incomeJt > 0 && (installmentJt / incomeJt) * 100 > p.installmentMaxPct + 1e-9,
    spareJt, fillMonths, emergencyGapJt, layers, protectionFromBudget, goals,
    pension: { retireAge, yearsLeft, targetJt: r1(targetJt), autoTargetJt, fundJt: r1(fundJt), returnPct, monthlyJt: pensionNeed },
    rows, automatic, dividedJt, leftJt: r1(spareJt - dividedJt),
    uncoveredJt: r1(rows.reduce((s, r) => s + Math.max(0, r.needJt - r.amountJt), 0)),
    fullUpTo, incomeFor,
  };
}

/** **The whole analysis** for the answers, the plan, the company's rates and the patokan. */
export function analyse(a: FnaAnswers, plan: FnaPlan, rates: FnaRates, p: FnaPatokan): FnaAnalysis {
  const cashflow = cashflowOf(a, p);
  const emergency = emergencyOf(a, p);
  const protection = protectionOf(a, rates, p);
  const goals = goalsOf(a, cashflow);
  const pension = pensionOf(a, p);
  const legacy = { prepared: a.legacy.prepared, tone: (a.legacy.prepared ? 'ok' : 'none') as FnaTone };
  // **The ladder** (R8): a step counts as done only when every step below it is done; the focus is the first not done.
  const raw = [emergency.done, protection.done, goals.done, pension.done, legacy.prepared];
  const done = raw.map((_, i) => raw.slice(0, i + 1).every(Boolean));
  const reached = done.filter(Boolean).length;
  const flow = flowOf(cashflow, emergency, protection, goals, pension, p);
  const items = a.assets.map((x) => ({ type: x.type, amountJt: x.amountMinor === null ? null : r1(jtOf(x.amountMinor)) }));
  const good: FnaAnalysis['good'] = [];
  if (!cashflow.installmentOver && cashflow.incomeJt > 0) good.push('installment');
  if (cashflow.spareTone === 'ok') good.push('saving');
  if (a.protection.health) good.push('health');
  if (a.protection.income) good.push('income');
  if (a.protection.life) good.push('life');
  if (emergency.done) good.push('emergency');
  if (goals.done) good.push('goals');
  if (pension.done) good.push('pension');
  if (legacy.prepared) good.push('legacy');
  if (items.length > 0) good.push('assets');
  const steps: FnaStep[] = [];
  if (!emergency.done) steps.push({ tangga: 1, kind: 'emergency', fitsJt: flow.rows[2].idealJt });
  if (!protection.done) steps.push({ tangga: 2, kind: 'protection', fitsJt: flow.rows[3].idealJt });
  if (goals.goals.length > 0 && !goals.done) steps.push({ tangga: 3, kind: 'goals', fitsJt: flow.rows[4].idealJt });
  if (!pension.done) steps.push({ tangga: 4, kind: 'pension', fitsJt: flow.rows[5].idealJt });
  return {
    lifeStage: lifeStageOf(a.client, a.pension.retireAge),
    ladder: { done, reached, focus: reached >= 5 ? null : reached + 1 },
    cashflow, emergency, protection, goals, pension, legacy,
    assets: { items, totalJt: r1(items.reduce((s, x) => s + (x.amountJt ?? 0), 0)) },
    good, flow,
    strategy: strategyOf(a, plan, cashflow, flow, p),
    steps: steps.slice(0, FNA.NEXT_STEPS_MAX),
    allocation: allocationOf(a, plan.allocation, rates, p),
  };
}
