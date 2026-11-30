import { FNA, FNA_PATOKAN_DEFAULTS } from '@/domain/constants/fna';
import { KARTIKA, MOCKUP_RATES } from '../../../test/fna';
import {
  allocationOf, analyse, DEFAULT_PLAN, EMPTY_ALLOCATION, fillInOrder, lifeStageOf, NO_RATES, pensionMonthlyJt,
  premiumForCover, rEstimate, type FnaClient, type FnaPlan,
} from './fna.formulas';

const JT = FNA.JT_MINOR;
const P = FNA_PATOKAN_DEFAULTS;

const plan = (over: Partial<FnaPlan['strategy']> = {}, allocation: Partial<FnaPlan['allocation']> = {}): FnaPlan => ({
  strategy: { ...DEFAULT_PLAN.strategy, ...over }, allocation: { ...EMPTY_ALLOCATION, ...allocation },
});

/**
 * **P19.39-T2 AC-2 — every formula against the stop motion's numbers** (ADR-0298 §3; R8 with every *Update 27 Nov*; the
 * PDF mockup `pdf-fna-hasil-2026-11-27.html`). KARTIKA DEWANTI: 42, menikah, 2 anak; 15 − 10 − 3 jt; dana darurat 40 jt;
 * Kesehatan only; pendidikan 300 jt in 8 years with 25 jt, rumah 500 jt in 5; deposito 50 jt; pensiun 55 with 60 jt.
 */
describe('P19.39-T2 AC-2 the Financial Needs Analysis’ formulas (KARTIKA DEWANTI)', () => {
  const r = analyse(KARTIKA, DEFAULT_PLAN, MOCKUP_RATES, P);

  it('0 Alur uang: 15 − 10 − 3 = 2 jt, 13% — green; 67% and 20%; ✓ Aman', () => {
    expect(r.cashflow).toMatchObject({ spareJt: 2, sparePct: 13, livingPct: 67, installmentPct: 20, spareTone: 'ok', safe: true });
  });

  it('Bisa disisihkan is green from 10%, amber 1–9%, red at 0 or below; cicilan over 30% is not Aman', () => {
    const at = (living: number, installment: number) => analyse({ ...KARTIKA, cashflow: { incomeMinor: 15 * JT, livingMinor: living * JT, installmentMinor: installment * JT } }, DEFAULT_PLAN, NO_RATES, P).cashflow;
    expect(at(10.5, 3).spareTone).toBe('ok'); // 1,5 jt = 10%
    expect(at(11, 3).spareTone).toBe('warn'); // 1 jt = 7%
    expect(at(12, 3).spareTone).toBe('bad'); // 0
    expect(at(7, 5)).toMatchObject({ spareTone: 'ok', installmentOver: true, safe: false }); // 33%
  });

  it('1 Dana darurat: (hidup + cicilan) 13 jt × 6 (family) = 78 jt; kurang 38 jt; 51%; ÷ 12 = 3,2 jt; 18 · 24 = 2,1 · 1,6; the deposito covers it', () => {
    expect(r.emergency).toMatchObject({
      monthlyCostJt: 13, months: 3, targetMonths: 6, targetJt: 78, gapJt: 38, progressPct: 51, tone: 'warn', done: false,
      monthlyJt: 3.2, depositJt: 50, depositCovers: true,
    });
    expect(r.emergency.options).toEqual([{ months: 12, monthlyJt: 3.2 }, { months: 18, monthlyJt: 2.1 }, { months: 24, monthlyJt: 1.6 }]);
  });

  it('the target months: 3× single, 6× with a spouse or children, 9× self-employed (9–12)', () => {
    const months = (client: Partial<FnaClient>) => analyse({ ...KARTIKA, client: { ...KARTIKA.client, ...client } }, DEFAULT_PLAN, NO_RATES, P).emergency;
    expect(months({ married: false, children: 0 }).targetMonths).toBe(3);
    expect(months({ married: true, children: 0 }).targetMonths).toBe(6);
    expect(months({ selfEmployed: true })).toMatchObject({ targetMonths: 9, targetMonthsMax: 12 });
  });

  it('2 Proteksi: santunan b 3 × 180 = 540 jt (to 900), c 10 × 180 = 1.800 jt; premi ±1,3 + ±2,2 = ±3,5 jt; over the 1,5 jt budget by 2 jt; b fits, c menyusul', () => {
    expect(r.protection).toMatchObject({ yearlyIncomeJt: 180, budgetJt: 1.5, has: 1, done: false, tone: 'bad', totalJt: 3.5, overJt: 2 });
    expect(r.protection.layers.map((l) => [l.key, l.has, l.coverJt, l.premiumJt])).toEqual([
      ['health', true, null, 1], ['income', false, 540, 1.3], ['life', false, 1800, 2.2],
    ]);
    expect(r.protection.layers[1].coverMaxJt).toBe(900);
    expect(r.protection.fits).toEqual([{ key: 'income', coverJt: 540, premiumJt: 1.3, partial: false }]);
    expect(r.protection.later).toEqual(['life']);
  });

  it('a layer only part of which fits is offered at what the budget buys, rounded down to 10 jt, when that is at least a quarter of it', () => {
    const richer = analyse({ ...KARTIKA, cashflow: { ...KARTIKA.cashflow, incomeMinor: 30 * JT } }, DEFAULT_PLAN, MOCKUP_RATES, P);
    // Budget 3 jt; b at 1.080 jt costs 2,6 jt; 0,4 jt left buys 0,4 / 4,4 of c's 3.600 jt: 9% — menyusul.
    expect(richer.protection.later).toEqual(['life']);
    const onlyLife = analyse({ ...KARTIKA, protection: { health: true, income: true, life: false } }, DEFAULT_PLAN, MOCKUP_RATES, P);
    // c 2,2 jt against 1,5 jt: 68% fits — 1.800 × 1,5 / 2,2 = 1.227 → 1.220 jt.
    expect(onlyLife.protection.fits).toEqual([{ key: 'life', coverJt: 1220, premiumJt: 1.5, partial: true }]);
    expect(onlyLife.protection.tone).toBe('warn');
  });

  it('3 Tujuan: (300 − 25) ÷ 96 = 2,9 and 500 ÷ 60 = 8,3 → 11,2 jt; mampu 2 jt; kurang 9,2 jt/bln; 18%; the three options 2,9 · 7,1 · 7,9', () => {
    expect(r.goals.goals.map((g) => g.monthlyJt)).toEqual([2.9, 8.3]);
    expect(r.goals).toMatchObject({ monthlyJt: 11.2, ableJt: 2, gapJt: 9.2, progressPct: 18, tone: 'bad', done: false });
    expect(r.goals.options).toEqual([
      { kind: 'first', goal: 0, monthlyJt: 2.9, years: 8, targetJt: 300 },
      { kind: 'later', goal: 1, monthlyJt: 7.1, years: 10, targetJt: 500 },
      { kind: 'smaller', goal: 1, monthlyJt: 7.9, years: 5, targetJt: 300 },
    ]);
  });

  it('4 Pensiun, the receipt: 15 → 10,5 jt (70%) → 126 jt (× 12) → 3.150 jt (× 25) − 60 = kurang 3.090 jt; 156 bulan; ÷ 156 ±20 jt; invested at 7% − 4% ±16 jt; at 60 ±11 jt, and 60 + hidup 60% ±9 jt', () => {
    expect(r.pension).toMatchObject({
      yearsLeft: 13, months: 156, incomeJt: 15, needMonthlyJt: 10.5, yearlyJt: 126, fundNeededJt: 3150, fundJt: 60,
      gapJt: 3090, flatMonthlyJt: 20, monthlyJt: 16, progressPct: 2, tone: 'warn', done: false,
    });
    expect(r.pension.later).toEqual({ retireAge: 60, monthlyJt: 11, leanerMonthlyJt: 9, leanerPct: 60 });
  });

  it('the pension’s monthly saving is the annuity at the real return, zero once the fund grown is enough, and flat at 0% real', () => {
    expect(pensionMonthlyJt(3150, 60, 156, 7, 4)).toBeCloseTo(16.07, 2);
    expect(pensionMonthlyJt(3150, 60, 216, 7, 4)).toBeCloseTo(10.66, 2);
    expect(pensionMonthlyJt(100, 200, 120, 7, 4)).toBe(0);
    expect(pensionMonthlyJt(1200, 0, 120, 4, 4)).toBe(10);
    // At least twelve months, as the stop motion's `Math.max(12, …)`.
    expect(pensionMonthlyJt(1200, 0, 0, 4, 4)).toBe(100);
    expect([rEstimate(16.07), rEstimate(0.43), rEstimate(19.8)]).toEqual([16, 0.4, 20]);
  });

  it('5 Warisan: Belum is grey (not started), Sudah green', () => {
    expect(r.legacy).toEqual({ prepared: false, tone: 'none' });
    expect(analyse({ ...KARTIKA, legacy: { prepared: true } }, DEFAULT_PLAN, NO_RATES, P).legacy.tone).toBe('ok');
  });

  it('the ladder fills in order: nothing done → Tangga 1 is the focus; a step above a gap is never done', () => {
    expect(r.ladder).toEqual({ done: [false, false, false, false, false], reached: 0, focus: 1 });
    const skipped = analyse({ ...KARTIKA, emergency: { savedMinor: 80 * JT }, legacy: { prepared: true } }, DEFAULT_PLAN, MOCKUP_RATES, P);
    // Emergency done; protection not; Warisan Sudah but not counted above the gap.
    expect(skipped.ladder).toEqual({ done: [true, false, false, false, false], reached: 1, focus: 2 });
  });

  it('Sudah baik: cicilan aman · menabung rutin · biaya rumah sakit · punya aset', () => {
    expect(r.good).toEqual(['installment', 'saving', 'health', 'assets']);
    expect(r.assets).toEqual({ items: [{ type: 'deposit', amountJt: 50 }, { type: 'gold', amountJt: null }], totalJt: 50 });
  });

  it('Alur uang · sekarang vs ideal: hidup 10 → 7,5 (maks 50%); cicilan 3; the 2 jt now fills Dana darurat; the ideal 4,5 jt fills 3,2 then 1,3 of the 1,5 jt Proteksi', () => {
    expect(r.flow.needsJt).toEqual([3.2, 1.5, 11.2, 16, 0]);
    expect(r.flow.rows).toEqual([
      { key: 'living', nowJt: 10, idealJt: 7.5 }, { key: 'installment', nowJt: 3, idealJt: 3 },
      { key: 'emergency', nowJt: 2, idealJt: 3.2 }, { key: 'protection', nowJt: 0, idealJt: 1.3 },
      { key: 'goals', nowJt: 0, idealJt: 0 }, { key: 'pension', nowJt: 0, idealJt: 0 }, { key: 'legacy', nowJt: 0, idealJt: 0 },
    ]);
    expect(r.flow.savingJt).toBe(2.5);
  });

  it('Strategi: Tangga 2 needs 17,7 jt (+2,7; or hemat to 7,3); Tangga 3 28,9 (+13,9; hemat alone not enough); Tangga 4 at 55 44,9 (+29,9)', () => {
    expect(r.strategy).toMatchObject({ target: 2, requiredJt: 17.7, addJt: 2.7, saveTo: 7.3 });
    expect(r.strategy.rows.map((x) => [x.key, x.jt])).toEqual([['living', 10], ['installment', 3], ['emergency', 3.2], ['protection', 1.5]]);
    expect(r.strategy.all.map((t) => [t.target, t.requiredJt, t.addJt, t.saveTo])).toEqual([[2, 17.7, 2.7, 7.3], [3, 28.9, 13.9, null], [4, 44.9, 29.9, null]]);
  });

  it('Strategi recalculates: Tangga 4, pensiun 60 and biaya hidup 8 jt → 37,9 jt; at 60 alone the pension is ±11 jt', () => {
    const s = analyse(KARTIKA, plan({ target: 4, livingMinor: 8 * JT, retireAge: 60 }), MOCKUP_RATES, P).strategy;
    expect(s).toMatchObject({ requiredJt: 37.9, addJt: 22.9, saveTo: null });
    expect(s.rows.at(-1)).toEqual({ key: 'pension', jt: 11 });
    expect(analyse(KARTIKA, plan({ target: 2, livingMinor: 8 * JT }), MOCKUP_RATES, P).strategy).toMatchObject({ addJt: 0.7, saveTo: 7.3 });
    expect(analyse(KARTIKA, plan({ target: 2, livingMinor: 7 * JT }), MOCKUP_RATES, P).strategy.addJt).toBe(-0.3);
  });

  it('Langkah berikutnya: one row per tangga that is not ok, 1 → 4, with what fits in the ideal (Muat Rp 0 for Tujuan and Pensiun)', () => {
    expect(r.steps).toEqual([
      { tangga: 1, kind: 'emergency', fitsJt: 3.2 }, { tangga: 2, kind: 'protection', fitsJt: 1.3 },
      { tangga: 3, kind: 'goals', fitsJt: 0 }, { tangga: 4, kind: 'pension', fitsJt: 0 },
    ]);
  });

  it('the life stage is hidden and saved: KARTIKA (42, menikah, 2 anak, pensiun 55) → Membangun keluarga', () => {
    expect(r.lifeStage).toBe('family');
  });
});

describe('P19.39-T2 AC-2 Tahap hidup — first rule wins (R8)', () => {
  const c = (over: Partial<FnaClient>): FnaClient => ({ age: 30, gender: 'male', smoker: false, married: false, children: 0, selfEmployed: false, ...over });
  it.each([
    ['Pensiun: age at or past the retirement age', c({ age: 60 }), 60, 'retired'],
    ['Menjelang pensiun: 10 years or fewer to go', c({ age: 50, married: true, children: 2 }), 60, 'pre_retirement'],
    ['Membangun keluarga: children and under 45', c({ age: 42, married: true, children: 2 }), 55, 'family'],
    ['Membangun keluarga: a single parent under 45', c({ age: 38, children: 1 }), 60, 'family'],
    ['Puncak penghasilan: 45 and over, more than 10 years to go', c({ age: 45, married: true, children: 2 }), 60, 'peak'],
    ['Awal karier: single, no children, under 35', c({ age: 28 }), 60, 'early_career'],
    ['no rule matches — married, no children, under 45: Membangun keluarga', c({ age: 36, married: true }), 60, 'family'],
    ['no rule matches — single, 35–44: Awal karier', c({ age: 40 }), 60, 'early_career'],
  ] as const)('%s', (_what, client, retireAge, stage) => {
    expect(lifeStageOf(client, retireAge)).toBe(stage);
  });
});

describe('P19.39-T2 AC-2 the Kalkulator alokasi (R8 5b and its updates)', () => {
  it('15 / 10 / 3: sisa 2 jt goes to Dana darurat, 2 of 3,2 → Belum tangga 1; Dibagi 2 dari 2 (Pas); kebutuhan belum tertutup 32,9 jt', () => {
    const k = analyse(KARTIKA, DEFAULT_PLAN, MOCKUP_RATES, P).allocation;
    expect(k).toMatchObject({ spareJt: 2, livingPct: 67, installmentPct: 20, livingOver: true, installmentOver: false });
    expect(k.rows.map((x) => [x.needJt, x.amountJt, x.full])).toEqual([[3.2, 2, false], [4.5, 0, false], [11.2, 0, false], [16, 0, false], [0, 0, false]]);
    expect(k).toMatchObject({ dividedJt: 2, leftJt: 0, uncoveredJt: 32.9, fullUpTo: 0, automatic: true });
    expect(k.pension).toMatchObject({ retireAge: 55, targetJt: 3150, autoTargetJt: 3150, fundJt: 60, returnPct: 7, monthlyJt: 16 });
  });

  it('the income needed per tangga (PDF page 3): 16,2 (+1,2) · 20,7 (+5,7) · 31,9 (+16,9) · 47,9 (+32,9)', () => {
    expect(analyse(KARTIKA, DEFAULT_PLAN, MOCKUP_RATES, P).allocation.incomeFor).toEqual([
      { tangga: 1, incomeJt: 16.2, addJt: 1.2 }, { tangga: 2, incomeJt: 20.7, addJt: 5.7 },
      { tangga: 3, incomeJt: 31.9, addJt: 16.9 }, { tangga: 4, incomeJt: 47.9, addJt: 32.9 },
    ]);
  });

  it('20 / 10 / 3 with the latest Proteksi row (the three premiums, 4,5 jt): Dana darurat 3,2 penuh, Proteksi 3,8 — a and b paid, c 1,5 / 2,2 → Tangga 1', () => {
    const k = analyse(KARTIKA, plan({}, { incomeMinor: 20 * JT }), MOCKUP_RATES, P).allocation;
    expect(k.rows.slice(0, 3).map((x) => x.amountJt)).toEqual([3.2, 3.8, 0]);
    expect(k.layers.map((l) => [l.key, l.paidJt, l.status])).toEqual([['health', 1, 'full'], ['income', 1.3, 'full'], ['life', 1.5, 'part']]);
    expect(k.fullUpTo).toBe(1);
  });

  it('20 / 10 / 3 with no premium table, the Proteksi row is 10% of the income entered: 3,2 penuh, 2 penuh, Tujuan 1,8 → Tangga 2 (R8’s first example)', () => {
    const k = analyse(KARTIKA, plan({}, { incomeMinor: 20 * JT }), NO_RATES, P).allocation;
    expect(k.protectionFromBudget).toBe(true);
    expect(k.rows.slice(0, 3).map((x) => [x.needJt, x.amountJt])).toEqual([[3.2, 3.2], [2, 2], [11.2, 1.8]]);
    expect(k.fullUpTo).toBe(2);
  });

  it('typed amounts win over the split: 5 jt in Dana darurat from a sisa of 2 → Dibagi 5, lebih 3; still uncovered 31,7 jt', () => {
    const k = analyse(KARTIKA, plan({}, { amountsMinor: [5 * JT, 0, 0, 0, 0] }), MOCKUP_RATES, P).allocation;
    expect(k).toMatchObject({ automatic: false, dividedJt: 5, leftJt: -3, uncoveredJt: 31.7, fullUpTo: 1 });
  });

  it('every setting recalculates its need: 24 months, santunan, goals, the pension’s age, target, fund and return', () => {
    const k = analyse(KARTIKA, plan({}, {
      emergencyFillMonths: 24, healthPremiumMinor: 0.5 * JT, incomeCoverMinor: 1080 * JT, lifeCoverMinor: 900 * JT,
      goals: [{ type: 'education', label: null, needMinor: 275 * JT, years: 8 }], retireAge: 60, pensionTargetMinor: 2000 * JT,
      pensionFundMinor: 100 * JT, returnPct: 4,
    }), MOCKUP_RATES, P).allocation;
    // 38 ÷ 24 = 1,6; 0,5 + 1.080 × 1,3/540 + 900 × 2,2/1.800 = 4,2; 275 ÷ 96 = 2,9; (2.000 − 100) ÷ 216 at 0% real = ±9.
    expect(k.rows.map((x) => x.needJt)).toEqual([1.6, 4.2, 2.9, 9, 0]);
    expect(k.layers.map((l) => [l.coverJt, l.premiumJt])).toEqual([[null, 0.5], [1080, 2.6], [900, 1.1]]);
  });

  it('alone (no client), it starts from what is typed: 12 / 6 / 0 → Dana darurat 6 × 6 = 36 jt ÷ 12 = 3 jt', () => {
    const k = allocationOf(null, { ...EMPTY_ALLOCATION, incomeMinor: 12 * JT, livingMinor: 6 * JT, installmentMinor: 0 }, NO_RATES, P);
    expect(k).toMatchObject({ spareJt: 6, emergencyGapJt: 36 });
    expect(k.rows[0]).toMatchObject({ needJt: 3, amountJt: 3, full: true });
    expect(k.rows[1]).toMatchObject({ needJt: 1.2, amountJt: 1.2, full: true });
  });

  it('fillInOrder: each up to its need, in order, nothing below zero', () => {
    expect(fillInOrder(4.5, [3.2, 1.5, 11.2, 16, 0])).toEqual([3.2, 1.3, 0, 0, 0]);
    expect(fillInOrder(-1, [1, 1])).toEqual([0, 0]);
  });

  it('a premium for a santunan uses the largest column not above it, else the smallest (PRUCinta 1.800 jt at its 1 M rate)', () => {
    const prucinta = { ...MOCKUP_RATES.life!, columns: [
      { coverMinor: 250 * JT, monthlyMinor: 0.385 * JT }, { coverMinor: 1000 * JT, monthlyMinor: 1.232 * JT }, { coverMinor: 2500 * JT, monthlyMinor: 2.695 * JT },
    ] };
    expect(premiumForCover(prucinta, 1800)).toBeCloseTo(2.2176, 4);
    expect(premiumForCover(prucinta, 100)).toBeCloseTo(0.154, 3);
    expect(premiumForCover(null, 100)).toBeNull();
  });
});
