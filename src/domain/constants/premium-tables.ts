/**
 * **Premium tables in the package's long format, *Aktif*, *Ilustrasi & manfaat* and *Laporan agen*** (P19.37; ADR-0296;
 * `functional/proposal.md`, *The product page*; `metrics-and-definitions.md` §B.39). One source for every number the
 * importer, the calculation and the product page read (invariant §7).
 */

/**
 * **The package's long format** (`revisions/2026-11-26-Proposal/README-ENGINEER.md`, *Data*): one price a row. Every one
 * of these columns is in the header; `source_file` and `page` may follow and are not read.
 */
export const PREMIUM_PACKAGE_COLUMNS = [
  'product', 'variant', 'currency', 'gender', 'smoker', 'age_next_birthday', 'up', 'plan', 'premium_term_years',
  'frequency', 'premium_idr',
] as const;
export type PremiumPackageColumn = (typeof PREMIUM_PACKAGE_COLUMNS)[number];

/** The four *Cara bayar* buttons, always in this order (R3, owner 26 Nov). */
export const PREMIUM_FREQUENCIES = ['monthly', 'quarterly', 'semiannual', 'annual'] as const;
export type PremiumFrequency = (typeof PREMIUM_FREQUENCIES)[number];

/** The *Cara bayar* a file may lack and a person may give a rule for, against the annual premium. */
export const DERIVED_FREQUENCIES = ['monthly', 'quarterly', 'semiannual'] as const;
export type DerivedFrequency = (typeof DERIVED_FREQUENCIES)[number];

/**
 * **What the agent chooses, by the table's shape** (R3's table): `up_options` — a UP from the table's columns, the
 * premium found (PRUCinta, PRUFuture, PRUHeritage, PRUAnugerah); `plans` — a plan (and its option, *ownrisk*), the
 * premium found (PRUWell Medical, PCA); `fixed_premium` — the inverted table, a fixed premium buying a UP by age and
 * gender (PCB88).
 */
export const PREMIUM_TABLE_KINDS = ['up_options', 'plans', 'fixed_premium'] as const;
export type PremiumTableKind = (typeof PREMIUM_TABLE_KINDS)[number];

/**
 * How a package version's rows state their price — `rateRows.basis`, beside ADR-0258's three: `package_premium`, the
 * premium of exactly the row's choices (its UP column, plan, term); `fixed_premium`, the inverted table's one premium,
 * the row's `upMinor` what it buys.
 */
export const PACKAGE_BASES = ['package_premium', 'fixed_premium'] as const;
export type PackageBasis = (typeof PACKAGE_BASES)[number];

/** A version's file: ADR-0258's template (*Cocokkan kolom*, *Ketentuan*, three test profiles), or the package's. */
export const RATE_TABLE_FORMATS = ['template', 'package'] as const;
export type RateTableFormat = (typeof RATE_TABLE_FORMATS)[number];

export const PREMIUM_PACKAGE = {
  /** `Gold | Tanpa ownrisk`: the plan, then its option. */
  OPTION_SEPARATOR: '|',
  /** The four *Masa bayar* buttons, in years (R3, owner 26 Nov). */
  TERM_BUTTONS: [5, 10, 15, 20],
  /**
   * **A pay term in years is a term of its own** when its rows cover at least this many ages and this share of the
   * table's ages; otherwise its rows are read as a term *to an age* (PRUHeritage's *s/d usia 60* is 61 − age).
   */
  LITERAL_TERM_MIN_AGES: 3,
  LITERAL_TERM_MIN_SHARE: 0.25,
  /** A term *to an age* is read only where the same age + years covers at least this many ages. */
  TO_AGE_TERM_MIN_AGES: 3,
  /**
   * **Smoker rates that are the non-smoker's** (PRUCinta: 4 cells of 564 differ): at most this share of the matching
   * cells differ, so the upload asks *"Harga perokok = bukan perokok. Benar?"*.
   */
  SMOKER_SAME_MAX_SHARE: 0.02,
  /** *Lama → baru*'s two profiles (the stop motion's): a man of 36 and a woman of 42, neither smoking. */
  SAMPLE_PROFILES: [
    { gender: 'male', age: 36 },
    { gender: 'female', age: 42 },
  ] as const,
  /** The UP *lama → baru* reads where the table has it, in rupiah (the stop motion's *UP 500 jt*). */
  SAMPLE_UP_RUPIAH: 500_000_000,
  /** The pay term *lama → baru* reads where the table has it, in years. */
  SAMPLE_TERM_YEARS: 10,
  /** A rule's bounds: *÷ 11* (PRUAnugerah, PRUFuture, PRUWell Medical, PCA); a factor like *0,27*. */
  DIVISOR_MIN: 1,
  DIVISOR_MAX: 52,
  FACTOR_MAX: 2,
  /** A pay term given at upload (PRUCinta's *10 th*), in years. */
  TERM_YEARS_MAX: 99,
} as const;

/**
 * **A *Cara bayar* worked out from the annual premium** (P19.42-T1 AC-2; ADR-0302 §1; OD-612; `metrics-and-definitions.md`
 * §B.58; the 2 Dec tabel-premi README, *Notes per file* and *To fix 1*). Each registered once, here, and pinned by
 * `premium-tables.spec.ts`; the one premium calculation (`premium-quote.ts`) is the only reader.
 *
 * - **`MONTHLY_DIVISOR`**: *Bulanan = tahunan ÷ 11* — the answer the demo seed and migration 0085 give the upload's
 *   *Bulanan* question where a table prints only the annual premium (PRUCinta prints its own and is read as printed).
 * - **`ROUND_TO_MINOR`**: a premium so derived is rounded **half up to the nearest Rp 1.000** (OD-612's default:
 *   Rp 1.796.273 → Rp 1.796.000, Rp 504.727 → Rp 505.000), Prudential's tables printing whole thousands; a dollar
 *   premium to the cent. The santunan estimate the Financial Needs Analysis asks for is rounded the same way.
 */
export const PREMIUM_DERIVED = {
  MONTHLY_DIVISOR: 11,
  ROUND_TO_MINOR: { IDR: 1000 * 100, USD: 1 },
} as const;

/**
 * **What the calculation answers** (ADR-0296 §5): `ok`, or why there is no premium — never a number guessed.
 *
 * - `no_table` — no version in the package format is in force (the card shows *"Belum ada tabel premi"*).
 * - `needs_choice` — a variant, plan, option, UP, pay term or *Cara bayar* is still to choose (`missing`).
 * - `age_outside` — the table has no row for this age.
 * - `up_not_in_table` — a UP that is not one of the table's columns (never interpolated), or, inverted, not the UP the
 *   fixed premium buys.
 * - `combination_missing` — the table has the values, not together for this person.
 * - `term_unavailable`, `frequency_unavailable` — a *Masa bayar* or *Cara bayar* the table does not price (greyed).
 */
export const PREMIUM_QUOTE_STATES = [
  'ok', 'needs_choice', 'no_table', 'age_outside', 'up_not_in_table', 'combination_missing', 'term_unavailable',
  'frequency_unavailable',
] as const;
export type PremiumQuoteState = (typeof PREMIUM_QUOTE_STATES)[number];

/** **Ilustrasi & manfaat**'s bullets (R7): three to five, or none while the block is empty. */
export const KEY_BENEFITS = {
  MIN: 3,
  MAX: 5,
  LENGTH_MAX: 160,
} as const;

/**
 * **The illustration file, kept as the product's material** (R7: *"File saved as material 'Ilustrasi manfaat'"*): the
 * company document slot `illustration` (`PRODUCT_DOCUMENT_SLOTS`), read live by every office.
 */
export const ILLUSTRATION_MATERIAL = {
  SLOT: 'illustration',
  LABEL: 'Ilustrasi manfaat',
  MAX_BYTES: 10 * 1024 * 1024,
  FOLDER: 'materials',
} as const;

/**
 * ***Laporan agen*** (R6): an agent's *Premi tidak sesuai?*. `open` until the Super Admin or a holder of *Kelola data
 * produk* says *Sudah benar* (`correct`) or *Perbaiki tabel* (`fix`). The tab's count is the open ones (OD-494).
 */
export const PREMIUM_REPORT_STATUSES = ['open', 'correct', 'fix'] as const;
export type PremiumReportStatus = (typeof PREMIUM_REPORT_STATUSES)[number];
export const PREMIUM_REPORT_RESOLUTIONS = ['correct', 'fix'] as const;
export type PremiumReportResolution = (typeof PREMIUM_REPORT_RESOLUTIONS)[number];

export const PREMIUM_REPORT = {
  /** *Foto ilustrasi*: a photo or a scan, as an image or a PDF. */
  PHOTO_MAX_BYTES: 5 * 1024 * 1024,
  PHOTO_TYPES: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
  FOLDER: 'premium-reports',
  /** The tab's rows, newest first. */
  LIST_MAX: 200,
  /** A link to the photo lives this long. */
  PHOTO_LINK_SECONDS: 600,
} as const;
