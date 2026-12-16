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

/** `3,2 jt`. */
export const jt = (x: number): string => `${num(x)} jt`;
/** `Rp 3,2 jt`. */
export const rp = (x: number): string => `Rp ${jt(x)}`;
/** `3,1 M` from 1.000 jt, else `x jt`. */
export const jtOrM = (x: number): string => (Math.abs(x) >= 1000 ? `${num(x / 1000)} M` : jt(x));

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
  (g.label?.trim() ? g.label.trim() : `dana ${GOAL_WORDS[g.type].toLowerCase()}`);
