import {
  DERIVED_FREQUENCIES, PREMIUM_PACKAGE, PREMIUM_PACKAGE_COLUMNS,
  type DerivedFrequency, type PremiumFrequency, type PremiumTableKind,
} from '@/domain/constants/premium-tables';
import { PRODUCT_DATA, type ProductCurrency } from '@/domain/constants';
import type { RawTable } from './rate-file';

/**
 * **A premium table in the package's long format, read** (P19.37-T2 AC-1; ADR-0296 §3; the 26 Nov package's
 * `rate-tables/*.csv` and their notes): one price a row — `product, variant, currency, gender, smoker,
 * age_next_birthday, up, plan, premium_term_years, frequency, premium_idr`. Pure: the service hands it the file's
 * cells, so every quirk of the eight tables is a unit test (`package-table.spec.ts`) with real rows.
 *
 * **Exactly as written, nothing assumed.** A cell is read or refused. What a file does not say — a *Cara bayar* it does
 * not price, a pay term it does not name, what an inverted table's premium is paid per — is **asked** at upload
 * (`questionsOf`) and stays empty until a person answers; it is never filled from a neighbour, and a UP between two
 * columns is never interpolated (R3).
 *
 * The quirks, each read from the data rather than from the file's name:
 * - **Inverted** (PCB88): every row the same premium, the UP varying by age and gender — the table gives the UP a fixed
 *   premium buys (`fixed_premium`).
 * - **Plans** (PRUWell Medical, PCA): a `plan` column; `Gold | Tanpa ownrisk` is the plan and its option.
 * - **A term to an age** (PRUHeritage's *s/d usia 60*, *s/d usia 99*): the rows' years are 61 − age and 100 − age, so
 *   the years change with the age while age + years stays one number; read as `to60`, `to99`.
 * - **No pay term** (PRUCinta, PCB88): every `premium_term_years` empty — asked.
 * - **Annual only** (*Bulanan = tahunan ÷ 11 where stated*): a *Cara bayar* the file does not price is asked for its
 *   rule (*÷ 11*, a factor, or nothing).
 * - **Smoker rates that are the non-smoker's** (PRUCinta, 4 cells of 564): asked to be confirmed.
 * - `yearly`, `tahunan`, `annual` are one *Cara bayar*.
 */

/** One price of a package-format version, as `rateRows` keeps it (`basis` `per_up`, `per_plan_up` or `fixed_premium`). */
export interface PackageRow {
  variant: string | null;
  plan: string | null;
  /** The plan's option: *Tanpa ownrisk*, *Dengan ownrisk*. */
  option: string | null;
  currency: ProductCurrency;
  gender: 'male' | 'female' | null;
  /** `null`: the row prices smokers and non-smokers alike (`ALL`). */
  smoker: boolean | null;
  /** The age at the next birthday, as the file prints it. */
  age: number;
  /** The UP column, minor units; for `fixed_premium`, the UP the fixed premium buys. `null` where the table has none. */
  upMinor: number | null;
  /** `'10'` (years) or `'to60'` (to the age of 60); `null` where the file names none. */
  payTerm: string | null;
  /** The *Cara bayar* this row prices directly; `null` for the annual premium (or, inverted, one not stated). */
  frequency: DerivedFrequency | null;
  premiumMinor: number;
}

/** A cell that cannot be read, by the row the file shows and the column's name. */
export interface PackageProblem {
  row: number;
  column: string;
  value: string;
  reason: 'product' | 'currency' | 'gender' | 'smoker' | 'age' | 'number' | 'term' | 'frequency' | 'duplicate' | 'products';
}

/** What the importer found that the file does not say, each the ground of a question. */
export interface PackageFindings {
  /** Every row's `premium_term_years` is empty. */
  termsMissing: boolean;
  /** Ages a term runs to (`[60, 99]`), read from rows whose age + years is one number. */
  toAgeTerms: number[];
  /** Rows priced per year (`tahunan`). */
  annualRows: boolean;
  /** The *Cara bayar* rows price directly besides the year. */
  direct: DerivedFrequency[];
  /** Rows with no *Cara bayar* at all (the inverted table). */
  frequencyBlank: boolean;
  /** Smoker and non-smoker cells compared, and how many differ, where both are in the file. */
  smoker: { compared: number; differing: number } | null;
}

/** A version in one line — *"4 tabel · umur 21–60 · UP 250 jt – 2,5 M · bulan & tahun · 1.128 harga"*. */
export interface PackageSummary {
  kind: PremiumTableKind;
  rows: number;
  variants: string[];
  plans: string[];
  options: string[];
  /** The UP columns, ascending, minor units. */
  ups: number[];
  ages: { min: number; max: number };
  /** The pay terms' keys: years ascending, then to-age ascending. */
  terms: string[];
  genders: ('male' | 'female')[];
  smokerRated: boolean;
  /** The *Cara bayar* the file prices itself: `annual` for rows per year, then those given directly. */
  frequencies: PremiumFrequency[];
  /** The inverted table's one premium, minor units. */
  fixedPremiumMinor: number | null;
}

export interface PackageRead {
  /** The product names the file's rows give (one, for a file that can be applied). */
  products: string[];
  kind: PremiumTableKind;
  rows: PackageRow[];
  problems: PackageProblem[];
  problemCount: number;
  findings: PackageFindings;
  summary: PackageSummary;
}

/** **A rule for a *Cara bayar* the file does not price**, against the annual premium: *÷ 11*, or a factor. */
export type FrequencyRule = { divideBy: number } | { factor: number };

/** **What a person answered at upload**, kept with the version (ADR-0296 §4). */
export interface PackageRules {
  frequencies: Record<DerivedFrequency, FrequencyRule | null>;
  /** The pay term a file without one is sold with (PRUCinta's *10 th*), years; `null` for none. */
  payTermYears: number | null;
  /** What the inverted table's fixed premium is paid per; `null` for not stated (every *Cara bayar* greyed). */
  fixedPremiumFrequency: 'monthly' | 'annual' | null;
}

export const NO_PACKAGE_RULES: PackageRules = {
  frequencies: { monthly: null, quarterly: null, semiannual: null },
  payTermYears: null,
  fixedPremiumFrequency: null,
};

// ------------------------------------------------------------------------------------------------ words

const GENDERS: Record<string, 'male' | 'female' | null> = {
  l: 'male', lk: 'male', pria: 'male', 'laki-laki': 'male', male: 'male', m: 'male',
  p: 'female', pr: 'female', w: 'female', wanita: 'female', perempuan: 'female', female: 'female', f: 'female',
  all: null, semua: null, '': null,
};
const SMOKERS: Record<string, boolean | null> = {
  y: true, ya: true, yes: true, smoker: true, merokok: true,
  n: false, t: false, tidak: false, no: false, 'non smoker': false, 'tidak merokok': false,
  all: null, semua: null, '': null,
};
/** `undefined` is unreadable; `null` the annual premium. */
const FREQUENCIES: Record<string, DerivedFrequency | null> = {
  tahunan: null, tahun: null, 'per tahun': null, yearly: null, annual: null, annually: null,
  bulanan: 'monthly', bulan: 'monthly', 'per bulan': 'monthly', monthly: 'monthly',
  kuartalan: 'quarterly', triwulan: 'quarterly', '3 bulan': 'quarterly', '3 bulanan': 'quarterly', quarterly: 'quarterly',
  semesteran: 'semiannual', semester: 'semiannual', '6 bulan': 'semiannual', '6 bulanan': 'semiannual', semiannual: 'semiannual',
};
const CURRENCIES: Record<string, ProductCurrency> = { idr: 'IDR', rp: 'IDR', usd: 'USD' };

/** A whole number of rupiah, as the package writes it (`500000`); `NaN` for anything else. */
function wholeNumber(text: string): number {
  return /^\d{1,15}$/.test(text) ? Number(text) : Number.NaN;
}

/** **A term's key**: `'10'` for ten years, `'to60'` for *s/d usia 60*. */
export const termKeyOfYears = (years: number) => String(years);
export const termKeyToAge = (age: number) => `to${age}`;

/** A term's key, read back: years, or the age it runs to. */
export function termOf(key: string): { years: number | null; toAge: number | null } {
  const to = /^to(\d+)$/.exec(key);
  if (to) return { years: null, toAge: Number(to[1]) };
  return /^\d+$/.test(key) ? { years: Number(key), toAge: null } : { years: null, toAge: null };
}

/** The pay terms in order: years ascending, then to-age ascending. */
export function sortTerms(keys: Iterable<string>): string[] {
  return [...new Set(keys)].sort((a, b) => {
    const [x, y] = [termOf(a), termOf(b)];
    if ((x.years === null) !== (y.years === null)) return x.years === null ? 1 : -1;
    return (x.years ?? x.toAge ?? 0) - (y.years ?? y.toAge ?? 0);
  });
}

// ------------------------------------------------------------------------------------------------ reading

/** **The package's columns in a header**, by index, or the ones missing. */
export function packageColumns(header: readonly string[]): { at: Record<string, number> } | { missing: string[] } {
  const names = header.map((h) => h.trim().toLowerCase());
  const at: Record<string, number> = {};
  const missing: string[] = [];
  for (const column of PREMIUM_PACKAGE_COLUMNS) {
    const i = names.indexOf(column);
    if (i < 0) missing.push(column);
    else at[column] = i;
  }
  return missing.length ? { missing } : { at };
}

interface Parsed {
  line: number;
  product: string;
  row: Omit<PackageRow, 'payTerm'>;
  years: number | null;
  frequencyBlank: boolean;
}

/**
 * **The file read in the package's format** — or the columns it lacks. Every cell is read or listed as a problem with
 * its row; the terms are classified (years, to an age); the table's kind, its findings and its summary are worked out.
 */
export function readPackage(raw: RawTable): { missing: string[] } | PackageRead {
  const columns = packageColumns(raw.header);
  if ('missing' in columns) return { missing: columns.missing };
  const { at } = columns;
  const problems: PackageProblem[] = [];
  let problemCount = 0;
  const problem = (p: PackageProblem) => {
    problemCount += 1;
    if (problems.length < PRODUCT_DATA.PROBLEMS_MAX) problems.push(p);
  };

  const parsed: Parsed[] = [];
  raw.rows.forEach((cells, i) => {
    if (!cells.some((c) => c.trim() !== '')) return;
    const line = raw.firstRow + i;
    const cell = (column: string) => (cells[at[column]] ?? '').trim();
    const fault = (column: string, reason: PackageProblem['reason']) => {
      problem({ row: line, column, value: cell(column), reason });
      return true;
    };
    let bad = false;
    const product = cell('product');
    if (product === '') bad = fault('product', 'product');
    const currency = CURRENCIES[cell('currency').toLowerCase()];
    if (!currency) bad = fault('currency', 'currency');
    const genderKey = cell('gender').toLowerCase();
    const gender = genderKey in GENDERS ? GENDERS[genderKey] : undefined;
    if (gender === undefined) bad = fault('gender', 'gender');
    const smokerKey = cell('smoker').toLowerCase();
    const smoker = smokerKey in SMOKERS ? SMOKERS[smokerKey] : undefined;
    if (smoker === undefined) bad = fault('smoker', 'smoker');
    const age = wholeNumber(cell('age_next_birthday'));
    if (Number.isNaN(age) || age > 120) bad = fault('age_next_birthday', 'age');
    const upText = cell('up');
    const up = upText === '' ? null : wholeNumber(upText);
    if (up !== null && (Number.isNaN(up) || up <= 0)) bad = fault('up', 'number');
    const termText = cell('premium_term_years');
    const years = termText === '' ? null : wholeNumber(termText);
    if (years !== null && (Number.isNaN(years) || years < 1 || years > 120)) bad = fault('premium_term_years', 'term');
    const frequencyKey = cell('frequency').toLowerCase();
    const frequencyBlank = frequencyKey === '';
    const frequency = frequencyBlank ? null : frequencyKey in FREQUENCIES ? FREQUENCIES[frequencyKey] : undefined;
    if (frequency === undefined) bad = fault('frequency', 'frequency');
    const premium = wholeNumber(cell('premium_idr'));
    if (Number.isNaN(premium) || premium <= 0) bad = fault('premium_idr', 'number');
    if (bad) return;

    const planText = cell('plan');
    const cut = planText.indexOf(PREMIUM_PACKAGE.OPTION_SEPARATOR);
    const plan = planText === '' ? null : (cut < 0 ? planText : planText.slice(0, cut).trim()) || null;
    const option = cut < 0 ? null : planText.slice(cut + 1).trim() || null;
    const variant = cell('variant') || null;
    parsed.push({
      line,
      product,
      years,
      frequencyBlank,
      row: {
        variant, plan, option, currency: currency!, gender: gender ?? null, smoker: smoker ?? null, age,
        upMinor: up === null ? null : up * 100, frequency: frequency ?? null, premiumMinor: premium * 100,
      },
    });
  });

  // The pay terms: a number of years covering many ages is a term of its own; the rest are terms to an age.
  const ages = new Set(parsed.map((p) => p.row.age));
  const agesOfYears = new Map<number, Set<number>>();
  for (const p of parsed) {
    if (p.years === null) continue;
    if (!agesOfYears.has(p.years)) agesOfYears.set(p.years, new Set());
    agesOfYears.get(p.years)!.add(p.row.age);
  }
  // A table of fewer ages than the minimum (a one-age extract) reads every number of years as a term of its own.
  const literalMin = Math.max(
    Math.min(PREMIUM_PACKAGE.LITERAL_TERM_MIN_AGES, ages.size), Math.ceil(PREMIUM_PACKAGE.LITERAL_TERM_MIN_SHARE * ages.size),
  );
  const literal = new Set([...agesOfYears].filter(([, set]) => set.size >= literalMin).map(([years]) => years));
  const agesOfSum = new Map<number, Set<number>>();
  for (const p of parsed) {
    if (p.years === null || literal.has(p.years)) continue;
    const sum = p.row.age + p.years;
    if (!agesOfSum.has(sum)) agesOfSum.set(sum, new Set());
    agesOfSum.get(sum)!.add(p.row.age);
  }
  const toAgeSums = new Set([...agesOfSum].filter(([, set]) => set.size >= PREMIUM_PACKAGE.TO_AGE_TERM_MIN_AGES).map(([sum]) => sum));

  const rows: PackageRow[] = [];
  const seen = new Set<string>();
  for (const p of parsed) {
    let payTerm: string | null = null;
    if (p.years !== null) {
      if (literal.has(p.years)) payTerm = termKeyOfYears(p.years);
      else if (toAgeSums.has(p.row.age + p.years)) payTerm = termKeyToAge(p.row.age + p.years - 1);
      else {
        problem({ row: p.line, column: 'premium_term_years', value: String(p.years), reason: 'term' });
        continue;
      }
    }
    const row: PackageRow = { ...p.row, payTerm };
    const key = keyOf(row);
    if (seen.has(key)) {
      problem({ row: p.line, column: 'premium_idr', value: String(row.premiumMinor / 100), reason: 'duplicate' });
      continue;
    }
    seen.add(key);
    rows.push(row);
  }

  const products = [...new Set(parsed.map((p) => p.product))];
  if (products.length > 1) problem({ row: raw.firstRow, column: 'product', value: products.join(', '), reason: 'products' });

  const kind = kindOf(rows);
  if (kind === 'up_options') {
    for (const p of parsed) if (p.row.upMinor === null) problem({ row: p.line, column: 'up', value: '', reason: 'number' });
  }
  const findings = findingsOf(rows, parsed);
  return {
    products, kind, rows, problems, problemCount, findings, summary: summaryOf(kind, rows),
  };
}

/** Every attribute that names a price, as one string: two rows with the same key would say two things. */
export function keyOf(row: Omit<PackageRow, 'premiumMinor'>): string {
  return JSON.stringify([
    row.variant, row.plan, row.option, row.currency, row.gender, row.smoker, row.age, row.upMinor, row.payTerm, row.frequency,
  ]);
}

/**
 * **The table's kind** (R3): every row one premium and the UP varying — inverted; a plan column — plans; else UP
 * options.
 */
export function kindOf(rows: readonly PackageRow[]): PremiumTableKind {
  if (rows.length > 0 && rows.every((r) => r.upMinor !== null)
    && new Set(rows.map((r) => r.premiumMinor)).size === 1 && new Set(rows.map((r) => r.upMinor)).size > 1) {
    return 'fixed_premium';
  }
  return rows.some((r) => r.plan !== null) ? 'plans' : 'up_options';
}

function findingsOf(rows: readonly PackageRow[], parsed: readonly Parsed[]): PackageFindings {
  const direct = DERIVED_FREQUENCIES.filter((f) => rows.some((r) => r.frequency === f));
  const toAge = sortTerms(rows.map((r) => r.payTerm).filter((t): t is string => t !== null && t.startsWith('to')))
    .map((t) => termOf(t).toAge as number);
  let smoker: PackageFindings['smoker'] = null;
  if (rows.some((r) => r.smoker === true) && rows.some((r) => r.smoker === false)) {
    const nonSmoker = new Map(rows.filter((r) => r.smoker === false).map((r) => [keyOf({ ...r, smoker: null }), r.premiumMinor]));
    let compared = 0;
    let differing = 0;
    for (const r of rows) {
      if (r.smoker !== true) continue;
      const other = nonSmoker.get(keyOf({ ...r, smoker: null }));
      if (other === undefined) continue;
      compared += 1;
      if (other !== r.premiumMinor) differing += 1;
    }
    smoker = { compared, differing };
  }
  return {
    termsMissing: rows.length > 0 && rows.every((r) => r.payTerm === null),
    toAgeTerms: toAge,
    annualRows: parsed.some((p) => !p.frequencyBlank && p.row.frequency === null),
    direct,
    frequencyBlank: parsed.some((p) => p.frequencyBlank),
    smoker,
  };
}

/** First appearance order, `null` left out. */
function distinct<T>(values: Iterable<T | null>): T[] {
  return [...new Set([...values].filter((v): v is T => v !== null))];
}

export function summaryOf(kind: PremiumTableKind, rows: readonly PackageRow[]): PackageSummary {
  const ages = rows.map((r) => r.age);
  const fixed = kind === 'fixed_premium' ? rows[0]?.premiumMinor ?? null : null;
  const frequencies: PremiumFrequency[] = [];
  if (kind !== 'fixed_premium' && rows.some((r) => r.frequency === null)) frequencies.push('annual');
  for (const f of DERIVED_FREQUENCIES) if (rows.some((r) => r.frequency === f)) frequencies.push(f);
  return {
    kind,
    rows: rows.length,
    variants: distinct(rows.map((r) => r.variant)),
    plans: distinct(rows.map((r) => r.plan)),
    options: distinct(rows.map((r) => r.option)),
    ups: kind === 'fixed_premium' ? [] : distinct(rows.map((r) => r.upMinor)).sort((a, b) => a - b),
    ages: { min: ages.length ? Math.min(...ages) : 0, max: ages.length ? Math.max(...ages) : 0 },
    terms: sortTerms(rows.map((r) => r.payTerm).filter((t): t is string => t !== null)),
    genders: (['male', 'female'] as const).filter((g) => rows.some((r) => r.gender === g)),
    smokerRated: rows.some((r) => r.smoker !== null),
    frequencies: PREMIUM_FREQUENCIES_ORDER.filter((f) => frequencies.includes(f)),
    fixedPremiumMinor: fixed,
  };
}

const PREMIUM_FREQUENCIES_ORDER: readonly PremiumFrequency[] = ['monthly', 'quarterly', 'semiannual', 'annual'];

/** **A file without terms, given the one it is sold with** (PRUCinta's *10 th*): every row's term set. */
export function withPayTermYears(rows: readonly PackageRow[], years: number | null): PackageRow[] {
  if (years === null) return [...rows];
  return rows.map((r) => (r.payTerm === null ? { ...r, payTerm: termKeyOfYears(years) } : r));
}

// ------------------------------------------------------------------------------------------------ questions

export type PackageQuestionKey = DerivedFrequency | 'payTerm' | 'fixedPremiumFrequency' | 'smokerSame' | 'productName';

/** **What the upload asks** (R7: *"asks anything not in the file"*), each answered before *Terapkan*. */
export interface PackageQuestion {
  key: PackageQuestionKey;
  /** `smokerSame`: the cells that differ; `productName`: the file's name for it. */
  facts: Record<string, string | number>;
}

/** Whether the file's product name is this product's: one contains the other, letters and digits only, any case. */
export function namesMatch(fileName: string, product: { name: string; code: string }): boolean {
  const n = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const file = n(fileName);
  return [n(product.name), n(product.code)].some((p) => p !== '' && file !== '' && (p.includes(file) || file.includes(p)));
}

/**
 * **The questions a file raises**, in the order the dialog asks them: the product's name where it differs, the smoker
 * rates where they are the non-smoker's, a pay term where none is named, what an inverted table's premium is paid per,
 * then each *Cara bayar* the file does not price from its annual premium.
 */
export function questionsOf(
  read: Pick<PackageRead, 'kind' | 'findings' | 'products'>, product: { name: string; code: string },
): PackageQuestion[] {
  const out: PackageQuestion[] = [];
  const fileName = read.products[0] ?? '';
  if (!namesMatch(fileName, product)) out.push({ key: 'productName', facts: { file: fileName } });
  const s = read.findings.smoker;
  if (s && s.compared > 0 && s.differing / s.compared <= PREMIUM_PACKAGE.SMOKER_SAME_MAX_SHARE) {
    out.push({ key: 'smokerSame', facts: { differing: s.differing, compared: s.compared } });
  }
  if (read.findings.termsMissing) out.push({ key: 'payTerm', facts: {} });
  if (read.kind === 'fixed_premium' && read.findings.frequencyBlank) out.push({ key: 'fixedPremiumFrequency', facts: {} });
  if (read.findings.annualRows) {
    for (const f of DERIVED_FREQUENCIES) if (!read.findings.direct.includes(f)) out.push({ key: f, facts: {} });
  }
  return out;
}

/** A *Cara bayar*'s answer: nothing (greyed), *÷ n*, or a factor. */
export type FrequencyAnswer = 'none' | { divideBy: number } | { factor: number };

/** **The answers** to `questionsOf`, as *Terapkan* sends them. */
export interface PackageAnswers {
  monthly?: FrequencyAnswer;
  quarterly?: FrequencyAnswer;
  semiannual?: FrequencyAnswer;
  /** Years, or `'none'`: the table stays without a term (every *Masa bayar* greyed). */
  payTerm?: number | 'none';
  fixedPremiumFrequency?: 'monthly' | 'annual' | 'none';
  smokerSame?: 'yes' | 'no';
  productName?: 'yes' | 'no';
}

export type AnswerFault = { key: PackageQuestionKey; reason: 'unanswered' | 'invalid' | 'declined' };

function frequencyRuleOf(answer: unknown): FrequencyRule | null | undefined {
  if (answer === 'none') return null;
  if (typeof answer !== 'object' || answer === null) return undefined;
  const { divideBy, factor } = answer as { divideBy?: unknown; factor?: unknown };
  if (divideBy !== undefined && factor === undefined) {
    return typeof divideBy === 'number' && Number.isFinite(divideBy) && divideBy >= PREMIUM_PACKAGE.DIVISOR_MIN
      && divideBy <= PREMIUM_PACKAGE.DIVISOR_MAX ? { divideBy } : undefined;
  }
  if (factor !== undefined && divideBy === undefined) {
    return typeof factor === 'number' && Number.isFinite(factor) && factor > 0 && factor <= PREMIUM_PACKAGE.FACTOR_MAX
      ? { factor } : undefined;
  }
  return undefined;
}

/**
 * **The answers, checked, as the version's rules** — or the first question left open, answered with something it does
 * not take, or declined (*"Tidak"* to *Benar?*: the file is not applied).
 */
export function rulesFromAnswers(
  questions: readonly PackageQuestion[], answers: PackageAnswers,
): { rules: PackageRules } | { fault: AnswerFault } {
  const rules: PackageRules = { ...NO_PACKAGE_RULES, frequencies: { ...NO_PACKAGE_RULES.frequencies } };
  for (const q of questions) {
    const given = (answers as Record<string, unknown>)[q.key];
    if (given === undefined || given === null) return { fault: { key: q.key, reason: 'unanswered' } };
    switch (q.key) {
      case 'productName':
      case 'smokerSame':
        if (given === 'no') return { fault: { key: q.key, reason: 'declined' } };
        if (given !== 'yes') return { fault: { key: q.key, reason: 'invalid' } };
        break;
      case 'payTerm':
        if (given === 'none') break;
        if (typeof given !== 'number' || !Number.isInteger(given) || given < 1 || given > PREMIUM_PACKAGE.TERM_YEARS_MAX) {
          return { fault: { key: q.key, reason: 'invalid' } };
        }
        rules.payTermYears = given;
        break;
      case 'fixedPremiumFrequency':
        if (given === 'none') break;
        if (given !== 'monthly' && given !== 'annual') return { fault: { key: q.key, reason: 'invalid' } };
        rules.fixedPremiumFrequency = given;
        break;
      default: {
        const rule = frequencyRuleOf(given);
        if (rule === undefined) return { fault: { key: q.key, reason: 'invalid' } };
        rules.frequencies[q.key] = rule;
      }
    }
  }
  return { rules };
}

// ------------------------------------------------------------------------------------------------ amounts

const MICRO = 1_000_000n;

/** `num / den`, half up, both non-negative. */
function roundDiv(num: bigint, den: bigint): bigint {
  return (num * 2n + den) / (den * 2n);
}

/**
 * **A *Cara bayar*'s premium from the annual one, by its rule** (*÷ 11*: PRUAnugerah's *"dibagi dgn 11 bulan"*), half up
 * to `unitMinor` — the calculation passes `PREMIUM_DERIVED.ROUND_TO_MINOR`, Rp 1.000 for rupiah (OD-612, since
 * P19.42-T1 AC-2; it was the currency's Rp1). Exact: integer arithmetic on micros, never a binary fraction.
 */
export function derivedPremium(annualMinor: number, rule: FrequencyRule, unitMinor: number): number {
  const annual = BigInt(annualMinor);
  const unit = BigInt(unitMinor);
  if ('divideBy' in rule) {
    const divisor = BigInt(Math.round(rule.divideBy * Number(MICRO)));
    return Number(roundDiv(annual * MICRO, divisor * unit) * unit);
  }
  const factor = BigInt(Math.round(rule.factor * Number(MICRO)));
  return Number(roundDiv(annual * factor, MICRO * unit) * unit);
}

// ------------------------------------------------------------------------------------------------ lama → baru

/** One line of *lama → baru*: a person and a choice, and the premium the old and the new version give them. */
export interface PackageSample {
  gender: 'male' | 'female';
  age: number;
  smoker: boolean | null;
  variant: string | null;
  plan: string | null;
  option: string | null;
  upMinor: number | null;
  payTerm: string | null;
  /** `null`: an inverted table whose premium's *Cara bayar* the file does not state. */
  frequency: PremiumFrequency | null;
  oldMinor: number | null;
  newMinor: number;
}

/** How the new version differs from the old, cell by cell (both in the package format). */
export interface PackageDiff {
  same: number;
  changed: number;
  added: number;
  removed: number;
}

export function diffOf(oldRows: readonly PackageRow[], newRows: readonly PackageRow[]): PackageDiff {
  const before = new Map(oldRows.map((r) => [keyOf(r), r.premiumMinor]));
  let same = 0;
  let changed = 0;
  let added = 0;
  for (const r of newRows) {
    const was = before.get(keyOf(r));
    if (was === undefined) added += 1;
    else if (was === r.premiumMinor) same += 1;
    else changed += 1;
    before.delete(keyOf(r));
  }
  return { same, changed, added, removed: before.size };
}

/** The value of `pick` among `rows` that comes first in `order`, else the first a row has. */
function preferred<T>(rows: readonly PackageRow[], pick: (r: PackageRow) => T | null, order: readonly T[]): T | null {
  const present = new Set(rows.map(pick));
  return order.find((v) => present.has(v)) ?? rows.map(pick).find((v) => v !== null) ?? null;
}

/**
 * ***Lama → baru*'s lines** (the stop motion's C frame 4: *"Pria · tidak merokok · 36 th · UP 500 jt · bulan · Rp
 * 558.000"*): for each sample profile the table prices, the first variant, plan and option, *UP 500 jt* or the
 * smallest, *10 th* or the first term, monthly where the file gives it else annual — the new premium, and the old one
 * for the very same cell where the old version (in the package format) has it.
 */
export function samplesOf(newRows: readonly PackageRow[], oldRows: readonly PackageRow[] | null, summary: PackageSummary): PackageSample[] {
  const old = new Map((oldRows ?? []).map((r) => [keyOf(r), r.premiumMinor]));
  const out: PackageSample[] = [];
  for (const profile of PREMIUM_PACKAGE.SAMPLE_PROFILES) {
    let rows = newRows.filter((r) => r.age === profile.age && (r.gender === null || r.gender === profile.gender) && r.smoker !== true);
    if (rows.length === 0) continue;
    const variant = preferred(rows, (r) => r.variant, summary.variants);
    rows = rows.filter((r) => r.variant === variant);
    const plan = preferred(rows, (r) => r.plan, summary.plans);
    rows = rows.filter((r) => r.plan === plan);
    const option = preferred(rows, (r) => r.option, summary.options);
    rows = rows.filter((r) => r.option === option);
    const up = preferred(rows, (r) => r.upMinor, [PREMIUM_PACKAGE.SAMPLE_UP_RUPIAH * 100, ...[...new Set(rows.map((r) => r.upMinor))].filter((u): u is number => u !== null).sort((a, b) => a - b)]);
    rows = rows.filter((r) => r.upMinor === up);
    const term = preferred(rows, (r) => r.payTerm, [termKeyOfYears(PREMIUM_PACKAGE.SAMPLE_TERM_YEARS), ...summary.terms]);
    rows = rows.filter((r) => r.payTerm === term);
    const row = rows.find((r) => r.frequency === 'monthly') ?? rows.find((r) => r.frequency === null);
    if (!row) continue;
    out.push({
      gender: profile.gender, age: profile.age, smoker: row.smoker, variant, plan, option, upMinor: up, payTerm: term,
      frequency: row.frequency ?? (summary.kind === 'fixed_premium' ? null : 'annual'), oldMinor: old.get(keyOf(row)) ?? null, newMinor: row.premiumMinor,
    });
  }
  return out;
}
