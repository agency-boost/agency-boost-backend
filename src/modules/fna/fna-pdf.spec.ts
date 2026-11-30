import { FNA, FNA_PATOKAN_DEFAULTS } from '@/domain/constants/fna';
import { KARTIKA, MOCKUP_RATES } from '../../../test/fna';
import { readPdf } from '../../../test/pdf-text';
import { FnaPdfBuilder } from './fna-pdf.builder';
import { FNA_DENSITIES, fnaFileName, goalsShown, type FnaPdfModel } from './fna-pdf.layout';
import { analyse, DEFAULT_PLAN, type FnaAnswers, type FnaGoal } from './fna.formulas';

const JT = FNA.JT_MINOR;
const CREATED = new Date('2026-11-27T03:00:00Z');

function model(answers: FnaAnswers, over: Partial<FnaPdfModel> = {}): FnaPdfModel {
  return {
    kpmName: 'BSD City', day: '2026-11-27', clientName: 'Ibu Kartika Dewanti',
    agent: { name: 'Rina Wulandari', phone: '0812-3456-7890' },
    answers, analysis: analyse(answers, DEFAULT_PLAN, MOCKUP_RATES, FNA_PATOKAN_DEFAULTS), patokan: FNA_PATOKAN_DEFAULTS,
    educationProduct: 'PRUFuture', ...over,
  };
}

const sixGoals: FnaGoal[] = [
  { type: 'education', label: null, targetMinor: 300 * JT, years: 8, savedMinor: 25 * JT },
  { type: 'house', label: null, targetMinor: 500 * JT, years: 5, savedMinor: 0 },
  { type: 'vehicle', label: null, targetMinor: 250 * JT, years: 3, savedMinor: 20 * JT },
  { type: 'worship', label: null, targetMinor: 80 * JT, years: 4, savedMinor: 10 * JT },
  { type: 'holiday', label: null, targetMinor: 40 * JT, years: 2, savedMinor: 0 },
  { type: 'other', label: 'Renovasi rumah orang tua di kampung halaman', targetMinor: 150 * JT, years: 6, savedMinor: 5 * JT },
];

/**
 * **P19.39-T3 AC-2 — the PDF is always exactly three A4 pages** (ADR-0298 §7; R8 *"Check page heights in a test with 1
 * goal and with 6 goals before release"*): *Ringkasan* · *Langkah berikutnya* · *Kalkulator alokasi*, KPM name only, the
 * overflow rules (top three goals, *"+n tujuan lain"*), the saran, the footer and the signatures always kept.
 */
describe('P19.39-T3 AC-2 the Financial Needs Analysis PDF', () => {
  const builder = new FnaPdfBuilder();

  it('one goal: three A4 pages, the three titles, the footer on each', async () => {
    const one = { ...KARTIKA, goals: KARTIKA.goals.slice(0, 1) };
    const built = await builder.build(model(one), CREATED);
    expect(built.pages).toBe(3);
    const read = readPdf(built.bytes);
    expect(read.pages).toHaveLength(3);
    for (const page of read.pages) expect(Math.round(page.width)).toBe(595);
    expect(read.pages[0].text).toMatch(/Financial Needs Analysis/);
    expect(read.pages[0].text).toMatch(/FOKUS SEKARANG/);
    expect(read.pages[1].text).toMatch(/Langkah berikutnya/);
    expect(read.pages[2].text).toMatch(/Kalkulator alokasi/);
    read.pages.forEach((page, i) => expect(page.text).toMatch(new RegExp(`Halaman ${i + 1} / 3`)));
  });

  it('KARTIKA’s numbers reach the page: kurang Rp 38 jt, Rp 2,9 + 8,3 = Rp 11,2 jt, Rp 3.150 jt, Tangga 4 Rp 47,9 jt, the products per layer', async () => {
    const read = readPdf((await builder.build(model(KARTIKA), CREATED)).bytes);
    const [p1, p2, p3] = read.pages.map((p) => p.text.replace(/\s+/g, ' '));
    expect(p1).toMatch(/Kurang Rp 38 jt/);
    expect(p1).toMatch(/Rp 2,9 \+ 8,3 = Rp 11,2 jt/);
    expect(p1).toMatch(/Rp 3\.150 jt/);
    expect(p1).toMatch(/Rp 17,7 jt/);
    expect(p2).toMatch(/PRUCritical Amanah/);
    expect(p2).toMatch(/PRUCinta/);
    expect(p2).toMatch(/bukan penawaran/);
    expect(p3).toMatch(/Rp 47,9 jt/);
    expect(p3).toMatch(/Kebutuhan belum tertutup/);
    expect(p3).toMatch(/RINA WULANDARI/);
    // KPM name only: the office, never an insurer's brand.
    expect(p1).toMatch(/BSD City/);
    expect(p1).not.toMatch(/Prudential/);
  });

  it('six goals: still three pages; the tables print the top three and “+3 tujuan lain”', async () => {
    const six = { ...KARTIKA, goals: sixGoals };
    const built = await builder.build(model(six, { clientName: 'Ibu Kartika Dewanti Puspitasari Wulandari Hadiningrat' }), CREATED);
    expect(built.pages).toBe(3);
    const read = readPdf(built.bytes);
    expect(read.pages).toHaveLength(3);
    expect(read.pages.map((p) => p.text.replace(/\s+/g, ' ')).join(' ')).toMatch(/\+3 tujuan lain/);
    expect(goalsShown(analyse(six, DEFAULT_PLAN, MOCKUP_RATES, FNA_PATOKAN_DEFAULTS).goals.goals).shown).toHaveLength(3);
  });

  it('everything done: page 2 says so, still three pages', async () => {
    const rich: FnaAnswers = {
      ...KARTIKA,
      cashflow: { incomeMinor: 100 * JT, livingMinor: 30 * JT, installmentMinor: 5 * JT },
      emergency: { savedMinor: 300 * JT },
      protection: { health: true, income: true, life: true },
      goals: [{ type: 'house', label: null, targetMinor: 100 * JT, years: 5, savedMinor: 100 * JT }],
      pension: { retireAge: 55, fundMinor: 60_000 * JT },
      legacy: { prepared: true },
    };
    const built = await builder.build(model(rich), CREATED);
    expect(built.pages).toBe(3);
    expect(readPdf(built.bytes).pages[1].text.replace(/\s+/g, ' ')).toMatch(/sudah terpenuhi/);
  });

  it('no density is below 10,5 px (7,9 pt) and padding below 4 px (3 pt)', () => {
    for (const d of FNA_DENSITIES) {
      expect(d.font).toBeGreaterThanOrEqual(7.875);
      expect(d.small).toBeGreaterThanOrEqual(7.875);
      expect(d.pad).toBeGreaterThanOrEqual(3);
    }
  });

  it('the file’s name: Financial-Needs-Analysis-{client}-{day}.pdf, accents off', () => {
    expect(fnaFileName('Ibu Kartika Déwanti', '2026-11-27')).toEqual({
      name: 'Financial-Needs-Analysis-Ibu-Kartika-Dewanti-2026-11-27.pdf', ascii: 'Financial-Needs-Analysis-Ibu-Kartika-Dewanti-2026-11-27.pdf',
    });
  });
});
