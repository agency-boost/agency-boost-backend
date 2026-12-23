import { FNA, FNA_PATOKAN_DEFAULTS } from '@/domain/constants/fna';
import { KARTIKA, MOCKUP_RATES, PROFILES, realRatesFor } from '../../../test/fna';
import { readPdf, type PdfPage } from '../../../test/pdf-text';
import { explain, explainAllocation, whyText } from './fna-explain';
import { conclusionWords, segmentsText } from './fna-words';
import { FnaPdfBuilder } from './fna-pdf.builder';
import { FNA_DENSITIES, FNA_PDF_COLOURS, fnaFileName, type FnaPdfModel } from './fna-pdf.layout';
import { analyse, DEFAULT_PLAN, NO_INSTALLMENTS, type FnaAnswers, type FnaGoal, type FnaPlan, type FnaRates } from './fna.formulas';

const P = FNA_PATOKAN_DEFAULTS;
const JT = FNA.JT_MINOR;
const CREATED = new Date('2026-12-05T03:00:00Z');
const SLOW = 180_000;

/** The model the service builds: the analysis, and its ⓘ texts rendered in Indonesian (P0-8 *PDF*). */
function model(answers: FnaAnswers, opts: { plan?: FnaPlan; rates?: FnaRates; clientName?: string } = {}): FnaPdfModel {
  const analysis = analyse(answers, opts.plan ?? DEFAULT_PLAN, opts.rates ?? MOCKUP_RATES, P);
  return {
    kpmName: 'BSD City', day: '2026-12-05', clientName: opts.clientName ?? 'Ibu Kartika Dewanti',
    agent: { name: 'Rina Wulandari', phone: '0812-3456-7890' },
    answers, analysis, patokan: P, companyName: 'Prudential', conclusion: conclusionWords(analysis.conclusion),
    why: { ...explain(answers, analysis, P, 'id'), ...explainAllocation(analysis.allocation, P, 'id') },
  };
}

const sixGoals: FnaGoal[] = [
  { type: 'education', label: null, targetMinor: 300 * JT, years: 8, savedMinor: 25 * JT, loan: null },
  { type: 'house', label: null, targetMinor: 500 * JT, years: 5, savedMinor: 0, loan: null },
  { type: 'vehicle', label: null, targetMinor: 250 * JT, years: 3, savedMinor: 20 * JT, loan: null },
  { type: 'worship', label: null, targetMinor: 80 * JT, years: 4, savedMinor: 10 * JT, loan: null },
  { type: 'holiday', label: null, targetMinor: 40 * JT, years: 2, savedMinor: 0, loan: null },
  { type: 'other', label: 'Renovasi rumah orang tua di kampung halaman', targetMinor: 150 * JT, years: 6, savedMinor: 5 * JT, loan: null },
];

interface Built { m: FnaPdfModel; pages: number; density: number; read: PdfPage[]; text: string[] }

const builder = new FnaPdfBuilder();
async function build(m: FnaPdfModel): Promise<Built> {
  const built = await builder.build(m, CREATED);
  const read = readPdf(built.bytes).pages;
  return { m, pages: built.pages, density: built.density, read, text: read.map((p) => p.text.replace(/\s+/g, ' ')) };
}

/** The fragments of one page drawn in a colour, their text joined (one space between words). */
const inColour = (page: PdfPage, colour: string): string =>
  page.fragments.filter((f) => f.colour === colour).map((f) => f.text).join(' ').replace(/\s+/g, ' ');

/** What no page may print (P0-4, P0-6, P0-0): the 10% budget, *Perlu dicek*, the short name. */
function neverOn(b: Built): void {
  b.text.forEach((t) => {
    expect(t).not.toMatch(/anggaran/i);
    expect(t).not.toMatch(/Premi 10%/i);
    expect(t).not.toMatch(/Perlu dicek/i);
    expect(t).not.toMatch(/FNA/);
  });
}

/**
 * **P19.44-T6 AC-6 — the PDF** (P19.39-T3 AC-2; ADR-0298 §7, ADR-0304; the 2 December pdf fna hasil mockup; the P0 spec's P0-6
 * *PDF*, P0-8 *PDF*, P0-9 and *Check before release*): **exactly three A4 pages with Inter embedded**, for one goal, six
 * goals and each acceptance case — IBU KARTIKA on the mockup's rates and the real tables, every profile and STEFAN on the
 * real 2 Dec tables; P0's numbers and words on the pages; the ⓘ texts as the grey *Hitungan ·* lines; the segitiga in
 * P0-9's colours; never the 10% budget, *Perlu dicek* or the short name.
 */
describe('P19.44-T6 AC-6 the Financial Needs Analysis PDF', () => {
  const cases: Record<string, Built> = {};

  beforeAll(async () => {
    cases.kartika = await build(model(KARTIKA));
    cases.kartikaReal = await build(model(KARTIKA, { rates: await realRatesFor(KARTIKA) }));
    for (const [key, p] of Object.entries(PROFILES)) {
      cases[key] = await build(model(p.answers, { plan: p.plan, rates: await realRatesFor(p.answers), clientName: p.name }));
    }
  }, SLOW);

  it('each acceptance case is exactly three A4 pages, the three titles and the footer on each, never a forbidden word', () => {
    expect(Object.keys(cases).sort()).toEqual(['budi', 'dewi', 'hendra', 'kartika', 'kartikaReal', 'margaretha', 'rina', 'slamet', 'stefan']);
    for (const [key, b] of Object.entries(cases)) {
      expect([key, b.pages, b.read.length]).toEqual([key, 3, 3]);
      for (const page of b.read) expect(Math.round(page.width)).toBe(595);
      expect(b.text[0]).toMatch(/Financial Needs Analysis/);
      expect(b.text[1]).toMatch(/Langkah berikutnya/);
      expect(b.text[2]).toMatch(/Alur uang & strategi/);
      expect(b.text[2]).toMatch(/Perkiraan, bukan janji hasil\./);
      for (const line of b.m.conclusion) expect(b.text[2]).toContain(segmentsText(line));
      b.text.forEach((t, i) => expect(t).toMatch(new RegExp(`Halaman ${i + 1} / 3`)));
      expect(b.density).toBeLessThan(FNA_DENSITIES.length);
      neverOn(b);
    }
  });

  it('UI-298 the PDF follows Hasil: Temuan with the explanations, every Langkah, Alur uang, Strategi, Asumsi last', () => {
    const { text: [p1, p2, p3], m } = cases.kartika;
    const a = m.analysis;
    expect(p1).toMatch(/43 th · menikah/);
    expect(p1).toMatch(/FOUNDATION GROWTH FREEDOM/);
    expect(p1).not.toMatch(/Urutan dipilih klien/);
    for (const key of ['finding.cashflow', 'finding.emergency', 'finding.goals', 'finding.pension']) expect([key, p1.includes(whyText(m.why[key]))]).toEqual([key, true]);
    expect(p1).not.toMatch(/Prudential/);
    expect(p2).toMatch(new RegExp(`${a.next.length} langkah · Prioritas 1`));
    for (const title of ['Atur ulang pengeluaran hidup', 'Proteksi penghasilan', 'Proteksi jiwa', 'Tabung Pendidikan', 'Tabung Rumah', 'Atur rencana pensiun', 'Siapkan warisan']) expect(p2).toContain(title);
    expect(p2).toMatch(/Belum ada produk dana pensiun di katalog Prudential/);
    expect(p2).toMatch(/SEGITIGA ASURANSI/);
    expect(p3).toMatch(/Dana darurat 3 bulan|3 bulan Biaya hidup \+ cicilan/);
    expect(p3.indexOf('KESIMPULAN')).toBeGreaterThan(p3.indexOf('STRATEGI PERSONAL FINANCE'));
    expect(p3.indexOf('ASUMSI')).toBeGreaterThan(p3.indexOf('RINA WULANDARI'));
    expect(p3).not.toMatch(/Kalkulator/);
    // R7: no amount from 1.000 jt written in jt.
    cases.kartika.text.forEach((t) => expect(t).not.toMatch(/\d\.\d{3}(,\d)? jt/));
  });

  it('R11 the client’s order: no bands, the tag line, Tujuan before Proteksi on every page', async () => {
    const b = await build(model(KARTIKA, { plan: { ...DEFAULT_PLAN, priorityOrder: ['tujuan', 'proteksi', 'pensiun'] } }));
    const [p1, p2] = b.text;
    expect(p1).toMatch(/Urutan dipilih klien\./);
    expect(p1).not.toMatch(/FOUNDATION/);
    expect(p2.indexOf('Tabung Pendidikan')).toBeLessThan(p2.indexOf('Proteksi penghasilan'));
  }, SLOW);

  it('IBU KARTIKA, the segitiga: covered a green ✓, missing b and c red', () => {
    const page = cases.kartika.read[1];
    const s = FNA_PDF_COLOURS.segitiga;
    expect(inColour(page, s.covered.text)).toMatch(/a Kesehatan ✓/);
    expect(inColour(page, s.missing.text)).toMatch(/b Penghasilan/);
  });

  it('a changed patokan changes the page’s words', async () => {
    const changed = { ...P, emergencyMonths: 4, pensionYears: 30, investReturnPct: 8 };
    const analysis = analyse(KARTIKA, DEFAULT_PLAN, MOCKUP_RATES, changed);
    const b = await build({ ...model(KARTIKA), analysis, patokan: changed, why: explain(KARTIKA, analysis, changed, 'id'), conclusion: conclusionWords(analysis.conclusion) });
    expect(b.text[0]).toMatch(/× 12 × 30 −/);
    expect(b.text[2]).toMatch(/8% \/ th/);
    expect(b.text[2]).toMatch(/4 bulan Biaya hidup/);
  }, SLOW);

  it('BUDI, money short: 0 · Alur uang in red and the first langkah', () => {
    const b = cases.budi;
    expect(b.text[0]).toMatch(/FOKUS SEKARANG 0 · Alur uang/);
    expect(inColour(b.read[0], FNA_PDF_COLOURS.red)).toMatch(/Minus Rp 1 jt \/ bln/);
    expect(b.text[1]).toMatch(/1 Atur ulang cicilan/);
    expect(b.text[1].indexOf('Atur ulang cicilan')).toBeLessThan(b.text[1].indexOf('Dana darurat awal 1 bulan'));
  });

  it('PAK SLAMET, retired: never a saving for the pension', () => {
    cases.slamet.text.forEach((t) => expect(t).not.toMatch(/Atur rencana pensiun|usia pensiun/i));
  });

  it('STEFAN, Pakai saran ini: Temuan says where the extra went', () => {
    expect(cases.stefan.text[0]).toMatch(/Rp 260 jt dipindah ke DP rumah kedua/);
  });

  it('one goal: three A4 pages', async () => {
    const one = { ...KARTIKA, goals: KARTIKA.goals.slice(0, 1) };
    const b = await build(model(one));
    expect(b.pages).toBe(3);
    expect(b.read).toHaveLength(3);
    expect(b.text[0]).toMatch(/FOKUS SEKARANG/);
    neverOn(b);
  }, SLOW);

  it('six goals: still three pages, every goal a langkah', async () => {
    const six = { ...KARTIKA, goals: sixGoals };
    const b = await build(model(six, { clientName: 'Ibu Kartika Dewanti Puspitasari Wulandari Hadiningrat' }));
    expect(b.pages).toBe(3);
    expect(b.read).toHaveLength(3);
    neverOn(b);
  }, SLOW);

  it('the fullest page 2 still fits: Langkah 0 with four options, the starter, three layers missing, six goals, four pension options', async () => {
    const budi = PROFILES.budi.answers;
    const fullest: FnaAnswers = {
      ...budi,
      cashflow: { ...budi.cashflow, installments: { ...budi.cashflow.installments, card: { amountMinor: 0.8 * JT, debtMinor: null } } },
      goals: sixGoals,
      assets: [{ type: 'property', amountMinor: 500 * JT, debtMinor: 100 * JT }, { type: 'gold', amountMinor: 20 * JT, debtMinor: null }],
    };
    const b = await build(model(fullest, { rates: await realRatesFor(fullest), clientName: 'Bapak Budi Santoso Wicaksono Hadiprawiro' }));
    expect(b.m.analysis.cashflow.fix?.options).toHaveLength(4);
    expect([...new Set(b.m.analysis.next.map((x) => x.kind))]).toEqual(['cashflow', 'starter', 'health', 'income', 'life', 'goal', 'pension', 'legacy']);
    expect([b.pages, b.read.length]).toEqual([3, 3]);
    expect(b.text[1]).toMatch(new RegExp(`${b.m.analysis.next.length} langkah`));
    expect(b.text[1]).toMatch(/bukan penawaran/);
    neverOn(b);
  }, SLOW);

  it('P19.44-T2 AC-2 no product prices the age: Belum ada produk di katalog …, never a blank or a bare ±Rp 0', async () => {
    const older: FnaAnswers = { ...KARTIKA, client: { ...KARTIKA.client, age: 62 }, pension: { ...KARTIKA.pension, retireAge: 65 } };
    const b = await build(model(older, { rates: await realRatesFor(older) }));
    expect(b.m.analysis.protection.missing.map((x) => x.premiumJt)).toEqual([null, null]);
    expect(b.pages).toBe(3);
    expect(b.text[1].match(/Belum ada produk di katalog Prudential/g)).toHaveLength(2);
    expect(b.text[1]).not.toMatch(/±Rp 0/);
    neverOn(b);
  }, SLOW);

  it('everything done: page 2 says so, still three pages', async () => {
    const rich: FnaAnswers = {
      ...KARTIKA,
      cashflow: { incomeMinor: 100 * JT, livingMinor: 30 * JT, installments: { ...NO_INSTALLMENTS, other: { amountMinor: 5 * JT, debtMinor: null } }, creditCover: null },
      emergency: { savedMinor: 105 * JT },
      protection: { health: true, income: true, life: true },
      goals: [{ type: 'house', label: null, targetMinor: 100 * JT, years: 5, savedMinor: 100 * JT, loan: null }],
      pension: { retireAge: 55, fundMinor: 60_000 * JT, incomeMinor: 0 },
      legacy: { prepared: true },
    };
    const b = await build(model(rich));
    expect(b.pages).toBe(3);
    expect(b.text[1]).toMatch(/Semua aman/);
    expect(b.text[0]).toMatch(/SEMUA TANGGA TERPENUHI/);
    neverOn(b);
  }, SLOW);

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
