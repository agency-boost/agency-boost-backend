/**
 * **The Financial Needs Analysis' numbers** (P19.39; ADR-0298; R8 of the 26 Nov package with every *Update 27 Nov* note;
 * `metrics-and-definitions.md` §B.53).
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
 * stop motion does.
 */

/** **The patokan**, by name. Percentages are whole percent; months and years are counts. */
export interface FnaPatokan {
  /** *Hidup maks 50%*: the ideal living cost, a share of income. */
  livingMaxPct: number;
  /** *Cicilan maks 30%*: above it the cash flow is not *Aman*. */
  installmentMaxPct: number;
  /** *Anggaran premi ±10%*: the protection budget, a share of income. */
  premiumBudgetPct: number;
  /** *Menabung min 10%*: *Bisa disisihkan* is green from here (amber 1–9%, red ≤ 0). */
  savingMinPct: number;
  /** *Menabung 10–20%*: the upper end of the saving patokan, printed with it. */
  savingMaxPct: number;
  /** *Kurang ÷ 12 bulan*: the emergency fund's shortfall is spread over this many months. */
  emergencyFillMonths: number;
  /** *3× (single)*: months of (living + instalments) for a client with no spouse and no children. */
  emergencyMonthsSingle: number;
  /** *6× (family)*. */
  emergencyMonthsFamily: number;
  /** *9–12× (self-employed)*: the target is the lower end, the patokan prints both. */
  emergencyMonthsSelfEmployed: number;
  emergencyMonthsSelfEmployedMax: number;
  /** *Pensiun 70%*: the monthly need in retirement, a share of today's income. */
  pensionIncomePct: number;
  /** *× 25*: the fund that lasts — *"dana bisa diambil ±4% per tahun tanpa cepat habis"*. */
  pensionYears: number;
  /** *Hasil investasi 7% per tahun*. */
  investReturnPct: number;
  /** *Inflasi 4%*: the real return is `investReturnPct − inflationPct`. */
  inflationPct: number;
  /** *Santunan jiwa ≈ 10× penghasilan setahun*. */
  lifeCoverYears: number;
  /** *Sakit kritis 3–5× penghasilan setahun*: the target is the lower end. */
  ciCoverYears: number;
  ciCoverYearsMax: number;
}

/** The keys, in the order the Super Admin's form lists them. */
export const FNA_PATOKAN_KEYS = [
  'livingMaxPct', 'installmentMaxPct', 'savingMinPct', 'savingMaxPct', 'premiumBudgetPct',
  'emergencyFillMonths', 'emergencyMonthsSingle', 'emergencyMonthsFamily', 'emergencyMonthsSelfEmployed',
  'emergencyMonthsSelfEmployedMax', 'ciCoverYears', 'ciCoverYearsMax', 'lifeCoverYears',
  'pensionIncomePct', 'pensionYears', 'investReturnPct', 'inflationPct',
] as const satisfies readonly (keyof FnaPatokan)[];

/** **R8's values** — the platform's until the Super Admin changes one. */
export const FNA_PATOKAN_DEFAULTS: Readonly<FnaPatokan> = Object.freeze({
  livingMaxPct: 50,
  installmentMaxPct: 30,
  premiumBudgetPct: 10,
  savingMinPct: 10,
  savingMaxPct: 20,
  emergencyFillMonths: 12,
  emergencyMonthsSingle: 3,
  emergencyMonthsFamily: 6,
  emergencyMonthsSelfEmployed: 9,
  emergencyMonthsSelfEmployedMax: 12,
  pensionIncomePct: 70,
  pensionYears: 25,
  investReturnPct: 7,
  inflationPct: 4,
  lifeCoverYears: 10,
  ciCoverYears: 3,
  ciCoverYearsMax: 5,
});

/**
 * **What a Super Admin may save for each patokan**: `[min, max]`, whole numbers, and `step` 0.5 for the two rates. A
 * value outside is refused (`400 VALIDATION_FAILED`, `details.field`), so no setting can make a formula divide by zero.
 */
export const FNA_PATOKAN_BOUNDS: Readonly<Record<keyof FnaPatokan, { min: number; max: number; step: 1 | 0.5 }>> = Object.freeze({
  livingMaxPct: { min: 10, max: 90, step: 1 },
  installmentMaxPct: { min: 5, max: 80, step: 1 },
  premiumBudgetPct: { min: 1, max: 50, step: 1 },
  savingMinPct: { min: 1, max: 80, step: 1 },
  savingMaxPct: { min: 1, max: 90, step: 1 },
  emergencyFillMonths: { min: 1, max: 60, step: 1 },
  emergencyMonthsSingle: { min: 1, max: 36, step: 1 },
  emergencyMonthsFamily: { min: 1, max: 36, step: 1 },
  emergencyMonthsSelfEmployed: { min: 1, max: 36, step: 1 },
  emergencyMonthsSelfEmployedMax: { min: 1, max: 36, step: 1 },
  pensionIncomePct: { min: 10, max: 150, step: 1 },
  pensionYears: { min: 5, max: 50, step: 1 },
  investReturnPct: { min: 0, max: 30, step: 0.5 },
  inflationPct: { min: 0, max: 20, step: 0.5 },
  lifeCoverYears: { min: 1, max: 30, step: 1 },
  ciCoverYears: { min: 1, max: 20, step: 1 },
  ciCoverYearsMax: { min: 1, max: 20, step: 1 },
});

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

/** **The life stages**, in their rule order — first match wins (R8 *Tahap hidup*); never shown on screen. */
export const FNA_LIFE_STAGES = ['retired', 'pre_retirement', 'family', 'peak', 'early_career'] as const;
export type FnaLifeStage = (typeof FNA_LIFE_STAGES)[number];

export const FNA = {
  /** One *jt* — Rp 1.000.000 — in minor units (sen). */
  JT_MINOR: 100_000_000,
  /** Every figure a screen or the PDF shows is rounded to 0,1 jt (the stop motion's `Math.round(x*10)/10`). */
  ROUND_JT: 0.1,
  /**
   * **An estimate with ±** — the pension's monthly saving — **is rounded to whole jt from 1 jt up** (the stop motion's
   * `PEN` rounds to 1 jt: *"±Rp 16 jt"*, *"±Rp 11 jt"*); below 1 jt to 0,1 jt, so a small need never reads 0.
   */
  ESTIMATE_ROUND_FROM_JT: 1,
  /** **The client's age** in *Tentang klien* (and the life stage's input). */
  AGE_MIN: 17,
  AGE_MAX: 80,
  /** *Pensiun di usia*: from the client's age + 1 up to 75 (*Update 27 Nov (3)*: *"any age … up to 75"*). */
  RETIRE_AGE_MAX: 75,
  /** The question's starting value when nothing is known: 55, the stop motion's. */
  RETIRE_AGE_DEFAULT: 55,
  /** The *Pensiun di usia 60* option and the SARAN's *"Bila terlalu berat, pensiun di usia 60"*. */
  RETIRE_AGE_LATER: 60,
  /** The *Usia 60 + hidup 60%* option. */
  PENSION_LEANER_PCT: 60,
  /** *Anak* in *Tentang klien*: 0 to 10. */
  CHILDREN_MAX: 10,
  /** Up to ten goals in *Tujuan* (the PDF prints the top three by monthly need, `PDF_GOALS`). */
  GOALS_MAX: 10,
  GOAL_YEARS_MAX: 40,
  /** A goal's label when its kind is *Lainnya*: what the agent types, up to this many characters. */
  GOAL_LABEL_MAX: 40,
  /** The largest amount a box takes: Rp 100.000 jt (100 M). */
  AMOUNT_MAX_MINOR: 100_000 * 100_000_000,
  /** *Penuh dalam 12 · 18 · 24 bln* (the Dana darurat sheet and the Kalkulator's setting). */
  EMERGENCY_FILL_OPTIONS: [12, 18, 24] as const,
  /** *Mau sampai tangga mana?*: Tangga 2 Proteksi · 3 Tujuan · 4 Pensiun, 2 the default. */
  STRATEGY_TARGETS: [2, 3, 4] as const,
  STRATEGY_TARGET_DEFAULT: 2,
  /** *"Hemat biaya hidup saja tidak cukup"* when living would have to fall below this (5 jt). */
  STRATEGY_MIN_LIVING_JT: 5,
  /** **Langkah berikutnya**: at most four rows, one per tangga that is not ok (5 Warisan has none). */
  NEXT_STEPS_MAX: 4,
  /** **The Proteksi sheet**: a layer only part of whose santunan fits the budget is offered when at least this share does. */
  PARTIAL_COVER_MIN_PCT: 25,
  /** A partly covered layer's santunan is rounded down to Rp 10 jt. */
  COVER_ROUND_JT: 10,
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
