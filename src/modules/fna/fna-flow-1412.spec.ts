import { FNA, FNA_PATOKAN_DEFAULTS } from '@/domain/constants/fna';
import { analyse, DEFAULT_PLAN, NO_INSTALLMENTS, NO_RATES, type FnaAnswers, type FnaPlan } from './fna.formulas';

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
