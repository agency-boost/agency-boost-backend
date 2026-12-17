import type { FnaAssetType, FnaGoalType, FnaInstallmentType, FnaTangga } from '@/domain/constants/fna';

/**
 * **The PDF's words and figures** (P19.39-T3 AC-2): the client's copy, in Bahasa Indonesia as the mockup
 * (the 27 November pdf fna hasil mockup) writes it. The screens write their own, in both languages; these are the file's.
 */

/** `3,2` · `1.800` — the Indonesian decimal comma and thousands dot, to 0,1. */
export function num(x: number): string {
  const v = Math.round(x * 10) / 10;
  const [whole, frac] = Math.abs(v).toFixed(1).split('.');
  const dotted = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${v < 0 ? '−' : ''}${dotted}${frac === '0' ? '' : `,${frac}`}`;
}

/** `3,2 jt` · `1,2 M` — **M** from 1.000 jt, one decimal (R7, 14 Dec). */
export const jt = (x: number): string => (Math.abs(Math.round(x * 10) / 10) >= 1000 ? `${num(x / 1000)} M` : `${num(x)} jt`);
/** `Rp 3,2 jt`. */
export const rp = (x: number): string => `Rp ${jt(x)}`;

export const GOAL_WORDS: Readonly<Record<FnaGoalType, string>> = {
  education: 'Pendidikan', house: 'Rumah', vehicle: 'Kendaraan', wedding: 'Menikah', worship: 'Ibadah',
  holiday: 'Liburan', business: 'Usaha', other: 'Lainnya',
};

export const ASSET_WORDS: Readonly<Record<FnaAssetType, string>> = {
  savings: 'Tabungan', deposit: 'Deposito', mutual_fund: 'Reksa dana', bonds: 'SBN / obligasi', stocks: 'Saham',
  crypto: 'Kripto', gold: 'Emas', property: 'Properti', other: 'Lainnya',
};

/** The goal and asset kinds in both languages — the *Cara hitung* texts' (`fna-explain.ts`), read for their reader. */
export const GOAL_WORDS_BY_LANGUAGE: Readonly<Record<'id' | 'en', Readonly<Record<FnaGoalType, string>>>> = {
  id: GOAL_WORDS,
  en: { education: 'Education', house: 'House', vehicle: 'Vehicle', wedding: 'Wedding', worship: 'Pilgrimage', holiday: 'Holiday', business: 'Business', other: 'Other' },
};

export const ASSET_WORDS_BY_LANGUAGE: Readonly<Record<'id' | 'en', Readonly<Record<FnaAssetType, string>>>> = {
  id: ASSET_WORDS,
  en: { savings: 'Savings', deposit: 'Time deposit', mutual_fund: 'Mutual fund', bonds: 'Government bonds', stocks: 'Shares', crypto: 'Crypto', gold: 'Gold', property: 'Property', other: 'Other' },
};

export const TANGGA_WORDS: Readonly<Record<FnaTangga, string>> = {
  emergency: 'Dana darurat', protection: 'Proteksi', goals: 'Tujuan', pension: 'Pensiun', legacy: 'Warisan',
};

export const LAYER_WORDS = { health: 'Kesehatan', income: 'Penghasilan', life: 'Jiwa' } as const;
export const LAYER_LETTER = { health: 'a', income: 'b', life: 'c' } as const;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/** `2026-11-27` → `27 Nov 2026`. */
export function dayWords(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** A goal's name: what was typed for *Lainnya*, else its kind. */
export const goalName = (g: { type: FnaGoalType; label: string | null }): string => (g.label?.trim() ? g.label.trim() : GOAL_WORDS[g.type]);

/** A name list: `deposito & emas`, `a, b & c`. */
export function listWords(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} & ${items[items.length - 1]}`;
}

/** **At most `max` characters**, a cell's two lines: cut at a word, with *…*. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const at = cut.lastIndexOf(' ');
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).trimEnd()}…`;
}

// ------------------------------------------------------------------------------------------------ P0 (2 Dec)

/** **`Rp 3,2 jt` · `−Rp 1 jt`**: the sign before the currency, as P0-7 writes a minus sisa (*"Dibagi Rp 0 jt dari −Rp 1 jt"*). */
export const rpSigned = (x: number): string => (Math.round(x * 10) / 10 < 0 ? `−${rp(-x)}` : rp(x));

/** ***− Cicilan*** by type, as Langkah 0's options name them (P0-4; P0-10 point 1): *Lunasi cicilan kendaraan dulu*. */
export const INSTALLMENT_WORDS: Readonly<Record<FnaInstallmentType, string>> = {
  mortgage: 'KPR', vehicle: 'kendaraan', card: 'kartu kredit & paylater', other: 'cicilan lain',
};

/** Where a goal's money goes (P0-5's *"Rp 72 jt ke dana pendidikan"*): *dana pendidikan*, or what was typed for *Lainnya*. */
export const goalFundWords = (g: { type: FnaGoalType; label: string | null }): string =>
  (g.label?.trim() ? g.label.trim() : `dana ${inSentence(GOAL_WORDS[g.type])}`);

// ------------------------------------------------------------------------------------------------ 14 Dec flow fixes

/** One piece of a sentence: plain, **bold** (a number), or bold red (the gap). */
export interface FnaSegment { text: string; strong?: boolean; bad?: boolean }

const STEP_WORDS: Readonly<Record<'id' | 'en', Readonly<Record<'cashflow' | FnaTangga, string>>>> = {
  id: { cashflow: 'Alur uang', ...TANGGA_WORDS },
  en: { cashflow: 'Cash flow', emergency: 'Emergency fund', protection: 'Protection', goals: 'Goals', pension: 'Retirement', legacy: 'Legacy' },
};

/** `1,5` (id) · `1.5` (en), to 0,1. */
const figure = (x: number, lang: 'id' | 'en') => (lang === 'id' ? num(x) : (Math.round(x * 10) / 10).toLocaleString('en-US'));

/** A kind inside a sentence: lower case, an abbreviation kept (*SBN / obligasi*, *DP rumah*). */
export const inSentence = (name: string): string =>
  name.split(' ').map((w) => (w.length > 1 && w === w.toUpperCase() ? w : w.toLowerCase())).join(' ');

/**
 * ***Kesimpulan*** (R16, 14 Dec): exactly three short sentences from the Strategi numbers — the same words on Hasil and in
 * the PDF. Words fixed; numbers bold, the gap red. Four situations: spending over income; enough for the target; short
 * with the pension in the target (with *"Atau pensiun di usia …"*); short before it (two sentences).
 */
export function conclusionWords(c: {
  kind: 'over' | 'enough' | 'short_pension' | 'short'; incomeJt: number; costJt: number; targetKey: FnaTangga;
  reachedKey: 'cashflow' | FnaTangga | null; withPension: boolean; retireAge: number; gapJt: number; leftJt: number;
  later: { retireAge: number; enough: boolean; gapJt: number } | null; inflationPct: number;
}, lang: 'id' | 'en' = 'id'): FnaSegment[][] {
  const n = (x: number) => figure(x, lang);
  const b = (text: string): FnaSegment => ({ text, strong: true });
  const t = (text: string): FnaSegment => ({ text });
  const name = (k: 'cashflow' | FnaTangga | null) => STEP_WORDS[lang][k ?? 'cashflow'];
  const reached = c.reachedKey ?? 'cashflow';
  if (lang === 'en') {
    if (c.kind === 'over') {
      return [
        [t('Spending of '), b(`Rp ${n(c.costJt)} jt`), t(' is more than the income of '), b(`Rp ${n(c.incomeJt)} jt`), t('.')],
        [t('Start by lowering the instalments or living costs until something is left.')],
        [t('Then build the emergency fund and protection.')],
      ];
    }
    if (c.kind === 'enough') {
      return [
        c.withPension
          ? [t('An income of '), b(`Rp ${n(c.incomeJt)} jt`), t(' covers every step, retiring at '), b(String(c.retireAge)), t(' included.')]
          : [t('An income of '), b(`Rp ${n(c.incomeJt)} jt`), t(` covers everything up to ${name(c.targetKey)}.`)],
        [t('There is still '), b(`Rp ${n(c.leftJt)} jt / month`), t(' left for a new goal or retiring earlier.')],
        [t(`Raise the retirement investment ${n(c.inflationPct)}% each year to keep it enough.`)],
      ];
    }
    const first = [t('An income of '), b(`Rp ${n(c.incomeJt)} jt`), t(` covers everything up to ${name(reached)}.`)];
    const levers = ': raise the income, find a side business, or lower the instalments.';
    if (c.kind === 'short') return [first, [t(`To reach ${name(c.targetKey)}, it needs an extra `), { text: `Rp ${n(c.gapJt)} jt / month`, strong: true, bad: true }, t(levers)]];
    return [
      first,
      [t('To retire at '), b(String(c.retireAge)), t(', it needs an extra '), { text: `Rp ${n(c.gapJt)} jt / month`, strong: true, bad: true }, t(levers)],
      ...(c.later ? [c.later.enough
        ? [t('Or retire at '), b(String(c.later.retireAge)), t(': today’s income is already enough.')]
        : [t('Or retire at '), b(String(c.later.retireAge)), t(': the extra falls to '), b(`Rp ${n(c.later.gapJt)} jt / month`), t('.')]] : []),
    ];
  }
  if (c.kind === 'over') {
    return [
      [t('Pengeluaran '), b(`Rp ${n(c.costJt)} jt`), t(' lebih besar dari penghasilan '), b(`Rp ${n(c.incomeJt)} jt`), t('.')],
      [t('Mulai dengan menurunkan cicilan atau biaya hidup sampai ada sisa.')],
      [t('Setelah itu, susun dana darurat dan proteksi.')],
    ];
  }
  if (c.kind === 'enough') {
    return [
      c.withPension
        ? [t('Penghasilan '), b(`Rp ${n(c.incomeJt)} jt`), t(' cukup untuk semua tangga, termasuk pensiun di usia '), b(String(c.retireAge)), t('.')]
        : [t('Penghasilan '), b(`Rp ${n(c.incomeJt)} jt`), t(` cukup sampai ${name(c.targetKey)}.`)],
      [t('Masih ada sisa '), b(`Rp ${n(c.leftJt)} jt / bln`), t(' untuk tujuan baru atau pensiun lebih awal.')],
      [t(`Naikkan investasi pensiun ${n(c.inflationPct)}% tiap tahun supaya tetap cukup.`)],
    ];
  }
  const first = [t('Penghasilan '), b(`Rp ${n(c.incomeJt)} jt`), t(` cukup sampai ${name(reached)}.`)];
  const levers = ': naikkan penghasilan, cari usaha sampingan, atau turunkan cicilan.';
  if (c.kind === 'short') return [first, [t(`Untuk sampai ${name(c.targetKey)}, perlu tambahan `), { text: `Rp ${n(c.gapJt)} jt / bln`, strong: true, bad: true }, t(levers)]];
  return [
    first,
    [t('Untuk pensiun di usia '), b(String(c.retireAge)), t(', perlu tambahan '), { text: `Rp ${n(c.gapJt)} jt / bln`, strong: true, bad: true }, t(levers)],
    ...(c.later ? [c.later.enough
      ? [t('Atau pensiun di usia '), b(String(c.later.retireAge)), t(': penghasilan sekarang sudah cukup.')]
      : [t('Atau pensiun di usia '), b(String(c.later.retireAge)), t(': tambahan turun jadi '), b(`Rp ${n(c.later.gapJt)} jt / bln`), t('.')]] : []),
  ];
}

/** A sentence's plain text (the PDF's, and a test's). */
export const segmentsText = (s: FnaSegment[]): string => s.map((x) => x.text).join('');
