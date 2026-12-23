import {
  FNA, FNA_INSTALLMENT_TYPES, FNA_PENSION_ASSET_TYPES, FNA_PRIORITIES, FNA_PRIORITY_TANGGA, FNA_TANGGA,
  type FnaAssetType, type FnaCreditCover, type FnaGoalType, type FnaInstallmentType, type FnaJob, type FnaLifeStage,
  type FnaMoveTarget, type FnaPatokan, type FnaPriority, type FnaTangga,
} from '@/domain/constants/fna';
import { estimateFromColumns } from '@/modules/product-data/premium-quote';

/**
 * **The Financial Needs Analysis, worked out** (P19.39-T2 AC-2; ADR-0298 §3; *since P19.44, ADR-0304:* the P0 spec of
 * 2 Dec, the 2 December P0 spec, which supersedes R8 where they differ). **Pure, and the one place each number is
 * computed**: the questions' *Bisa disisihkan*, the result (Temuan, Alur uang, Strategi, Langkah berikutnya, Kalkulator
 * alokasi), the sheets and the three-page PDF all read `analyse`; `fna-explain.ts` writes each number's *Cara hitung* from
 * what it answers. The frontend never re-declares a formula or a patokan: `POST /fna/calculate` answers this.
 *
 * - **In *jt***, as the agent types and reads; money arrives and leaves as integer minor units (invariant §9).
 * - **Every shown figure rounded to 0,1 jt** (`r1`, the stop motion's `Math.round(x*10)/10`), each tangga's monthly need
 *   rounded before it is summed — so *"3,2 + 3,5 + 11,2 + 15,3"* adds up on the page; the pension's monthly saving too
 *   (*"±Rp 15,3 jt"*; ADR-0304 §3).
 * - **The patokan come in** (`FnaPatokan`): the Super Admin's settings, never a literal here.
 * - **Protection premiums come in** (`FnaRates`): the company's own tables for the client's age at the next birthday,
 *   gender and smoker status, read by `FnaRatesService`; `null` where no product prices the client — *Tidak ada produk
 *   untuk usia ini* (P0-2).
 * - **The simplicity principle** (README §A, 2 Dec): one simple rule per number, no branching formula; no condition the
 *   spec does not state (G3 and G4 stay dropped).
 */

// ------------------------------------------------------------------------------------------------ inputs

export interface FnaClient {
  /** ***Umur*** — the age at the next birthday, the age the tables use (P0-1). */
  age: number;
  gender: 'male' | 'female';
  smoker: boolean;
  married: boolean;
  children: number;
  /** ***Pekerjaan*** (P0-1): the emergency fund's months (P0-5) and the retired path (P0-3). */
  job: FnaJob;
  /** ***Ada tanggungan?*** (P0-1): whether c Jiwa is needed (P0-2). Ya by default when married or with a child. */
  dependants: boolean;
}

/**
 * One ***− Cicilan*** row (R4, 14 Dec): *Per bulan* and *Sisa utang*, each empty (`null`, counts 0). The years left are
 * worked out, never asked: sisa utang ÷ (per bulan × 12).
 */
export interface FnaInstallment {
  amountMinor: number | null;
  debtMinor: number | null;
}

/** ***Pakai KPR?*** on a goal (P0-10 point 6): *Pinjaman*, *Tenor*, *bunga %* (`null` = the patokan's, 8%). */
export interface FnaGoalLoan {
  amountMinor: number;
  years: number;
  ratePct: number | null;
}

export interface FnaGoal {
  type: FnaGoalType;
  /** What the agent typed for *Lainnya*; `null` names it by its kind. */
  label: string | null;
  targetMinor: number;
  years: number;
  savedMinor: number;
  loan: FnaGoalLoan | null;
}

export interface FnaAsset {
  type: FnaAssetType;
  /** *opsional* (R8 *Update 27 Nov (4)*): `null` when the client would rather not say; it counts 0. */
  amountMinor: number | null;
  /** *Properti*'s optional ***sisa utang*** (P0-10 point 2); `null` for every other kind. */
  debtMinor: number | null;
}

/** **② Pertanyaan**: the facts, never a self-judgement (R8 *Update 27 Nov (3)*). */
export interface FnaAnswers {
  client: FnaClient;
  /** 0 *Alur uang per bulan*: penghasilan keluarga − pengeluaran hidup − the cicilan rows. */
  cashflow: {
    incomeMinor: number;
    livingMinor: number;
    installments: Record<FnaInstallmentType, FnaInstallment>;
    /** ***Ada asuransi jiwa kredit?*** under the KPR row; `null` unanswered. */
    creditCover: FnaCreditCover | null;
  };
  /** 1 *Dana darurat saat ini*. */
  emergency: { savedMinor: number };
  /** 2 *Proteksi*: a Kesehatan (*rawat inap selain BPJS*) · b Penghasilan · c Jiwa, *Belum* or *Sudah*. */
  protection: { health: boolean; income: boolean; life: boolean };
  /** 3a *Tujuan*. */
  goals: FnaGoal[];
  /** 3b *Aset & investasi*: the investment kinds count towards the pension (P0-3). */
  assets: FnaAsset[];
  /**
   * 4 *Pensiun*: *Pensiun di usia* and *Dana pensiun saat ini* — on the retired path (P0-3) *Tabungan untuk hari tua*
   * (`fundMinor`) and ***Penghasilan pensiun / bulan*** (`incomeMinor`), the age not asked.
   */
  pension: { retireAge: number; fundMinor: number; incomeMinor: number };
  /** 5 *Warisan · Sudah disiapkan*. */
  legacy: { prepared: boolean };
}

/** **What the agent changes on the result**, saved with it. */
export type FnaStrategyTargetN = 2 | 3 | 4 | 5;

/**
 * **The pencil amounts in *Alur uang · ideal per bulan*** (R12, 14 Dec), per tangga in minor units; `null` = the
 * automatic fill. Kept when other numbers change, until the agent presses *Reset* (owner, 16 Dec).
 */
export type FnaOverrides = Record<FnaTangga, number | null>;
export const NO_OVERRIDES: FnaOverrides = { emergency: null, protection: null, goals: null, pension: null, legacy: null };

export interface FnaPlan {
  /** ***Ubah prioritas*** (R11): the order of steps 2–4; default `[proteksi, tujuan, pensiun]`. */
  priorityOrder: FnaPriority[];
  overrides: FnaOverrides;
  /** ***+ Tambah*** on c Jiwa without tanggungan (R14): it counts everywhere, as *Opsional*. */
  jiwaOptional: boolean;
  strategy: {
    /** `null` = `FNA.STRATEGY_TARGET_DEFAULT`, so a screen never writes the default itself (P19.44 invariant §7). */
    target: FnaStrategyTargetN | null;
    /** *Ubah biaya hidup*; `null` = the answer. It moves the pension's need too (P0-3). */
    livingMinor: number | null;
    /** *Pensiun di usia* (Tangga 4 only); `null` = the answer. */
    retireAge: number | null;
  };
  allocation: FnaAllocationInput;
  /**
   * ***Pakai saran ini*** on *Pindahkan kelebihan dana darurat* (P0-5): where the extra went; `null` = nothing moved. The
   * lead's result keeps it.
   */
  emergencyMove: FnaMoveTarget | null;
}

/** **The Kalkulator alokasi's inputs**: every `null` reads the answers (or, alone, nothing). */
export interface FnaAllocationInput {
  incomeMinor: number | null;
  livingMinor: number | null;
  installmentMinor: number | null;
  /** *Penuh dalam 12 / 18 / 24 bln*. */
  emergencyFillMonths: number | null;
  /** a Kesehatan's premium, typed; `null` = the table's estimate. */
  healthPremiumMinor: number | null;
  /** b Penghasilan's and c Jiwa's santunan; `null` = the target. */
  incomeCoverMinor: number | null;
  lifeCoverMinor: number | null;
  /** The goals as the Kalkulator holds them: *butuh* (net of what is saved) and the years; `null` = the answers'. */
  goals: { type: FnaGoalType; label: string | null; needMinor: number; years: number }[] | null;
  retireAge: number | null;
  /** *Dana dibutuhkan*; `null` = *otomatis* (biaya hidup × 12 × 25, maks 70% gaji). */
  pensionTargetMinor: number | null;
  /** *Sudah ada*; `null` = the analysis' (dana pensiun + aset investasi). */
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
  /** The plan or option the estimate used — *Bronze B*, *Basic* — or `null`. */
  plan: string | null;
  /** The pay term, in years, or `null`. */
  payTermYears: number | null;
  /** a Kesehatan: the monthly premium. */
  monthlyMinor: number | null;
  /** b and c: each santunan column with its monthly premium, ascending. */
  columns: { coverMinor: number; monthlyMinor: number }[];
  /** **The company's maximum santunan** (P0-10 point 5): the product's *UP maks*, a Super Admin value; `null` none. */
  maxCoverMinor: number | null;
}

/** **The pension's product** (R13): a premium-first product tagged DANA PENSIUN — no table, its *penyisihan* the pension's ideal. */
export interface FnaPensionProduct {
  productId: string;
  productName: string;
  /** It pays in up to this age (*PRUMapan … sampai usia 55*); `null` no limit known. */
  payUntilAge: number | null;
}

export interface FnaRates {
  health: FnaLayerRate | null;
  income: FnaLayerRate | null;
  life: FnaLayerRate | null;
  /** *Since the 14 Dec flow fixes (R13).* Absent: none. */
  pension?: FnaPensionProduct | null;
}

export const NO_RATES: FnaRates = { health: null, income: null, life: null, pension: null };

export const EMPTY_ALLOCATION: FnaAllocationInput = {
  incomeMinor: null, livingMinor: null, installmentMinor: null, emergencyFillMonths: null, healthPremiumMinor: null,
  incomeCoverMinor: null, lifeCoverMinor: null, goals: null, retireAge: null, pensionTargetMinor: null,
  pensionFundMinor: null, returnPct: null, amountsMinor: null,
};

export const DEFAULT_PLAN: FnaPlan = {
  priorityOrder: [...FNA_PRIORITIES],
  overrides: NO_OVERRIDES,
  jiwaOptional: false,
  strategy: { target: FNA.STRATEGY_TARGET_DEFAULT, livingMinor: null, retireAge: null },
  allocation: EMPTY_ALLOCATION,
  emergencyMove: null,
};

export const NO_INSTALLMENTS: Record<FnaInstallmentType, FnaInstallment> = {
  mortgage: { amountMinor: null, debtMinor: null }, vehicle: { amountMinor: null, debtMinor: null },
  card: { amountMinor: null, debtMinor: null }, other: { amountMinor: null, debtMinor: null },
};

/** **Years left on a cicilan** (R4): sisa utang ÷ (per bulan × 12), no interest; `null` without both. */
export function installmentYearsLeft(x: FnaInstallment | undefined): number | null {
  if (!x || !x.amountMinor || x.amountMinor <= 0 || !x.debtMinor || x.debtMinor <= 0) return null;
  return x.debtMinor / (x.amountMinor * 12);
}

// ------------------------------------------------------------------------------------------------ an analysis saved before P0

/** The shape 19.39 saved (and 19.42 sent): one cicilan, *usaha sendiri* as a flag, no tanggungan, no loans. */
type Legacy = {
  client?: Partial<FnaClient> & { selfEmployed?: boolean };
  cashflow?: Partial<FnaAnswers['cashflow']> & { installmentMinor?: number };
  pension?: Partial<FnaAnswers['pension']>;
  goals?: (Partial<FnaGoal> & Pick<FnaGoal, 'type' | 'targetMinor' | 'years' | 'savedMinor'>)[];
  assets?: (Partial<FnaAsset> & Pick<FnaAsset, 'type'>)[];
};

/**
 * **An analysis saved before P19.44, read in P0's shape** (ADR-0304 §6; migration 0087 rewrites the stored ones the same
 * way): *Usaha sendiri* → *Wiraswasta*, else *Karyawan*; *Ada tanggungan?* by its default (married or a child); the one
 * cicilan → *Lainnya* with no *sisa*; no credit-cover answer, no loans, no *sisa utang*, no pension income. The age is
 * kept as it was saved. An answer already in P0's shape passes unchanged.
 */
export function normaliseAnswers(raw: FnaAnswers | Legacy): FnaAnswers {
  const a = raw as FnaAnswers & Legacy;
  const c = a.client as FnaClient & { selfEmployed?: boolean };
  const job: FnaJob = c.job ?? (c.selfEmployed ? 'self_employed' : 'employee');
  const married = !!c.married;
  const children = c.children ?? 0;
  const legacyInstallment = (a.cashflow as { installmentMinor?: number }).installmentMinor;
  // R4 (14 Dec): a saved *sisa __ th* is dropped (it was optional); *sisa utang* starts empty.
  const row = (x: Partial<FnaInstallment> & { yearsLeft?: unknown } | undefined): FnaInstallment => ({
    amountMinor: x?.amountMinor ?? null, debtMinor: x?.debtMinor ?? null,
  });
  const installments = a.cashflow.installments
    ? Object.fromEntries(FNA_INSTALLMENT_TYPES.map((t) => [t, row(a.cashflow.installments[t])])) as Record<FnaInstallmentType, FnaInstallment>
    : { ...NO_INSTALLMENTS, other: { amountMinor: legacyInstallment ? legacyInstallment : null, debtMinor: null } };
  return {
    client: {
      age: c.age, gender: c.gender, smoker: !!c.smoker, married, children, job,
      dependants: typeof c.dependants === 'boolean' ? c.dependants : married || children > 0,
    },
    cashflow: {
      incomeMinor: a.cashflow.incomeMinor ?? 0, livingMinor: a.cashflow.livingMinor ?? 0, installments,
      creditCover: a.cashflow.creditCover ?? null,
    },
    emergency: { savedMinor: a.emergency?.savedMinor ?? 0 },
    protection: { health: !!a.protection?.health, income: !!a.protection?.income, life: !!a.protection?.life },
    goals: (a.goals ?? []).map((g) => ({
      type: g.type, label: g.label ?? null, targetMinor: g.targetMinor, years: g.years, savedMinor: g.savedMinor, loan: g.loan ?? null,
    })),
    assets: (a.assets ?? []).map((x) => ({ type: x.type, amountMinor: x.amountMinor ?? null, debtMinor: x.debtMinor ?? null })),
    pension: { retireAge: a.pension?.retireAge ?? FNA.RETIRE_AGE_DEFAULT, fundMinor: a.pension?.fundMinor ?? 0, incomeMinor: a.pension?.incomeMinor ?? 0 },
    legacy: { prepared: !!a.legacy?.prepared },
  };
}

/**
 * A plan saved before P19.44: nothing moved. *Since P19.44's docs verification:* a plan with no strategy (`null`, a new
 * analysis' start) is `FNA.STRATEGY_TARGET_DEFAULT` (Tangga 4) on the answers — the default is the server's, never the app's (invariant §7).
 */
export function normalisePlan(
  raw: (Omit<Partial<FnaPlan>, 'strategy' | 'overrides'> & { strategy?: FnaPlan['strategy'] | null; overrides?: Partial<FnaOverrides> | null }) | null | undefined,
): FnaPlan {
  // *Since the 14 Dec flow fixes:* an order that is not the three priorities, once each, is the default.
  const order = raw?.priorityOrder;
  const valid = Array.isArray(order) && order.length === FNA_PRIORITIES.length && FNA_PRIORITIES.every((k) => order.includes(k));
  return {
    priorityOrder: valid ? [...order] : [...FNA_PRIORITIES],
    overrides: { ...NO_OVERRIDES, ...(raw?.overrides ?? {}) },
    jiwaOptional: !!raw?.jiwaOptional,
    strategy: raw?.strategy ?? DEFAULT_PLAN.strategy,
    allocation: { ...EMPTY_ALLOCATION, ...(raw?.allocation ?? {}) },
    emergencyMove: raw?.emergencyMove ?? null,
  };
}

// ------------------------------------------------------------------------------------------------ numbers

/** Minor units → jt. */
export const jtOf = (minor: number): number => minor / FNA.JT_MINOR;
/** jt → minor units, exact to the sen. */
export const minorOf = (jt: number): number => Math.round(jt * FNA.JT_MINOR);
/** **0,1 jt** — every figure shown. */
export const r1 = (jt: number): number => Math.round(jt * 10) / 10;
const pct = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const clampPct = (n: number): number => Math.max(0, Math.min(100, n));
const sum = (xs: readonly number[]): number => xs.reduce((s, x) => s + x, 0);

/** **The cicilan rows' total**, minor units: the empty ones count 0. */
export function installmentTotalMinor(a: Pick<FnaAnswers, 'cashflow'>): number {
  return sum(FNA_INSTALLMENT_TYPES.map((t) => a.cashflow.installments[t]?.amountMinor ?? 0));
}

/** **The years to the pension** (P0-1): `usia pensiun − umur + 1`, *Umur* the age at the next birthday — at least 1. */
export const yearsToRetire = (age: number, retireAge: number): number => Math.max(1, retireAge - age + 1);

// ------------------------------------------------------------------------------------------------ the parts

/** **Tahap hidup** (R8): from the answers, first rule wins; never shown, kept on the result. */
export function lifeStageOf(client: FnaClient, retireAge: number): FnaLifeStage {
  // *Since P19.44:* *Sudah pensiun* is the retired stage (P0-3); a retirement age one year off is not yet retired.
  if (client.job === 'retired' || client.age > retireAge) return 'retired';
  if (retireAge - client.age <= 10) return 'pre_retirement';
  // *"married and/or children, and the youngest child still in school (or age < 45 with children)"* (OD-571).
  if (client.children > 0 && client.age < 45) return 'family';
  // *"age 45+ and children grown / no dependants"*.
  if (client.age >= 45) return 'peak';
  if (!client.married && client.children === 0 && client.age < 35) return 'early_career';
  // Nothing matched (married without children under 45, single 35–44): OD-571's default.
  return client.married ? 'family' : 'early_career';
}

/**
 * **Which profile the client is** (P0-5's rows, kept on the result for the copy). *Since the 14 Dec flow fixes (R5):* it no
 * longer sets the months — every profile reads the one `emergencyMonths`.
 */
export function emergencyBasisOf(client: FnaClient): 'self_employed' | 'retired' | 'family' | 'single' {
  if (client.job === 'self_employed') return 'self_employed';
  if (client.job === 'retired') return 'retired';
  return client.married || client.dependants ? 'family' : 'single';
}

/** **The emergency fund's target months** (R5, 14 Dec): 3 for everyone, one Super Admin value. */
export function emergencyMonthsOf(_client: FnaClient, p: FnaPatokan): number {
  return p.emergencyMonths;
}

/**
 * **The pension's monthly saving** (R8 *4 Pensiun detail*; P0-3 *"as before"*): `(target − what exists grown) ÷ the
 * future-value factor of a monthly annuity` at the **real** return (`(return − inflation) / 12` a month), over the months
 * to that age. Zero when what exists, grown, is enough. Today's money throughout.
 */
export function pensionMonthlyJt(targetJt: number, hasJt: number, months: number, returnPct: number, inflationPct: number): number {
  const n = Math.max(1, months);
  const r = (returnPct - inflationPct) / 1200;
  if (Math.abs(r) < 1e-9) return Math.max(0, (targetJt - hasJt) / n);
  const g = Math.pow(1 + r, n);
  return Math.max(0, (targetJt - hasJt * g) / ((g - 1) / r));
}

/**
 * **A new KPR's monthly payment** (P0-10 point 6: *"the standard monthly payment"*): the annuity `P × i ÷ (1 − (1 + i)^−n)`,
 * `i` the yearly rate ÷ 12, `n` the months; `P ÷ n` at 0%.
 */
export function loanMonthlyJt(amountJt: number, years: number, ratePct: number): number {
  const n = Math.max(1, years * 12);
  const i = ratePct / 1200;
  if (Math.abs(i) < 1e-12) return amountJt / n;
  return (amountJt * i) / (1 - Math.pow(1 + i, -n));
}

/**
 * **A layer's premium for a santunan** (OD-575): the premium calculation's estimate mode over the layer's columns
 * (`estimateFromColumns`; *since P19.42-T1 AC-1, ADR-0302 §2*) — the column at or below the santunan, else the smallest,
 * its premium scaled to the santunan and rounded as a derived premium is (Rp 1.000). **No formula of its own here**: the
 * one premium source is the calculation's. `aboveTable` past the table's largest column (P0-10 point 5).
 */
export function priceCover(rate: FnaLayerRate | null, coverJt: number): { premiumJt: number; aboveTable: boolean } | null {
  if (!rate || rate.columns.length === 0) return null;
  if (coverJt <= 0) return { premiumJt: 0, aboveTable: false };
  const priced = estimateFromColumns(rate.columns, Math.round(coverJt * FNA.JT_MINOR));
  return priced === null ? null : { premiumJt: jtOf(priced.premiumMinor), aboveTable: priced.estimate?.aboveTable ?? false };
}

export function premiumForCover(rate: FnaLayerRate | null, coverJt: number): number | null {
  return priceCover(rate, coverJt)?.premiumJt ?? null;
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

/** **Langkah 0's options** (P0-4, P0-10 point 1), each with its effect on *sisa* a month. */
export interface FnaFixOption {
  /** *Lunasi kartu kredit & paylater dulu* · *Lunasi cicilan terkecil dulu* · *Perpanjang tenor / refinance* · *Potong 1–2 pengeluaran rutin*. */
  kind: 'pay_card' | 'pay_smallest' | 'extend' | 'cut';
  /** The cicilan the option acts on; `null` for *Potong pengeluaran*. */
  type: FnaInstallmentType | null;
  effectJt: number;
}

export interface FnaCashflow {
  incomeJt: number; livingJt: number; installmentJt: number; spareJt: number;
  livingPct: number; installmentPct: number; sparePct: number;
  /** *Bisa disisihkan*'s colour: green ≥ `savingMinPct`, amber 1–9%, red ≤ 0. */
  spareTone: 'ok' | 'warn' | 'bad';
  /** *✓ Aman*: something can be set aside and cicilan ≤ `installmentMaxPct`. */
  safe: boolean;
  installmentOver: boolean;
  livingOver: boolean;
  /** The cicilan rows typed, in the card's order. */
  installments: { type: FnaInstallmentType; amountJt: number; debtJt: number | null; yearsLeft: number | null }[];
  /** **Sisa utang**, every row (R4): what c Jiwa pays off first (R6). */
  debtJt: number;
  /**
   * **Langkah 0** (P0-4): when *sisa ≤ 0* or cicilan > `installmentMaxPct` — the red header, the strip, the first row and
   * its options; `null` otherwise.
   */
  fix: {
    minus: boolean;
    /** *maks 30% (Rp 3,6 jt)* and *sisa ≥ 10% (Rp 1,2 jt)*. */
    maxInstallmentJt: number; minSpareJt: number;
    options: FnaFixOption[];
  } | null;
}

export interface FnaEmergency {
  savedJt: number; monthlyCostJt: number; months: number; targetMonths: number;
  /** Which row of P0-5's table set the months. */
  basis: 'self_employed' | 'retired' | 'family' | 'single';
  targetJt: number; gapJt: number;
  /** **Capped at 100%** (P0-5): the bars never pass it; `abovePct` is the *"+z% di atas target"*. */
  progressPct: number; abovePct: number;
  done: boolean; tone: FnaTone;
  /** *Kurang ÷ 12 bulan*, and the sheet's 12 · 18 · 24. */
  fillMonths: number; monthlyJt: number; options: { months: number; monthlyJt: number }[];
  /** Deposito from *Aset*, and whether it covers the gap (*"Pindahkan Rp 38 jt dari deposito"*). */
  depositJt: number; depositCovers: boolean;
  /** ***Lebih Rp y jt*** (P0-5): the dana darurat over its target, from one month of (living + instalments); else 0. */
  extraJt: number;
  /** ***Dana darurat awal 1 bulan*** (P0-4): while Langkah 0 is shown and the fund is short. */
  starter: { months: number; targetJt: number; gapJt: number } | null;
}

export type FnaLayerState = 'covered' | 'missing' | 'not_needed' | 'optional';

export interface FnaLayer {
  key: 'health' | 'income' | 'life';
  /** The answer: *Sudah*. */
  has: boolean;
  /**
   * P0-2: *Sudah* → `covered`; c with no tanggungan → `not_needed` (*Belum perlu*); b of a retiree → `not_needed`
   * (*Tidak perlu — sudah tidak bekerja*); c of a retiree → `optional` (*Opsional*); else `missing`. Only `missing` is
   * priced into a total; the other three count as done.
   */
  state: FnaLayerState;
  reason: 'no_dependants' | 'retired' | null;
  /** Target santunan (b, c) — capped at the company's maximum; `null` for a Kesehatan (rawat inap). */
  coverJt: number | null;
  coverMaxJt: number | null;
  /**
   * c's ***sisa utang*** (R6, 14 Dec): every cicilan's, the KPR left out when *Ada asuransi jiwa kredit?* is *Sudah*; else
   * 0. (Named for P0's *sisa utang KPR*.)
   */
  mortgageJt: number;
  /** c's *biaya hidup setahun* the fund keeps paying (R6); 0 for a and b, and 0 for a c *Opsional* added (R14). */
  livingYearJt: number;
  /** ***+ Tambah*** (R14): c without tanggungan, added by the agent — *Opsional*, counted everywhere. */
  added: boolean;
  /** The santunan before the cap, where the company's maximum cut it; `null` otherwise. */
  cappedFromJt: number | null;
  /** Its monthly premium at the target, from the table; `null` where no product prices the client. */
  premiumJt: number | null;
  /** *"± perkiraan · di atas tabel, perlu cek underwriting"*. */
  aboveTable: boolean;
  rate: { productId: string; productName: string; plan: string | null; payTermYears: number | null } | null;
}

export interface FnaProtection {
  yearlyIncomeJt: number;
  /** Layers *Sudah*. */
  has: number;
  /** Tangga 2: every layer that **is needed** is *Sudah* (P0-2). */
  done: boolean; tone: FnaTone;
  layers: FnaLayer[];
  /** The layers needed and not yet *Sudah*, a → c. */
  missing: { key: FnaLayer['key']; coverJt: number | null; premiumJt: number | null }[];
  /**
   * **The one protection number** (P0-6): the sum of the missing layers' premiums, each rounded to 0,1 jt — Alur uang's
   * *butuh*, Strategi, Rincian, *Lihat pilihan*, the Kalkulator and the PDF. A layer no product prices counts 0.
   */
  needJt: number;
}

export interface FnaGoalView {
  type: FnaGoalType; label: string | null; targetJt: number; years: number;
  /** What exists, the moved extra included (P0-5). */
  savedJt: number; movedJt: number; monthlyJt: number;
  /** ***Pakai KPR?*** (P0-10 point 6): the new cicilan and the cicilan share after buying. */
  loan: { amountJt: number; years: number; ratePct: number; monthlyJt: number; afterPct: number; over: boolean } | null;
}

export interface FnaGoals {
  goals: FnaGoalView[]; monthlyJt: number; ableJt: number; gapJt: number; progressPct: number;
  done: boolean; tone: FnaTone;
  /** The *Atur ulang tujuan* sheet's options (each the new total per month). */
  options: { kind: 'first' | 'later' | 'smaller'; goal: number; monthlyJt: number; years: number; targetJt: number }[];
}

export interface FnaPension {
  /** ***Pekerjaan = Sudah pensiun*** (P0-3): the retired path. */
  retired: boolean;
  retireAge: number; yearsLeft: number; months: number; incomeJt: number;
  /** *Biaya hidup sekarang*, the 70% cap, and the cicilan still running at the retirement age (P0-10 point 1). */
  livingJt: number; capJt: number; capped: boolean; installmentsAfterJt: number;
  /** *Butuh saat pensiun / bln* = min(biaya hidup, 70% gaji) + those cicilan. */
  needMonthlyJt: number; yearlyJt: number;
  /** *Dana yang perlu* = butuh × 12 × 25. */
  fundNeededJt: number;
  /** *Sudah ada* = dana pensiun + aset investasi (+ the moved extra). */
  fundJt: number; assetsJt: number; movedJt: number; hasJt: number;
  gapJt: number; flatMonthlyJt: number; monthlyJt: number; progressPct: number;
  done: boolean; tone: FnaTone;
  /** ***Atur rencana pensiun***'s options (P0-3), in their order; each `null` where it does not apply. */
  later: { retireAge: number; monthlyJt: number } | null;
  leaner: { livingJt: number; monthlyJt: number; laterMonthlyJt: number | null } | null;
  useAssets: { assetsJt: number; monthlyJt: number } | null;
  /**
   * ***Produk dana pensiun*** (R13): the catalogue's DANA PENSIUN product, its *penyisihan* the monthly saving — `null`
   * where there is none, or the retirement age is past what it pays into (*Belum ada produk dana pensiun di katalog …*).
   */
  product: FnaPensionProduct | null;
  /** The retired path's Temuan 4: covered, or *Cukup sampai usia ±n*. */
  retiredView: { incomeJt: number; livingJt: number; covered: boolean; shortYearJt: number; savingsJt: number; lastsToAge: number | null } | null;
}

export interface FnaFlowRow { key: 'living' | 'installment' | FnaTangga; nowJt: number; idealJt: number }

export interface FnaFlow {
  incomeJt: number;
  rows: FnaFlowRow[];
  /** Each tangga's monthly need the ideal fills to: 1 kurang ÷ 12, 2 the protection need, 3 the goals, 4 the pension. */
  needsJt: number[];
  idealLivingJt: number; savingJt: number;
  /** What the ideal left after living and instalments (*"sisa Rp 4,5 jt"*). */
  idealLeftJt: number;
}

/** One rung of ***Butuh penghasilan*** (UI-294): step 0 is hidup + cicilan, then each tangga in the client's order. */
export interface FnaStrategyRung {
  key: 'cashflow' | FnaTangga;
  /** Hidup + cicilan + the ideals of every step up to this one (R12). */
  incomeJt: number;
  /** What it lacks over today's income; ≤ 0 is *✓*. */
  addJt: number;
  ok: boolean;
}

export interface FnaStrategyTarget {
  target: FnaStrategyTargetN; livingJt: number; retireAge: number;
  /** The tangga up to the target, in the client's order, each with its ideal a month. */
  rows: { key: 'living' | 'installment' | FnaTangga; jt: number }[];
  /** The six rungs, 0 → 5 in the client's order. */
  ladder: FnaStrategyRung[];
  /** The tangga the target names, in the client's order (*Sampai tangga 4 · Pensiun*). */
  targetKey: FnaTangga;
  /** The highest rung today's income reaches, counting from 0 and never skipping one (R16). */
  reachedKey: 'cashflow' | FnaTangga | null;
  /** *Investasi pensiun {x} jt / bln* at this retirement age. */
  pensionMonthlyJt: number;
  requiredJt: number; addJt: number;
  /** *"Atau hemat biaya hidup Rp x jt, jadi Rp z jt"* — `null` when *"Hemat biaya hidup saja tidak cukup"*. */
  saveTo: number | null;
}

export interface FnaStrategy extends FnaStrategyTarget {
  all: FnaStrategyTarget[];
}

export interface FnaAllocationLayer {
  key: FnaLayer['key'];
  state: FnaLayerState;
  coverJt: number | null; premiumJt: number | null;
  /** What it costs here: its premium while `missing`; **0 when *Sudah*** (*"✓ sudah ada · tidak dihitung"*) or not needed. */
  costJt: number;
  paidJt: number; status: 'full' | 'part' | 'none' | 'covered' | 'not_needed';
}

export interface FnaAllocationRow {
  tangga: FnaTangga; needJt: number; amountJt: number; full: boolean;
}

export interface FnaAllocation {
  incomeJt: number; livingJt: number; installmentJt: number; livingPct: number; installmentPct: number;
  livingOver: boolean; installmentOver: boolean;
  /** **The real sisa** (P0-7): penghasilan − hidup − cicilan, never clamped for display. */
  spareJt: number; minus: boolean;
  fillMonths: number; emergencyGapJt: number;
  layers: FnaAllocationLayer[];
  goals: { type: FnaGoalType; label: string | null; needJt: number; years: number; monthlyJt: number }[];
  pension: {
    retired: boolean; retireAge: number; yearsLeft: number; targetJt: number; autoTargetJt: number; fundJt: number;
    returnPct: number; monthlyJt: number;
  };
  rows: FnaAllocationRow[];
  automatic: boolean;
  dividedJt: number; leftJt: number; uncoveredJt: number;
  /** *Cukup sampai Tangga n*: the highest n where 1…n are full; 0 = *Belum tangga 1*. */
  fullUpTo: number;
  /** *Penghasilan yang diperlukan per tangga* (PDF page 3): biaya hidup + cicilan + needs of 1…n. */
  incomeFor: { tangga: number; incomeJt: number; addJt: number }[];
}

export type FnaStepKind = 'cashflow' | 'emergency' | 'starter' | 'extra' | 'protection' | 'goals' | 'pension';

export interface FnaStep {
  /** 0 is *Atur ulang cicilan & pengeluaran* (P0-4); the extra's row stands at tangga 1 (P0-5). */
  tangga: 0 | 1 | 2 | 3 | 4;
  kind: FnaStepKind;
  /** What fits for this tangga in the ideal split (*Muat Rp x / bulan*). */
  fitsJt: number;
  /**
   * ***Aman*** (R3, 14 Dec; UI-273): the split already covers this step's need — after *Pakai saran ini* too — so the row
   * reads *"Pensiun usia 45: aman · Investasikan ±Rp 35,4 jt / bulan"*, never an action.
   */
  safe: boolean;
  /** This step's need a month, the moved extra already applied (*Butuh Rp x jt/bln*, UI-275). */
  needJt: number;
}

/**
 * ***Pindahkan kelebihan dana darurat*** (P0-5 (2 Dec), owner): the extra and where it can go, each with its new
 * per-month figure; nothing moves until *Pakai saran ini* (`plan.emergencyMove`).
 */
export interface FnaMove {
  amountJt: number;
  options: {
    to: FnaMoveTarget;
    /** The first goal the extra reaches (*Ke tujuan [name]*), `null` for the others. */
    goal: number | null;
    /** What reaches the option's own target. */
    amountJt: number;
    beforeJt: number; afterJt: number;
  }[];
  /** The choice applied, `null` while nothing is. */
  chosen: FnaMoveTarget | null;
}

/** One row of ***Alur uang · ideal per bulan*** (R12, UI-293), steps 1–5 in the fill order. */
export interface FnaIdealRow {
  key: FnaTangga;
  /** The step's ideal a month (1 Dana darurat 0 when *Cukup*; 5 Warisan 0 for now). */
  idealJt: number;
  /** What it gets: min(ideal, money left), or the pencil amount. */
  amountJt: number;
  /** A pencil amount (kept until *Reset*). */
  manual: boolean;
  /** *Kurang x jt*: the ideal not reached. */
  shortJt: number;
}

export interface FnaIdeal {
  incomeJt: number;
  livingJt: number; livingPct: number; livingMaxJt: number; livingOver: boolean;
  installmentJt: number; installmentPct: number; installmentMaxJt: number; installmentOver: boolean;
  /** *Bisa disisihkan*: penghasilan − hidup − cicilan. */
  spareJt: number;
  rows: FnaIdealRow[];
  /** *= Sisa* after step 5: negative only through pencil amounts. */
  leftJt: number;
  leftPct: number;
}

/** One row of ***Langkah berikutnya*** (UI-290), in the client's order. */
export interface FnaNextRow {
  kind: 'cashflow' | 'starter' | 'emergency' | 'extra' | 'health' | 'income' | 'life' | 'goal' | 'pension' | 'legacy';
  /** The tangga it belongs to: 0 Alur uang … 5 Warisan. */
  tangga: 0 | 1 | 2 | 3 | 4 | 5;
  /** R10: *Foundation* (0–2, red) or *Growth / Freedom* (3–5, yellow), by the kind of step, never its position. */
  group: 'foundation' | 'growth';
  /** The goal's index for a `goal` row; else `null`. */
  goal: number | null;
  /** Its amount a month (premium, goal, pension), or `null`. */
  monthlyJt: number | null;
  /** The split already covers it: *aman*. */
  safe: boolean;
}

/** ***Kesimpulan*** (R16): which of the four situations, and the numbers its three sentences fill in. */
export interface FnaConclusion {
  kind: 'over' | 'enough' | 'short_pension' | 'short';
  incomeJt: number;
  /** Hidup + cicilan (*over*). */
  costJt: number;
  targetKey: FnaTangga;
  reachedKey: 'cashflow' | FnaTangga | null;
  /** The target includes the pension (*"termasuk pensiun di usia 55"*). */
  withPension: boolean;
  retireAge: number;
  gapJt: number;
  /** *Masih ada sisa Rp x jt / bln* (*enough*). */
  leftJt: number;
  /** *Atau pensiun di usia …* (*short_pension*): the first later age that fits, else +5 (max 70) with its gap. */
  later: { retireAge: number; enough: boolean; gapJt: number } | null;
  inflationPct: number;
}

export interface FnaAnalysis {
  /** ***Ubah prioritas*** (R11): the order in force, and whether it is not the default. */
  priorityOrder: FnaPriority[];
  priorityChanged: boolean;
  lifeStage: FnaLifeStage;
  /**
   * **Kept stable for the lead's sheet** (19.43 reads `focus` and `reached`): 1–5, `null` all done. *Since the 14 Dec flow
   * fixes (R11):* `order` is the tangga in the client's order; a step counts as done when every step before it **in that
   * order** is, and `focus` is the first not done in it. `done` stays indexed by tangga 1–5.
   */
  ladder: { done: boolean[]; reached: number; focus: number | null; order: FnaTangga[] };
  cashflow: FnaCashflow;
  emergency: FnaEmergency;
  protection: FnaProtection;
  goals: FnaGoals;
  pension: FnaPension;
  legacy: { prepared: boolean; tone: FnaTone };
  assets: { items: { type: FnaAssetType; amountJt: number | null; debtJt: number | null }[]; totalJt: number };
  /** *Sudah baik*'s chips, by code. */
  good: ('installment' | 'saving' | 'health' | 'income' | 'life' | 'emergency' | 'goals' | 'pension' | 'legacy' | 'assets')[];
  flow: FnaFlow;
  strategy: FnaStrategy;
  steps: FnaStep[];
  /** ***Alur uang · ideal per bulan*** (R12). */
  ideal: FnaIdeal;
  /** ***Langkah berikutnya***, every row (the screen shows 5, the PDF all). */
  next: FnaNextRow[];
  conclusion: FnaConclusion;
  move: FnaMove | null;
  allocation: FnaAllocation;
}

// ------------------------------------------------------------------------------------------------ analyse

function cashflowOf(a: FnaAnswers, p: FnaPatokan): FnaCashflow {
  const incomeJt = jtOf(a.cashflow.incomeMinor);
  const livingJt = jtOf(a.cashflow.livingMinor);
  const installmentJt = jtOf(installmentTotalMinor(a));
  const spareJt = r1(incomeJt - livingJt - installmentJt);
  const spareShare = incomeJt > 0 ? (spareJt / incomeJt) * 100 : 0;
  const installmentOver = incomeJt > 0 ? (installmentJt / incomeJt) * 100 > p.installmentMaxPct + 1e-9 : installmentJt > 0;
  const installments = FNA_INSTALLMENT_TYPES
    .map((type) => {
      const x = a.cashflow.installments[type];
      const years = installmentYearsLeft(x);
      return {
        type, amountJt: r1(jtOf(x?.amountMinor ?? 0)), debtJt: x?.debtMinor != null ? r1(jtOf(x.debtMinor)) : null,
        yearsLeft: years === null ? null : r1(years),
      };
    })
    .filter((x) => x.amountJt > 0 || (x.debtJt ?? 0) > 0);
  const maxInstallmentJt = r1((incomeJt * p.installmentMaxPct) / 100);
  const minSpareJt = r1((incomeJt * p.savingMinPct) / 100);
  let fix: FnaCashflow['fix'] = null;
  if (spareJt <= 0 || installmentOver) {
    // P0-4, P0-10 point 1: by type — kartu kredit / paylater first, then the smallest other, then the KPR's tenor; then
    // one or two living costs cut to reach the 10% sisa. Each option's effect is what it adds to the sisa a month.
    const options: FnaFixOption[] = [];
    const amountOf = (t: FnaInstallmentType) => installments.find((x) => x.type === t)?.amountJt ?? 0;
    if (amountOf('card') > 0) options.push({ kind: 'pay_card', type: 'card', effectJt: amountOf('card') });
    const smaller = (['vehicle', 'other'] as const).filter((t) => amountOf(t) > 0).sort((x, y) => amountOf(x) - amountOf(y))[0];
    if (smaller) options.push({ kind: 'pay_smallest', type: smaller, effectJt: amountOf(smaller) });
    if (installmentOver) {
      const longest = amountOf('mortgage') > 0 ? 'mortgage'
        : [...installments].sort((x, y) => y.amountJt - x.amountJt)[0]?.type ?? null;
      if (longest) options.push({ kind: 'extend', type: longest, effectJt: r1(Math.min(amountOf(longest), installmentJt - maxInstallmentJt)) });
    }
    const cut = r1(minSpareJt - spareJt);
    if (cut > 0) options.push({ kind: 'cut', type: null, effectJt: cut });
    fix = { minus: spareJt < 0, maxInstallmentJt, minSpareJt, options };
  }
  return {
    incomeJt: r1(incomeJt), livingJt: r1(livingJt), installmentJt: r1(installmentJt), spareJt,
    livingPct: pct(livingJt, incomeJt), installmentPct: pct(installmentJt, incomeJt), sparePct: pct(spareJt, incomeJt),
    spareTone: spareJt <= 0 ? 'bad' : spareShare + 1e-9 >= p.savingMinPct ? 'ok' : 'warn',
    safe: spareJt > 0 && !installmentOver,
    installmentOver,
    livingOver: incomeJt > 0 && (livingJt / incomeJt) * 100 > p.livingMaxPct + 1e-9,
    installments,
    debtJt: r1(sum(installments.map((x) => x.debtJt ?? 0))),
    fix,
  };
}

function emergencyOf(a: FnaAnswers, cash: FnaCashflow, p: FnaPatokan): FnaEmergency {
  const savedJt = jtOf(a.emergency.savedMinor);
  const monthlyCostJt = r1(cash.livingJt + cash.installmentJt);
  const targetMonths = emergencyMonthsOf(a.client, p);
  const targetJt = r1(targetMonths * monthlyCostJt);
  const gapJt = r1(Math.max(0, targetJt - savedJt));
  const done = gapJt <= 0;
  const depositJt = r1(sum(a.assets.filter((x) => x.type === 'deposit').map((x) => jtOf(x.amountMinor ?? 0))));
  const over = r1(savedJt - targetJt);
  const extraJt = monthlyCostJt > 0 && over + 1e-9 >= FNA.EMERGENCY_EXTRA_MIN_MONTHS * monthlyCostJt ? over : 0;
  const starterTarget = r1(p.emergencyStarterMonths * monthlyCostJt);
  return {
    savedJt: r1(savedJt), monthlyCostJt,
    months: monthlyCostJt > 0 ? Math.floor((savedJt / monthlyCostJt) * 10) / 10 : 0,
    targetMonths, basis: emergencyBasisOf(a.client),
    targetJt, gapJt,
    progressPct: targetJt > 0 ? clampPct(pct(savedJt, targetJt)) : 100,
    abovePct: targetJt > 0 && savedJt > targetJt ? pct(savedJt, targetJt) - 100 : 0,
    done, tone: done ? 'ok' : savedJt > 0 ? 'warn' : 'bad',
    fillMonths: p.emergencyFillMonths,
    monthlyJt: r1(gapJt / p.emergencyFillMonths),
    options: FNA.EMERGENCY_FILL_OPTIONS.map((months) => ({ months, monthlyJt: r1(gapJt / months) })),
    depositJt, depositCovers: !done && depositJt >= gapJt,
    extraJt,
    starter: cash.fix && !done
      ? { months: p.emergencyStarterMonths, targetJt: starterTarget, gapJt: r1(Math.max(0, starterTarget - savedJt)) }
      : null,
  };
}

/**
 * **The debts c Jiwa pays off first** (R6, 14 Dec): the *Sisa utang* of every cicilan row; the KPR's left out when the
 * bank's credit life cover pays it (*Ada asuransi jiwa kredit?* = *Sudah*).
 */
export const lifeDebtJt = (a: FnaAnswers): number => r1(sum(FNA_INSTALLMENT_TYPES
  .filter((t) => !(t === 'mortgage' && a.cashflow.creditCover === 'yes'))
  .map((t) => jtOf(a.cashflow.installments[t]?.debtMinor ?? 0))));

/**
 * **c Jiwa's santunan** (R6, 14 Dec; supersedes P0-6's 10× gaji): sisa utang + biaya hidup setahun ÷ (hasil − inflasi) —
 * the debts paid first, then the family lives on what the fund earns above inflation, so it never runs out.
 */
export function lifeCoverJt(debtJt: number, livingYearJt: number, p: FnaPatokan): number {
  const real = (p.investReturnPct - p.inflationPct) / 100;
  return r1(debtJt + (real > 0 ? livingYearJt / real : livingYearJt * p.pensionYears));
}

function protectionOf(a: FnaAnswers, rates: FnaRates, p: FnaPatokan, jiwaOptional = false): FnaProtection {
  const incomeJt = jtOf(a.cashflow.incomeMinor);
  const yearlyIncomeJt = r1(incomeJt * 12);
  const retired = a.client.job === 'retired';
  const mortgageJt = lifeDebtJt(a);
  // R14: c added without tanggungan keeps the formula with no living cost (VICTOR: 1,2 M + 0 ÷ 4% = 1,2 M).
  const added = jiwaOptional && !retired && !a.client.dependants && !a.protection.life;
  const livingYearJt = added ? 0 : r1(jtOf(a.cashflow.livingMinor) * 12);
  const rateOf = (r: FnaLayerRate | null) => (r ? { productId: r.productId, productName: r.productName, plan: r.plan, payTermYears: r.payTermYears } : null);
  const layerOf = (key: FnaLayer['key'], has: boolean, rate: FnaLayerRate | null, target: number | null, coverMaxJt: number | null): FnaLayer => {
    const state: FnaLayerState = has ? 'covered'
      : key === 'income' && retired ? 'not_needed'
        : key === 'life' && retired ? 'optional'
          : key === 'life' && !a.client.dependants && !added ? 'not_needed'
            : 'missing';
    const reason = state === 'not_needed' || state === 'optional' ? (retired ? 'retired' : 'no_dependants') : null;
    const cap = rate?.maxCoverMinor != null && rate.maxCoverMinor > 0 ? jtOf(rate.maxCoverMinor) : null;
    const coverJt = target === null ? null : cap !== null && target > cap ? r1(cap) : target;
    if (key === 'health') {
      const premium = rate?.monthlyMinor != null ? r1(jtOf(rate.monthlyMinor)) : null;
      return { key, has, state, reason, coverJt: null, coverMaxJt: null, mortgageJt: 0, livingYearJt: 0, added: false, cappedFromJt: null, premiumJt: premium, aboveTable: false, rate: rateOf(rate) };
    }
    const priced = coverJt === null ? null : priceCover(rate, coverJt);
    return {
      key, has, state, reason, coverJt, coverMaxJt, mortgageJt: key === 'life' ? mortgageJt : 0,
      livingYearJt: key === 'life' ? livingYearJt : 0, added: key === 'life' && added,
      cappedFromJt: coverJt !== target ? target : null,
      premiumJt: priced === null ? null : r1(priced.premiumJt), aboveTable: priced?.aboveTable ?? false, rate: rateOf(rate),
    };
  };
  const layers: FnaLayer[] = [
    layerOf('health', a.protection.health, rates.health, null, null),
    layerOf('income', a.protection.income, rates.income, r1(yearlyIncomeJt * p.ciCoverYears), null),
    layerOf('life', a.protection.life, rates.life, lifeCoverJt(mortgageJt, livingYearJt, p), null),
  ];
  const missing = layers.filter((l) => l.state === 'missing');
  const covered = layers.filter((l) => l.state === 'covered').length;
  const done = missing.length === 0;
  return {
    yearlyIncomeJt, has: layers.filter((l) => l.has).length, done,
    tone: done ? 'ok' : missing.length === 1 && covered >= 2 ? 'warn' : 'bad',
    layers,
    missing: missing.map((l) => ({ key: l.key, coverJt: l.coverJt, premiumJt: l.premiumJt })),
    needJt: r1(sum(missing.map((l) => l.premiumJt ?? 0))),
  };
}

/** Each goal's need a month: `(butuh − sudah ada) ÷ (tahun × 12)`, today's money, no growth (R8). */
const goalMonthly = (targetJt: number, savedJt: number, years: number): number => (years > 0 ? Math.max(0, targetJt - savedJt) / (years * 12) : 0);

function goalsOf(a: FnaAnswers, cash: FnaCashflow, moved: readonly number[], p: FnaPatokan): FnaGoals {
  const goals: FnaGoalView[] = a.goals.map((g, i) => {
    const targetJt = jtOf(g.targetMinor);
    const movedJt = r1(moved[i] ?? 0);
    const savedJt = jtOf(g.savedMinor) + movedJt;
    let loan: FnaGoalView['loan'] = null;
    if (g.loan && g.loan.amountMinor > 0 && g.loan.years > 0) {
      const ratePct = g.loan.ratePct ?? p.mortgageRatePct;
      const monthlyJt = r1(loanMonthlyJt(jtOf(g.loan.amountMinor), g.loan.years, ratePct));
      const afterPct = pct(cash.installmentJt + monthlyJt, cash.incomeJt);
      loan = {
        amountJt: r1(jtOf(g.loan.amountMinor)), years: g.loan.years, ratePct, monthlyJt, afterPct,
        over: cash.incomeJt > 0 && ((cash.installmentJt + monthlyJt) / cash.incomeJt) * 100 > p.installmentMaxPct + 1e-9,
      };
    }
    return { type: g.type, label: g.label, targetJt: r1(targetJt), years: g.years, savedJt: r1(savedJt), movedJt, monthlyJt: r1(goalMonthly(targetJt, savedJt, g.years)), loan };
  });
  // Each goal rounded, then summed: *"Rp 2,9 + 8,3 = Rp 11,2 jt / bln"* adds up on the page.
  const monthlyJt = r1(sum(goals.map((g) => g.monthlyJt)));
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

/**
 * **The investment assets the pension counts** (P0-3): deposito, reksa dana, SBN / obligasi, saham, kripto, emas,
 * lainnya — an asset with no amount 0; never properti or tabungan; the deposito not while the dana darurat's advice
 * moves money from it (*"Kartika: 60 + emas kosong = 60"*).
 */
export function pensionAssetsJt(a: FnaAnswers, depositUsed: boolean): number {
  return r1(sum(a.assets
    .filter((x) => (FNA_PENSION_ASSET_TYPES as readonly string[]).includes(x.type) && !(depositUsed && x.type === 'deposit'))
    .map((x) => jtOf(x.amountMinor ?? 0))));
}

/**
 * The cicilan still running at the retirement age (P0-10 point 1; R4): those whose years left — sisa utang ÷ (per bulan ×
 * 12) — run past the years to the pension.
 */
function installmentsAfterJt(a: FnaAnswers, retireAge: number): number {
  const years = yearsToRetire(a.client.age, retireAge);
  return r1(sum(FNA_INSTALLMENT_TYPES.map((t) => a.cashflow.installments[t])
    .filter((x) => { const left = installmentYearsLeft(x); return left !== null && left > years; })
    .map((x) => jtOf(x.amountMinor ?? 0))));
}

/**
 * **The pension at one age and one living cost** (P0-3): *butuh* = min(biaya hidup, 70% × penghasilan) + the cicilan
 * still running then; *dana perlu* = butuh × 12 × 25 for every age; the months `(usia pensiun − umur + 1) × 12`.
 */
function pensionAt(a: FnaAnswers, livingJt: number, retireAge: number, hasJt: number, p: FnaPatokan, returnPct = p.investReturnPct) {
  const incomeJt = jtOf(a.cashflow.incomeMinor);
  const capJt = r1((incomeJt * p.pensionIncomePct) / 100);
  const basis = Math.min(livingJt, capJt);
  const afterJt = installmentsAfterJt(a, retireAge);
  const needMonthlyJt = r1(basis + afterJt);
  const yearsLeft = yearsToRetire(a.client.age, retireAge);
  const months = yearsLeft * 12;
  const fundNeededJt = r1(needMonthlyJt * 12 * p.pensionYears);
  return {
    capJt, capped: livingJt > capJt + 1e-9, afterJt, needMonthlyJt, yearsLeft, months, fundNeededJt,
    monthlyJt: r1(pensionMonthlyJt(fundNeededJt, hasJt, months, returnPct, p.inflationPct)),
  };
}

function pensionOf(a: FnaAnswers, em: FnaEmergency, movedJt: number, p: FnaPatokan, rates: FnaRates = NO_RATES): FnaPension {
  const product = rates.pension && (rates.pension.payUntilAge === null || a.pension.retireAge <= rates.pension.payUntilAge) ? rates.pension : null;
  const incomeJt = r1(jtOf(a.cashflow.incomeMinor));
  const livingJt = r1(jtOf(a.cashflow.livingMinor));
  const fundJt = r1(jtOf(a.pension.fundMinor));
  const assetsJt = pensionAssetsJt(a, em.depositCovers);
  const hasJt = r1(fundJt + assetsJt + movedJt);
  if (a.client.job === 'retired') {
    // P0-3, *Pekerjaan = Sudah pensiun*: income in retirement ≥ living → covered; else what is saved ÷ the yearly
    // shortfall, from today's age. Never a monthly saving, never *tambah penghasilan*, no 12-month minimum.
    const pensionIncomeJt = r1(jtOf(a.pension.incomeMinor));
    const covered = pensionIncomeJt + 1e-9 >= livingJt;
    const shortYearJt = covered ? 0 : r1((livingJt - pensionIncomeJt) * 12);
    return {
      retired: true, retireAge: a.client.age, yearsLeft: 0, months: 0, incomeJt, livingJt, capJt: livingJt, capped: false,
      installmentsAfterJt: 0, needMonthlyJt: livingJt, yearlyJt: r1(livingJt * 12), fundNeededJt: 0, fundJt, assetsJt, movedJt,
      hasJt, gapJt: 0, flatMonthlyJt: 0, monthlyJt: 0, progressPct: covered ? 100 : 0, done: covered, tone: covered ? 'ok' : 'warn',
      later: null, leaner: null, useAssets: null, product: null,
      retiredView: {
        incomeJt: pensionIncomeJt, livingJt, covered, shortYearJt, savingsJt: hasJt,
        lastsToAge: covered || shortYearJt <= 0 ? null : a.client.age + Math.round(hasJt / shortYearJt),
      },
    };
  }
  const at = pensionAt(a, livingJt, a.pension.retireAge, hasJt, p);
  const gapJt = r1(Math.max(0, at.fundNeededJt - hasJt));
  const done = at.monthlyJt <= 0;
  const laterAge = Math.min(FNA.RETIRE_AGE_MAX, a.pension.retireAge + FNA.RETIRE_LATER_YEARS);
  const later = done || laterAge <= a.pension.retireAge ? null : { retireAge: laterAge, monthlyJt: pensionAt(a, livingJt, laterAge, hasJt, p).monthlyJt };
  // *Hidup pensiun lebih hemat*: the need at most `PENSION_LEANER_PCT` of today's income — offered where it lowers it.
  const leanLiving = r1((incomeJt * FNA.PENSION_LEANER_PCT) / 100);
  const leaner = done || leanLiving + 1e-9 >= Math.min(livingJt, at.capJt) ? null : {
    livingJt: leanLiving,
    monthlyJt: pensionAt(a, leanLiving, a.pension.retireAge, hasJt, p).monthlyJt,
    laterMonthlyJt: later ? pensionAt(a, leanLiving, laterAge, hasJt, p).monthlyJt : null,
  };
  // *Pakai aset*: what the pension does not count yet — properti (less its sisa utang) and tabungan.
  const otherJt = r1(sum(a.assets.filter((x) => x.type === 'property' || x.type === 'savings')
    .map((x) => Math.max(0, jtOf(x.amountMinor ?? 0) - jtOf(x.debtMinor ?? 0)))));
  const useAssets = done || otherJt <= 0 ? null : { assetsJt: otherJt, monthlyJt: pensionAt(a, livingJt, a.pension.retireAge, r1(hasJt + otherJt), p).monthlyJt };
  return {
    retired: false, retireAge: a.pension.retireAge, yearsLeft: at.yearsLeft, months: at.months, incomeJt, livingJt,
    capJt: at.capJt, capped: at.capped, installmentsAfterJt: at.afterJt, needMonthlyJt: at.needMonthlyJt,
    yearlyJt: r1(at.needMonthlyJt * 12), fundNeededJt: at.fundNeededJt, fundJt, assetsJt, movedJt, hasJt, gapJt,
    flatMonthlyJt: r1(gapJt / at.months), monthlyJt: at.monthlyJt,
    progressPct: at.fundNeededJt > 0 ? clampPct(pct(hasJt, at.fundNeededJt)) : 100,
    done, tone: done ? 'ok' : hasJt > 0 ? 'warn' : 'bad', later, leaner, useAssets, product, retiredView: null,
  };
}

/**
 * **Alur uang · sekarang vs ideal** (R8 *Update 27 Nov (5)* item 4; P0-6): *Sekarang* = living, instalments, and what
 * can be set aside filling tangga 1 → 5 in order; *Ideal* = living at most `livingMaxPct` of income (**a retiree's is
 * today's**, P0-3), instalments as they are, the money left filling the same tangga in order, each **up to** its need —
 * 1 *kurang ÷ 12 bulan*, 2 **the protection need** (*"Butuh x jt · dapat y jt dari sisa"*), 3 the goals, 4 the pension.
 */
function flowOf(a: FnaAnswers, cash: FnaCashflow, needsJt: number[], p: FnaPatokan): FnaFlow {
  const retired = a.client.job === 'retired';
  const idealLivingJt = retired ? cash.livingJt : r1(Math.min(cash.livingJt, (cash.incomeJt * p.livingMaxPct) / 100));
  const idealLeftJt = r1(cash.incomeJt - idealLivingJt - cash.installmentJt);
  const now = fillInOrder(cash.spareJt, needsJt);
  const ideal = fillInOrder(idealLeftJt, needsJt);
  return {
    incomeJt: cash.incomeJt,
    rows: [
      { key: 'living', nowJt: cash.livingJt, idealJt: idealLivingJt },
      { key: 'installment', nowJt: cash.installmentJt, idealJt: cash.installmentJt },
      ...FNA_TANGGA.map((key, i) => ({ key, nowJt: now[i], idealJt: ideal[i] })),
    ],
    needsJt, idealLivingJt, savingJt: r1(cash.livingJt - idealLivingJt), idealLeftJt,
  };
}

function strategyTarget(
  target: FnaStrategyTargetN, livingJt: number, retireAge: number, a: FnaAnswers, cash: FnaCashflow,
  needs: Readonly<Record<'emergency' | 'protection' | 'goals', number>>, hasJt: number, p: FnaPatokan, order: readonly FnaTangga[],
): FnaStrategyTarget {
  // *Ubah biaya hidup* moves the pension's need too (P0-3): it follows the living cost.
  const pensionMonthly = a.client.job === 'retired' ? 0 : pensionAt(a, livingJt, retireAge, hasJt, p).monthlyJt;
  const need: Record<FnaTangga, number> = { ...needs, pension: pensionMonthly, legacy: 0 };
  // **Butuh penghasilan** (UI-294): hidup + cicilan, then each tangga's ideal added in the client's order.
  let cumulative = r1(livingJt + cash.installmentJt);
  const ladder: FnaStrategyRung[] = [{ key: 'cashflow', incomeJt: cumulative, addJt: r1(cumulative - cash.incomeJt), ok: cumulative <= cash.incomeJt + 1e-9 }];
  for (const key of order) {
    cumulative = r1(cumulative + need[key]);
    ladder.push({ key, incomeJt: cumulative, addJt: r1(cumulative - cash.incomeJt), ok: cumulative <= cash.incomeJt + 1e-9 });
  }
  let reachedKey: FnaStrategyTarget['reachedKey'] = null;
  for (const rung of ladder) {
    if (!rung.ok) break;
    reachedKey = rung.key;
  }
  const picked = order.slice(0, target);
  const total = r1(sum(picked.map((k) => need[k])));
  const requiredJt = ladder[target].incomeJt;
  const addJt = r1(requiredJt - cash.incomeJt);
  const fitLiving = r1(cash.incomeJt - cash.installmentJt - total);
  return {
    target, livingJt: r1(livingJt), retireAge,
    rows: [
      { key: 'living', jt: r1(livingJt) }, { key: 'installment', jt: cash.installmentJt },
      ...picked.map((key) => ({ key, jt: need[key] })),
    ],
    ladder, targetKey: order[target - 1], reachedKey, pensionMonthlyJt: pensionMonthly,
    requiredJt, addJt,
    saveTo: addJt > 0 && fitLiving >= FNA.STRATEGY_MIN_LIVING_JT ? fitLiving : null,
  };
}

/** **The tangga in the client's order** (R11): 1 Dana darurat, steps 2–4 as chosen, 5 Warisan. */
export function tanggaOrder(priorityOrder: readonly FnaPriority[]): FnaTangga[] {
  return ['emergency', ...priorityOrder.map((k) => FNA_PRIORITY_TANGGA[k]), 'legacy'];
}

/**
 * **Alur uang · ideal per bulan** (R12, 14 Dec): *Bisa disisihkan* fills step 1, then 2–4 in the client's order, then 5;
 * each gets min(ideal, money left) — or its pencil amount, kept, the fill going on below it with what is left.
 */
function idealOf(cash: FnaCashflow, ideals: Readonly<Record<FnaTangga, number>>, order: readonly FnaTangga[], overrides: FnaOverrides, p: FnaPatokan): FnaIdeal {
  let left = cash.spareJt;
  const rows: FnaIdealRow[] = order.map((key) => {
    const idealJt = r1(ideals[key]);
    const manual = overrides[key] !== null && overrides[key] !== undefined;
    const amountJt = manual ? r1(jtOf(overrides[key]!)) : r1(Math.max(0, Math.min(idealJt, left)));
    left = r1(left - amountJt);
    return { key, idealJt, amountJt, manual, shortJt: r1(Math.max(0, idealJt - amountJt)) };
  });
  const income = cash.incomeJt;
  return {
    incomeJt: income,
    livingJt: cash.livingJt, livingPct: cash.livingPct, livingMaxJt: r1((income * p.livingMaxPct) / 100), livingOver: cash.livingOver,
    installmentJt: cash.installmentJt, installmentPct: cash.installmentPct, installmentMaxJt: r1((income * p.installmentMaxPct) / 100),
    installmentOver: cash.installmentOver,
    spareJt: cash.spareJt, rows, leftJt: r1(left), leftPct: pct(left, income),
  };
}

/**
 * **Where the extra goes** (P0-5): to the goals still short, nearest first (fewest years), each up to what it lacks;
 * then the pension. Returns what each goal and the pension take.
 */
function spread(a: FnaAnswers, amountJt: number): { goals: number[]; pension: number } {
  const goals = a.goals.map(() => 0);
  let left = amountJt;
  const order = a.goals.map((g, i) => ({ g, i })).sort((x, y) => x.g.years - y.g.years || x.i - y.i);
  for (const { g, i } of order) {
    const short = Math.max(0, jtOf(g.targetMinor) - jtOf(g.savedMinor));
    const x = Math.min(left, short);
    goals[i] = r1(x);
    left = r1(left - x);
    if (left <= 0) break;
  }
  return { goals, pension: r1(Math.max(0, left)) };
}

/** The moves an option makes: per goal, to the pension, to the first year's premiums. */
interface Moves { goals: number[]; pension: number; protection: number }
const NONE = (a: FnaAnswers): Moves => ({ goals: a.goals.map(() => 0), pension: 0, protection: 0 });

function movesFor(a: FnaAnswers, to: FnaMoveTarget, amountJt: number, protectionNeedJt: number): Moves {
  if (to === 'pension') return { ...NONE(a), pension: amountJt };
  if (to === 'goals') return { ...spread(a, amountJt), protection: 0 };
  const yearJt = r1(protectionNeedJt * FNA.FIRST_YEAR_MONTHS);
  const part = r1(Math.min(amountJt, yearJt));
  return { ...spread(a, r1(amountJt - part)), protection: part };
}

/** The protection need after the first year's premiums paid from the extra (P0-5's third choice). */
const protectionAfter = (needJt: number, paidJt: number): number => r1(Math.max(0, needJt - paidJt / FNA.FIRST_YEAR_MONTHS));

/**
 * **Kalkulator alokasi** (R8 5b with its updates; P0-6, P0-7): penghasilan, biaya hidup and cicilan; **the real sisa**,
 * never clamped for display; the money left filled into tangga 1–5 in order up to each need — or the amounts typed;
 * Proteksi's need the layers **needed and not yet *Sudah***, each priced at the santunan here, a layer already *Sudah*
 * costing 0. Alone (no answers), it starts from what the agent types and prices no layer from a table (no client).
 */
export function allocationOf(
  a: FnaAnswers | null, input: FnaAllocationInput, rates: FnaRates, p: FnaPatokan,
  ctx: { layers: FnaLayer[] | null; moves: Moves | null; hasJt: number | null } = { layers: null, moves: null, hasJt: null },
): FnaAllocation {
  const client: FnaClient = a?.client ?? { age: 30, gender: 'female', smoker: false, married: true, children: 0, job: 'employee', dependants: true };
  const retired = client.job === 'retired';
  const incomeJt = jtOf(input.incomeMinor ?? a?.cashflow.incomeMinor ?? 0);
  const livingJt = jtOf(input.livingMinor ?? a?.cashflow.livingMinor ?? 0);
  const installmentJt = jtOf(input.installmentMinor ?? (a ? installmentTotalMinor(a) : 0));
  const spareJt = r1(incomeJt - livingJt - installmentJt);
  // 1 Dana darurat: the target months of (living + instalments) as entered, less what is saved, ÷ *Penuh dalam*.
  const fillMonths = input.emergencyFillMonths ?? p.emergencyFillMonths;
  const emergencyGapJt = r1(Math.max(0, emergencyMonthsOf(client, p) * r1(livingJt + installmentJt) - jtOf(a?.emergency.savedMinor ?? 0)));
  // 2 Proteksi: the santunan start from the client's own income (the answers'), as the stop motion's boxes do.
  const yearly = (a ? jtOf(a.cashflow.incomeMinor) : incomeJt) * 12;
  const states = (key: FnaLayer['key']): FnaLayerState => ctx.layers?.find((l) => l.key === key)?.state ?? 'missing';
  const lifeTarget = ctx.layers?.find((l) => l.key === 'life')?.coverJt
    ?? lifeCoverJt(a ? lifeDebtJt(a) : 0, r1(livingJt * 12), p);
  const incomeTarget = ctx.layers?.find((l) => l.key === 'income')?.coverJt ?? r1(yearly * p.ciCoverYears);
  const incomeCover = input.incomeCoverMinor !== null ? jtOf(input.incomeCoverMinor) : incomeTarget;
  const lifeCover = input.lifeCoverMinor !== null ? jtOf(input.lifeCoverMinor) : lifeTarget;
  const healthPremium = input.healthPremiumMinor !== null ? jtOf(input.healthPremiumMinor)
    : rates.health?.monthlyMinor != null ? jtOf(rates.health.monthlyMinor) : null;
  const premiums = [healthPremium, premiumForCover(rates.income, incomeCover), premiumForCover(rates.life, lifeCover)]
    .map((x) => (x === null ? null : r1(x)));
  const keys = ['health', 'income', 'life'] as const;
  const costs = keys.map((key, i) => (states(key) === 'missing' ? premiums[i] ?? 0 : 0));
  const protectionNeed = protectionAfter(r1(sum(costs)), ctx.moves?.protection ?? 0);
  // 3 Tujuan: each goal's butuh ÷ (years × 12), the moved extra already in what exists.
  const goals = (input.goals ?? (a?.goals ?? []).map((g, i) => ({
    type: g.type, label: g.label,
    needMinor: Math.max(0, g.targetMinor - g.savedMinor - minorOf(ctx.moves?.goals[i] ?? 0)), years: g.years,
  }))).map((g) => ({
    type: g.type, label: g.label, needJt: r1(jtOf(g.needMinor)), years: g.years,
    monthlyJt: g.years > 0 ? r1(jtOf(g.needMinor) / (g.years * 12)) : 0,
  }));
  const goalsNeed = r1(sum(goals.map((g) => g.monthlyJt)));
  // 4 Pensiun: *Dana dibutuhkan* otomatis — the same formula (P0-3), on the living and income typed here.
  const retireAge = input.retireAge ?? a?.pension.retireAge ?? FNA.RETIRE_AGE_DEFAULT;
  const afterJt = a ? installmentsAfterJt(a, retireAge) : 0;
  const autoTargetJt = r1(r1(Math.min(livingJt, (incomeJt * p.pensionIncomePct) / 100) + afterJt) * 12 * p.pensionYears);
  const targetJt = input.pensionTargetMinor !== null ? jtOf(input.pensionTargetMinor) : autoTargetJt;
  const fundJt = input.pensionFundMinor !== null ? jtOf(input.pensionFundMinor) : ctx.hasJt ?? jtOf(a?.pension.fundMinor ?? 0);
  const returnPct = input.returnPct ?? p.investReturnPct;
  const yearsLeft = yearsToRetire(client.age, retireAge);
  const pensionNeed = retired ? 0 : r1(pensionMonthlyJt(targetJt, fundJt, yearsLeft * 12, returnPct, p.inflationPct));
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
  // The Proteksi row's amount pays the missing layers a → b → c in order.
  let paid = amounts[1];
  const layers: FnaAllocationLayer[] = keys.map((key, i) => {
    const state = states(key);
    const cost = costs[i];
    const x = state === 'missing' ? Math.min(paid, cost) : 0;
    paid = r1(paid - x);
    const status: FnaAllocationLayer['status'] = state === 'covered' ? 'covered' : state !== 'missing' ? 'not_needed'
      : cost > 0 && x + 1e-9 >= cost ? 'full' : x > 0 ? 'part' : 'none';
    return {
      key, state, coverJt: key === 'health' ? null : r1(key === 'income' ? incomeCover : lifeCover), premiumJt: premiums[i],
      costJt: cost, paidJt: r1(x), status,
    };
  });
  const dividedJt = r1(sum(amounts));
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
    spareJt, minus: spareJt < 0, fillMonths, emergencyGapJt, layers, goals,
    pension: { retired, retireAge, yearsLeft, targetJt: r1(targetJt), autoTargetJt, fundJt: r1(fundJt), returnPct, monthlyJt: pensionNeed },
    rows, automatic, dividedJt, leftJt: r1(Math.max(0, spareJt) - dividedJt),
    uncoveredJt: r1(sum(rows.map((r) => Math.max(0, r.needJt - r.amountJt)))),
    fullUpTo, incomeFor,
  };
}

/** **The whole analysis** for the answers, the plan, the company's rates and the patokan. */
export function analyse(raw: FnaAnswers, rawPlan: FnaPlan, rates: FnaRates, p: FnaPatokan): FnaAnalysis {
  const a = normaliseAnswers(raw);
  const plan = normalisePlan(rawPlan);
  const cashflow = cashflowOf(a, p);
  const emergency = emergencyOf(a, cashflow, p);
  const protection = protectionOf(a, rates, p, plan.jiwaOptional);
  // **The extra, and what the choice applied moves** (P0-5): nothing until *Pakai saran ini*.
  const plainGoals = goalsOf(a, cashflow, [], p);
  const plainPension = pensionOf(a, emergency, 0, p, rates);
  let move: FnaMove | null = null;
  let moves = NONE(a);
  if (emergency.extraJt > 0) {
    const y = emergency.extraJt;
    const options: FnaMove['options'] = [];
    const anyShort = plainGoals.goals.some((g) => g.targetJt > g.savedJt);
    const afterOf = (m: Moves) => ({
      goals: goalsOf(a, cashflow, m.goals, p).monthlyJt,
      pension: pensionOf(a, emergency, m.pension, p, rates).monthlyJt,
    });
    if (anyShort) {
      const m = movesFor(a, 'goals', y, protection.needJt);
      options.push({ to: 'goals', goal: m.goals.findIndex((x) => x > 0), amountJt: r1(sum(m.goals)), beforeJt: plainGoals.monthlyJt, afterJt: afterOf(m).goals });
    }
    if (!plainPension.retired) {
      const m = movesFor(a, 'pension', y, protection.needJt);
      options.push({ to: 'pension', goal: null, amountJt: m.pension, beforeJt: plainPension.monthlyJt, afterJt: afterOf(m).pension });
    }
    if (protection.needJt > 0) {
      const m = movesFor(a, 'protection', y, protection.needJt);
      options.push({ to: 'protection', goal: null, amountJt: m.protection, beforeJt: protection.needJt, afterJt: protectionAfter(protection.needJt, m.protection) });
    }
    const chosen = plan.emergencyMove && options.some((o) => o.to === plan.emergencyMove) ? plan.emergencyMove : null;
    if (chosen) moves = movesFor(a, chosen, y, protection.needJt);
    move = { amountJt: y, options, chosen };
  }
  const goals = goalsOf(a, cashflow, moves.goals, p);
  const pension = pensionOf(a, emergency, moves.pension, p, rates);
  const protectionNeedJt = protectionAfter(protection.needJt, moves.protection);
  const legacy = { prepared: a.legacy.prepared, tone: (a.legacy.prepared ? 'ok' : 'none') as FnaTone };
  // **The ladder** (R8; R11): a step counts as done only when every step before it **in the client's order** is done;
  // the focus is the first not done in that order.
  const order = tanggaOrder(plan.priorityOrder);
  const own: Record<FnaTangga, boolean> = {
    emergency: emergency.done, protection: protection.done, goals: goals.done, pension: pension.done, legacy: legacy.prepared,
  };
  const doneBy: Partial<Record<FnaTangga, boolean>> = {};
  order.forEach((k, i) => { doneBy[k] = order.slice(0, i + 1).every((x) => own[x]); });
  const done = FNA_TANGGA.map((k) => !!doneBy[k]);
  const reached = done.filter(Boolean).length;
  const firstOpen = order.find((k) => !doneBy[k]);
  const needsJt = [emergency.monthlyJt, protectionNeedJt, goals.monthlyJt, pension.monthlyJt, 0];
  const flow = flowOf(a, cashflow, needsJt, p);
  const items = a.assets.map((x) => ({ type: x.type, amountJt: x.amountMinor === null ? null : r1(jtOf(x.amountMinor)), debtJt: x.debtMinor === null ? null : r1(jtOf(x.debtMinor)) }));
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
  // **Langkah berikutnya** (P0-4, P0-5): 0 first when money runs short; 1 the dana darurat (*awal 1 bulan* while 0 is
  // shown), or the extra's move; 2 Proteksi; 3 Tujuan; 4 *Atur rencana pensiun* — never on the retired path.
  // *Since the 14 Dec flow fixes (R3):* once *Pakai saran ini* moved the extra, its row goes (Temuan says where it went);
  // a goal or pension step the split already covers reads *aman*.
  const steps: FnaStep[] = [];
  const step = (tangga: FnaStep['tangga'], kind: FnaStepKind, fitsJt: number, needJt: number) =>
    steps.push({ tangga, kind, fitsJt, needJt, safe: needJt > 0 && fitsJt + 1e-9 >= needJt });
  if (cashflow.fix) step(0, 'cashflow', 0, 0);
  if (!emergency.done) step(1, emergency.starter ? 'starter' : 'emergency', flow.rows[2].idealJt, emergency.monthlyJt);
  else if (move && !move.chosen) step(1, 'extra', 0, 0);
  if (!protection.done) step(2, 'protection', flow.rows[3].idealJt, protectionNeedJt);
  if (goals.goals.length > 0 && (!goals.done || moves.goals.some((x) => x > 0)) && goals.monthlyJt > 0) step(3, 'goals', flow.rows[4].idealJt, goals.monthlyJt);
  if (!pension.done && !pension.retired) step(4, 'pension', flow.rows[5].idealJt, pension.monthlyJt);
  const livingJt = plan.strategy.livingMinor === null ? cashflow.livingJt : jtOf(plan.strategy.livingMinor);
  const retireAge = plan.strategy.retireAge ?? a.pension.retireAge;
  const strategyNeeds = { emergency: emergency.monthlyJt, protection: protectionNeedJt, goals: goals.monthlyJt };
  const target = plan.strategy.target !== null && (FNA.STRATEGY_TARGETS as readonly number[]).includes(plan.strategy.target) ? plan.strategy.target : FNA.STRATEGY_TARGET_DEFAULT;
  const pick = strategyTarget(target, livingJt, retireAge, a, cashflow, strategyNeeds, pension.hasJt, p, order);
  const ideal = idealOf(cashflow, { ...strategyNeeds, pension: pension.retired ? 0 : pension.monthlyJt, legacy: 0 }, order, plan.overrides, p);
  const fills = (key: FnaTangga) => ideal.rows.find((r) => r.key === key)!;
  // **Langkah berikutnya** (UI-290): Alur uang's fix, Dana darurat, then steps 2–4 in the client's order — one row per
  // protection layer needed, one per goal — then Warisan. A step the split covers reads *aman*.
  const next: FnaNextRow[] = [];
  const row = (r: Omit<FnaNextRow, 'group' | 'goal'> & { goal?: number | null }) =>
    next.push({ ...r, goal: r.goal ?? null, group: r.tangga <= 2 ? 'foundation' : 'growth' });
  if (cashflow.livingOver || cashflow.installmentOver || cashflow.spareJt < 0) row({ kind: 'cashflow', tangga: 0, monthlyJt: null, safe: false });
  if (!emergency.done) row({ kind: emergency.starter ? 'starter' : 'emergency', tangga: 1, monthlyJt: emergency.monthlyJt, safe: false });
  else if (move && !move.chosen) row({ kind: 'extra', tangga: 1, monthlyJt: null, safe: false });
  for (const k of plan.priorityOrder) {
    const t = FNA_PRIORITY_TANGGA[k];
    if (t === 'protection') {
      for (const l of protection.layers.filter((x) => x.state === 'missing')) row({ kind: l.key, tangga: 2, monthlyJt: l.premiumJt, safe: false });
    } else if (t === 'goals') {
      const covered = fills('goals').shortJt <= 0;
      goals.goals.forEach((g, i) => { if (g.monthlyJt > 0) row({ kind: 'goal', tangga: 3, goal: i, monthlyJt: g.monthlyJt, safe: covered }); });
    } else if (!pension.retired && pension.monthlyJt > 0) {
      row({ kind: 'pension', tangga: 4, monthlyJt: pension.monthlyJt, safe: fills('pension').shortJt <= 0 });
    }
  }
  if (!legacy.prepared) row({ kind: 'legacy', tangga: 5, monthlyJt: null, safe: false });
  // **Kesimpulan** (R16): which situation, and its numbers.
  const cost = r1(cashflow.livingJt + cashflow.installmentJt);
  // A client already retired has no retirement age to reach: the conclusion names the tangga instead.
  const withPension = order.slice(0, pick.target).includes('pension') && !pension.retired;
  let later: FnaConclusion['later'] = null;
  if (pick.addJt > 0 && withPension && !pension.retired && retireAge < FNA.CONCLUSION_RETIRE_AGE_MAX) {
    const maxAge = Math.min(FNA.CONCLUSION_RETIRE_AGE_MAX, retireAge + FNA.RETIRE_LATER_YEARS);
    for (let age = retireAge + 1; age <= maxAge && !later; age += 1) {
      const t = strategyTarget(pick.target, livingJt, age, a, cashflow, strategyNeeds, pension.hasJt, p, order);
      if (t.addJt <= 0) later = { retireAge: age, enough: true, gapJt: 0 };
    }
    if (!later) later = { retireAge: maxAge, enough: false, gapJt: strategyTarget(pick.target, livingJt, maxAge, a, cashflow, strategyNeeds, pension.hasJt, p, order).addJt };
  }
  const conclusion: FnaConclusion = {
    kind: cost > cashflow.incomeJt + 1e-9 ? 'over' : pick.addJt <= 0 ? 'enough' : withPension ? 'short_pension' : 'short',
    incomeJt: cashflow.incomeJt, costJt: cost, targetKey: pick.targetKey, reachedKey: pick.reachedKey, withPension, retireAge,
    gapJt: Math.max(0, pick.addJt), leftJt: r1(Math.max(0, -pick.addJt)), later, inflationPct: p.inflationPct,
  };
  const changed = plan.priorityOrder.some((k, i) => k !== FNA_PRIORITIES[i]);
  return {
    priorityOrder: plan.priorityOrder, priorityChanged: changed,
    lifeStage: lifeStageOf(a.client, a.pension.retireAge),
    ladder: { done, reached, focus: firstOpen ? FNA_TANGGA.indexOf(firstOpen) + 1 : null, order },
    cashflow, emergency, protection, goals, pension, legacy,
    assets: { items, totalJt: r1(sum(items.map((x) => x.amountJt ?? 0))) },
    good, flow,
    strategy: {
      ...pick,
      all: FNA.STRATEGY_TARGETS.map((t) => strategyTarget(t, livingJt, retireAge, a, cashflow, strategyNeeds, pension.hasJt, p, order)),
    },
    steps: steps.slice(0, FNA.NEXT_STEPS_MAX),
    ideal, next, conclusion,
    move,
    allocation: allocationOf(a, plan.allocation, rates, p, { layers: protection.layers, moves, hasJt: pension.hasJt }),
  };
}
