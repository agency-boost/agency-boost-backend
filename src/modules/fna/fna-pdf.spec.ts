import { readerIn } from '@/common/i18n/reader';
import { FNA, FNA_PATOKAN_DEFAULTS } from '@/domain/constants/fna';
import { KARTIKA, MOCKUP_RATES, PROFILES, realRatesFor } from '../../../test/fna';
import { readPdf, type PdfPage } from '../../../test/pdf-text';
import { explain, explainAllocation, renderWhy } from './fna-explain';
import { FnaPdfBuilder } from './fna-pdf.builder';
import { FNA_DENSITIES, FNA_PDF_COLOURS, fnaFileName, goalsShown, type FnaPdfModel } from './fna-pdf.layout';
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
    answers, analysis, patokan: P, educationProduct: 'PRUFuture',
    why: renderWhy({ ...explain(answers, analysis, P), ...explainAllocation(analysis.allocation, P) }, readerIn('id')),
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
      expect(b.text[2]).toMatch(/Kalkulator alokasi/);
      b.text.forEach((t, i) => expect(t).toMatch(new RegExp(`Halaman ${i + 1} / 3`)));
      expect(b.density).toBeLessThan(FNA_DENSITIES.length);
      neverOn(b);
    }
  });

  it('IBU KARTIKA (mockup rates), page 1: Umur 43, Rp 3.000 jt / 2.940 jt, Butuh 3,5 · dapat 1,3, Strategi 19,7 / 30,9 / 46,2, hemat Rp 4,7 jt, jadi Rp 5,3 jt', () => {
    const [p1] = cases.kartika.text;
    expect(p1).toMatch(/43 th · menikah/);
    expect(p1).toMatch(/2 anak/);
    expect(p1).toMatch(/FOKUS SEKARANG Tangga 1 Dana darurat · dari 5/);
    expect(p1).toMatch(/✓ Aman · sisa Rp 2 jt \/ bln/);
    expect(p1).toMatch(/6 × Rp 13 jt = Rp 78 jt/);
    expect(p1).toMatch(/Kurang Rp 38 jt/);
    expect(p1).toMatch(/Kesehatan ada; penghasilan & jiwa belum/);
    expect(p1).toMatch(/Penghasilan Rp 540 jt \(3×\), jiwa Rp 1\.800 jt \(10× gaji setahun · ada tanggungan\)/);
    expect(p1).toMatch(/Rp 2,9 \+ 8,3 = Rp 11,2 jt \/ bln · mampu Rp 2 jt/);
    expect(p1).toMatch(/Biaya hidup Rp 10 jt × 12 × 25 = Rp 3\.000 jt \(maks 70% gaji\)/);
    expect(p1).toMatch(/Kurang Rp 2\.940 jt/);
    expect(p1).toMatch(/Butuh 3,5 jt · dapat 1,3 jt dari sisa/);
    for (const [need, add] of [['19,7', '4,7'], ['30,9', '15,9'], ['46,2', '31,2']]) {
      expect(p1).toMatch(new RegExp(`Rp ${need} jt \\+Rp ${add} jt`));
    }
    expect(p1).toMatch(/Rp 4,7 jt, jadi Rp 5,3 jt/);
    expect(p1).toMatch(/Tangga 4 · Pensiun usia 55/);
    // KPM name only: the office, never an insurer's brand.
    expect(p1).toMatch(/BSD City/);
    expect(p1).not.toMatch(/Prudential/);
  });

  it('IBU KARTIKA, page 2: Total premi b + c ±Rp 3,5 jt, row a tidak dihitung, Atur rencana pensiun in P0’s order, ±Rp 15,3 jt, the ⓘ texts as Hitungan lines', () => {
    const { text: [, p2], m } = cases.kartika;
    expect(p2).toMatch(/Dana darurat · lengkapi Rp 38 jt/);
    expect(p2).toMatch(/Proteksi penghasilan & jiwa · urut a → b → c/);
    expect(p2).toMatch(/Total premi b \+ c ±Rp 3,5 jt/);
    expect(p2).toMatch(/a Kesehatan rawat inap selain BPJS PRUWell Medical · Bronze B rawat inap tidak dihitung ✓ Sudah ada/);
    expect(p2).toMatch(/±Rp 1,3 jt Mulai ini/);
    expect(p2).toMatch(/±Rp 2,2 jt Menyusul/);
    expect(p2).toMatch(/Atur rencana pensiun/);
    expect(p2).toMatch(/Perlu menabung ±Rp 15,3 jt \/ bln selama 156 bulan/);
    const order = ['Pensiun lebih lambat (usia 60) ±Rp 10,1 jt', 'Hidup pensiun lebih hemat (Rp 9 jt) ±Rp 13,7 jt', 'Pakai aset (Rp 900 jt)', 'Tambah penghasilan +Rp 15,3 jt']
      .map((x) => p2.indexOf(x));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    expect(p2).not.toMatch(/Tambah penghasilan · supaya/);
    expect(p2).toMatch(/gabungkan usia 60 \+ hidup Rp 9 jt → ±Rp 9,1 jt \/ bln/);
    // P0-8 *PDF*: the grey lines are the ⓘ texts themselves.
    for (const key of ['step.protection', 'finding.emergency', 'finding.goals', 'finding.pension']) {
      expect([key, p2.includes(m.why[key])]).toEqual([key, true]);
    }
    expect(p2).toContain(`Hitungan · ${m.why['step.protection']}`);
    expect(inColour(cases.kartika.read[1], '#6B7080')).toContain('Hitungan ·');
    expect(p2).toMatch(/PRUCritical Amanah/);
    expect(p2).toMatch(/PRUCinta/);
    expect(p2).toMatch(/perempuan 43 th, tidak merokok · bukan penawaran/);
  });

  it('IBU KARTIKA, the segitiga: one triangle in P0-9’s colours, covered a green ✓, missing b and c red', () => {
    const page = cases.kartika.read[1];
    const s = FNA_PDF_COLOURS.segitiga;
    expect(inColour(page, s.covered.text)).toMatch(/a Kesehatan ✓/);
    expect(inColour(page, s.missing.text)).toMatch(/b Penghasilan/);
    expect(inColour(page, s.missing.text)).toMatch(/\bc\b/);
    expect(page.text).toMatch(/SEGITIGA ASURANSI/);
  });

  it('IBU KARTIKA, page 3: the one protection need 3,5, belum tertutup Rp 31,2 jt, 19,7 / 30,9 / 46,2, a sudah ada (tidak dihitung), the pension’s settings and the Catatan from the patokan', () => {
    const [, , p3] = cases.kartika.text;
    expect(p3).toMatch(/Sisa untuk dibagi Rp 2 jt/);
    expect(p3).toMatch(/a Kesehatan sudah ada \(tidak dihitung\) · b Penghasilan Rp 540 jt \(±1,3\) · c Jiwa Rp 1\.800 jt \(±2,2\) Rp 3,5 jt/);
    expect(p3).toMatch(/dana Rp 3\.000 jt \(biaya hidup × 12 × 25, maks 70% gaji\) · sudah ada Rp 60 jt/);
    expect(p3).toMatch(/Dibagi Rp 2 jt dari Rp 2 jt/);
    expect(p3).toMatch(/Kebutuhan belum tertutup/);
    expect(p3).toMatch(/Rp 31,2 jt \/ bln/);
    for (const [income, add] of [['19,7', '4,7'], ['30,9', '15,9'], ['46,2', '31,2']]) expect(p3).toMatch(new RegExp(`Rp ${income} jt .*\\+${add} jt`));
    expect(p3).toMatch(/dana darurat 3× \/ 6× \/ 9× biaya bulanan \(lajang \/ keluarga \/ wiraswasta\)/);
    expect(p3).toMatch(/proteksi = premi lapisan yang belum ada, penghasilan 3× dan jiwa 10× gaji setahun, jiwa bila ada tanggungan/);
    expect(p3).toMatch(/pensiun = biaya hidup \(maks 70% gaji\) × 25 − dana & aset, hasil investasi 7%\/th dan inflasi 4%/);
    expect(p3).toMatch(/RINA WULANDARI/);
  });

  it('the Catatan and the Patokan read the patokan: a changed setting changes the page’s words', async () => {
    const changed = { ...P, emergencyMonthsSelfEmployed: 12, pensionYears: 30, investReturnPct: 8 };
    const analysis = analyse(KARTIKA, DEFAULT_PLAN, MOCKUP_RATES, changed);
    const m: FnaPdfModel = {
      ...model(KARTIKA), analysis, patokan: changed,
      why: renderWhy({ ...explain(KARTIKA, analysis, changed), ...explainAllocation(analysis.allocation, changed) }, readerIn('id')),
    };
    const b = await build(m);
    expect(b.text[0]).toMatch(/× 12 × 30 = Rp 3\.600 jt/);
    expect(b.text[2]).toMatch(/3× \/ 6× \/ 12× biaya bulanan/);
    expect(b.text[2]).toMatch(/× 30 − dana & aset, hasil investasi 8%\/th/);
  }, SLOW);

  it('IBU KARTIKA on the real 2 Dec tables: one protection number on every page (Rincian, Lihat pilihan, the Kalkulator)', () => {
    const b = cases.kartikaReal;
    const need = b.m.analysis.protection.needJt;
    const words = `${need}`.replace('.', ',');
    expect(b.text[1]).toMatch(new RegExp(`Total premi b \\+ c ±Rp ${words} jt`));
    expect(b.text[0]).toMatch(new RegExp(`Butuh ${words} jt · dapat`));
    expect(b.text[2]).toMatch(new RegExp(`\\(±2,4\\) Rp ${words} jt`));
    expect(b.text[1]).toContain(b.m.why['step.protection']);
  });

  it('BUDI 34: 0 · Alur uang in red, Minus Rp 1 jt / bln, Langkah 0 first then Dana darurat awal 1 bulan = 13 jt, the Kalkulator’s red Minus 1 jt — never Pas ✓', () => {
    const b = cases.budi;
    const [p1, p2, p3] = b.text;
    expect(p1).toMatch(/FOKUS SEKARANG 0 · Alur uang/);
    expect(inColour(b.read[0], FNA_PDF_COLOURS.red)).toMatch(/0 · Alur uang/);
    expect(p1).toMatch(/0 Alur uang Minus Rp 1 jt \/ bln/);
    expect(inColour(b.read[0], FNA_PDF_COLOURS.red)).toMatch(/Minus Rp 1 jt \/ bln/);
    expect(p2).toMatch(/0 Atur ulang cicilan & pengeluaran Minus Rp 1 jt \/ bln/);
    expect(p2.indexOf('Atur ulang cicilan')).toBeLessThan(p2.indexOf('Dana darurat awal 1 bulan'));
    expect(p2).toMatch(/1 Dana darurat awal 1 bulan Rp 5 \/ 13 jt/);
    expect(p2).toMatch(/Lunasi cicilan terkecil dulu \(kendaraan\) \+Rp 1,5 jt/);
    expect(p2).toMatch(/Perpanjang tenor \/ refinance \(KPR\) \+Rp 1,4 jt/);
    expect(p2).toMatch(/Potong 1–2 pengeluaran rutin \+Rp 2,2 jt/);
    expect(p2).toMatch(/Target: cicilan ≤ 30% dan sisa ≥ 10%\./);
    expect(p2).toContain(b.m.why['step.cashflow']);
    expect(p2).toContain(b.m.why['step.starter']);
    expect(p2).not.toMatch(/Sisihkan/);
    expect(p3).toMatch(/Sisa untuk dibagi −Rp 1 jt/);
    expect(p3).toMatch(/Dibagi Rp 0 jt dari −Rp 1 jt Minus 1 jt/);
    expect(inColour(b.read[2], FNA_PDF_COLOURS.red)).toMatch(/Minus 1 jt/);
    expect(p3).not.toMatch(/Pas ✓/);
    b.text.forEach((t) => expect(t).not.toMatch(/Kurang Rp −|Rp −/));
  });

  it('RINA 25, lajang: c Belum perlu in grey, in no premium total; no life cover of Rp 720 jt anywhere', () => {
    const b = cases.rina;
    const [p1, p2, p3] = b.text;
    expect(p1).toMatch(/jiwa belum perlu/);
    expect(p1).toMatch(/jiwa belum perlu \(tidak ada tanggungan\)/);
    expect(p2).toMatch(/c Jiwa belum ada yang bergantung pada penghasilan — — tidak dihitung Belum perlu/);
    expect(p2).toMatch(/Total premi b ±Rp 0,3 jt/);
    // The segitiga's apex: the letter alone (the PDF mockup's), in the not-needed grey (P0-9).
    expect(inColour(b.read[1], FNA_PDF_COLOURS.segitiga.notNeeded.text)).toBe('c');
    expect(inColour(b.read[1], FNA_PDF_COLOURS.segitiga.missing.text)).toBe('b Penghasilan');
    expect(p3).toMatch(/c Jiwa belum perlu/);
    b.text.forEach((t) => expect(t).not.toMatch(/720 jt/));
    expect(p2).toMatch(/±Rp 2 jt/);
  });

  it('PAK HENDRA 45, Wiraswasta: 9 × Rp 12 jt = Rp 108 jt, kurang Rp 48 jt; pensiun Rp 3.600 jt with emas counted', () => {
    const [p1, p2] = cases.hendra.text;
    expect(p1).toMatch(/9 × Rp 12 jt = Rp 108 jt/);
    expect(p1).toMatch(/Kurang Rp 48 jt/);
    expect(p1).toMatch(/Ada Rp 100 jt · pensiun usia 60/);
    expect(p1).toMatch(/= Rp 3\.600 jt/);
    expect(p2).toMatch(/Atur rencana pensiun/);
    cases.hendra.text.forEach((t) => expect(t).not.toMatch(/Rp 72 jt|23,1 jt/));
  });

  it('IBU MARGARETHA 52: Lebih Rp 110 jt and the move; Atur rencana pensiun at ±Rp 32,8 jt; never Tambah penghasilan +72,5', () => {
    const [p1, p2] = cases.margaretha.text;
    expect(p1).toMatch(/Lebih Rp 110 jt/);
    expect(p1).toMatch(/Rp 4\.500 jt/);
    expect(p2).toMatch(/Pindahkan kelebihan dana darurat Lebih Rp 110 jt/);
    expect(p2).toMatch(/Ke dana pensiun \(Rp 110 jt\)/);
    expect(p2).toMatch(/Atur rencana pensiun/);
    expect(p2).toMatch(/±Rp 32,8 jt/);
    expect(p2).toMatch(/Pensiun lebih lambat \(usia 63\) ±Rp 14,6 jt/);
    cases.margaretha.text.forEach((t) => expect(t).not.toMatch(/72,5|97,5/));
  });

  it('PAK SLAMET 63, Sudah pensiun: Penghasilan pensiun menutup biaya hidup; b Tidak perlu, c Opsional; never Pensiun di usia', () => {
    const b = cases.slamet;
    const [p1, p2, p3] = b.text;
    expect(p1).toMatch(/Penghasilan pensiun menutup biaya hidup/);
    expect(p1).toMatch(/penghasilan tidak perlu; jiwa opsional/);
    expect(p1).toMatch(/Tangga 4 · Pensiun Rp/);
    expect(p2).toMatch(/Tidak perlu/);
    expect(p2).toMatch(/Opsional/);
    expect(inColour(b.read[1], FNA_PDF_COLOURS.segitiga.notNeeded.text)).toBe('c b · tidak perlu');
    expect(inColour(b.read[1], FNA_PDF_COLOURS.segitiga.missing.text)).toBe('a Kesehatan');
    expect(p2).not.toMatch(/Atur rencana pensiun|Tambah penghasilan/);
    expect(p3).toMatch(/Sudah pensiun · tidak perlu menabung/);
    b.text.forEach((t) => {
      expect(t).not.toMatch(/Pensiun di usia/i);
      expect(t).not.toMatch(/pensiun usia/i);
      expect(t).not.toMatch(/perlu menabung ±/i);
    });
  });

  it('IBU DEWI 38: Temuan 1 Lebih Rp 72 jt; Pindahkan kelebihan dana darurat with its three choices and the tips line', () => {
    const b = cases.dewi;
    const [p1, p2] = b.text;
    expect(p1).toMatch(/Rp 150 jt · ada 11,5 dari 6 bulan/);
    expect(p1).toMatch(/Lebih Rp 72 jt/);
    expect(inColour(b.read[0], FNA_PDF_COLOURS.green)).toMatch(/Lebih Rp 72 jt/);
    expect(p2).toMatch(/1 Pindahkan kelebihan dana darurat Lebih Rp 72 jt/);
    expect(p2).toMatch(/Ke tujuan Pendidikan \(Rp 72 jt\) Rp 1,3 jt Turun dari Rp 1,9 jt/);
    expect(p2).toMatch(/Ke dana pensiun \(Rp 72 jt\) ±Rp 11,7 jt/);
    expect(p2).toMatch(/Sebagian ke premi proteksi tahun pertama/);
    expect(p2).toMatch(/Rp 72 jt ke dana pendidikan → Rp 1,9 jt jadi Rp 1,3 jt \/ bulan/);
    expect(p2).toContain('Simpan dalam bentuk yang sesuai jangka waktu tujuan (< 3 th deposito / RDPU / SBN; 3–5 th obligasi / RD pendapatan tetap; > 5 th RD saham / campuran).');
    expect(p2).toContain(b.m.why['step.extra']);
    expect(p2).toMatch(/Uang di tabungan biasa kalah dengan inflasi\./);
    b.text.forEach((t) => expect(t).not.toMatch(/Kurang Rp −|192%/));
  });

  it('STEFAN, the move applied (Pakai saran ini): marked; b ± perkiraan above the table; c Belum perlu; Semua kebutuhan tertutup ✓ with Sisa 2,4 jt', () => {
    const [p1, p2, p3] = cases.stefan.text;
    expect(p1).toMatch(/Lebih Rp 260 jt/);
    expect(p2).toMatch(/✓ Ke tujuan DP rumah kedua \(Rp 260 jt\) Rp 6,7 jt/);
    expect(p2).toMatch(/sudah dipakai — Rp 260 jt ke DP rumah kedua → Rp 13,9 jt jadi Rp 6,7 jt \/ bulan/);
    expect(p2).toMatch(/± perkiraan · di atas tabel, perlu cek underwriting/);
    expect(p2).toMatch(/±Rp 10,5 jt/);
    expect(p2).toMatch(/Belum perlu/);
    expect(p2).toMatch(/±Rp 40,4 jt/);
    expect(p3).toMatch(/Semua kebutuhan tertutup ✓/);
    expect(p3).toMatch(/Sisa 2,4 jt/);
    expect(p1).toMatch(/Tangga 4 · Pensiun usia 45 Rp 137,6 jt Sudah cukup/);
  });

  it('one goal: three A4 pages', async () => {
    const one = { ...KARTIKA, goals: KARTIKA.goals.slice(0, 1) };
    const b = await build(model(one));
    expect(b.pages).toBe(3);
    expect(b.read).toHaveLength(3);
    expect(b.text[0]).toMatch(/FOKUS SEKARANG/);
    neverOn(b);
  }, SLOW);

  it('six goals: still three pages; the tables print the top three and “+3 tujuan lain”', async () => {
    const six = { ...KARTIKA, goals: sixGoals };
    const b = await build(model(six, { clientName: 'Ibu Kartika Dewanti Puspitasari Wulandari Hadiningrat' }));
    expect(b.pages).toBe(3);
    expect(b.read).toHaveLength(3);
    expect(b.text.join(' ')).toMatch(/\+3 tujuan lain/);
    expect(goalsShown(analyse(six, DEFAULT_PLAN, MOCKUP_RATES, P).goals.goals).shown).toHaveLength(3);
    neverOn(b);
  }, SLOW);

  it('the fullest page 2 still fits: Langkah 0 with four options, the starter, three layers missing, six goals, four pension options', async () => {
    const budi = PROFILES.budi.answers;
    const fullest: FnaAnswers = {
      ...budi,
      cashflow: { ...budi.cashflow, installments: { ...budi.cashflow.installments, card: { amountMinor: 0.8 * JT, yearsLeft: null } } },
      goals: sixGoals,
      assets: [{ type: 'property', amountMinor: 500 * JT, debtMinor: 100 * JT }, { type: 'gold', amountMinor: 20 * JT, debtMinor: null }],
    };
    const b = await build(model(fullest, { rates: await realRatesFor(fullest), clientName: 'Bapak Budi Santoso Wicaksono Hadiprawiro' }));
    expect(b.m.analysis.cashflow.fix?.options).toHaveLength(4);
    expect(b.m.analysis.steps.map((x) => x.kind)).toEqual(['cashflow', 'starter', 'protection', 'goals', 'pension']);
    expect([b.pages, b.read.length]).toEqual([3, 3]);
    expect(b.text[1]).toMatch(/Lunasi kartu kredit & paylater dulu \+Rp 0,8 jt/);
    expect(b.text[1]).toMatch(/Tambah penghasilan \+Rp/);
    expect(b.text[1]).toMatch(/Saran: gabungkan usia 60/);
    expect(b.text[1]).toMatch(/bukan penawaran/);
    neverOn(b);
  }, SLOW);

  it('P19.44-T2 AC-2 no product prices the age: Tidak ada produk untuk usia ini, never a blank or a bare ±Rp 0', async () => {
    const older: FnaAnswers = { ...KARTIKA, client: { ...KARTIKA.client, age: 62 }, pension: { ...KARTIKA.pension, retireAge: 65 } };
    const b = await build(model(older, { rates: await realRatesFor(older) }));
    expect(b.m.analysis.protection.missing.map((x) => x.premiumJt)).toEqual([null, null]);
    expect(b.pages).toBe(3);
    expect(b.text[1].match(/Tidak ada produk untuk usia ini/g)).toHaveLength(2);
    expect(b.text[1]).toMatch(/Total premi b \+ c —/);
    expect(b.text[2]).toMatch(/b Penghasilan: tidak ada produk untuk usia ini/);
    neverOn(b);
  }, SLOW);

  it('everything done: page 2 says so, still three pages', async () => {
    const rich: FnaAnswers = {
      ...KARTIKA,
      cashflow: { incomeMinor: 100 * JT, livingMinor: 30 * JT, installments: { ...NO_INSTALLMENTS, other: { amountMinor: 5 * JT, yearsLeft: null } }, creditCover: null },
      emergency: { savedMinor: 220 * JT },
      protection: { health: true, income: true, life: true },
      goals: [{ type: 'house', label: null, targetMinor: 100 * JT, years: 5, savedMinor: 100 * JT, loan: null }],
      pension: { retireAge: 55, fundMinor: 60_000 * JT, incomeMinor: 0 },
      legacy: { prepared: true },
    };
    const b = await build(model(rich));
    expect(b.pages).toBe(3);
    expect(b.text[1]).toMatch(/sudah terpenuhi/);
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
