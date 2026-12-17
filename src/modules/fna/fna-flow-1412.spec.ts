import { FNA, FNA_PATOKAN_DEFAULTS } from '@/domain/constants/fna';
import { conclusionWords, inSentence, segmentsText } from './fna-words';
import { analyse, DEFAULT_PLAN, NO_INSTALLMENTS, NO_OVERRIDES, NO_RATES, type FnaAnswers, type FnaPlan, type FnaRates } from './fna.formulas';

/**
 * **The 14 Dec flow fixes** (Ko Stefan's report R1–R8 and Hasil brief R9–R16, with the owner's 16 Dec decisions): the
 * rules that changed, on lead VICTOR — 27, menikah, tanggungan, 100 − 50 − KPR 30 (sisa utang 1,2 M, no credit cover),
 * dana darurat 240, DP rumah 300 jt in 3 th, pensiun at 55, nothing saved for it.
 */
const JT = FNA.JT_MINOR;
const P = FNA_PATOKAN_DEFAULTS;

export const VICTOR: FnaAnswers = {
  client: { age: 27, gender: 'male', smoker: false, married: true, children: 0, job: 'employee', dependants: true },
  cashflow: {
    incomeMinor: 100 * JT, livingMinor: 50 * JT, creditCover: 'no',
    installments: { ...NO_INSTALLMENTS, mortgage: { amountMinor: 30 * JT, debtMinor: 1200 * JT } },
  },
  emergency: { savedMinor: 240 * JT },
  protection: { health: false, income: false, life: false },
  goals: [{ type: 'house', label: null, targetMinor: 300 * JT, years: 3, savedMinor: 0, loan: null }],
  assets: [],
  pension: { retireAge: 55, fundMinor: 0, incomeMinor: 0 },
  legacy: { prepared: false },
};

const run = (a: FnaAnswers) => analyse(a, DEFAULT_PLAN, NO_RATES, P);
const withCash = (c: Partial<FnaAnswers['cashflow']>): FnaAnswers => ({ ...VICTOR, cashflow: { ...VICTOR.cashflow, ...c } });

describe('14 Dec flow fixes: cicilan (R4) and protection targets (R6)', () => {
  it('R6 c Jiwa = sisa utang + biaya hidup setahun ÷ (7% − 3%): 1,2 M + 600 jt ÷ 4% = 16,2 M (UI-291)', () => {
    const life = run(VICTOR).protection.layers.find((l) => l.key === 'life')!;
    expect(life).toMatchObject({ coverJt: 16200, mortgageJt: 1200, livingYearJt: 600 });
  });

  it('R6 case 12 / 13: living 40 → 13,2 M; with credit life cover the KPR is left out → 12 M', () => {
    const life = (a: FnaAnswers) => run(a).protection.layers.find((l) => l.key === 'life')!.coverJt;
    expect(life(withCash({ livingMinor: 40 * JT }))).toBe(13200);
    expect(life(withCash({ livingMinor: 40 * JT, creditCover: 'yes' }))).toBe(12000);
  });

  it('owner 16 Dec: b Penghasilan = 5 × gaji setahun, one number', () => {
    const income = run(VICTOR).protection.layers.find((l) => l.key === 'income')!;
    expect(income).toMatchObject({ coverJt: 6000, coverMaxJt: null });
  });

  it('R4 years left are worked out: KPR 30 jt, sisa utang 1,2 M → 3,3 th, before the pension; the total and the debt are kept', () => {
    const r = run(VICTOR);
    expect(r.cashflow.installments).toEqual([{ type: 'mortgage', amountJt: 30, debtJt: 1200, yearsLeft: 3.3 }]);
    expect(r.cashflow).toMatchObject({ installmentJt: 30, debtJt: 1200 });
    expect(r.pension.installmentsAfterJt).toBe(0);
  });

  it('R4 case 7: a KPR running past the pension adds its per bulan to the pension need', () => {
    const late = withCash({ installments: { ...NO_INSTALLMENTS, mortgage: { amountMinor: 30 * JT, debtMinor: 12_000 * JT } } });
    expect(run(late).pension.installmentsAfterJt).toBe(30);
  });

  it('R4 an analysis saved with sisa __ th reads with no sisa utang, the amount kept', () => {
    const old = withCash({ installments: { ...NO_INSTALLMENTS, mortgage: { amountMinor: 30 * JT, yearsLeft: 12 } as never } });
    expect(run(old).cashflow.installments).toEqual([{ type: 'mortgage', amountJt: 30, debtJt: null, yearsLeft: null }]);
  });

  it('R5 dana darurat 3 × (hidup + cicilan) = 240 for VICTOR: Cukup', () => {
    expect(run(VICTOR).emergency).toMatchObject({ targetMonths: 3, targetJt: 240, done: true });
  });
});

describe('14 Dec flow fixes: Hasil follows Pakai saran ini (R3)', () => {
  const rich: FnaAnswers = { ...VICTOR, emergency: { savedMinor: 500 * JT } };
  const moved: FnaPlan = { ...DEFAULT_PLAN, emergencyMove: 'goals' };

  it('before: the extra is offered as a row; the goal needs 300 ÷ 36 = 8,3 jt', () => {
    const r = analyse(rich, DEFAULT_PLAN, NO_RATES, P);
    expect(r.move).toMatchObject({ amountJt: 260, chosen: null });
    expect(r.steps.map((x) => x.kind)).toContain('extra');
    expect(r.goals.monthlyJt).toBe(8.3);
  });

  it('after: the extra row is gone, the goal needs (300 − 260) ÷ 36 = 1,1 jt and reads aman', () => {
    const r = analyse(rich, moved, NO_RATES, P);
    expect(r.move!.chosen).toBe('goals');
    expect(r.steps.map((x) => x.kind)).not.toContain('extra');
    expect(r.goals.monthlyJt).toBe(1.1);
    expect(r.steps.find((x) => x.kind === 'goals')).toMatchObject({ needJt: 1.1, safe: true });
  });
});

/**
 * **The Hasil brief's cases on VICTOR** with the prototype's placeholder premiums (PRUWell 1,1 · PRUCritical 6,8 ·
 * PRUCinta 5,3 jt / bln, each priced at exactly its target). *Umur* 28 (the age at the next birthday): the brief's
 * pension of 24,3 jt counts 28 years to 55.
 */
describe('14 Dec Hasil brief cases (R11, R12, R14, R16)', () => {
  const col = (coverJt: number, premiumJt: number) => [{ coverMinor: coverJt * JT, monthlyMinor: premiumJt * JT }];
  const rate = { productId: 'x', plan: null, payTermYears: null, maxCoverMinor: null };
  const RATES: FnaRates = {
    health: { ...rate, productName: 'PRUWell Medical', monthlyMinor: 1.1 * JT, columns: [] },
    income: { ...rate, productName: 'PRUCritical', monthlyMinor: null, columns: col(6000, 6.8) },
    life: { ...rate, productName: 'PRUCinta', monthlyMinor: null, columns: col(16200, 5.3) },
  };
  const V: FnaAnswers = { ...VICTOR, client: { ...VICTOR.client, age: 28 } };
  const go = (plan: Partial<FnaPlan> = {}, a: FnaAnswers = V) => analyse(a, { ...DEFAULT_PLAN, ...plan }, RATES, P);
  const rows = (r: ReturnType<typeof go>) => Object.fromEntries(r.ideal.rows.map((x) => [x.key, [x.amountJt, x.shortJt]]));

  it('case 1: Tangga 2 dari 5, Proteksi di sini; Langkah 6 rows, the first three Proteksi (red), then DP rumah, pensiun, warisan', () => {
    const r = go();
    expect(r.ladder).toMatchObject({ reached: 1, focus: 2, order: ['emergency', 'protection', 'goals', 'pension', 'legacy'] });
    expect(r.priorityChanged).toBe(false);
    expect(r.next.map((x) => `${x.kind}:${x.group}`)).toEqual([
      'health:foundation', 'income:foundation', 'life:foundation', 'goal:growth', 'pension:growth', 'legacy:growth',
    ]);
  });

  it('case 2: Alur uang — Dana darurat 0, Proteksi 13,2, Tujuan 6,8 Kurang 1,5, Pensiun 0 Kurang 24,3, Sisa 0', () => {
    const r = go();
    expect(r.protection.needJt).toBe(13.2);
    expect(rows(r)).toEqual({ emergency: [0, 0], protection: [13.2, 0], goals: [6.8, 1.5], pension: [0, 24.3], legacy: [0, 0] });
    expect(r.ideal).toMatchObject({ spareJt: 20, leftJt: 0, livingMaxJt: 50, installmentMaxJt: 30 });
  });

  it('case 3 / 4: Strategi Tangga 4 — 80 / 80 / 93,2 / 101,5 / 125,8, Tambah 25,8; Kesimpulan short_pension, at 60 the gap is 19,8', () => {
    const r = go();
    expect(r.strategy.target).toBe(4);
    expect(r.strategy.ladder.map((x) => x.incomeJt)).toEqual([80, 80, 93.2, 101.5, 125.8, 125.8]);
    expect(r.strategy).toMatchObject({ addJt: 25.8, targetKey: 'pension', reachedKey: 'protection', pensionMonthlyJt: 24.3 });
    expect(r.conclusion).toMatchObject({ kind: 'short_pension', reachedKey: 'protection', gapJt: 25.8, retireAge: 55, later: { retireAge: 60, enough: false, gapJt: 19.8 } });
  });

  it('case 5: Tujuan first — Tujuan 8,3, Proteksi 11,7 Kurang 1,5; ladder 80 / 80 / 88,3 / 101,5 / 125,8; reached Tujuan; Langkah starts with the goal', () => {
    const r = go({ priorityOrder: ['tujuan', 'proteksi', 'pensiun'] });
    expect(r.priorityChanged).toBe(true);
    expect(r.ladder.order).toEqual(['emergency', 'goals', 'protection', 'pension', 'legacy']);
    expect(rows(r)).toMatchObject({ goals: [8.3, 0], protection: [11.7, 1.5], pension: [0, 24.3] });
    expect(r.strategy.ladder.map((x) => x.incomeJt)).toEqual([80, 80, 88.3, 101.5, 125.8, 125.8]);
    expect(r.conclusion.reachedKey).toBe('goals');
    expect(r.next[0]).toMatchObject({ kind: 'goal', group: 'growth' });
  });

  it('case 8 / 9 / 10: retiring at 60, income 130, cicilan 60', () => {
    expect(go({}, { ...V, pension: { ...V.pension, retireAge: 60 } }).strategy.addJt).toBe(19.8);
    const rich = go({}, { ...V, cashflow: { ...V.cashflow, incomeMinor: 130 * JT } });
    // The brief's 4,2 keeps b's placeholder premium flat; priced from the table, b at 5 × 130 × 12 = 7,8 M costs 8,8.
    expect(rich.protection.needJt).toBe(15.2);
    expect(rich.conclusion).toMatchObject({ kind: 'enough', leftJt: 2.2, withPension: true });
    expect(rich.ideal.leftJt).toBe(2.2);
    const over = go({}, { ...V, cashflow: { ...V.cashflow, installments: { ...NO_INSTALLMENTS, mortgage: { amountMinor: 60 * JT, debtMinor: 1200 * JT } } } });
    expect(over.conclusion).toMatchObject({ kind: 'over', costJt: 110, incomeJt: 100 });
  });

  it('case 11 / 12: no tanggungan — c Belum perlu, not counted; + Tambah → Opsional, 1,2 M + 0 ÷ 4% = 1,2 M, counted', () => {
    const alone: FnaAnswers = { ...V, client: { ...V.client, dependants: false } };
    const before = go({}, alone);
    expect(before.protection.layers[2]).toMatchObject({ state: 'not_needed', added: false });
    expect(before.next.map((x) => x.kind)).not.toContain('life');
    const added = go({ jiwaOptional: true }, alone);
    expect(added.protection.layers[2]).toMatchObject({ state: 'missing', added: true, coverJt: 1200, livingYearJt: 0 });
    expect(added.next.map((x) => x.kind)).toContain('life');
  });

  it('R12 a pencil amount is kept and the fill goes on below it with what is left', () => {
    const r = go({ overrides: { ...NO_OVERRIDES, protection: 5 * JT } });
    expect(rows(r)).toMatchObject({ protection: [5, 8.2], goals: [8.3, 0], pension: [6.7, 17.6] });
    expect(r.ideal.rows.find((x) => x.key === 'protection')!.manual).toBe(true);
  });

  it('Strategi targets 2–5; an order not of the three priorities reads the default', () => {
    expect(go().strategy.all.map((t) => t.target)).toEqual([2, 3, 4, 5]);
    expect(go({ priorityOrder: ['tujuan', 'tujuan', 'pensiun'] }).priorityChanged).toBe(false);
  });
});

describe('R16 Kesimpulan words', () => {
  it('case 4, word for word', () => {
    const c = { kind: 'short_pension', incomeJt: 100, costJt: 80, targetKey: 'pension', reachedKey: 'protection', withPension: true, retireAge: 55, gapJt: 25.8, leftJt: 0, later: { retireAge: 60, enough: false, gapJt: 19.8 }, inflationPct: 3 } as const;
    expect(conclusionWords(c).map(segmentsText)).toEqual([
      'Penghasilan Rp 100 jt cukup sampai Proteksi.',
      'Untuk pensiun di usia 55, perlu tambahan Rp 25,8 jt / bln: naikkan penghasilan, cari usaha sampingan, atau turunkan cicilan.',
      'Atau pensiun di usia 60: tambahan turun jadi Rp 19,8 jt / bln.',
    ]);
  });

  it('case 10 (over) and case 9 (enough)', () => {
    const base = { incomeJt: 100, costJt: 110, targetKey: 'pension', reachedKey: null, withPension: true, retireAge: 55, gapJt: 0, leftJt: 0, later: null, inflationPct: 3 } as const;
    expect(segmentsText(conclusionWords({ ...base, kind: 'over' })[0])).toBe('Pengeluaran Rp 110 jt lebih besar dari penghasilan Rp 100 jt.');
    expect(conclusionWords({ ...base, kind: 'enough', incomeJt: 130, leftJt: 4.2 }).map(segmentsText).slice(0, 2)).toEqual([
      'Penghasilan Rp 130 jt cukup untuk semua tangga, termasuk pensiun di usia 55.',
      'Masih ada sisa Rp 4,2 jt / bln untuk tujuan baru atau pensiun lebih awal.',
    ]);
  });
});

describe('R13 the pension product', () => {
  const MAPAN: FnaRates = { ...NO_RATES, pension: { productId: 'm', productName: 'PRUMapan', payUntilAge: 55 } };
  it('case 13 / 14: shown at 55; hidden at 60 (pays only to 55); none without a DANA PENSIUN product', () => {
    expect(analyse(VICTOR, DEFAULT_PLAN, MAPAN, P).pension.product).toMatchObject({ productName: 'PRUMapan' });
    expect(analyse({ ...VICTOR, pension: { ...VICTOR.pension, retireAge: 60 } }, DEFAULT_PLAN, MAPAN, P).pension.product).toBeNull();
    expect(analyse(VICTOR, DEFAULT_PLAN, NO_RATES, P).pension.product).toBeNull();
  });
});

describe('14 Dec flow: the words of a client already retired, and an abbreviation inside a sentence', () => {
  it('retired: Kesimpulan names the tangga, never a retirement age', () => {
    const retired: FnaAnswers = {
      ...VICTOR, client: { ...VICTOR.client, age: 64, job: 'retired' }, cashflow: { ...VICTOR.cashflow, incomeMinor: 7 * JT, livingMinor: 6.5 * JT, installments: NO_INSTALLMENTS },
      emergency: { savedMinor: 5 * JT }, goals: [], pension: { retireAge: 64, fundMinor: 0, incomeMinor: 7 * JT },
    };
    const c = run(retired).conclusion;
    expect(c).toMatchObject({ kind: 'short', withPension: false, later: null });
    const text = conclusionWords(c).map(segmentsText).join(' ');
    expect(text).toContain('Untuk sampai Pensiun');
    expect(text).not.toContain('pensiun di usia');
  });

  it('SBN / obligasi keeps its capitals', () => {
    expect(inSentence('SBN / obligasi')).toBe('SBN / obligasi');
    expect(inSentence('Reksa dana')).toBe('reksa dana');
  });
});
