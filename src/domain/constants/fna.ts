/**
 * **The Financial Needs Analysis' numbers** (P19.39; ADR-0298; R8 of the 26 Nov package with every *Update 27 Nov* note;
 * the metric registry §B.53).
 *
 * **Two kinds of number live here.**
 *
 * - **`FNA_PATOKAN_DEFAULTS` — the *patokan* (rules of thumb).** R8 names them Super Admin settings (*"50%, 30%, 10%,
 *   12 months = Super Admin settings"*; *"Inflation and return rates should be editable in Super Admin"*). These are the
 *   values the platform starts with and falls back to: the live values are read from one place,
 *   `FnaPatokanService.current()`, which merges what the Super Admin saved over these. Nothing else reads them.
 * - **`FNA` — the shape of the questions** (goal and asset kinds, the ages, the bounds a typed amount is kept within, how
 *   many goals the PDF tables print). Not settings: they are what the screens and the API agree on.
 *
 * Money is integer minor units (IDR sen) everywhere it is stored or sent (invariant §9); **one *jt* is
 * `FNA.JT_MINOR`**. The formulas work in *jt* and round each figure they show to `FNA.ROUND_JT` (Rp 100.000), as the
 * stop motion does — *since P19.44 (ADR-0304 §3)* the pension's monthly saving too (*"±Rp 15,3 jt"*, the 2 Dec stop
 * motion's `PEN`), where 19.39 rounded it to whole jt.
 *
 * *Since P19.44 (ADR-0304):* every % and × the P0 spec names is a patokan — 50%, 30%, 10%
 * sisa, 70%, × 25, 3 / 6 / 9 months (and 6 for a retiree, 1 for the *dana darurat awal*), 7%, 4% and the KPR's 8%.
 */

/** **The patokan**, by name. Percentages are whole percent (the two rates and the KPR's in halves); months and years counts. */
export interface FnaPatokan {
  /** *Hidup maks 50%*: the ideal living cost, a share of income (a retiree's ideal is today's, P0-3). */
  livingMaxPct: number;
  /** *Cicilan maks 30%*: above it the cash flow is not *Aman*, and Langkah 0 opens (P0-4). */
  installmentMaxPct: number;
  /** *Menabung min 10%* — the *10% sisa*: *Bisa disisihkan* is green from here; Langkah 0's target *sisa ≥ 10%*. */
  savingMinPct: number;
  /** *Menabung 10–20%*: the upper end of the saving patokan, printed with it. */
  savingMaxPct: number;
  /** *Kurang ÷ 12 bulan*: the emergency fund's shortfall is spread over this many months. */
  emergencyFillMonths: number;
  /** ***Dana darurat 3 bulan*** of (living + instalments) for every client (R5, 14 Dec: one value, supersedes P0-5's table). */
  emergencyMonths: number;
  /** ***Dana darurat awal***: while Langkah 0 is shown, Langkah 1 is this many months of (living + instalments) (P0-4). */
  emergencyStarterMonths: number;
  /** *Pensiun 70%*: the cap on the monthly need in retirement, a share of today's income (P0-3: *maks 70% gaji*). */
  pensionIncomePct: number;
  /** *× 25*: the fund that lasts — *"×25 = aman diambil 4% per tahun"*; for every retirement age (P0-10 point 3). */
  pensionYears: number;
  /** *Hasil investasi 7% per tahun*. */
  investReturnPct: number;
  /** *Inflasi 3%* (R8, 14 Dec): the real return is `investReturnPct − inflationPct`. */
  inflationPct: number;
  /** ***Proteksi penghasilan 5× penghasilan setahun*** (owner, 16 Dec): target and premium, one number (no range). */
  ciCoverYears: number;
  /** ***Pakai KPR?***: the yearly interest a new KPR for a goal is worked out at, 8% (P0-10 point 6). */
  mortgageRatePct: number;
}

/**
 * The keys, in the order the Super Admin's form lists them. *Since P19.44 (ADR-0304 §4):* the *anggaran premi 10%* is
 * gone (P0-6) and the self-employed's *9–12×* range is one number, 9 (P0-5) — both removed from storage by migration 0087.
 */
export const FNA_PATOKAN_KEYS = [
  'livingMaxPct', 'installmentMaxPct', 'savingMinPct', 'savingMaxPct',
  'emergencyFillMonths', 'emergencyMonths', 'emergencyStarterMonths', 'ciCoverYears',
  'pensionIncomePct', 'pensionYears', 'investReturnPct', 'inflationPct', 'mortgageRatePct',
] as const satisfies readonly (keyof FnaPatokan)[];

/**
 * The keys retired: P19.44's two (ADR-0304 §4, migration 0087), and the 14 Dec flow fixes' five — the four per-profile
 * emergency months (R5: one value) and the critical-illness range's upper end (owner, 16 Dec: one number). A stored value
 * under a retired key is never read.
 */
export const FNA_PATOKAN_RETIRED_KEYS = [
  'premiumBudgetPct', 'emergencyMonthsSelfEmployedMax', 'emergencyMonthsSingle', 'emergencyMonthsFamily',
  'emergencyMonthsSelfEmployed', 'emergencyMonthsRetired', 'ciCoverYearsMax', 'lifeCoverYears',
] as const;

/** **R8's values, as P0 (2 Dec) changes them** — the platform's until the Super Admin changes one. */
export const FNA_PATOKAN_DEFAULTS: Readonly<FnaPatokan> = Object.freeze({
  livingMaxPct: 50,
  installmentMaxPct: 30,
  savingMinPct: 10,
  savingMaxPct: 20,
  emergencyFillMonths: 12,
  emergencyMonths: 3,
  emergencyStarterMonths: 1,
  pensionIncomePct: 70,
  pensionYears: 25,
  investReturnPct: 7,
  inflationPct: 3,
  ciCoverYears: 5,
  mortgageRatePct: 8,
});

/**
 * **What a Super Admin may save for each patokan**: `[min, max]`, whole numbers, and `step` 0.5 for the three rates. A
 * value outside is refused (`400 VALIDATION_FAILED`, `details.field`), so no setting can make a formula divide by zero.
 */
export const FNA_PATOKAN_BOUNDS: Readonly<Record<keyof FnaPatokan, { min: number; max: number; step: 1 | 0.5 }>> = Object.freeze({
  livingMaxPct: { min: 10, max: 90, step: 1 },
  installmentMaxPct: { min: 5, max: 80, step: 1 },
  savingMinPct: { min: 1, max: 80, step: 1 },
  savingMaxPct: { min: 1, max: 90, step: 1 },
  emergencyFillMonths: { min: 1, max: 60, step: 1 },
  emergencyMonths: { min: 1, max: 36, step: 1 },
  emergencyStarterMonths: { min: 1, max: 12, step: 1 },
  pensionIncomePct: { min: 10, max: 150, step: 1 },
  pensionYears: { min: 5, max: 50, step: 1 },
  investReturnPct: { min: 0, max: 30, step: 0.5 },
  inflationPct: { min: 0, max: 20, step: 0.5 },
  ciCoverYears: { min: 1, max: 20, step: 1 },
  mortgageRatePct: { min: 0, max: 30, step: 0.5 },
});

/**
 * ***Pekerjaan*** (P0-1 (2 Dec)): *Karyawan* "gaji tetap" · *Wiraswasta* "penghasilan tidak tetap" · *Sudah pensiun*
 * "tidak bekerja lagi". It sets the emergency fund's months (P0-5) and switches the retired path on (P0-3).
 */
export const FNA_JOBS = ['employee', 'self_employed', 'retired'] as const;
export type FnaJob = (typeof FNA_JOBS)[number];

/**
 * ***− Cicilan*** by type, in the card's order: *KPR · Kendaraan · Kartu kredit & paylater* (R4, 14 Dec: no *Lainnya*
 * row). `other` stays only so an analysis saved with P0's *Lainnya* keeps its amount; the screen does not ask it.
 */
export const FNA_INSTALLMENT_TYPES = ['mortgage', 'vehicle', 'card', 'other'] as const;
export type FnaInstallmentType = (typeof FNA_INSTALLMENT_TYPES)[number];

/** ***Ada asuransi jiwa kredit?*** under the KPR row (P0-10 point 2): *Sudah · Belum · Tidak tahu*. */
export const FNA_CREDIT_COVER = ['yes', 'no', 'unknown'] as const;
export type FnaCreditCover = (typeof FNA_CREDIT_COVER)[number];

/**
 * **The investment assets the pension counts** (P0-3: *deposito, reksa dana, SBN / obligasi, saham, kripto, emas,
 * lainnya*) — never *properti*, never *tabungan* (the dana darurat's kind of money), and the deposito not while the dana
 * darurat's advice moves money from it.
 */
export const FNA_PENSION_ASSET_TYPES = ['deposit', 'mutual_fund', 'bonds', 'stocks', 'crypto', 'gold', 'other'] as const;

/**
 * **Where *Pindahkan kelebihan dana darurat* sends the extra** (P0-5 (2 Dec), owner): to the nearest goal still short
 * (then the next, then the pension), all to the pension, or the first year's protection premiums first.
 */
export const FNA_MOVE_TARGETS = ['goals', 'pension', 'protection'] as const;
export type FnaMoveTarget = (typeof FNA_MOVE_TARGETS)[number];

/**
 * **The product each protection layer is priced with** (P0-6 (2 Dec); the profile check's *a PRUWell Medical, Bronze B,
 * tanpa ownrisk · b PRUCritical Amanah, Basic, bayar 10 th · c PRUCinta*): by the product's stable code, with the plan,
 * option and term the analysis prefers. **Where the company offers the product but its table does not price the client
 * (the age), the layer has none** — *Tidak ada produk untuk usia ini* (P0-2), never another product. Where the company does
 * not offer it, the category's first offered product priced for the client stands in, its first plan (OD-641).
 */
export const FNA_LAYER_PRODUCTS = Object.freeze({
  health: { code: 'PRUWELL_MEDICAL', plan: 'Bronze B', option: 'Tanpa ownrisk', payTermYears: null },
  income: { code: 'PRUCRITICAL_AMANAH', plan: 'Basic', option: null, payTermYears: 10 },
  life: { code: 'PRUCINTA', plan: null, option: null, payTermYears: null },
} as const);

/**
 * **Which need tag answers which layer** (R13, 14 Dec): a product's `primaryNeeds` in the company's catalogue — a
 * KESEHATAN, b PENYAKIT KRITIS, c JIWA, Langkah 4 DANA PENSIUN. The first offered product with the tag that prices the
 * client, in the catalogue's order; the layer's own product (`FNA_LAYER_PRODUCTS`) first where it carries the tag, so its
 * plan and pay term stay (owner, 16 Dec).
 */
export const FNA_LAYER_NEEDS = Object.freeze({ health: 'health', income: 'ci', life: 'life-protection', pension: 'retirement' } as const);

/**
 * **How long a premium-first pension product pays into** (R13: *"PRUMapan pays only to age 55"*): by the product's
 * stable code. The catalogue holds no such field yet; a retirement age past it hides the product (*Belum ada produk dana
 * pensiun di katalog …*).
 */
export const FNA_PENSION_PAY_UNTIL: Readonly<Record<string, number>> = Object.freeze({ PRUMAPAN: 55 });

/** **Ubah tujuan**'s 4×2 grid, in its order (R8 *Update 27 Nov (3)*). */
export const FNA_GOAL_TYPES = ['education', 'house', 'vehicle', 'wedding', 'worship', 'holiday', 'business', 'other'] as const;
export type FnaGoalType = (typeof FNA_GOAL_TYPES)[number];

/** ***Aset & investasi saat ini***, in its order (R8 *Update 27 Nov (3)*; *kripto* added there). */
export const FNA_ASSET_TYPES = [
  'savings', 'deposit', 'mutual_fund', 'bonds', 'stocks', 'crypto', 'gold', 'property', 'other',
] as const;
export type FnaAssetType = (typeof FNA_ASSET_TYPES)[number];

/** **The ladder** (R8 *Update 27 Nov (2)*): 1 Dana darurat → 2 Proteksi → 3 Tujuan → 4 Pensiun → 5 Warisan. */
export const FNA_TANGGA = ['emergency', 'protection', 'goals', 'pension', 'legacy'] as const;
export type FnaTangga = (typeof FNA_TANGGA)[number];

/**
 * ***Ubah prioritas*** (R11, 14 Dec): only steps 2–4 move — *proteksi · tujuan · pensiun* — the default order; 0, 1 and 5
 * stay. Saved with the plan as `priorityOrder`.
 */
export const FNA_PRIORITIES = ['proteksi', 'tujuan', 'pensiun'] as const;
export type FnaPriority = (typeof FNA_PRIORITIES)[number];
/** Each priority's tangga. */
export const FNA_PRIORITY_TANGGA: Readonly<Record<FnaPriority, 'protection' | 'goals' | 'pension'>> = Object.freeze({
  proteksi: 'protection', tujuan: 'goals', pensiun: 'pension',
});

/** **The life stages**, in their rule order — first match wins (R8 *Tahap hidup*); never shown on screen. */
export const FNA_LIFE_STAGES = ['retired', 'pre_retirement', 'family', 'peak', 'early_career'] as const;
export type FnaLifeStage = (typeof FNA_LIFE_STAGES)[number];

export const FNA = {
  /** One *jt* — Rp 1.000.000 — in minor units (sen). */
  JT_MINOR: 100_000_000,
  /** Every figure a screen or the PDF shows is rounded to 0,1 jt (the stop motion's `Math.round(x*10)/10`). */
  ROUND_JT: 0.1,
  /** **The client's age** in *Tentang klien* (and the life stage's input). */
  AGE_MIN: 17,
  AGE_MAX: 80,
  /** *Umur*'s starting value when neither the lead nor its last proposal knows it. */
  AGE_DEFAULT: 40,
  /**
   * *Pensiun di usia*: from the client's *Umur* up to 75 (*Update 27 Nov (3)*). *Since P19.44 (P0-1):* *Umur* is the age at
   * the next birthday, and the years to the pension are `usia pensiun − umur + 1` (KARTIKA, 43: 55 − 43 + 1 = 13).
   */
  RETIRE_AGE_MAX: 75,
  /** The question's starting value when nothing is known: 55, the stop motion's. */
  RETIRE_AGE_DEFAULT: 55,
  /** ***Atur rencana pensiun*** (P0-3): *Pensiun lebih lambat (usia + 5)*. */
  RETIRE_LATER_YEARS: 5,
  /** ***Kesimpulan*** (R16): *"Atau pensiun di usia {usia + 5}"*, never past 70. */
  CONCLUSION_RETIRE_AGE_MAX: 70,
  /** ***Usia pensiun*** pencil in Strategi (UI-294): 28–70. */
  STRATEGY_RETIRE_AGE_MIN: 28,
  /** *Hidup pensiun lebih hemat*: the need at most this share of today's income (the stop motion's *hidup Rp 9 jt* of 15). */
  PENSION_LEANER_PCT: 60,
  /** *Anak* in *Tentang klien*: 0 to 10. */
  CHILDREN_MAX: 10,
  /** Up to ten goals in *Tujuan* (the PDF prints the top three by monthly need, `PDF_GOALS`). */
  GOALS_MAX: 10,
  GOAL_YEARS_MAX: 40,
  /** A new goal's *Kapan* (*__ tahun lagi*) before the agent sets it. */
  GOAL_YEARS_DEFAULT: 5,
  /** The Kalkulator's *+ Tambah tujuan*: the new row's *Butuh* (jt) before the agent types it. */
  GOAL_NEED_DEFAULT_JT: 100,
  /** A goal's label when its kind is *Lainnya*: what the agent types, up to this many characters. */
  GOAL_LABEL_MAX: 40,
  /** The largest amount a box takes: Rp 100.000 jt (100 M). */
  AMOUNT_MAX_MINOR: 100_000 * 100_000_000,
  /** *Penuh dalam 12 · 18 · 24 bln* (the Dana darurat sheet and the Kalkulator's setting). */
  EMERGENCY_FILL_OPTIONS: [12, 18, 24] as const,
  /** *Mau sampai tangga mana?*: Tangga 2 · 3 · 4 · 5, named in the client's order; 4 the default (14 Dec, UI-294). */
  STRATEGY_TARGETS: [2, 3, 4, 5] as const,
  STRATEGY_TARGET_DEFAULT: 4,
  /** *"Hemat biaya hidup saja tidak cukup"* when living would have to fall below this (5 jt; U3's change is P1). */
  STRATEGY_MIN_LIVING_JT: 5,
  /** **Langkah berikutnya**: at most five rows — Langkah 0 when money runs short, then one per tangga 1–4 not ok. */
  NEXT_STEPS_MAX: 5,
  /**
   * ***Lebih Rp y jt*** (P0-5): the dana darurat's extra over its target is shown — and moved — only from this many months
   * of (living + instalments).
   */
  EMERGENCY_EXTRA_MIN_MONTHS: 1,
  /**
   * ***Sebagian ke premi proteksi tahun pertama*** (P0-5): the protection need is paid from the extra for this many months,
   * the rest going to the goals.
   */
  FIRST_YEAR_MONTHS: 12,
  /** ***Maksud Anda Rp 1,4 M?*** (P0-10 point 7): a jt box above this asks; nothing is refused or capped. */
  JT_CONFIRM_ABOVE: 1000,
  /** ***Pakai KPR?***'s *Tenor*: 1 to 30 years, starting at 15. */
  LOAN_YEARS_MAX: 30,
  LOAN_YEARS_DEFAULT: 15,
  /** **The PDF**: always exactly three A4 pages (R8, owner 27 Nov). */
  PDF_PAGES: 3,
  /** The PDF's tables print the top three goals by monthly need, then *"+n tujuan lain, total Rp x jt / bln"*. */
  PDF_GOALS: 3,
  /** Options per langkah in the PDF. */
  PDF_OPTIONS: 3,
  /** Two renders at most at once in one process (the proposal's and the KPM report's rule). */
  PDF_CONCURRENCY: 2,
  /** How long a protection layer's rates are kept between calculations (ms): the questions recalculate as they are typed. */
  RATE_CACHE_MS: 5 * 60 * 1000,
  RATE_CACHE_SIZE: 200,
} as const;

/**
 * **What the screens' controls are bounded by, sent with every answer** (`limits` on `POST /fna/calculate` and `GET` /
 * `PUT /fna/leads/:leadId`; invariant §7, P19.44's docs verification): the steppers' and boxes' ends, the defaults a new
 * analysis starts from, *Penuh dalam*'s choices and the jt guard — so the frontend declares none of them. Each is a value
 * above (`FNA`, `FNA_PATOKAN_BOUNDS`); the API refuses beyond them in any case.
 */
export const FNA_LIMITS = Object.freeze({
  confirmAboveJt: FNA.JT_CONFIRM_ABOVE,
  ageMin: FNA.AGE_MIN,
  ageMax: FNA.AGE_MAX,
  ageDefault: FNA.AGE_DEFAULT,
  retireAgeMax: FNA.RETIRE_AGE_MAX,
  retireAgeDefault: FNA.RETIRE_AGE_DEFAULT,
  childrenMax: FNA.CHILDREN_MAX,
  goalsMax: FNA.GOALS_MAX,
  goalYearsMax: FNA.GOAL_YEARS_MAX,
  goalYearsDefault: FNA.GOAL_YEARS_DEFAULT,
  goalNeedDefaultJt: FNA.GOAL_NEED_DEFAULT_JT,
  loanYearsMax: FNA.LOAN_YEARS_MAX,
  loanYearsDefault: FNA.LOAN_YEARS_DEFAULT,
  /** A new KPR's *bunga %* and the Kalkulator's *Hasil investasi %*: their patokan's upper bounds. */
  loanRateMaxPct: FNA_PATOKAN_BOUNDS.mortgageRatePct.max,
  returnMaxPct: FNA_PATOKAN_BOUNDS.investReturnPct.max,
  emergencyFillOptions: FNA.EMERGENCY_FILL_OPTIONS,
  /** *Mau sampai tangga mana?*'s three buttons. */
  strategyTargets: FNA.STRATEGY_TARGETS,
});
export type FnaLimits = typeof FNA_LIMITS;

