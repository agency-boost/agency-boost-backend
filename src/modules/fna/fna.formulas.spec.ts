import { FNA, FNA_PATOKAN_DEFAULTS } from '@/domain/constants/fna';
import { KARTIKA, MOCKUP_RATES, PROFILES, realRatesFor } from '../../../test/fna';
import {
  allocationOf, analyse, DEFAULT_PLAN, EMPTY_ALLOCATION, fillInOrder, lifeStageOf, loanMonthlyJt, NO_INSTALLMENTS, NO_RATES,
  normaliseAnswers, normalisePlan, pensionMonthlyJt, premiumForCover, priceCover, yearsToRetire,
  type FnaAnswers, type FnaClient, type FnaPlan, type FnaRates,
} from './fna.formulas';

const JT = FNA.JT_MINOR;
const P = FNA_PATOKAN_DEFAULTS;

const plan = (over: Partial<FnaPlan['strategy']> = {}, allocation: Partial<FnaPlan['allocation']> = {}, emergencyMove: FnaPlan['emergencyMove'] = null): FnaPlan => ({
  ...DEFAULT_PLAN, strategy: { ...DEFAULT_PLAN.strategy, ...over }, allocation: { ...EMPTY_ALLOCATION, ...allocation }, emergencyMove,
});
const withClient = (a: FnaAnswers, c: Partial<FnaClient>): FnaAnswers => ({ ...a, client: { ...a.client, ...c } });

/**
 * **P19.44-T6 AC-1 — IBU KARTIKA's new numbers, the spec's *old → new* table, every row** (the 2 December P0 spec;
 * the 2 Dec stop motion; README §A *Example numbers*), on the stop motion's own rates (`KR`: b 1,3 jt per 540 jt, c 2,2 jt
 * per 1.800 jt). *Umur* 43 (*Ulang tahun berikutnya*), Karyawan, tanggungan; 15 − 10 − KPR 3 (sisa 12 th); dana darurat
 * 40; Kesehatan only; pendidikan 300 / 8 th (25), rumah 500 / 5 th; deposito 50, emas (no amount), properti 900; pensiun
 * 55 with 60.
 */
describe('P19.44-T6 AC-1 IBU KARTIKA’s new numbers (the spec’s old → new table)', () => {
  const r = analyse(KARTIKA, DEFAULT_PLAN, MOCKUP_RATES, P);

  it('P19.44-T1 AC-3 Umur 43 is the age at the next birthday; pensiun still 156 months (55 − 43 + 1 = 13 th)', () => {
    expect(KARTIKA.client.age).toBe(43);
    expect(yearsToRetire(43, 55)).toBe(13);
    expect(r.pension).toMatchObject({ yearsLeft: 13, months: 156 });
  });

  it('pensiun dana perlu 10 × 12 × 25 = Rp 3.000 jt (biaya hidup 10 < 70% of 15); kurang Rp 2.890 jt (− 60 − deposito 50: the dana darurat’s 3 months are full, so it keeps the deposito; emas has no amount)', () => {
    expect(r.pension).toMatchObject({ livingJt: 10, capJt: 10.5, capped: false, needMonthlyJt: 10, fundNeededJt: 3000, hasJt: 110, assetsJt: 50, gapJt: 2890 });
  });

  it('perlu menabung ±13,8 jt / bln at 55, ±8,8 at 60, ±7,8 at 60 with hidup 9 jt (inflasi 3%)', () => {
    expect(r.pension.monthlyJt).toBe(13.8);
    expect(r.pension.later).toEqual({ retireAge: 60, monthlyJt: 8.8 });
    expect(r.pension.leaner).toEqual({ livingJt: 9, monthlyJt: 12.3, laterMonthlyJt: 7.8 });
  });

  it('proteksi 5,9 jt everywhere (b 5× gaji 2,2 + c 3 M 3,7; a Sudah): Strategi, Rincian, the Kalkulator — never four different amounts', () => {
    expect(r.protection.layers.map((l) => [l.key, l.state, l.premiumJt])).toEqual([['health', 'covered', 1], ['income', 'missing', 2.2], ['life', 'missing', 3.7]]);
    expect(r.protection.needJt).toBe(5.9);
    expect(r.flow.needsJt[1]).toBe(5.9);
    expect(r.strategy.all.map((t) => t.rows.find((x) => x.key === 'protection')!.jt)).toEqual([5.9, 5.9, 5.9, 5.9]);
    expect(r.allocation.rows[1].needJt).toBe(5.9);
    // The Kalkulator: a already Sudah costs 0 (*"✓ sudah ada · tidak dihitung"*).
    expect(r.allocation.layers.map((l) => [l.key, l.status, l.costJt])).toEqual([['health', 'covered', 0], ['income', 'part', 2.2], ['life', 'none', 3.7]]);
  });

  it('Alur uang’s ideal proteksi 4,5 jt: all that is left, up to the 5,9 jt need', () => {
    expect(r.flow).toMatchObject({ idealLivingJt: 7.5, idealLeftJt: 4.5 });
    expect(r.flow.rows.find((x) => x.key === 'protection')).toEqual({ key: 'protection', nowJt: 2, idealJt: 4.5 });
  });

  it('Strategi Tangga 2 / 3 / 4 / 5: +3,9 / +15,1 / +28,9 / +28,9; the hemat line jadi Rp 6,1 jt; penghasilan per tangga 18,9 / 30,1 / 43,9', () => {
    expect(r.strategy.all.map((t) => [t.target, t.requiredJt, t.addJt, t.saveTo])).toEqual([[2, 18.9, 3.9, 6.1], [3, 30.1, 15.1, null], [4, 43.9, 28.9, null], [5, 43.9, 28.9, null]]);
    expect(r.allocation.incomeFor.map((x) => x.incomeJt)).toEqual([13, 18.9, 30.1, 43.9]);
  });

  it('the Kalkulator’s belum tertutup Rp 28,9 jt (0 + 5,9 + 11,2 + 13,8 − 2)', () => {
    expect(r.allocation.rows.map((x) => x.needJt)).toEqual([0, 5.9, 11.2, 13.8, 0]);
    expect(r.allocation).toMatchObject({ spareJt: 2, dividedJt: 2, uncoveredJt: 28.9, minus: false });
  });

  it('Langkah berikutnya: 2 Proteksi, 3 Tujuan, 4 pensiun (the 3 months are full); with 30 jt saved, Dana darurat first, from the deposito', () => {
    expect(r.steps.map((s) => [s.tangga, s.kind])).toEqual([[2, 'protection'], [3, 'goals'], [4, 'pension']]);
    expect(r.protection.missing.map((m) => [m.key, m.premiumJt])).toEqual([['income', 2.2], ['life', 3.7]]);
    expect(r.emergency).toMatchObject({ gapJt: 0, targetJt: 39, targetMonths: 3, basis: 'family', extraJt: 0 });
    const short = analyse({ ...KARTIKA, emergency: { savedMinor: 30 * JT } }, DEFAULT_PLAN, MOCKUP_RATES, P);
    expect(short.steps[0]).toMatchObject({ tangga: 1, kind: 'emergency' });
    expect(short.emergency).toMatchObject({ gapJt: 9, depositCovers: true, monthlyJt: 0.8 });
  });

  it('unchanged by P0: the goals 2,9 + 8,3 = 11,2 and their three options; the ladder at Tangga 2; the KPR’s 12 years end before the pension', () => {
    expect(r.goals).toMatchObject({ monthlyJt: 11.2, ableJt: 2, gapJt: 9.2 });
    expect(r.goals.options.map((o) => o.monthlyJt)).toEqual([2.9, 7.1, 7.9]);
    expect(r.ladder).toEqual({ done: [true, false, false, false, false], reached: 1, focus: 2, order: ['emergency', 'protection', 'goals', 'pension', 'legacy'] });
    expect(r.pension.installmentsAfterJt).toBe(0);
    expect(r.cashflow.installments).toEqual([{ type: 'mortgage', amountJt: 3, debtJt: 432, yearsLeft: 12 }]);
  });
});

/**
 * **P19.44-T6 AC-2, AC-4 — the acceptance cases on the seeded 2 Dec tables, through the one calculation** (the spec's
 * *Acceptance cases*; *Check before release*: *"Run all 7 acceptance profiles through the real premium tables"*). Each
 * profile is the demo seed's own lead, its ages at the next birthday. Where a table's cell moves a figure from the
 * spec's, the test names the cell.
 */
describe('P19.44-T6 AC-2, AC-4 the acceptance cases, on the 2 Dec tables', () => {
  const run = async (key: string, over: Partial<FnaPlan> = {}) => {
    const p = PROFILES[key];
    return analyse(p.answers, { ...p.plan, ...over }, await realRatesFor(p.answers), P);
  };

  it('KARTIKA on the real tables: PCA P 43 Basic 10 th 1 M = Rp 2.531.000 / bln → b ±2,3 jt; PRUCinta P 43 → c ±3,5 jt; one need, ±5,8 jt, everywhere', async () => {
    const r = analyse(KARTIKA, DEFAULT_PLAN, await realRatesFor(KARTIKA), P);
    expect(r.protection.layers.map((l) => [l.key, l.rate?.productName, l.rate?.plan, l.premiumJt])).toEqual([
      ['health', 'PRUWell Medical', 'Bronze B', 1.4], ['income', 'PRUCritical Amanah', 'Basic', 2.3], ['life', 'PRUCinta', null, 3.5],
    ]);
    expect([r.protection.needJt, r.flow.needsJt[1], r.strategy.rows.find((x) => x.key === 'protection')!.jt, r.allocation.rows[1].needJt]).toEqual([5.8, 5.8, 5.8, 5.8]);
  });

  it('RINA 25: c Belum perlu (grey, not in any total); Tangga 2 done once b is covered; pensiun 4 × 12 × 25 = 1,2 M → ±1,7 jt / bln', async () => {
    const r = await run('rina');
    const life = r.protection.layers.find((l) => l.key === 'life')!;
    expect([life.state, life.reason]).toEqual(['not_needed', 'no_dependants']);
    // Must not: life cover Rp 720 jt in red, nor c in any premium total.
    expect(r.protection.missing.map((m) => m.key)).toEqual(['income']);
    expect(r.protection.needJt).toBe(r.protection.layers.find((l) => l.key === 'income')!.premiumJt);
    expect(r.allocation.layers.find((l) => l.key === 'life')).toMatchObject({ status: 'not_needed', costJt: 0 });
    expect(r.pension).toMatchObject({ needMonthlyJt: 4, fundNeededJt: 1200, months: 360, monthlyJt: 1.7 });
    expect(r.emergency).toMatchObject({ targetMonths: 3, targetJt: 13.5, gapJt: 11.5, basis: 'single' });
    const covered = analyse({ ...PROFILES.rina.answers, protection: { health: true, income: true, life: false } }, DEFAULT_PLAN, NO_RATES, P);
    expect(covered.protection.done).toBe(true);
  });

  it('BUDI 34: Langkah 0 first (sisa −1, cicilan 42%), the strip Minus Rp 1 jt, Langkah 1 Dana darurat awal 1 bulan = 13 jt, the Kalkulator’s real −1', async () => {
    const r = await run('budi');
    expect(r.cashflow).toMatchObject({ spareJt: -1, installmentPct: 42, installmentOver: true, safe: false });
    expect(r.cashflow.fix).toMatchObject({ minus: true, maxInstallmentJt: 3.6, minSpareJt: 1.2 });
    // By type: no kartu kredit; the kendaraan paid off; the KPR's tenor down to the 30%; one or two costs cut to the 10%.
    expect(r.cashflow.fix!.options).toEqual([
      { kind: 'pay_smallest', type: 'vehicle', effectJt: 1.5 }, { kind: 'extend', type: 'mortgage', effectJt: 1.4 }, { kind: 'cut', type: null, effectJt: 2.2 },
    ]);
    expect(r.steps.map((s) => s.kind)).toEqual(['cashflow', 'starter', 'protection', 'goals', 'pension']);
    expect(r.emergency.starter).toEqual({ months: 1, targetJt: 13, gapJt: 8 });
    // Must not: *Sisihkan 6,1 jt* as step 1 (it stays the Kalkulator's need, the full target after Proteksi).
    expect(r.steps[1].kind).not.toBe('emergency');
    expect(r.allocation).toMatchObject({ spareJt: -1, minus: true, dividedJt: 0 });
  });

  it('BUDI: kartu kredit & paylater first (“lunasi dulu, bunga paling tinggi”), then the smallest other, then the KPR', () => {
    const a = { ...PROFILES.budi.answers, cashflow: { ...PROFILES.budi.answers.cashflow, installments: { ...PROFILES.budi.answers.cashflow.installments, card: { amountMinor: 0.8 * JT, debtMinor: null } } } };
    expect(analyse(a, DEFAULT_PLAN, NO_RATES, P).cashflow.fix!.options.map((o) => o.kind)).toEqual(['pay_card', 'pay_smallest', 'extend', 'cut']);
  });

  it('PAK HENDRA 45, Wiraswasta: dana darurat 3 × 12 = 36 jt, lebih 24 jt; pensiun 12 × 12 × 25 = 3,6 M with emas 100 jt counted', async () => {
    const r = await run('hendra');
    expect(r.emergency).toMatchObject({ targetMonths: 3, basis: 'self_employed', targetJt: 36, gapJt: 0, extraJt: 24 });
    expect(r.pension).toMatchObject({ needMonthlyJt: 12, fundNeededJt: 3600, assetsJt: 100, hasJt: 100, months: 180, monthlyJt: 13.9 });
    // Must not: target 72 jt, pensiun 23,1 jt / bln.
    expect(r.emergency.targetJt).not.toBe(72);
    expect(r.pension.monthlyJt).not.toBe(23.1);
  });

  it('IBU MARGARETHA 52: 15 × 12 × 25 = 4,5 M − (600 + 1.000) → ±30,4 jt / bln, ±20,3 at 60; Atur rencana pensiun; Lebih Rp 155 jt with the move', async () => {
    const r = await run('margaretha');
    expect(r.pension).toMatchObject({ fundNeededJt: 4500, fundJt: 600, assetsJt: 1000, hasJt: 1600, months: 72, monthlyJt: 30.4 });
    const at60 = await run('margaretha', { strategy: { target: 4, livingMinor: null, retireAge: 60 } });
    expect(at60.strategy.rows.find((x) => x.key === 'pension')!.jt).toBe(20.3);
    expect(r.steps.map((s) => [s.tangga, s.kind])).toEqual([[1, 'extra'], [4, 'pension']]);
    expect(r.emergency).toMatchObject({ extraJt: 155, done: true, progressPct: 100 });
    expect(r.move!.options.map((o) => o.to)).toEqual(['pension']);
    // Must not: 97,5 jt / bln; *Tambah penghasilan +72,5 jt* (Strategi Tangga 4 is +5,4).
    expect(r.pension.monthlyJt).not.toBe(97.5);
    expect(r.strategy.all.find((t) => t.target === 4)!.addJt).toBe(5.4);
  });

  it('a plan with no strategy target takes the server’s default, Tangga 4 (P19.44 invariant §7)', async () => {
    const r = await run('margaretha', { strategy: { target: null, livingMinor: null, retireAge: null } });
    expect(r.strategy.target).toBe(FNA.STRATEGY_TARGET_DEFAULT);
    expect(r.strategy.target).toBe(4);
  });

  it('PAK SLAMET 63, Sudah pensiun: ✓ penghasilan pensiun menutup biaya hidup; b Tidak perlu, c Opsional; no saving a month; a priced, never blank', async () => {
    const r = await run('slamet');
    expect(r.pension).toMatchObject({ retired: true, monthlyJt: 0, done: true, later: null, leaner: null });
    expect(r.pension.retiredView).toEqual({ incomeJt: 7, livingJt: 6.5, covered: true, shortYearJt: 0, savingsJt: 150, lastsToAge: null });
    expect(r.protection.layers.map((l) => [l.key, l.state, l.reason])).toEqual([['health', 'missing', null], ['income', 'not_needed', 'retired'], ['life', 'optional', 'retired']]);
    // PRUWell Medical Bronze B · man 64 is priced (the spec's ±3,9 jt); PCA and PRUCinta stop at 60 — no product, no total.
    expect(r.protection.layers[0].premiumJt).toBe(3.9);
    expect(r.protection.needJt).toBe(3.9);
    expect(r.flow.idealLivingJt).toBe(6.5);
    expect(r.emergency).toMatchObject({ targetMonths: 3, basis: 'retired', gapJt: 0 });
    expect(r.steps.map((s) => s.kind)).not.toContain('pension');
    // Must not: 108 jt / bln; *hemat to 3,5 jt*.
    expect(r.flow.savingJt).toBe(0);
  });

  it('PAK SLAMET when the children’s help stops: Cukup sampai usia ±n = (tabungan + aset investasi) ÷ the yearly shortfall + umur', () => {
    const a = { ...PROFILES.slamet.answers, pension: { ...PROFILES.slamet.answers.pension, incomeMinor: 5 * JT } };
    const r = analyse(a, DEFAULT_PLAN, NO_RATES, P);
    // (6,5 − 5) × 12 = 18 jt a year; 150 ÷ 18 = 8,3 → 64 + 8 = ±72.
    expect(r.pension.retiredView).toEqual({ incomeJt: 5, livingJt: 6.5, covered: false, shortYearJt: 18, savingsJt: 150, lastsToAge: 72 });
    expect(r.pension).toMatchObject({ monthlyJt: 0, done: false });
  });

  it('IBU DEWI 38: Lebih Rp 111 jt, the bar at 100% (+285% di atas target); Pindahkan kelebihan dana darurat → Rp 111 jt ke dana pendidikan, Rp 1,9 jt jadi Rp 1 jt', async () => {
    const r = await run('dewi');
    expect(r.emergency).toMatchObject({ targetJt: 39, extraJt: 111, progressPct: 100, abovePct: 285, done: true, gapJt: 0 });
    expect(r.steps[0]).toMatchObject({ tangga: 1, kind: 'extra', fitsJt: 0 });
    expect(r.move!.options[0]).toEqual({ to: 'goals', goal: 0, amountJt: 111, beforeJt: 1.9, afterJt: 1 });
    expect(r.move!.options.map((o) => o.to)).toEqual(['goals', 'pension', 'protection']);
    // Nothing moves until *Pakai saran ini*.
    expect(r.move!.chosen).toBeNull();
    expect(r.goals.monthlyJt).toBe(1.9);
    const used = await run('dewi', { emergencyMove: 'goals' });
    expect(used.goals.goals[0]).toMatchObject({ savedJt: 131, movedJt: 111, monthlyJt: 1 });
    expect(used.allocation.goals[0].monthlyJt).toBe(1);
  });

  it('a dana darurat above target by less than one month of (hidup + cicilan) shows no extra', () => {
    const a = { ...PROFILES.dewi.answers, emergency: { savedMinor: 45 * JT } };
    expect(analyse(a, DEFAULT_PLAN, NO_RATES, P).emergency).toMatchObject({ done: true, extraJt: 0, abovePct: 15 });
  });
});

/**
 * **P19.44-T6 AC-3 — STEFAN KURNIAWAN, the owner's own case** (the 2 December worked case, *B* and *D*): 30
 * (31 next birthday), pria, merokok, lajang, Karyawan, no tanggungan; 140 − 40 − KPR 40; dana darurat 500; DP 500 jt in
 * 3 th; saham 1,4 M, obligasi 200 jt; pensiun 45 with 200 jt — on the 2 Dec tables, with no company maximum set.
 */
describe('P19.44-T6 AC-3 STEFAN KURNIAWAN', () => {
  const run = async (move: FnaPlan['emergencyMove']) => {
    const s = PROFILES.stefan;
    return analyse(s.answers, { ...s.plan, emergencyMove: move }, await realRatesFor(s.answers), P);
  };

  it('Lebih Rp 260 jt (target 3 × 80 = 240), moved to the DP by Pakai saran ini: 13,9 → 6,7 jt / bln', async () => {
    const before = await run(null);
    expect(before.emergency).toMatchObject({ targetMonths: 3, targetJt: 240, extraJt: 260 });
    expect(before.move!.options[0]).toEqual({ to: 'goals', goal: 0, amountJt: 260, beforeJt: 13.9, afterJt: 6.7 });
    const after = await run('goals');
    expect(after.move!.chosen).toBe('goals');
    expect(after.goals.monthlyJt).toBe(6.7);
  });

  it('c Belum perlu; b ±17,5 jt / bln marked ± perkiraan — santunan 8,4 M above PCA’s 1 M column (PCA L 31 smoker Basic 10 th 1 M = Rp 2.082.000)', async () => {
    const r = await run('goals');
    const [, b, c] = r.protection.layers;
    expect(c).toMatchObject({ state: 'not_needed', reason: 'no_dependants' });
    expect(b).toMatchObject({ state: 'missing', coverJt: 8400, premiumJt: 17.5, aboveTable: true, cappedFromJt: null });
    expect(r.protection.needJt).toBe(17.5);
  });

  it('pensiun at 45: 40 × 12 × 25 = 12,0 M − 1,8 M (dana pensiun + saham + obligasi) → ±35,4 jt / bln over 180 months', async () => {
    const r = await run('goals');
    expect(r.pension).toMatchObject({ needMonthlyJt: 40, capped: false, fundNeededJt: 12000, hasJt: 1800, months: 180, monthlyJt: 35.4 });
  });

  it('the total 139,6 of 140: Semua kebutuhan tertutup ✓ with Sisa 0,4 jt; Strategi Tangga 4 Sudah cukup', async () => {
    const r = await run('goals');
    expect(r.allocation.rows.map((x) => x.needJt)).toEqual([0, 17.5, 6.7, 35.4, 0]);
    expect(r.allocation).toMatchObject({ spareJt: 60, dividedJt: 59.6, leftJt: 0.4, uncoveredJt: 0 });
    expect(r.strategy).toMatchObject({ target: 4, requiredJt: 139.6, addJt: -0.4 });
  });

  it('P19.44-T4 AC-4 capped at the company’s maximum santunan where the Super Admin set one (PCA UP maks 2 M)', async () => {
    const s = PROFILES.stefan;
    const r = analyse(s.answers, s.plan, await realRatesFor(s.answers, { PRUCRITICAL_AMANAH: 2000 * JT }), P);
    expect(r.protection.layers[1]).toMatchObject({ coverJt: 2000, cappedFromJt: 8400, aboveTable: true, premiumJt: 4.2 });
  });
});

/** **The rules of P0, one at a time** (P19.44-T1–T4). */
describe('P19.44 the rules of P0', () => {
  it('R5 (14 Dec) the dana darurat target is one value for every profile: 3 months, a Super Admin setting', () => {
    const months = (c: Partial<FnaClient>) => analyse(withClient(KARTIKA, c), DEFAULT_PLAN, NO_RATES, P).emergency.targetMonths;
    expect(months({ job: 'self_employed' })).toBe(3);
    expect(months({ job: 'retired' })).toBe(3);
    expect(months({ married: true, dependants: false })).toBe(3);
    expect(months({ married: false, children: 0, dependants: false })).toBe(3);
    expect(analyse(withClient(KARTIKA, { job: 'self_employed' }), DEFAULT_PLAN, NO_RATES, { ...P, emergencyMonths: 4 }).emergency.targetMonths).toBe(4);
  });

  it('P19.44-T2 AC-1 Tangga 2 is done when every layer that is needed is Sudah; c not needed counts as done', () => {
    const single = withClient(KARTIKA, { dependants: false });
    const r = analyse({ ...single, protection: { health: true, income: true, life: false } }, DEFAULT_PLAN, MOCKUP_RATES, P);
    expect(r.protection).toMatchObject({ done: true, needJt: 0, tone: 'ok' });
    expect(analyse({ ...KARTIKA, protection: { health: true, income: true, life: false } }, DEFAULT_PLAN, MOCKUP_RATES, P).protection).toMatchObject({ done: false, tone: 'warn', needJt: 3.7 });
  });

  it('P19.44-T2 AC-2 no product prices the age: the layer’s premium is null (Tidak ada produk untuk usia ini), never 0, and no other product stands in', async () => {
    const old = withClient(KARTIKA, { age: 62 });
    const rates = await realRatesFor(old);
    expect([rates.income, rates.life]).toEqual([null, null]);
    const r = analyse(old, DEFAULT_PLAN, rates, P);
    expect(r.protection.layers.map((l) => l.premiumJt)).toEqual([expect.any(Number), null, null]);
  });

  it('P19.44-T2 AC-3 the pension’s need is today’s living cost capped at 70% of income, × 12 × 25, for every age', () => {
    const r = analyse({ ...KARTIKA, cashflow: { ...KARTIKA.cashflow, livingMinor: 12 * JT } }, DEFAULT_PLAN, NO_RATES, P);
    expect(r.pension).toMatchObject({ livingJt: 12, capJt: 10.5, capped: true, needMonthlyJt: 10.5, fundNeededJt: 3150 });
    // × 25 at 45 as at 55 (G3 dropped) — though there the KPR's 12 years run past the retirement age and add 3 jt.
    const early = analyse({ ...KARTIKA, pension: { ...KARTIKA.pension, retireAge: 45 } }, DEFAULT_PLAN, NO_RATES, P);
    expect(early.pension).toMatchObject({ installmentsAfterJt: 3, needMonthlyJt: 13, fundNeededJt: 3900, months: 36 });
  });

  it('P19.44-T2 AC-3 sudah ada = dana pensiun + the investment assets (an empty one 0) — never properti, tabungan or the dana darurat; the deposito only while it is not moved to the dana darurat', () => {
    const assets: FnaAnswers['assets'] = [
      { type: 'deposit', amountMinor: 50 * JT, debtMinor: null }, { type: 'mutual_fund', amountMinor: 30 * JT, debtMinor: null },
      { type: 'bonds', amountMinor: 20 * JT, debtMinor: null }, { type: 'stocks', amountMinor: 10 * JT, debtMinor: null },
      { type: 'crypto', amountMinor: 5 * JT, debtMinor: null }, { type: 'gold', amountMinor: null, debtMinor: null },
      { type: 'other', amountMinor: 3 * JT, debtMinor: null }, { type: 'savings', amountMinor: 40 * JT, debtMinor: null },
      { type: 'property', amountMinor: 900 * JT, debtMinor: 200 * JT },
    ];
    const full = analyse({ ...KARTIKA, assets, emergency: { savedMinor: 80 * JT } }, DEFAULT_PLAN, NO_RATES, P);
    expect(full.pension).toMatchObject({ assetsJt: 118, hasJt: 178 });
    // The deposito covers the dana darurat's gap: it is not counted.
    expect(analyse({ ...KARTIKA, assets, emergency: { savedMinor: 30 * JT } }, DEFAULT_PLAN, NO_RATES, P).pension.assetsJt).toBe(68);
    // *Pakai aset*: properti less its sisa utang, and tabungan.
    expect(full.pension.useAssets!.assetsJt).toBe(740);
  });

  it('P19.44-T2 AC-3 Ubah biaya hidup moves the pension need too: Tangga 4, 60 and hidup 8 jt → +20 jt', () => {
    const s = analyse(KARTIKA, plan({ target: 4, livingMinor: 8 * JT, retireAge: 60 }), MOCKUP_RATES, P).strategy;
    expect(s.rows.at(-1)).toEqual({ key: 'pension', jt: 6.9 });
    expect(s).toMatchObject({ requiredJt: 35, addJt: 20 });
  });

  it('P19.44-T2 AC-5 the retired path: no retirement age asked, no 12-month minimum, Alur uang’s ideal living = today’s', () => {
    const r = analyse(withClient(KARTIKA, { job: 'retired', age: 66 }), DEFAULT_PLAN, NO_RATES, P);
    expect(r.pension).toMatchObject({ retired: true, months: 0, monthlyJt: 0 });
    expect(r.flow.idealLivingJt).toBe(10);
    expect(lifeStageOf(withClient(KARTIKA, { job: 'retired' }).client, 55)).toBe('retired');
  });

  it('P19.44-T3 AC-4 Langkah 0 when only the cicilan is over 30%: no minus, the KPR’s tenor down to 30%, Dana darurat awal 1 bulan', () => {
    const a: FnaAnswers = { ...KARTIKA, emergency: { savedMinor: 8 * JT }, cashflow: { ...KARTIKA.cashflow, livingMinor: 5 * JT, installments: { ...NO_INSTALLMENTS, mortgage: { amountMinor: 6 * JT, debtMinor: 864 * JT } } } };
    const r = analyse(a, DEFAULT_PLAN, NO_RATES, P);
    expect(r.cashflow).toMatchObject({ spareJt: 4, installmentPct: 40 });
    expect(r.cashflow.fix).toEqual({ minus: false, maxInstallmentJt: 4.5, minSpareJt: 1.5, options: [{ kind: 'extend', type: 'mortgage', effectJt: 1.5 }] });
    expect(r.steps.slice(0, 2).map((s) => s.kind)).toEqual(['cashflow', 'starter']);
  });

  it('P19.44-T3 AC-3 the extra goes to the nearest goal still short, then the next, then the pension; the first year’s premiums first when chosen', () => {
    const a: FnaAnswers = {
      ...KARTIKA, emergency: { savedMinor: 300 * JT }, assets: [],
      goals: [
        { type: 'education', label: null, targetMinor: 300 * JT, years: 8, savedMinor: 200 * JT, loan: null },
        { type: 'house', label: null, targetMinor: 120 * JT, years: 2, savedMinor: 0, loan: null },
      ],
    };
    // 300 − 39 = 261: rumah (2 th) takes 120, pendidikan (8 th) 100, the pension the last 41.
    const r = analyse(a, plan({}, {}, 'goals'), MOCKUP_RATES, P);
    expect(r.goals.goals.map((g) => g.movedJt)).toEqual([100, 120]);
    expect(r.pension.movedJt).toBe(41);
    const prem = analyse(a, plan({}, {}, 'protection'), MOCKUP_RATES, P);
    // 5,9 × 12 = 70,8 to the first year's premiums: Proteksi's need is 0 that year; the 190,2 left go to the goals.
    expect(prem.move!.options.find((o) => o.to === 'protection')).toMatchObject({ amountJt: 70.8, beforeJt: 5.9, afterJt: 0 });
    expect(prem.flow.needsJt[1]).toBe(0);
    expect(prem.goals.goals.map((g) => g.movedJt)).toEqual([70.2, 120]);
  });

  it('P19.44-T4 AC-1 the cicilan per type: the total worked out; an empty row 0; one still running at the retirement age adds to the pension need', () => {
    const a: FnaAnswers = { ...KARTIKA, cashflow: { ...KARTIKA.cashflow, installments: { ...NO_INSTALLMENTS, mortgage: { amountMinor: 3 * JT, debtMinor: 540 * JT }, card: { amountMinor: null, debtMinor: null } } } };
    const r = analyse(a, DEFAULT_PLAN, NO_RATES, P);
    expect(r.cashflow.installmentJt).toBe(3);
    expect(r.pension).toMatchObject({ installmentsAfterJt: 3, needMonthlyJt: 13, fundNeededJt: 3900 });
  });

  it('P19.44-T4 AC-2 the KPR without credit life cover, with tanggungan: c = hidup setahun ÷ (7% − 3%) + the sisa utang KPR of the cicilan row (R6); only *Sudah* leaves it out', () => {
    const debt: FnaAnswers = KARTIKA;
    const life = (a: FnaAnswers) => analyse(a, DEFAULT_PLAN, MOCKUP_RATES, P).protection.layers.find((l) => l.key === 'life')!;
    expect(life({ ...debt, cashflow: { ...debt.cashflow, creditCover: 'no' } })).toMatchObject({ coverJt: 3432, mortgageJt: 432 });
    expect(life({ ...debt, cashflow: { ...debt.cashflow, creditCover: 'yes' } })).toMatchObject({ coverJt: 3000, mortgageJt: 0 });
    expect(life({ ...debt, cashflow: { ...debt.cashflow, creditCover: 'unknown' } }).coverJt).toBe(3432);
    expect(life(withClient({ ...debt, cashflow: { ...debt.cashflow, creditCover: 'no' } }, { dependants: false }))).toMatchObject({ state: 'not_needed', mortgageJt: 432 });
  });

  it('P19.44-T4 AC-3 b is 5 × penghasilan setahun for everyone — no target from spending (G4 dropped)', () => {
    const single = analyse(PROFILES.stefan.answers, DEFAULT_PLAN, NO_RATES, P);
    expect(single.protection.layers[1].coverJt).toBe(8400);
  });

  it('P19.44-T4 AC-5 a goal bought with a new KPR: the standard monthly payment at the patokan’s 8%, and the cicilan after buying against 30%', () => {
    expect(loanMonthlyJt(2000, 15, 8)).toBeCloseTo(19.11, 2);
    expect(loanMonthlyJt(120, 10, 0)).toBe(1);
    const a: FnaAnswers = { ...PROFILES.stefan.answers, goals: [{ ...PROFILES.stefan.answers.goals[0], loan: { amountMinor: 2000 * JT, years: 15, ratePct: null } }] };
    const r = analyse(a, DEFAULT_PLAN, NO_RATES, P);
    expect(r.goals.goals[0].loan).toEqual({ amountJt: 2000, years: 15, ratePct: 8, monthlyJt: 19.1, afterPct: 42, over: true });
    expect(analyse(a, DEFAULT_PLAN, NO_RATES, { ...P, mortgageRatePct: 6 }).goals.goals[0].loan!.ratePct).toBe(6);
  });

  it('P19.44-T6 AC-7 the pension’s monthly saving: the annuity at the real return; zero once enough; flat at 0% real', () => {
    expect(pensionMonthlyJt(3000, 60, 156, 7, 4)).toBeCloseTo(15.28, 2);
    expect(pensionMonthlyJt(100, 200, 120, 7, 4)).toBe(0);
    expect(pensionMonthlyJt(1200, 0, 120, 4, 4)).toBe(10);
    expect(fillInOrder(2, [3.2, 3.5, 0])).toEqual([2, 0, 0]);
  });
});

/** **The Kalkulator below zero** (P19.44-T3 AC-5; P0-7). */
describe('P19.44-T3 AC-5 the Kalkulator’s real sisa', () => {
  it('never clamped to 0 for display: −1 jt, nothing divided, minus', () => {
    const k = allocationOf(null, { ...EMPTY_ALLOCATION, incomeMinor: 12 * JT, livingMinor: 8 * JT, installmentMinor: 5 * JT }, NO_RATES, P);
    expect(k).toMatchObject({ spareJt: -1, minus: true, dividedJt: 0, leftJt: 0 });
  });

  it('alone, no layer is priced from a table and none is covered: the a premium typed is the need', () => {
    const k = allocationOf(null, { ...EMPTY_ALLOCATION, incomeMinor: 15 * JT, livingMinor: 10 * JT, installmentMinor: 3 * JT, healthPremiumMinor: 1 * JT }, NO_RATES, P);
    expect(k.rows[1].needJt).toBe(1);
    expect(k.layers.map((l) => l.status)).toEqual(['none', 'none', 'none']);
  });
});

/** **A saved analysis from before P0 still opens** (P19.44 *Saved analyses*; ADR-0304 §6; migration 0087). */
describe('P19.44 an analysis saved before P0', () => {
  const legacy = {
    client: { age: 42, gender: 'female', smoker: false, married: true, children: 2, selfEmployed: false },
    cashflow: { incomeMinor: 15 * JT, livingMinor: 10 * JT, installmentMinor: 3 * JT },
    emergency: { savedMinor: 40 * JT }, protection: { health: true, income: false, life: false },
    goals: [{ type: 'education', label: null, targetMinor: 300 * JT, years: 8, savedMinor: 25 * JT }],
    assets: [{ type: 'deposit', amountMinor: 50 * JT }], pension: { retireAge: 55, fundMinor: 60 * JT }, legacy: { prepared: false },
  } as unknown as FnaAnswers;

  it('is read in P0’s shape: Karyawan, tanggungan by its default, the one cicilan as Lainnya, no loans — its age as saved', () => {
    const a = normaliseAnswers(legacy);
    expect(a.client).toEqual({ age: 42, gender: 'female', smoker: false, married: true, children: 2, job: 'employee', dependants: true });
    expect(a.cashflow.installments.other).toEqual({ amountMinor: 3 * JT, debtMinor: null });
    expect(a.cashflow.creditCover).toBeNull();
    expect(a.goals[0].loan).toBeNull();
    expect(a.assets[0].debtMinor).toBeNull();
    expect(a.pension.incomeMinor).toBe(0);
    expect(normaliseAnswers({ ...legacy, client: { ...legacy.client, selfEmployed: true } } as never).client.job).toBe('self_employed');
    expect(normalisePlan({ strategy: DEFAULT_PLAN.strategy, allocation: EMPTY_ALLOCATION } as never).emergencyMove).toBeNull();
  });

  it('opens: analyse reads it, proteksi 5,9 by today’s rules and the cicilan 3 jt as before', () => {
    const r = analyse(legacy, { strategy: DEFAULT_PLAN.strategy, allocation: EMPTY_ALLOCATION } as never, MOCKUP_RATES, P);
    expect(r.cashflow).toMatchObject({ installmentJt: 3, spareJt: 2 });
    expect(r.protection.needJt).toBe(5.9);
    expect(r.pension.months).toBe(168);
  });

  it('a P0 answer passes unchanged', () => {
    expect(normaliseAnswers(KARTIKA)).toEqual(KARTIKA);
  });
});

/** **The premium of a santunan, through the calculation's estimate mode** (OD-575; P0-10 point 5). */
describe('premiumForCover and priceCover', () => {
  const prucinta = { ...MOCKUP_RATES.life!, columns: [
    { coverMinor: 250 * JT, monthlyMinor: 0.385 * JT }, { coverMinor: 1000 * JT, monthlyMinor: 1.232 * JT }, { coverMinor: 2500 * JT, monthlyMinor: 2.695 * JT },
  ] };
  it('the column at or below, scaled, half up to Rp 1.000; above the largest column flagged', () => {
    expect(premiumForCover(prucinta, 1800)).toBeCloseTo(2.218, 4);
    expect(priceCover(prucinta, 1800)!.aboveTable).toBe(false);
    expect(priceCover(prucinta, 3000)!.aboveTable).toBe(true);
    expect(premiumForCover(null, 100)).toBeNull();
    expect(premiumForCover(prucinta, 0)).toBe(0);
  });

  it('a layer no table prices reads null — the analysis never invents a premium', () => {
    const none: FnaRates = { ...NO_RATES };
    expect(analyse(KARTIKA, DEFAULT_PLAN, none, P).protection.layers.map((l) => l.premiumJt)).toEqual([null, null, null]);
  });
});
