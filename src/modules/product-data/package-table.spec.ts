import { delimiterOf, parseCsv } from '@/modules/production/production-csv';
import {
  derivedPremium, diffOf, kindOf, namesMatch, questionsOf, readPackage, rulesFromAnswers, samplesOf, sortTerms,
  summaryOf, termOf, withPayTermYears, type PackageRead, type PackageRules,
} from './package-table';
import { rawFromRows } from './rate-file';
import { quote, type QuoteTable } from './premium-quote';

/**
 * **P19.37-T2 AC-1 — the package's long format and each table's quirks** (ADR-0296 §3, §5), pinned with real rows of
 * the eight tables (`revisions/2026-11-26-Proposal/rate-tables/*.csv`, agency-made, not official — OD-498).
 */
const HEADER = 'product,variant,currency,gender,smoker,age_next_birthday,up,plan,premium_term_years,frequency,premium_idr,source_file,page';

function read(lines: string[]): PackageRead {
  const text = [HEADER, ...lines].join('\n');
  const records = parseCsv(text, delimiterOf(text));
  const out = readPackage(rawFromRows(records.map((r) => r.cells), records.map((r) => r.line))!);
  if ('missing' in out) throw new Error(`missing ${out.missing.join()}`);
  return out;
}

const rp = (rupiah: number) => rupiah * 100;
const JT = 1_000_000;

/** PRUCinta, a man of 36 (page 4, non-smoker; page 3, smoker) and a woman of 30 (page 2). */
const PRUCINTA = [
  'PRUCinta,,IDR,L,N,36,250000000,,,bulanan,310000,TABEL PREMI PRUCINTA.pdf,4',
  'PRUCinta,,IDR,L,N,36,500000000,,,bulanan,558000,TABEL PREMI PRUCINTA.pdf,4',
  'PRUCinta,,IDR,L,N,36,1000000000,,,bulanan,992000,TABEL PREMI PRUCINTA.pdf,4',
  'PRUCinta,,IDR,L,N,36,2500000000,,,bulanan,2170000,TABEL PREMI PRUCINTA.pdf,4',
  'PRUCinta,,IDR,L,N,36,250000000,,,tahunan,3410000,TABEL PREMI PRUCINTA.pdf,4',
  'PRUCinta,,IDR,L,N,36,500000000,,,tahunan,6138000,TABEL PREMI PRUCINTA.pdf,4',
  'PRUCinta,,IDR,L,N,36,1000000000,,,tahunan,10912000,TABEL PREMI PRUCINTA.pdf,4',
  'PRUCinta,,IDR,L,N,36,2500000000,,,tahunan,23870000,TABEL PREMI PRUCINTA.pdf,4',
  'PRUCinta,,IDR,L,Y,36,250000000,,,bulanan,310000,TABEL PREMI PRUCINTA.pdf,3',
  'PRUCinta,,IDR,L,Y,36,500000000,,,bulanan,558000,TABEL PREMI PRUCINTA.pdf,3',
  'PRUCinta,,IDR,L,Y,36,1000000000,,,bulanan,992000,TABEL PREMI PRUCINTA.pdf,3',
  'PRUCinta,,IDR,L,Y,36,2500000000,,,bulanan,2170000,TABEL PREMI PRUCINTA.pdf,3',
  'PRUCinta,,IDR,L,Y,36,250000000,,,tahunan,3410000,TABEL PREMI PRUCINTA.pdf,3',
  'PRUCinta,,IDR,L,Y,36,500000000,,,tahunan,6138000,TABEL PREMI PRUCINTA.pdf,3',
  'PRUCinta,,IDR,L,Y,36,1000000000,,,tahunan,10912000,TABEL PREMI PRUCINTA.pdf,3',
  'PRUCinta,,IDR,L,Y,36,2500000000,,,tahunan,23870000,TABEL PREMI PRUCINTA.pdf,3',
  'PRUCinta,,IDR,P,N,30,500000000,,,bulanan,338000,TABEL PREMI PRUCINTA.pdf,2',
  'PRUCinta,,IDR,P,N,30,1000000000,,,bulanan,600000,TABEL PREMI PRUCINTA.pdf,2',
  'PRUCinta,,IDR,P,N,30,2500000000,,,bulanan,1313000,TABEL PREMI PRUCINTA.pdf,2',
  // One of the four typos the notes list: a man of 21, 500 jt — the smoker's cheaper than the non-smoker's.
  'PRUCinta,,IDR,L,Y,21,500000000,,,bulanan,324000,TABEL PREMI PRUCINTA.pdf,3',
  'PRUCinta,,IDR,L,N,21,500000000,,,bulanan,333000,TABEL PREMI PRUCINTA.pdf,4',
];
const PCB88 = [
  'PRUCritical Benefit 88,fixed_premium_500k,IDR,P,ALL,36,159000000,,,,500000,tabel premi pcb88_1.pdf,2',
  'PRUCritical Benefit 88,fixed_premium_500k,IDR,L,ALL,36,144000000,,,,500000,tabel premi pcb88_1.pdf,2',
  'PRUCritical Benefit 88,fixed_premium_500k,IDR,P,ALL,1,410000000,,,,500000,tabel premi pcb88_1.pdf,1',
  'PRUCritical Benefit 88,fixed_premium_500k,IDR,L,ALL,1,391000000,,,,500000,tabel premi pcb88_1.pdf,1',
];
const PRUWELL = [
  'PRUWell Medical,Konvensional,IDR,P,ALL,42,,Gold | Tanpa ownrisk,,yearly,29293000,PRUWell Medical - Tabel Premi 1 April 2026.pdf,1',
  'PRUWell Medical,Konvensional,IDR,P,ALL,42,,Gold | Dengan ownrisk,,yearly,22484000,PRUWell Medical - Tabel Premi 1 April 2026.pdf,2',
  'PRUWell Medical,Syariah,IDR,P,ALL,42,,Gold | Tanpa ownrisk,,yearly,30723000,PRUWell Medical Syariah - Tabel Kontribusi 1 April 2026.pdf,1',
  'PRUWell Medical,Syariah,IDR,P,ALL,42,,Gold | Dengan ownrisk,,yearly,23584000,PRUWell Medical Syariah - Tabel Kontribusi 1 April 2026.pdf,2',
  'PRUWell Medical,Konvensional,IDR,P,ALL,42,,Bronze A | Tanpa ownrisk,,yearly,14872000,PRUWell Medical - Tabel Premi 1 April 2026.pdf,1',
];
/** PRUHeritage 1M, a man of 30 and of 50, non-smoker: 5, 10, 15 years, *s/d usia 60* (61 − age) and *s/d usia 99*. */
const PRUHERITAGE = [
  'PRUHeritage,Essential,IDR,L,N,30,1000000000,,5,tahunan,16601000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,30,1000000000,,10,tahunan,9001000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,30,1000000000,,15,tahunan,6984000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,30,1000000000,,31,tahunan,5529000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,30,1000000000,,70,tahunan,4058000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,50,1000000000,,5,tahunan,58227000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,50,1000000000,,10,tahunan,31524000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,50,1000000000,,15,tahunan,24478000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,50,1000000000,,50,tahunan,14214000,Tabel Premi PRUHeritage 1M.pdf,1',
  // Two more ages of each term to an age, so each covers three ages (the classification's minimum).
  'PRUHeritage,Essential,IDR,L,N,31,1000000000,,30,tahunan,5700000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,31,1000000000,,69,tahunan,4100000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,31,1000000000,,5,tahunan,16900000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,31,1000000000,,10,tahunan,9200000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,31,1000000000,,15,tahunan,7100000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,32,1000000000,,29,tahunan,5900000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,32,1000000000,,68,tahunan,4200000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,32,1000000000,,5,tahunan,17200000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,32,1000000000,,10,tahunan,9400000,Tabel Premi PRUHeritage 1M.pdf,1',
  'PRUHeritage,Essential,IDR,L,N,32,1000000000,,15,tahunan,7200000,Tabel Premi PRUHeritage 1M.pdf,1',
];
const PRUANUGERAH = [
  'PRUAnugerah,,IDR,L,ALL,36,1000000000,,5,tahunan,41349000,Tabel Premi PRUAnugerah 1M.pdf,2',
  'PRUAnugerah,,IDR,L,ALL,36,1000000000,,10,tahunan,25872000,Tabel Premi PRUAnugerah 1M.pdf,2',
  'PRUAnugerah,,IDR,L,ALL,36,1000000000,,15,tahunan,20713000,Tabel Premi PRUAnugerah 1M.pdf,2',
  'PRUAnugerah,,IDR,L,ALL,36,2000000000,,10,tahunan,44352000,Tabel Premi PRUAnugerah 2M.pdf,2',
];
const PCA = [
  'PRUCritical Amanah,,IDR,L,N,36,1000000000,Basic,10,tahunan,20438000,Tabel Premi PCA.pdf,1',
  'PRUCritical Amanah,,IDR,L,N,36,1000000000,Plus,10,tahunan,36586000,Tabel Premi PCA.pdf,2',
  'PRUCritical Amanah,,IDR,L,Y,36,1000000000,Basic,10,tahunan,29722000,Tabel Premi PCA.pdf,3',
  'PRUCritical Amanah,,IDR,L,Y,36,1000000000,Plus,10,tahunan,47696000,Tabel Premi PCA.pdf,4',
];
const PRUFUTURE = [
  'PRUFuture,Basic,IDR,L,N,36,1000000000,,10,tahunan,10263000,"Tabel Premi PRUFuture Revamp Basic UP 1M.pdf",1',
  'PRUFuture,Basic,IDR,L,N,36,2000000000,,10,tahunan,17789000,"Tabel Premi PRUFuture Revamp Basic UP 2M.pdf",1',
  'PRUFuture,Waiver,IDR,L,N,36,1000000000,,10,tahunan,10700000,"Tabel Premi PRUFuture Revamp Waiver 1M.pdf",1',
  'PRUFuture,Waiver,IDR,L,N,36,10000000000,,10,tahunan,78469000,"Tabel Premi PRUFuture Revamp Waiver 10M.pdf",1',
];

const NO_RULES: PackageRules = { frequencies: { monthly: null, quarterly: null, semiannual: null }, payTermYears: null, fixedPremiumFrequency: null };
const ELEVEN = { divideBy: 11 };

/** A read table, its rules answered, as the calculation reads it. */
function table(r: PackageRead, rules: PackageRules = NO_RULES): QuoteTable {
  // As *Terapkan* writes it: a term given at upload on every row, and the summary read again.
  const rows = withPayTermYears(r.rows, rules.payTermYears);
  return { id: 'v1', version: 1, effectiveFrom: '2026-11-26', summary: summaryOf(r.kind, rows), rules, rows };
}

describe('the package format, read (P19.37-T2 AC-1)', () => {
  it('refuses a file without the package columns, naming them', () => {
    const records = parseCsv('Usia;Jenis kelamin;Tarif per 1.000 UP\n30;L;12,5', ';');
    const out = readPackage(rawFromRows(records.map((r) => r.cells))!);
    expect(out).toEqual({ missing: expect.arrayContaining(['product', 'premium_idr', 'up']) });
  });

  it('reads PRUCinta: UP options, monthly and annual priced, no pay term, smoker rates the non-smoker\'s', () => {
    const r = read(PRUCINTA);
    expect(r.kind).toBe('up_options');
    expect(r.problemCount).toBe(0);
    expect(r.summary.ups).toEqual([rp(250 * JT), rp(500 * JT), rp(1000 * JT), rp(2500 * JT)]);
    expect(r.summary.frequencies).toEqual(['monthly', 'annual']);
    expect(r.findings.termsMissing).toBe(true);
    // 1 of 9 cells compared differs — the typo at 21 — so the upload asks.
    expect(r.findings.smoker).toEqual({ compared: 9, differing: 1 });
    const keys = questionsOf(r, { name: 'PRUCinta', code: 'PRUCINTA' }).map((q) => q.key);
    expect(keys).toEqual(['payTerm', 'quarterly', 'semiannual']);
  });

  it('asks the smoker question when at most 2% of the smoker cells differ (PRUCinta: 4 of 564)', () => {
    const q = questionsOf({ kind: 'up_options', products: ['PRUCinta'], findings: {
      termsMissing: false, toAgeTerms: [], annualRows: false, direct: ['monthly'], frequencyBlank: false,
      smoker: { compared: 564, differing: 4 },
    } }, { name: 'PRUCinta', code: 'PRUCINTA' });
    expect(q.map((x) => x.key)).toEqual(['smokerSame']);
    expect(q[0].facts).toEqual({ differing: 4, compared: 564 });
  });

  it('reads PCB88 as inverted: one premium, the UP by age and gender; frequency and term not stated', () => {
    const r = read(PCB88);
    expect(r.kind).toBe('fixed_premium');
    expect(r.summary.fixedPremiumMinor).toBe(rp(500_000));
    expect(r.summary.ups).toEqual([]);
    expect(r.findings.frequencyBlank).toBe(true);
    expect(questionsOf(r, { name: 'PRUCritical Benefit 88', code: 'PRUCRITICAL_BENEFIT_88' }).map((q) => q.key))
      .toEqual(['payTerm', 'fixedPremiumFrequency']);
  });

  it('reads PRUWell Medical: plans with their ownrisk option, Konvensional and Syariah, `yearly` as annual', () => {
    const r = read(PRUWELL);
    expect(r.kind).toBe('plans');
    expect(r.summary.variants).toEqual(['Konvensional', 'Syariah']);
    expect(r.summary.plans).toEqual(['Gold', 'Bronze A']);
    expect(r.summary.options).toEqual(['Tanpa ownrisk', 'Dengan ownrisk']);
    expect(r.summary.frequencies).toEqual(['annual']);
    expect(r.summary.smokerRated).toBe(false);
    // No pay term in the file either: asked, and *Kosongkan* is an answer.
    expect(questionsOf(r, { name: 'PRUWell Medical', code: 'PRUWELL_MEDICAL' }).map((q) => q.key))
      .toEqual(['payTerm', 'monthly', 'quarterly', 'semiannual']);
  });

  it('reads PRUHeritage\'s terms to an age: 61 − age is s/d usia 60, 100 − age is s/d usia 99', () => {
    const r = read(PRUHERITAGE);
    expect(r.problemCount).toBe(0);
    expect(r.summary.terms).toEqual(['5', '10', '15', 'to60', 'to99']);
    expect(r.findings.toAgeTerms).toEqual([60, 99]);
    const at30 = r.rows.filter((x) => x.age === 30).map((x) => [x.payTerm, x.premiumMinor / 100]);
    expect(at30).toEqual([['5', 16_601_000], ['10', 9_001_000], ['15', 6_984_000], ['to60', 5_529_000], ['to99', 4_058_000]]);
    expect(r.rows.find((x) => x.age === 50 && x.payTerm === 'to99')?.premiumMinor).toBe(rp(14_214_000));
  });

  it('lists a term it cannot read, a bad cell and a duplicate, with the row', () => {
    const r = read([
      'PRUAnugerah,,IDR,L,ALL,36,1000000000,,10,tahunan,25872000,x,1',
      'PRUAnugerah,,IDR,L,ALL,36,1000000000,,10,tahunan,25872000,x,1',
      'PRUAnugerah,,IDR,X,ALL,36,1000000000,,10,tahunan,1,x,1',
      'PRUAnugerah,,IDR,L,ALL,36,1000000000,,10,tahunan,abc,x,1',
    ]);
    expect(r.problems.map((p) => [p.row, p.reason])).toEqual([[4, 'gender'], [5, 'number'], [3, 'duplicate']]);
  });

  it('refuses two products in one file', () => {
    const r = read([PRUANUGERAH[0], PCA[0]]);
    expect(r.problems.some((p) => p.reason === 'products')).toBe(true);
  });

  it('names a product the file calls differently, and matches one that contains the file\'s name', () => {
    expect(namesMatch('PRUHeritage', { name: 'PRUHeritage Syariah', code: 'PRUHERITAGE_SYARIAH' })).toBe(true);
    expect(namesMatch('PRUCritical Amanah', { name: 'PRUCritical Amanah', code: 'PRUCRITICAL_AMANAH' })).toBe(true);
    expect(namesMatch('PRUCinta', { name: 'PRUWell Medical', code: 'PRUWELL_MEDICAL' })).toBe(false);
    expect(questionsOf(read(PCA), { name: 'PRUWell Medical', code: 'PRUWELL_MEDICAL' })[0])
      .toEqual({ key: 'productName', facts: { file: 'PRUCritical Amanah' } });
  });

  it('orders terms: years, then to an age; and reads a key back', () => {
    expect(sortTerms(['to99', '15', 'to60', '5', '10'])).toEqual(['5', '10', '15', 'to60', 'to99']);
    expect(termOf('to60')).toEqual({ years: null, toAge: 60 });
    expect(termOf('10')).toEqual({ years: 10, toAge: null });
  });

  it('tells the kinds apart', () => {
    expect(kindOf(read(PRUFUTURE).rows)).toBe('up_options');
    expect(kindOf(read(PCA).rows)).toBe('plans');
    expect(kindOf(read(PCB88).rows)).toBe('fixed_premium');
  });
});

describe('the answers (P19.37-T1 AC-3: asks what the file lacks)', () => {
  const r = read(PRUCINTA);
  const questions = questionsOf(r, { name: 'PRUCinta', code: 'PRUCINTA' });

  it('turns answers into the version\'s rules: 10 th, 3 and 6 bulan left empty', () => {
    expect(rulesFromAnswers(questions, { payTerm: 10, quarterly: 'none', semiannual: 'none' })).toEqual({
      rules: { frequencies: { monthly: null, quarterly: null, semiannual: null }, payTermYears: 10, fixedPremiumFrequency: null },
    });
  });

  it('refuses a question left open, an answer it does not take, and a declined confirmation', () => {
    expect(rulesFromAnswers(questions, { payTerm: 10, quarterly: 'none' })).toEqual({ fault: { key: 'semiannual', reason: 'unanswered' } });
    expect(rulesFromAnswers(questions, { payTerm: 0, quarterly: 'none', semiannual: 'none' })).toEqual({ fault: { key: 'payTerm', reason: 'invalid' } });
    expect(rulesFromAnswers(questions, { payTerm: 10, quarterly: { divideBy: 0 }, semiannual: 'none' }))
      .toEqual({ fault: { key: 'quarterly', reason: 'invalid' } });
    expect(rulesFromAnswers([{ key: 'smokerSame', facts: {} }], { smokerSame: 'no' }))
      .toEqual({ fault: { key: 'smokerSame', reason: 'declined' } });
  });

  it('takes ÷ 11 and a factor', () => {
    const q = questionsOf(read(PRUWELL), { name: 'PRUWell Medical', code: 'X' });
    expect(rulesFromAnswers(q, { payTerm: 'none', monthly: ELEVEN, quarterly: { factor: 0.27 }, semiannual: 'none' })).toEqual({
      rules: { frequencies: { monthly: ELEVEN, quarterly: { factor: 0.27 }, semiannual: null }, payTermYears: null, fixedPremiumFrequency: null },
    });
  });
});

describe('a Cara bayar from the annual premium (Bulanan = tahunan ÷ 11 where stated)', () => {
  it('divides exactly where the notes say every cell divides by 11', () => {
    expect(derivedPremium(rp(25_872_000), ELEVEN, 100)).toBe(rp(2_352_000));
    expect(derivedPremium(rp(29_293_000), ELEVEN, 100)).toBe(rp(2_663_000));
  });

  it('rounds half up to Rp1 otherwise, and multiplies by a factor', () => {
    expect(derivedPremium(rp(10_000_000), { divideBy: 3 }, 100)).toBe(rp(3_333_333));
    expect(derivedPremium(rp(10_000_000), { factor: 0.27 }, 100)).toBe(rp(2_700_000));
    expect(derivedPremium(rp(5), { divideBy: 2 }, 100)).toBe(rp(3));
  });
});

describe('the calculation (ADR-0296 §5; R3)', () => {
  it('PRUCinta, a man of 36: the premium per Rp1 jt differs between 250 jt and 2,5 M — never interpolated', () => {
    const t = table(read(PRUCINTA), { ...NO_RULES, payTermYears: 10 });
    const at = (up: number) => quote(t, { age: 36, gender: 'male', smoker: false, upMinor: rp(up), payTerm: '10', frequency: 'monthly' });
    expect(at(250 * JT).premiumMinor).toBe(rp(310_000));
    expect(at(2500 * JT).premiumMinor).toBe(rp(2_170_000));
    expect(rp(310_000) / 250).not.toBe(rp(2_170_000) / 2500);
    expect(at(500 * JT)).toMatchObject({ state: 'ok', premiumMinor: rp(558_000), annualPremiumMinor: rp(6_138_000), payTerm: '10' });
    const between = at(750 * JT);
    expect(between).toMatchObject({ state: 'up_not_in_table', missing: 'up', premiumMinor: null });
  });

  it('PRUCinta greys 3 and 6 bulan and every term but the one given at upload', () => {
    const r = quote(table(read(PRUCINTA), { ...NO_RULES, payTermYears: 10 }), {
      age: 36, gender: 'male', smoker: false, upMinor: rp(500 * JT), frequency: 'annual',
    });
    expect(r.premiumMinor).toBe(rp(6_138_000));
    expect(r.choices.frequencies).toEqual([
      { value: 'monthly', available: true }, { value: 'quarterly', available: false },
      { value: 'semiannual', available: false }, { value: 'annual', available: true },
    ]);
    expect(r.choices.payTerms.map((t) => [t.key, t.available])).toEqual([['5', false], ['10', true], ['15', false], ['20', false]]);
  });

  it('PRUCinta, a woman of 30: 250 jt is greyed below her minimum age', () => {
    const t = table(read(PRUCINTA), { ...NO_RULES, payTermYears: 10 });
    const r = quote(t, { age: 30, gender: 'female', smoker: false, upMinor: rp(250 * JT), frequency: 'monthly' });
    expect(r.state).toBe('combination_missing');
    expect(r.choices.ups.map((u) => u.available)).toEqual([false, true, true, true]);
  });

  it('Case 7: a smoker on a table whose smoker rates are the non-smoker\'s pays the same', () => {
    const t = table(read(PRUCINTA), { ...NO_RULES, payTermYears: 10 });
    const ask = (smoker: boolean) => quote(t, { age: 36, gender: 'male', smoker, upMinor: rp(500 * JT), frequency: 'monthly' }).premiumMinor;
    expect(ask(true)).toBe(ask(false));
  });

  it('PCB88 (inverted): the UP the fixed Rp 500.000 buys, by age and gender; another UP has no premium', () => {
    const t = table(read(PCB88));
    const woman = quote(t, { age: 36, gender: 'female' });
    expect(woman).toMatchObject({ state: 'ok', kind: 'fixed_premium', premiumMinor: rp(500_000), upMinor: rp(159 * JT), frequency: null });
    expect(woman.choices.frequencies.every((f) => !f.available)).toBe(true);
    expect(quote(t, { age: 36, gender: 'male' }).upMinor).toBe(rp(144 * JT));
    expect(quote(t, { age: 36, gender: 'male', upMinor: rp(300 * JT) })).toMatchObject({
      state: 'up_not_in_table', premiumMinor: null, upMinor: rp(144 * JT),
    });
    expect(quote(t, { age: 36, gender: 'male', frequency: 'monthly' }).state).toBe('frequency_unavailable');
    const stated = table(read(PCB88), { ...NO_RULES, fixedPremiumFrequency: 'monthly' });
    expect(quote(stated, { age: 36, gender: 'male', frequency: 'monthly' }).state).toBe('ok');
  });

  it('PRUWell Medical: the plan and ownrisk, Konvensional or Syariah, monthly = annual ÷ 11 once answered', () => {
    const t = table(read(PRUWELL), { ...NO_RULES, frequencies: { monthly: ELEVEN, quarterly: null, semiannual: null } });
    const gold = quote(t, { variant: 'Konvensional', plan: 'Gold', option: 'Tanpa ownrisk', age: 42, gender: 'female', frequency: 'monthly' });
    expect(gold).toMatchObject({ state: 'ok', premiumMinor: rp(2_663_000), annualPremiumMinor: rp(29_293_000), derivedBy: ELEVEN, upMinor: null });
    const syariah = quote(t, { variant: 'Syariah', plan: 'Gold', option: 'Dengan ownrisk', age: 42, gender: 'female', frequency: 'annual' });
    expect(syariah.premiumMinor).toBe(rp(23_584_000));
    const open = quote(t, { age: 42, gender: 'female', frequency: 'annual' });
    expect(open).toMatchObject({ state: 'needs_choice', missing: 'variant' });
    expect(open.choices.plans.map((p) => p.value)).toEqual(['Gold', 'Bronze A']);
    // Without a rule, Bulanan is greyed — never an assumed ÷ 11 or ÷ 12.
    const plain = quote(table(read(PRUWELL)), { variant: 'Syariah', plan: 'Gold', option: 'Tanpa ownrisk', age: 42, gender: 'female', frequency: 'monthly' });
    expect(plain).toMatchObject({ state: 'frequency_unavailable', premiumMinor: null });
  });

  it('PRUAnugerah: 2 M, 10 th, monthly = Rp 44.352.000 ÷ 11', () => {
    const t = table(read(PRUANUGERAH), { ...NO_RULES, frequencies: { monthly: ELEVEN, quarterly: null, semiannual: null } });
    const r = quote(t, { age: 36, gender: 'male', smoker: true, upMinor: rp(2000 * JT), payTerm: '10', frequency: 'monthly' });
    expect(r).toMatchObject({ state: 'ok', premiumMinor: rp(4_032_000), smokerRated: false });
    expect(r.choices.payTerms.map((x) => [x.key, x.available])).toEqual([['5', false], ['10', true], ['15', false], ['20', false]]);
  });

  it('PCA: Basic or Plus, the one UP chosen for the agent, the smoker rate', () => {
    const t = table(read(PCA));
    expect(quote(t, { plan: 'Plus', age: 36, gender: 'male', smoker: true, payTerm: '10', frequency: 'annual' }))
      .toMatchObject({ state: 'ok', premiumMinor: rp(47_696_000), upMinor: rp(1000 * JT) });
    expect(quote(t, { plan: 'Basic', age: 36, gender: 'male', smoker: false, payTerm: '10', frequency: 'annual' }).premiumMinor)
      .toBe(rp(20_438_000));
  });

  it('PRUFuture: Waiver has 10 M, Basic has not', () => {
    const t = table(read(PRUFUTURE));
    const basic = quote(t, { variant: 'Basic', age: 36, gender: 'male', smoker: false, upMinor: rp(10_000 * JT), payTerm: '10', frequency: 'annual' });
    expect(basic.state).toBe('combination_missing');
    expect(basic.choices.ups.find((u) => u.value === rp(10_000 * JT))?.available).toBe(false);
    expect(quote(t, { variant: 'Waiver', age: 36, gender: 'male', smoker: false, upMinor: rp(10_000 * JT), payTerm: '10', frequency: 'annual' }).premiumMinor)
      .toBe(rp(78_469_000));
  });

  it('PRUHeritage: s/d usia 60 is a term like the others; a term the table lacks is greyed', () => {
    const t = table(read(PRUHERITAGE));
    const r = quote(t, { variant: 'Essential', age: 30, gender: 'male', smoker: false, upMinor: rp(1000 * JT), payTerm: 'to60', frequency: 'annual' });
    expect(r.premiumMinor).toBe(rp(5_529_000));
    expect(r.choices.payTerms.map((x) => x.key)).toEqual(['5', '10', '15', '20', 'to60', 'to99']);
    expect(quote(t, { age: 30, gender: 'male', smoker: false, upMinor: rp(1000 * JT), payTerm: '20', frequency: 'annual' }).state)
      .toBe('term_unavailable');
  });

  it('an age outside the table', () => {
    expect(quote(table(read(PCA)), { plan: 'Basic', age: 70, gender: 'male', payTerm: '10', frequency: 'annual' }).state).toBe('age_outside');
  });
});

describe('lama → baru (P19.37-T1 AC-3)', () => {
  it('reads the stop motion\'s two lines from the new table, and the old premium for the same cell', () => {
    const r = read(PRUCINTA);
    const older = read(PRUCINTA.map((l) => l.replace(',558000,', ',550000,')));
    const lines = samplesOf(r.rows, older.rows, r.summary);
    expect(lines[0]).toMatchObject({ gender: 'male', age: 36, upMinor: rp(500 * JT), frequency: 'monthly', oldMinor: rp(550_000), newMinor: rp(558_000) });
    expect(diffOf(older.rows, r.rows)).toEqual({ same: 19, changed: 2, added: 0, removed: 0 });
  });

  it('says nothing old where there is no old version', () => {
    const r = read(PRUWELL);
    expect(samplesOf(r.rows, null, r.summary)).toEqual([
      expect.objectContaining({ gender: 'female', age: 42, variant: 'Konvensional', plan: 'Gold', option: 'Tanpa ownrisk', frequency: 'annual', oldMinor: null, newMinor: rp(29_293_000) }),
    ]);
  });
});
