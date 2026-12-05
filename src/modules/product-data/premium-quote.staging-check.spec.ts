import { PACKAGE_2026_12_02, packageFile } from './package-2026-12-02';
import {
  questionsOf, readPackage, rulesFromAnswers, sortTerms, termKeyOfYears, withPayTermYears, type PackageRead,
} from './package-table';
import { columnFor, estimateFromColumns, quote, scaledPremium, type QuoteRequest, type QuoteTable } from './premium-quote';
import { readTable } from './rate-table.service';

const rp = (rupiah: number) => rupiah * 100;
const JT = 1_000_000;

/**
 * **One file as `apply` leaves it** — read, its questions answered with the tabel-premi README's answers, the pay term a
 * file without one is sold with written on its rows — so the calculation below reads exactly what the importer stores.
 */
const tables = new Map<string, QuoteTable>();
async function tableOf(file: string): Promise<QuoteTable> {
  const held = tables.get(file);
  if (held) return held;
  const entry = PACKAGE_2026_12_02.find((e) => e.file === file)!;
  const buffer = packageFile(entry);
  const { raw } = await readTable({ buffer, originalname: file, size: buffer.length });
  const read = readPackage(raw) as PackageRead;
  const checked = rulesFromAnswers(questionsOf(read, { name: entry.productName, code: entry.productCode }), entry.answers);
  if ('fault' in checked) throw new Error(`${file}: ${JSON.stringify(checked.fault)}`);
  const { rules } = checked;
  const rows = withPayTermYears(read.rows, rules.payTermYears);
  const summary = rules.payTermYears === null ? read.summary : { ...read.summary, terms: sortTerms([...read.summary.terms, termKeyOfYears(rules.payTermYears)]) };
  const table = { id: file, version: 1, effectiveFrom: '2026-12-02', summary, rules, rows };
  tables.set(file, table);
  return table;
}

/** Rina, the demo agent of the staging check: a man of 36, not a smoker. */
const RINA: QuoteRequest = { age: 36, gender: 'male', smoker: false };
const price = async (file: string, req: Partial<QuoteRequest>) => quote(await tableOf(file), { ...RINA, ...req });

/**
 * **P19.42-T1 — the one premium calculation, against the 2 December files** (ADR-0302 §1; the tabel-premi README,
 * *Staging check, 2 Dec 2026* and *Check after loading*; OD-612, OD-613). Each row of the staging check is a unit test
 * of the calculation against the CSV, the monthly premium the annual ÷ 11 rounded half up to Rp 1.000 where the file
 * prints none; 3- and 6-monthly are not available and never Rp 0; outside the table is a clear *not available* state.
 */
describe('P19.42-T1 the one premium calculation, on the 2 Dec tables', () => {
  it('P19.42-T2 AC-2 reads each file whole: the README’s price counts, the split PRUWell files with their byte-order mark', async () => {
    for (const entry of PACKAGE_2026_12_02) expect([entry.file, (await tableOf(entry.file)).summary.rows]).toEqual([entry.file, entry.prices]);
    expect((await tableOf('pruwell-medical-syariah.csv')).summary.variants).toEqual(['Syariah']);
    expect((await tableOf('pruwell-medical-konvensional.csv')).summary.variants).toEqual(['Konvensional']);
  });

  describe('P19.42-T1 AC-5 the staging check of 2 December, pinned (Rina, a man of 36, not a smoker)', () => {
    it('P19.42-T1 AC-5 PRUFuture Basic · 10 th · 1 M — Rp 10.263.000 a year, Rp 933.000 a month', async () => {
      const ask = { variant: 'Basic', upMinor: rp(1000 * JT), payTerm: '10' };
      expect(await price('prufuture.csv', { ...ask, frequency: 'annual' })).toMatchObject({ state: 'ok', premiumMinor: rp(10_263_000) });
      expect(await price('prufuture.csv', { ...ask, frequency: 'monthly' })).toMatchObject({ state: 'ok', premiumMinor: rp(933_000), derivedBy: { divideBy: 11 } });
    });

    it('P19.42-T1 AC-5 PRUFuture Basic · 5 th · 1 M monthly — Rp 1.796.000 (19.759.000 ÷ 11 = 1.796.273, OD-612)', async () => {
      const r = await price('prufuture.csv', { variant: 'Basic', upMinor: rp(1000 * JT), payTerm: '5', frequency: 'monthly' });
      expect(r).toMatchObject({ state: 'ok', premiumMinor: rp(1_796_000), annualPremiumMinor: rp(19_759_000) });
    });

    it('P19.42-T1 AC-5 PRUCinta 1 M — Rp 992.000 a month (printed), Rp 10.912.000 a year; 250 jt — Rp 3.410.000 a year', async () => {
      expect(await price('prucinta.csv', { upMinor: rp(1000 * JT), frequency: 'monthly' })).toMatchObject({ state: 'ok', premiumMinor: rp(992_000), derivedBy: null, payTerm: '10' });
      expect(await price('prucinta.csv', { upMinor: rp(1000 * JT), frequency: 'annual' })).toMatchObject({ state: 'ok', premiumMinor: rp(10_912_000) });
      expect(await price('prucinta.csv', { upMinor: rp(250 * JT), frequency: 'annual' })).toMatchObject({ state: 'ok', premiumMinor: rp(3_410_000) });
    });

    it('P19.42-T1 AC-5 PRUHeritage Syariah s/d usia 99 · 1 M — Rp 5.552.000 a year, Rp 505.000 a month (504.727, OD-612, OD-613)', async () => {
      const ask = { variant: 'Essential', upMinor: rp(1000 * JT), payTerm: 'to99' };
      expect(await price('pruheritage.csv', { ...ask, frequency: 'annual' })).toMatchObject({ state: 'ok', premiumMinor: rp(5_552_000) });
      expect(await price('pruheritage.csv', { ...ask, frequency: 'monthly' })).toMatchObject({ state: 'ok', premiumMinor: rp(505_000) });
    });

    it('P19.42-T1 AC-5 PRUAnugerah 1 M — 10 th Rp 25.872.000, 5 th Rp 41.349.000 a year', async () => {
      expect(await price('pruanugerah.csv', { upMinor: rp(1000 * JT), payTerm: '10', frequency: 'annual' })).toMatchObject({ premiumMinor: rp(25_872_000) });
      expect(await price('pruanugerah.csv', { upMinor: rp(1000 * JT), payTerm: '5', frequency: 'annual' })).toMatchObject({ premiumMinor: rp(41_349_000) });
    });

    it('P19.42-T1 AC-5 PRUCritical Amanah 10 th — Basic Rp 20.438.000, Plus Rp 36.586.000 a year', async () => {
      expect(await price('pca.csv', { plan: 'Basic', payTerm: '10', frequency: 'annual' })).toMatchObject({ state: 'ok', premiumMinor: rp(20_438_000) });
      expect(await price('pca.csv', { plan: 'Plus', payTerm: '10', frequency: 'annual' })).toMatchObject({ state: 'ok', premiumMinor: rp(36_586_000) });
    });

    it('P19.42-T1 AC-5 PRUWell Medical Gold — tanpa ownrisk Rp 21.241.000, dengan ownrisk Rp 16.313.000 a year, Rp 1.483.000 a month', async () => {
      const gold = { plan: 'Gold' };
      expect(await price('pruwell-medical-konvensional.csv', { ...gold, option: 'Tanpa ownrisk', frequency: 'annual' })).toMatchObject({ state: 'ok', premiumMinor: rp(21_241_000) });
      expect(await price('pruwell-medical-konvensional.csv', { ...gold, option: 'Dengan ownrisk', frequency: 'annual' })).toMatchObject({ state: 'ok', premiumMinor: rp(16_313_000) });
      expect(await price('pruwell-medical-konvensional.csv', { ...gold, option: 'Dengan ownrisk', frequency: 'monthly' })).toMatchObject({ state: 'ok', premiumMinor: rp(1_483_000) });
    });

    it('P19.42-T1 AC-5 the prototype’s sample is the CSV’s row: PRUCinta, 36, 500 jt — Rp 6.138.000 a year, Rp 558.000 a month', async () => {
      expect(await price('prucinta.csv', { upMinor: rp(500 * JT), frequency: 'annual' })).toMatchObject({ premiumMinor: rp(6_138_000) });
      expect(await price('prucinta.csv', { upMinor: rp(500 * JT), frequency: 'monthly' })).toMatchObject({ premiumMinor: rp(558_000) });
    });
  });

  it('P19.42-T1 AC-2 every derived monthly premium is the annual ÷ 11 half up to Rp 1.000, on every file that derives one', async () => {
    for (const entry of PACKAGE_2026_12_02.filter((e) => e.file !== 'prucinta.csv')) {
      const t = await tableOf(entry.file);
      const row = t.rows.find((r) => r.age === 36 && r.gender === 'male' && r.smoker !== true && r.frequency === null)!;
      const req = { variant: row.variant, plan: row.plan, option: row.option, upMinor: row.upMinor, payTerm: row.payTerm };
      const monthly = quote(t, { ...RINA, ...req, frequency: 'monthly' });
      expect([entry.file, monthly.state, monthly.premiumMinor]).toEqual([entry.file, 'ok', Math.round(row.premiumMinor / 11 / 100_000) * 100_000]);
      expect(monthly.premiumMinor! % rp(1000)).toBe(0);
    }
  });

  it('P19.42-T1 AC-3 3- and 6-monthly are not available on all seven: greyed, frequency_unavailable, never Rp 0', async () => {
    for (const entry of PACKAGE_2026_12_02) {
      const t = await tableOf(entry.file);
      const row = t.rows.find((r) => r.age === 36 && r.gender === 'male' && r.smoker !== true)!;
      const req = { ...RINA, variant: row.variant, plan: row.plan, option: row.option, upMinor: row.upMinor, payTerm: row.payTerm };
      for (const frequency of ['quarterly', 'semiannual'] as const) {
        const r = quote(t, { ...req, frequency });
        expect([entry.file, frequency, r.state, r.premiumMinor]).toEqual([entry.file, frequency, 'frequency_unavailable', null]);
        expect(r.choices.frequencies.find((f) => f.value === frequency)!.available).toBe(false);
      }
    }
  });

  it('P19.42-T1 AC-3 keeps greying an option the table lacks — PRUFuture Basic 10 M, 20 th', async () => {
    const r = await price('prufuture.csv', { variant: 'Basic', upMinor: rp(1000 * JT), payTerm: '10', frequency: 'annual' });
    expect(r.choices.payTerms.find((t) => t.key === '20')!.available).toBe(false);
    expect(r.choices.ups.find((u) => u.value === rp(10_000 * JT))?.available ?? false).toBe(false);
  });

  it('P19.42-T1 AC-4 outside the table is one clear state, never an error, a blank number or Rp 0 — PRUCinta, a woman of 25, 250 jt', async () => {
    const r = await price('prucinta.csv', { gender: 'female', age: 25, upMinor: rp(250 * JT), frequency: 'annual' });
    expect(r.state).toBe('combination_missing');
    expect(r.premiumMinor).toBeNull();
    expect((await price('prucinta.csv', { age: 80, upMinor: rp(250 * JT), frequency: 'annual' })).state).toBe('age_outside');
    expect((await price('prucinta.csv', { upMinor: rp(300 * JT), frequency: 'annual' })).state).toBe('up_not_in_table');
  });

  it('P19.42-T2 AC-4 a table with no term offers no Masa bayar at all (PRUWell Medical, PRUWell Medical Syariah); one to an age its ages', async () => {
    for (const file of ['pruwell-medical-konvensional.csv', 'pruwell-medical-syariah.csv']) {
      const r = await price(file, { plan: 'Gold', option: 'Tanpa ownrisk', frequency: 'annual' });
      expect([file, r.state, r.payTerm, r.choices.payTerms]).toEqual([file, 'ok', null, []]);
    }
    const heritage = await price('pruheritage.csv', { variant: 'Essential', upMinor: rp(1000 * JT), frequency: 'annual' });
    expect(heritage.choices.payTerms.map((t) => t.key)).toEqual(['5', '10', '15', '20', 'to60', 'to99']);
    expect(heritage.choices.payTerms.filter((t) => t.toAge !== null).map((t) => t.toAge)).toEqual([60, 99]);
  });

  describe('P19.42-T1 AC-1 the santunan estimate: a mode of the same calculation, flagged, which Proposal never asks for', () => {
    it('P19.42-T1 AC-1 an exact column is the exact premium, no estimate', async () => {
      const r = await price('prucinta.csv', { coverMinor: rp(500 * JT), frequency: 'monthly' });
      expect(r).toMatchObject({ state: 'ok', premiumMinor: rp(558_000), upMinor: rp(500 * JT), estimate: null });
    });

    it('P19.42-T1 AC-1 between two columns: the one below, scaled to the santunan, half up to Rp 1.000 (OD-575)', async () => {
      // 1,8 M takes the 1 M column's Rp 992.000 a month: × 1,8 = Rp 1.785.600 → Rp 1.786.000.
      const r = await price('prucinta.csv', { coverMinor: rp(1800 * JT), frequency: 'monthly' });
      expect(r).toMatchObject({ state: 'ok', premiumMinor: rp(1_786_000), upMinor: rp(1000 * JT), estimate: { coverMinor: rp(1800 * JT), columnMinor: rp(1000 * JT), aboveTable: false } });
    });

    it('P19.42-T1 AC-1 below the smallest column takes the smallest; past the largest is flagged aboveTable (P0-10 point 5)', async () => {
      const below = await price('prucinta.csv', { coverMinor: rp(125 * JT), frequency: 'monthly' });
      expect(below).toMatchObject({ premiumMinor: rp(155_000), estimate: { columnMinor: rp(250 * JT), aboveTable: false } });
      const above = await price('prucinta.csv', { coverMinor: rp(5000 * JT), frequency: 'monthly' });
      expect(above).toMatchObject({ premiumMinor: rp(4_340_000), estimate: { columnMinor: rp(2500 * JT), aboveTable: true } });
    });

    it('P19.42-T1 AC-1 a UP sent wins over a santunan: Proposal’s exact answer never becomes an estimate', async () => {
      expect(await price('prucinta.csv', { upMinor: rp(500 * JT), coverMinor: rp(1800 * JT), frequency: 'monthly' })).toMatchObject({ premiumMinor: rp(558_000), estimate: null });
    });

    it('P19.42-T1 AC-1 the estimate over columns read already agrees with the calculation’s own mode', async () => {
      const columns = [{ coverMinor: rp(250 * JT), monthlyMinor: rp(310_000) }, { coverMinor: rp(1000 * JT), monthlyMinor: rp(992_000) }];
      expect(estimateFromColumns(columns, rp(1800 * JT))).toEqual({ premiumMinor: rp(1_786_000), estimate: { coverMinor: rp(1800 * JT), columnMinor: rp(1000 * JT), aboveTable: true } });
      expect(estimateFromColumns(columns, rp(1000 * JT))).toEqual({ premiumMinor: rp(992_000), estimate: null });
      expect(estimateFromColumns([], rp(1000 * JT))).toBeNull();
      expect(columnFor([rp(500 * JT), rp(250 * JT)], rp(400 * JT))).toEqual({ columnMinor: rp(250 * JT), aboveTable: false });
      expect(scaledPremium(rp(1000), rp(3), rp(2), 100)).toBe(rp(667));
    });
  });
});
