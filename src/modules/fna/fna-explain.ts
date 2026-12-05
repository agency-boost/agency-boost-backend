import { formatNumber } from '@/common/format/format';
import { messages, render, type Sentence } from '@/common/i18n/sentence';
import type { Reader } from '@/common/i18n/reader';
import type { Language } from '@/domain/constants/language';
import { FNA_PENSION_ASSET_TYPES, type FnaPatokan } from '@/domain/constants/fna';
import { jtOf, type FnaAllocation, type FnaAnalysis, type FnaAnswers, type FnaLayer } from './fna.formulas';
import { GOAL_WORDS_BY_LANGUAGE, ASSET_WORDS_BY_LANGUAGE } from './fna-words';

/**
 * **ⓘ *Cara hitung* — every calculated number's explanation, written by the server beside the number** (P19.44-T5
 * AC-1, AC-3; P0-8 (2 Dec); E1; ADR-0304 §7; invariant §7). *"The formula in words with the client's own numbers, then the
 * source when it is a table"*; **a patokan in the words carries its current value** (`FnaPatokan`), so a changed setting
 * changes the explanation. The screens show them in the popover (`analysis.why`, `allocation.why`, rendered for the
 * request's reader); **the PDF prints the same Indonesian** as its grey *Hitungan ·* and *Kenapa ·* lines. Never on a
 * number the client typed. The spec's three texts (Temuan 4 Pensiun, Premi b, Alur uang Proteksi) are pinned word for word
 * (`fna-explain.spec.ts`).
 */

// ------------------------------------------------------------------------------------------------ figures

const r1 = (x: number): number => Math.round(x * 10) / 10;
/** `3,2` · `1.800` · `−1` in the figures' language (`3.2` · `1,800` in English). */
export function fig(x: number, f: Language): string {
  const v = r1(x);
  const s = formatNumber(Math.abs(v), Number.isInteger(v) ? 0 : 1, f);
  return v < 0 ? `−${s}` : s;
}
const jt = (x: number, f: Language) => `${fig(x, f)} jt`;
/** `Rp 3,2 jt`, `−Rp 1 jt`. */
const rp = (x: number, f: Language) => (r1(x) < 0 ? `−Rp ${jt(-x, f)}` : `Rp ${jt(x, f)}`);
/** A whole number with the minus sign the figures use (`−8`). */
const signed = (x: number) => (x < 0 ? `−${-x}` : String(x));
/** `Rp 3,0 M` · `Rp 2,94 M` from 1.000 jt (one or two decimals), else `Rp x jt`. */
export function rpM(x: number, f: Language): string {
  if (Math.abs(x) < 1000) return rp(x, f);
  const v = Math.round(x / 10) / 100;
  const two = Math.round(v * 100) % 10 !== 0;
  return `Rp ${formatNumber(v, two ? 2 : 1, f)} M`;
}

// ------------------------------------------------------------------------------------------------ words

type Lang = { id: string; en: string };
const both = (id: string, en: string): Lang => ({ id, en });
const L = {
  female: both('wanita', 'female'), male: both('pria', 'male'),
  smoker: both('merokok', 'smoker'), nonSmoker: both('tidak merokok', 'non-smoker'),
  family: both('keluarga, karyawan', 'family, employee'), single: both('lajang, karyawan', 'single, employee'),
  self_employed: both('wiraswasta, penghasilan tidak tetap', 'own business, irregular income'),
  retired: both('sudah pensiun', 'retired'),
  income: both('b Penghasilan', 'b Income'), life: both('c Jiwa', 'c Life'), health: both('a Kesehatan', 'a Health'),
};
const w = (x: Lang, f: Language) => x[f];
type Words = (f: Language) => string;

// ------------------------------------------------------------------------------------------------ the catalogue

/** A sentence whose figures and names are written in the reader's language: `t(id, en)` of the values. */
const say = (id: (f: Language) => string, en: (f: Language) => string) => ({ id: (_: Language) => id('id'), en: (_: Language) => en('en') });

export const FNA_WHY = messages('modules/fna: cara hitung', {
  cashflow: (v: { income: number; living: number; installment: number; spare: number; sparePct: number; min: number; max: number }) => say(
    (f) => `Penghasilan ${rp(v.income, f)} − hidup ${rp(v.living, f)} − cicilan ${rp(v.installment, f)} = ${rp(v.spare, f)} (${signed(v.sparePct)}%). Patokan ${v.min}–${v.max}%.`,
    (f) => `Income ${rp(v.income, f)} − living ${rp(v.living, f)} − instalments ${rp(v.installment, f)} = ${rp(v.spare, f)} (${signed(v.sparePct)}%). Rule of thumb ${v.min}–${v.max}%.`,
  ),
  emergencyShort: (v: { months: number; basis: Words; cost: number; living: number; installment: number; target: number; saved: number }) => say(
    (f) => `Target ${v.months} bulan (${v.basis(f)}) × biaya ${rp(v.cost, f)} (hidup ${fig(v.living, f)} + cicilan ${fig(v.installment, f)}) = ${rp(v.target, f)}. Ada ${rp(v.saved, f)}.`,
    (f) => `Target ${v.months} months (${v.basis(f)}) × cost ${rp(v.cost, f)} (living ${fig(v.living, f)} + instalments ${fig(v.installment, f)}) = ${rp(v.target, f)}. Has ${rp(v.saved, f)}.`,
  ),
  emergencyOver: (v: { months: number; cost: number; living: number; installment: number; target: number; saved: number }) => say(
    (f) => `Ada ${rp(v.saved, f)} − target ${v.months} bulan × ${rp(v.cost, f)} (hidup ${fig(v.living, f)} + cicilan ${fig(v.installment, f)}) = ${rp(v.target, f)}.`,
    (f) => `Has ${rp(v.saved, f)} − target ${v.months} months × ${rp(v.cost, f)} (living ${fig(v.living, f)} + instalments ${fig(v.installment, f)}) = ${rp(v.target, f)}.`,
  ),
  protection: (v: { missing: Words; why: Words }) => say(
    (f) => `${v.missing(f)}${v.why(f)}`,
    (f) => `${v.missing(f)}${v.why(f)}`,
  ),
  goals: (v: { parts: Words; total: number; able: number }) => say(
    (f) => `${v.parts(f)} → ${rp(v.total, f)}/bln. Bisa disisihkan ${rp(v.able, f)}.`,
    (f) => `${v.parts(f)} → ${rp(v.total, f)}/mo. Can set aside ${rp(v.able, f)}.`,
  ),
  pension: (v: { basis: Words; years: number; fund: number; capPct: number; has: Words }) => say(
    (f) => `${v.basis(f)} × 12 × ${v.years} th = ${rpM(v.fund, f)} (maks ${v.capPct}% gaji). Dikurangi ${v.has(f)}.`,
    (f) => `${v.basis(f)} × 12 × ${v.years} yrs = ${rpM(v.fund, f)} (max ${v.capPct}% of pay). Less ${v.has(f)}.`,
  ),
  pensionRetiredCovered: (v: { income: number; living: number }) => say(
    (f) => `Penghasilan pensiun ${rp(v.income, f)} ≥ biaya hidup ${rp(v.living, f)}.`,
    (f) => `Retirement income ${rp(v.income, f)} ≥ living costs ${rp(v.living, f)}.`,
  ),
  pensionRetiredShort: (v: { income: number; living: number; year: number; savings: number; years: number; age: number }) => say(
    (f) => `Biaya hidup ${rp(v.living, f)} − penghasilan pensiun ${rp(v.income, f)}, × 12 = kurang ${rp(v.year, f)} setahun. Tabungan + aset investasi ${rpM(v.savings, f)} ÷ ${rp(v.year, f)} ≈ ${v.years} tahun → sampai usia ±${v.age}.`,
    (f) => `Living costs ${rp(v.living, f)} − retirement income ${rp(v.income, f)}, × 12 = short ${rp(v.year, f)} a year. Savings + investment assets ${rpM(v.savings, f)} ÷ ${rp(v.year, f)} ≈ ${v.years} years → to age ±${v.age}.`,
  ),
  pensionNeed: (v: { living: number; capPct: number; cap: number; after: number }) => say(
    (f) => `Biaya hidup sekarang ${rp(v.living, f)}, maks ${v.capPct}% gaji (${rp(v.cap, f)})${v.after > 0 ? ` + cicilan yang masih berjalan saat pensiun ${rp(v.after, f)}` : ''}.`,
    (f) => `Living costs now ${rp(v.living, f)}, at most ${v.capPct}% of pay (${rp(v.cap, f)})${v.after > 0 ? ` + instalments still running at retirement ${rp(v.after, f)}` : ''}.`,
  ),
  pensionFund: (v: { years: number; drawPct: Words }) => say(
    (f) => `×${v.years} = aman diambil ${v.drawPct(f)}% per tahun. Pensiun lebih awal butuh dana lebih besar.`,
    (f) => `×${v.years} = safe to draw ${v.drawPct(f)}% a year. Retiring earlier needs a bigger fund.`,
  ),
  pensionHas: (v: { parts: Words }) => say(
    (f) => `${v.parts(f)}. Properti dan dana darurat tidak dihitung.`,
    (f) => `${v.parts(f)}. Property and the emergency fund are not counted.`,
  ),
  pensionInvest: (v: { gap: number; months: number; ret: Words; inf: Words; real: Words }) => say(
    (f) => `Kurang ${rpM(v.gap, f)} dikumpulkan selama ${v.months} bulan dengan hasil ${v.ret(f)}% − inflasi ${v.inf(f)}% = ${v.real(f)}% per tahun di atas inflasi. Angka nilai hari ini.`,
    (f) => `Short ${rpM(v.gap, f)} gathered over ${v.months} months at a return of ${v.ret(f)}% − inflation ${v.inf(f)}% = ${v.real(f)}% a year above inflation. Today’s money.`,
  ),
  flowLiving: (v: { pct: number; income: number; ideal: number; retired: boolean }) => say(
    (f) => (v.retired ? 'Sudah pensiun: biaya hidup ideal = biaya hidup sekarang.' : `Ideal: hidup maks ${v.pct}% × penghasilan ${rp(v.income, f)} = ${rp(v.ideal, f)}.`),
    (f) => (v.retired ? 'Retired: the ideal living cost is today’s.' : `Ideal: living at most ${v.pct}% × income ${rp(v.income, f)} = ${rp(v.ideal, f)}.`),
  ),
  flowEmergency: (v: { gap: number; months: number; now: number; spare: number; done: boolean }) => say(
    (f) => (v.done ? 'Dana darurat sudah cukup: tidak perlu menyisihkan.'
      : `Kurang ${rp(v.gap, f)} dicicil ${v.months} bulan. ${v.spare <= 0 ? 'Sekarang belum ada sisa.' : v.now >= v.spare ? `Sekarang: seluruh sisa ${rp(v.spare, f)} masuk sini.` : `Sekarang: ${rp(v.now, f)} dari sisa ${rp(v.spare, f)}.`}`),
    (f) => (v.done ? 'The emergency fund is enough: nothing to set aside.'
      : `Short ${rp(v.gap, f)} spread over ${v.months} months. ${v.spare <= 0 ? 'Nothing is left now.' : v.now >= v.spare ? `Now: all of the ${rp(v.spare, f)} left goes here.` : `Now: ${rp(v.now, f)} of ${rp(v.spare, f)} left.`}`),
  ),
  flowProtection: (v: { parts: Words; need: number; left: number; emergency: number; got: number; none: boolean; moved: boolean }) => say(
    (f) => (v.none ? 'Semua lapisan yang perlu sudah ada: premi tidak dihitung.'
      : `Butuh = premi lapisan yang belum ada: ${v.parts(f)} = ${rp(v.need, f)}. Ideal: sisa ${rp(v.left, f)} − dana darurat ${fig(v.emergency, f)} = ${rp(v.got, f)} untuk proteksi.${v.moved ? ' Tahun pertama dibayar dari kelebihan dana darurat.' : ''}`),
    (f) => (v.none ? 'Every layer needed is in place: no premium counted.'
      : `Needs = premiums of the layers not yet in place: ${v.parts(f)} = ${rp(v.need, f)}. Ideal: ${rp(v.left, f)} left − emergency fund ${fig(v.emergency, f)} = ${rp(v.got, f)} for protection.${v.moved ? ' The first year is paid from the extra emergency fund.' : ''}`),
  ),
  flowGoals: (v: { parts: Words; got: number }) => say(
    (f) => `${v.parts(f)} per bulan. ${v.got > 0 ? `Ideal: dapat ${rp(v.got, f)} dari sisa.` : 'Belum ada sisa untuk tujuan.'}`,
    (f) => `${v.parts(f)} a month. ${v.got > 0 ? `Ideal: gets ${rp(v.got, f)} of what is left.` : 'Nothing left for the goals yet.'}`,
  ),
  flowPension: (v: { basis: Words; years: number; fund: number; has: number; left: number; ret: Words; inf: Words; retired: boolean }) => say(
    (f) => (v.retired ? 'Sudah pensiun: tidak perlu menabung untuk pensiun.'
      : `${v.basis(f)} × 12 × ${v.years} = ${rpM(v.fund, f)} − ${rpM(v.has, f)}, dicicil ${v.left} tahun, hasil ${v.ret(f)}% − inflasi ${v.inf(f)}%.`),
    (f) => (v.retired ? 'Retired: nothing to save for retirement.'
      : `${v.basis(f)} × 12 × ${v.years} = ${rpM(v.fund, f)} − ${rpM(v.has, f)}, over ${v.left} years, return ${v.ret(f)}% − inflation ${v.inf(f)}%.`),
  ),
  strategy: (v: { income: number }) => say(
    (f) => `Biaya hidup + cicilan + kebutuhan tangga 1 sampai tangga yang dipilih − penghasilan sekarang ${rp(v.income, f)}. Ketuk kotak untuk rincian.`,
    (f) => `Living costs + instalments + the needs of steps 1 to the step chosen − income now ${rp(v.income, f)}. Tap the box for the breakdown.`,
  ),
  strategyPension: (v: { basis: Words; years: number; fund: number; age: number; monthly: number }) => say(
    (f) => `${v.basis(f)} × 12 × ${v.years} = ${rpM(v.fund, f)}, pensiun usia ${v.age} → ±${rp(v.monthly, f)} per bulan.`,
    (f) => `${v.basis(f)} × 12 × ${v.years} = ${rpM(v.fund, f)}, retiring at ${v.age} → ±${rp(v.monthly, f)} a month.`,
  ),
  stepCashflow: (v: { installment: number; income: number; pct: number; max: number; maxJt: number; spare: number; minPct: number; minJt: number; minus: boolean }) => say(
    (f) => `Cicilan ${rp(v.installment, f)} ÷ penghasilan ${rp(v.income, f)} = ${v.pct}%. Batas aman ${v.max}% = ${rp(v.maxJt, f)}.${v.minus || v.spare <= 0 ? ` Sisa ${rp(v.spare, f)}; target sisa ≥ ${v.minPct}% = ${rp(v.minJt, f)}.` : ''}`,
    (f) => `Instalments ${rp(v.installment, f)} ÷ income ${rp(v.income, f)} = ${v.pct}%. Safe limit ${v.max}% = ${rp(v.maxJt, f)}.${v.minus || v.spare <= 0 ? ` Left ${rp(v.spare, f)}; target ≥ ${v.minPct}% = ${rp(v.minJt, f)}.` : ''}`,
  ),
  stepStarter: (v: { months: number; living: number; installment: number; target: number; full: number; fullJt: number }) => say(
    (f) => `${v.months} bulan biaya (hidup ${fig(v.living, f)} + cicilan ${fig(v.installment, f)}) = ${rp(v.target, f)}. Setelah proteksi aman, lanjut sampai ${v.full} bulan = ${rp(v.fullJt, f)}.`,
    (f) => `${v.months} month’s cost (living ${fig(v.living, f)} + instalments ${fig(v.installment, f)}) = ${rp(v.target, f)}. Once protection is safe, go on to ${v.full} months = ${rp(v.fullJt, f)}.`,
  ),
  stepEmergency: (v: { gap: number; months: number; monthly: number; deposit: number; covers: boolean }) => say(
    (f) => (v.covers ? `Kurang ${rp(v.gap, f)}; deposito ${rp(v.deposit, f)} cukup untuk menutupnya.` : `Kurang ${rp(v.gap, f)} ÷ ${v.months} bulan = ${rp(v.monthly, f)} per bulan.`),
    (f) => (v.covers ? `Short ${rp(v.gap, f)}; the ${rp(v.deposit, f)} time deposit covers it.` : `Short ${rp(v.gap, f)} ÷ ${v.months} months = ${rp(v.monthly, f)} a month.`),
  ),
  stepExtra: (v: { saved: number; target: number; extra: number; months: number; then: Words }) => say(
    (f) => `Ada ${rp(v.saved, f)} − target ${v.months} bulan ${rp(v.target, f)} = lebih ${rp(v.extra, f)}. ${v.then(f)}`,
    (f) => `Has ${rp(v.saved, f)} − target ${v.months} months ${rp(v.target, f)} = ${rp(v.extra, f)} over. ${v.then(f)}`,
  ),
  stepProtection: (v: { parts: Words; need: number }) => say(
    (f) => `Premi lapisan yang belum ada: ${v.parts(f)} = ${rp(v.need, f)} per bulan. Dari tabel premi, perkiraan.`,
    (f) => `Premiums of the layers not yet in place: ${v.parts(f)} = ${rp(v.need, f)} a month. From the premium tables, estimates.`,
  ),
  stepPension: (v: { age: number; fund: number; has: number; years: number; monthly: number; ret: Words; inf: Words }) => say(
    (f) => `Pensiun di usia ${v.age}: ${rpM(v.fund, f)} − ${rpM(v.has, f)} dicicil ${v.years} tahun, hasil ${v.ret(f)}% − inflasi ${v.inf(f)}% = ±${rp(v.monthly, f)} per bulan.`,
    (f) => `Retiring at ${v.age}: ${rpM(v.fund, f)} − ${rpM(v.has, f)} over ${v.years} years, return ${v.ret(f)}% − inflation ${v.inf(f)}% = ±${rp(v.monthly, f)} a month.`,
  ),
  coverIncome: (v: { years: number; monthly: number; yearly: number; cover: number; cap: number | null }) => say(
    (f) => `Santunan ${v.years} × penghasilan setahun (${fig(v.monthly, f)} jt × 12 = ${jt(v.yearly, f)}) = ${rpM(v.cover, f)}.${v.cap !== null ? ` Dibatasi maksimum perusahaan ${rpM(v.cap, f)}.` : ''}`,
    (f) => `Payout ${v.years} × a year’s income (${fig(v.monthly, f)} jt × 12 = ${jt(v.yearly, f)}) = ${rpM(v.cover, f)}.${v.cap !== null ? ` Capped at the company’s maximum ${rpM(v.cap, f)}.` : ''}`,
  ),
  coverLife: (v: { years: number; yearly: number; mortgage: number; cover: number; cap: number | null }) => say(
    (f) => `Santunan ${v.years} × penghasilan setahun (${jt(v.yearly, f)})${v.mortgage > 0 ? ` + sisa utang KPR ${rpM(v.mortgage, f)}` : ''} = ${rpM(v.cover, f)}.${v.cap !== null ? ` Dibatasi maksimum perusahaan ${rpM(v.cap, f)}.` : ''}`,
    (f) => `Payout ${v.years} × a year’s income (${jt(v.yearly, f)})${v.mortgage > 0 ? ` + the mortgage still owed ${rpM(v.mortgage, f)}` : ''} = ${rpM(v.cover, f)}.${v.cap !== null ? ` Capped at the company’s maximum ${rpM(v.cap, f)}.` : ''}`,
  ),
  premium: (v: { product: string; plan: string | null; gender: Words; age: number; smoker: Words; term: number | null; cover: Words; above: Words | null }) => say(
    (f) => `Tabel premi ${v.product}${v.plan ? ` · ${v.plan}` : ''} · ${v.gender(f)} ${v.age} th (ulang tahun berikut) · ${v.smoker(f)}${v.term ? ` · bayar ${v.term} th` : ''} · ${v.cover(f)}.${v.above ? ` ${v.above(f)}` : ''} Perkiraan, bukan penawaran.`,
    (f) => `Premium table ${v.product}${v.plan ? ` · ${v.plan}` : ''} · ${v.gender(f)} ${v.age} (next birthday) · ${v.smoker(f)}${v.term ? ` · ${v.term}-year term` : ''} · ${v.cover(f)}.${v.above ? ` ${v.above(f)}` : ''} An estimate, not an offer.`,
  ),
  noProduct: (v: { age: number }) => say(
    () => `Tidak ada tabel premi untuk umur ${v.age} th (ulang tahun berikut) di produk perusahaan.`,
    () => `No premium table of the company’s products covers age ${v.age} (next birthday).`,
  ),
  calcEmergency: (v: { gap: number; months: number }) => say(
    (f) => `Kurang dana darurat ${rp(v.gap, f)} ÷ ${v.months} bulan.`,
    (f) => `Emergency fund short ${rp(v.gap, f)} ÷ ${v.months} months.`,
  ),
  calcProtection: (v: { missing: Words; covered: Words }) => say(
    (f) => `Premi lapisan yang belum ada (${v.missing(f)}).${v.covered(f)}`,
    (f) => `Premiums of the layers not yet in place (${v.missing(f)}).${v.covered(f)}`,
  ),
  calcGoals: say(
    () => 'Tiap tujuan: (butuh − sudah ada) ÷ (tahun × 12). Dijumlah.',
    () => 'Each goal: (needs − already have) ÷ (years × 12). Added up.',
  ),
  calcPension: (v: { years: number; capPct: number; age: number; ret: Words; inf: Words }) => say(
    (f) => `Biaya hidup × 12 × ${v.years} (maks ${v.capPct}% gaji) − dana pensiun & aset investasi, dicicil sampai usia ${v.age}, hasil ${v.ret(f)}% − inflasi ${v.inf(f)}%.`,
    (f) => `Living costs × 12 × ${v.years} (max ${v.capPct}% of pay) − retirement fund & investment assets, saved until age ${v.age}, return ${v.ret(f)}% − inflation ${v.inf(f)}%.`,
  ),
});

// ------------------------------------------------------------------------------------------------ the explanations

const letter = { health: 'a', income: 'b', life: 'c' } as const;
/** `a, b dan c` · `a, b and c`. */
const listOf = (items: string[], f: Language) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} ${f === 'id' ? 'dan' : 'and'} ${items[items.length - 1]}`);
const rate = (x: number): Words => (f) => formatNumber(x, Number.isInteger(x) ? 0 : 1, f);

/** The *b 1,3 + c 2,2* of the layers a total adds. */
const partsOf = (layers: readonly FnaLayer[]): Words => (f) => layers
  .map((l) => `${letter[l.key]} ${l.premiumJt === null ? (f === 'id' ? 'tidak ada produk' : 'no product') : fig(l.premiumJt, f)}`).join(' + ');

/** The pension's basis words: *Biaya hidup Rp 10 jt* — or *70% gaji Rp 10,5 jt* where capped — and the cicilan after. */
function basisWords(living: number, cap: number, capPct: number, after: number, withRp = true): Words {
  return (f) => {
    const money = withRp ? rp : jt;
    const lead = living > cap + 1e-9
      ? (f === 'id' ? `${capPct}% gaji ${money(cap, f)}` : `${capPct}% of pay ${money(cap, f)}`)
      : (f === 'id' ? `Biaya hidup ${money(living, f)}` : `Living costs ${money(living, f)}`);
    if (after <= 0) return lead;
    return f === 'id' ? `(${lead} + cicilan setelah pensiun ${money(after, f)})` : `(${lead} + instalments after retirement ${money(after, f)})`;
  };
}

/**
 * **Every ⓘ of one analysis**, by the key the screens and the PDF ask for. Keys: `finding.<section>`, `flow.<row>`,
 * `strategy`, `strategy.pension`, `step.<kind>`, `cover.<layer>`, `premium.<layer>`, `pension.<line>`, and the
 * Kalkulator's `calc.<tangga>` (`explainAllocation`).
 */
export function explain(a: FnaAnswers, an: FnaAnalysis, p: FnaPatokan): Record<string, Sentence> {
  const out: Record<string, Sentence> = {};
  const cf = an.cashflow;
  const em = an.emergency;
  const pr = an.protection;
  const pe = an.pension;
  const c = a.client;
  const ret = rate(p.investReturnPct);
  const inf = rate(p.inflationPct);

  out['finding.cashflow'] = FNA_WHY.cashflow({ income: cf.incomeJt, living: cf.livingJt, installment: cf.installmentJt, spare: cf.spareJt, sparePct: cf.sparePct, min: p.savingMinPct, max: p.savingMaxPct });
  const emBasis: Words = (f) => w(L[em.basis], f);
  const emergencyText = em.extraJt > 0 || (em.done && em.savedJt > em.targetJt)
    ? FNA_WHY.emergencyOver({ months: em.targetMonths, cost: em.monthlyCostJt, living: cf.livingJt, installment: cf.installmentJt, target: em.targetJt, saved: em.savedJt })
    : FNA_WHY.emergencyShort({ months: em.targetMonths, basis: emBasis, cost: em.monthlyCostJt, living: cf.livingJt, installment: cf.installmentJt, target: em.targetJt, saved: em.savedJt });
  out['finding.emergency'] = emergencyText;

  // 2 Proteksi: what is missing, and why c is or is not needed.
  const missing = pr.layers.filter((l) => l.state === 'missing');
  const lifeLayer = pr.layers.find((l) => l.key === 'life')!;
  const dependWords = (f: Language) => {
    const who = [c.married ? (f === 'id' ? 'pasangan' : 'a spouse') : null, c.children > 0 ? (f === 'id' ? `${c.children} anak` : `${c.children} ${c.children === 1 ? 'child' : 'children'}`) : null].filter(Boolean).join(', ');
    return who ? ` (${who})` : '';
  };
  out['finding.protection'] = FNA_WHY.protection({
    missing: (f) => (missing.length === 0
      ? (f === 'id' ? 'Semua lapisan yang perlu sudah ada.' : 'Every layer needed is in place.')
      : `${listOf(missing.map((l) => w(L[l.key], f)), f)} ${f === 'id' ? 'belum ada.' : (missing.length > 1 ? 'are not in place yet.' : 'is not in place yet.')}`),
    why: (f) => {
      if (lifeLayer.reason === 'retired') return f === 'id' ? ' Sudah pensiun: b tidak perlu, c opsional.' : ' Retired: b not needed, c optional.';
      if (lifeLayer.reason === 'no_dependants') return f === 'id' ? ' c Jiwa belum perlu: belum ada yang bergantung pada penghasilan.' : ' c Life not needed yet: nobody depends on the income.';
      if (lifeLayer.state === 'missing') return f === 'id' ? ` Jiwa perlu karena ada yang bergantung pada penghasilan${dependWords(f)}.` : ` Life is needed because someone depends on the income${dependWords(f)}.`;
      return '';
    },
  });

  // 3 Tujuan: each goal's sum, as the stop motion writes it.
  const goalParts: Words = (f) => an.goals.goals.map((g, i) => {
    const name = (g.label?.trim() || GOAL_WORDS_BY_LANGUAGE[f][g.type]);
    const named = i === 0 ? name : name.toLowerCase();
    const months = g.years * 12;
    const saved = g.savedJt > 0 ? `(${fig(g.targetJt, f)} − ${fig(g.savedJt, f)})` : fig(g.targetJt, f);
    return `${named} ${saved} ÷ ${months} ${f === 'id' ? 'bln' : 'mo'} = ${fig(g.monthlyJt, f)}`;
  }).join(' + ');
  if (an.goals.goals.length > 0) out['finding.goals'] = FNA_WHY.goals({ parts: goalParts, total: an.goals.monthlyJt, able: an.goals.ableJt });

  // 4 Pensiun.
  if (pe.retiredView) {
    const rv = pe.retiredView;
    out['finding.pension'] = rv.covered
      ? FNA_WHY.pensionRetiredCovered({ income: rv.incomeJt, living: rv.livingJt })
      : FNA_WHY.pensionRetiredShort({ income: rv.incomeJt, living: rv.livingJt, year: rv.shortYearJt, savings: rv.savingsJt, years: (rv.lastsToAge ?? c.age) - c.age, age: rv.lastsToAge ?? c.age });
  } else {
    const hasWords: Words = (f) => `${f === 'id' ? 'dana pensiun + aset investasi' : 'retirement fund + investment assets'} ${rpM(pe.hasJt, f)}`;
    out['finding.pension'] = FNA_WHY.pension({ basis: basisWords(pe.livingJt, pe.capJt, p.pensionIncomePct, pe.installmentsAfterJt), years: p.pensionYears, fund: pe.fundNeededJt, capPct: p.pensionIncomePct, has: hasWords });
    out['pension.need'] = FNA_WHY.pensionNeed({ living: pe.livingJt, capPct: p.pensionIncomePct, cap: pe.capJt, after: pe.installmentsAfterJt });
    out['pension.fund'] = FNA_WHY.pensionFund({ years: p.pensionYears, drawPct: rate(Math.round((100 / p.pensionYears) * 10) / 10) });
    out['pension.has'] = FNA_WHY.pensionHas({
      parts: (f) => {
        const counted = a.assets.filter((x) => x.amountMinor && x.amountMinor > 0 && (FNA_PENSION_ASSET_TYPES as readonly string[]).includes(x.type)
          && !(em.depositCovers && x.type === 'deposit'));
        const list = [`${f === 'id' ? 'Dana pensiun' : 'Retirement fund'} ${rpM(pe.fundJt, f)}`,
          ...counted.map((x) => `${ASSET_WORDS_BY_LANGUAGE[f][x.type].toLowerCase()} ${fig(jtOf(x.amountMinor!), f)}`),
          ...(pe.movedJt > 0 ? [`${f === 'id' ? 'kelebihan dana darurat' : 'extra emergency fund'} ${fig(pe.movedJt, f)}`] : [])];
        return `${list.join(' + ')}${em.depositCovers && em.depositJt > 0 ? (f === 'id' ? ' (deposito dipakai untuk dana darurat)' : ' (the time deposit goes to the emergency fund)') : ''}`;
      },
    });
    out['pension.invest'] = FNA_WHY.pensionInvest({ gap: pe.gapJt, months: pe.months, ret, inf, real: rate(p.investReturnPct - p.inflationPct) });
  }

  // Alur uang's rows.
  const ideal = (key: string) => an.flow.rows.find((r) => r.key === key)!;
  out['flow.living'] = FNA_WHY.flowLiving({ pct: p.livingMaxPct, income: cf.incomeJt, ideal: an.flow.idealLivingJt, retired: pe.retired });
  out['flow.emergency'] = FNA_WHY.flowEmergency({ gap: em.gapJt, months: em.fillMonths, now: ideal('emergency').nowJt, spare: cf.spareJt, done: em.done });
  out['flow.protection'] = FNA_WHY.flowProtection({
    parts: partsOf(missing), need: pr.needJt, left: an.flow.idealLeftJt, emergency: ideal('emergency').idealJt, got: ideal('protection').idealJt,
    none: missing.length === 0, moved: (an.move?.chosen ?? null) === 'protection',
  });
  if (an.goals.goals.length > 0) {
    out['flow.goals'] = FNA_WHY.flowGoals({
      parts: (f) => an.goals.goals.map((g, i) => `${i === 0 ? (g.label?.trim() || GOAL_WORDS_BY_LANGUAGE[f][g.type]) : (g.label?.trim() || GOAL_WORDS_BY_LANGUAGE[f][g.type]).toLowerCase()} ${fig(g.monthlyJt, f)}`).join(' + ') + ' jt',
      got: ideal('goals').idealJt,
    });
  }
  out['flow.pension'] = FNA_WHY.flowPension({
    basis: basisWords(pe.livingJt, pe.capJt, p.pensionIncomePct, pe.installmentsAfterJt, false), years: p.pensionYears, fund: pe.fundNeededJt,
    has: pe.hasJt, left: pe.yearsLeft, ret, inf, retired: pe.retired,
  });

  // Strategi and its Rincian.
  out.strategy = FNA_WHY.strategy({ income: cf.incomeJt });
  const st = an.strategy.all.find((t) => t.target === 4) ?? an.strategy;
  const stPension = st.rows.find((r) => r.key === 'pension');
  if (stPension && !pe.retired) {
    const cap = Math.round(cf.incomeJt * p.pensionIncomePct) / 100;
    const basisLiving = Math.min(st.livingJt, cap);
    out['strategy.pension'] = FNA_WHY.strategyPension({
      basis: basisWords(st.livingJt, r1(cap), p.pensionIncomePct, 0, false), years: p.pensionYears,
      fund: r1(basisLiving * 12 * p.pensionYears), age: st.retireAge, monthly: stPension.jt,
    });
  }

  // Langkah berikutnya's amounts.
  if (cf.fix) {
    out['step.cashflow'] = FNA_WHY.stepCashflow({
      installment: cf.installmentJt, income: cf.incomeJt, pct: cf.installmentPct, max: p.installmentMaxPct, maxJt: cf.fix.maxInstallmentJt,
      spare: cf.spareJt, minPct: p.savingMinPct, minJt: cf.fix.minSpareJt, minus: cf.fix.minus,
    });
  }
  if (em.starter) {
    out['step.starter'] = FNA_WHY.stepStarter({ months: em.starter.months, living: cf.livingJt, installment: cf.installmentJt, target: em.starter.targetJt, full: em.targetMonths, fullJt: em.targetJt });
  }
  if (!em.done) out['step.emergency'] = FNA_WHY.stepEmergency({ gap: em.gapJt, months: em.fillMonths, monthly: em.monthlyJt, deposit: em.depositJt, covers: em.depositCovers });
  if (an.move) {
    const first = an.move.options[0];
    out['step.extra'] = FNA_WHY.stepExtra({
      saved: em.savedJt, target: em.targetJt, extra: an.move.amountJt, months: em.targetMonths,
      then: (f) => (first ? `${f === 'id' ? 'Per bulan' : 'A month'}: ${rp(first.beforeJt, f)} → ${rp(first.afterJt, f)}.` : ''),
    });
  }
  if (missing.length > 0) out['step.protection'] = FNA_WHY.stepProtection({ parts: partsOf(missing), need: pr.needJt });
  if (pe.later) {
    out['step.pension'] = FNA_WHY.stepPension({
      age: pe.later.retireAge, fund: pe.fundNeededJt, has: pe.hasJt, years: pe.later.retireAge - c.age + 1, monthly: pe.later.monthlyJt, ret, inf,
    });
  }

  // Proteksi: each layer's santunan and premium, with the table it came from.
  const genderW: Words = (f) => w(c.gender === 'female' ? L.female : L.male, f);
  const smokerW: Words = (f) => w(c.smoker ? L.smoker : L.nonSmoker, f);
  for (const l of pr.layers) {
    if (l.key === 'income' && l.coverJt !== null) {
      out['cover.income'] = FNA_WHY.coverIncome({ years: p.ciCoverYears, monthly: cf.incomeJt, yearly: pr.yearlyIncomeJt, cover: l.coverJt, cap: l.cappedFromJt !== null ? l.coverJt : null });
    }
    if (l.key === 'life' && l.coverJt !== null) {
      out['cover.life'] = FNA_WHY.coverLife({ years: p.lifeCoverYears, yearly: pr.yearlyIncomeJt, mortgage: l.mortgageJt, cover: l.coverJt, cap: l.cappedFromJt !== null ? l.coverJt : null });
    }
    if (l.premiumJt === null || !l.rate) {
      out[`premium.${l.key}`] = FNA_WHY.noProduct({ age: c.age });
      continue;
    }
    out[`premium.${l.key}`] = FNA_WHY.premium({
      product: l.rate.productName, plan: l.key === 'health' ? l.rate.plan : null, gender: genderW, age: c.age, smoker: smokerW,
      term: l.key === 'health' ? null : l.rate.payTermYears,
      cover: (f) => (l.coverJt === null ? (f === 'id' ? 'rawat inap' : 'inpatient') : rpM(l.coverJt, f)),
      above: l.aboveTable ? (f) => (f === 'id' ? 'Di atas tabel: ± perkiraan, perlu cek underwriting.' : 'Above the table: ± an estimate, needs an underwriting check.') : null,
    });
  }
  return out;
}

/** **The Kalkulator's *butuh x jt* ⓘ** (P0-8 *Where*): the same words with or without a client. */
export function explainAllocation(k: FnaAllocation, p: FnaPatokan): Record<string, Sentence> {
  const missing = k.layers.filter((l) => l.state === 'missing');
  const covered = k.layers.filter((l) => l.state === 'covered');
  return {
    'calc.emergency': FNA_WHY.calcEmergency({ gap: k.emergencyGapJt, months: k.fillMonths }),
    'calc.protection': FNA_WHY.calcProtection({
      missing: (f) => missing.map((l) => w(L[l.key], f)).join(' + ') || '—',
      covered: (f) => (covered.length === 0 ? '' : ` ${listOf(covered.map((l) => w(L[l.key], f).replace(/^[abc] /, '')), f)} ${f === 'id' ? 'sudah ada, tidak dihitung.' : 'already in place, not counted.'}`),
    }),
    'calc.goals': FNA_WHY.calcGoals,
    'calc.pension': FNA_WHY.calcPension({ years: p.pensionYears, capPct: p.pensionIncomePct, age: k.pension.retireAge, ret: rate(k.pension.returnPct), inf: rate(p.inflationPct) }),
  };
}

/** Each sentence written for its reader — the response's `why`. */
export function renderWhy(why: Record<string, Sentence>, reader: Reader): Record<string, string> {
  return Object.fromEntries(Object.entries(why).map(([key, s]) => [key, render(s, reader)]));
}

