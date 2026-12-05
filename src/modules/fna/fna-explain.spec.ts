import { readerIn } from '@/common/i18n/reader';
import { FNA, FNA_PATOKAN_DEFAULTS } from '@/domain/constants/fna';
import { KARTIKA, MOCKUP_RATES, PROFILES, realRatesFor } from '../../../test/fna';
import { explain, explainAllocation, fig, renderWhy, rpM } from './fna-explain';
import { allocationOf, analyse, DEFAULT_PLAN, EMPTY_ALLOCATION, NO_RATES, type FnaAnswers } from './fna.formulas';

const P = FNA_PATOKAN_DEFAULTS;
const JT = FNA.JT_MINOR;
const ID = readerIn('id');
const EN = readerIn('en');
const whyOf = (a: FnaAnswers, rates = MOCKUP_RATES, p = P, plan = DEFAULT_PLAN) => {
  const an = analyse(a, plan, rates, p);
  return renderWhy({ ...explain(a, an, p), ...explainAllocation(an.allocation, p) }, ID);
};

/**
 * **P19.44-T5 AC-3 — ⓘ *Cara hitung*, written by the server** (P0-8 (2 Dec) *Text pattern*, *Settings*; E1; ADR-0304
 * §7): the formula in words with the client's numbers, then the table; a patokan with its current value. The spec's
 * three texts are pinned word for word; the profile check's *Tooltip text (ⓘ)* by the numbers that are P0's.
 */
describe('P19.44-T5 AC-3 the Cara hitung texts', () => {
  const k = whyOf(KARTIKA);

  it('the spec’s Temuan 4 Pensiun, word for word', () => {
    expect(k['finding.pension']).toBe('Biaya hidup Rp 10 jt × 12 × 25 th = Rp 3,0 M (maks 70% gaji). Dikurangi dana pensiun + aset investasi Rp 60 jt.');
  });

  it('the spec’s Premi b, word for word', () => {
    expect(k['premium.income']).toBe('Tabel premi PRUCritical Amanah · wanita 43 th (ulang tahun berikut) · tidak merokok · bayar 10 th · Rp 540 jt. Perkiraan, bukan penawaran.');
  });

  it('the spec’s Alur uang Proteksi, word for word', () => {
    expect(k['flow.protection']).toBe('Butuh = premi lapisan yang belum ada: b 1,3 + c 2,2 = Rp 3,5 jt. Ideal: sisa Rp 4,5 jt − dana darurat 3,2 = Rp 1,3 jt untuk proteksi.');
  });

  it('the stop motion’s other texts: Temuan 0, 1, 3, the Alur uang rows, Strategi, the receipt’s line 8, the santunan', () => {
    expect(k['finding.cashflow']).toBe('Penghasilan Rp 15 jt − hidup Rp 10 jt − cicilan Rp 3 jt = Rp 2 jt (13%). Patokan 10–20%.');
    expect(k['finding.emergency']).toBe('Target 6 bulan (keluarga, karyawan) × biaya Rp 13 jt (hidup 10 + cicilan 3) = Rp 78 jt. Ada Rp 40 jt.');
    expect(k['finding.goals']).toBe('Pendidikan (300 − 25) ÷ 96 bln = 2,9 + rumah 500 ÷ 60 bln = 8,3 → Rp 11,2 jt/bln. Bisa disisihkan Rp 2 jt.');
    expect(k['flow.emergency']).toBe('Kurang Rp 38 jt dicicil 12 bulan. Sekarang: seluruh sisa Rp 2 jt masuk sini.');
    expect(k['flow.goals']).toBe('Pendidikan 2,9 + rumah 8,3 jt per bulan. Belum ada sisa untuk tujuan.');
    expect(k['flow.pension']).toBe('Biaya hidup 10 jt × 12 × 25 = Rp 3,0 M − Rp 60 jt, dicicil 13 tahun, hasil 7% − inflasi 4%.');
    expect(k.strategy).toBe('Biaya hidup + cicilan + kebutuhan tangga 1 sampai tangga yang dipilih − penghasilan sekarang Rp 15 jt. Ketuk kotak untuk rincian.');
    expect(k['pension.invest']).toBe('Kurang Rp 2,94 M dikumpulkan selama 156 bulan dengan hasil 7% − inflasi 4% = 3% per tahun di atas inflasi. Angka nilai hari ini.');
    expect(k['cover.income']).toBe('Santunan 3 × penghasilan setahun (15 jt × 12 = 180 jt) = Rp 540 jt.');
    expect(k['cover.life']).toBe('Santunan 10 × penghasilan setahun (180 jt) = Rp 1,8 M.');
    expect(k['calc.goals']).toBe('Tiap tujuan: (butuh − sudah ada) ÷ (tahun × 12). Dijumlah.');
    expect(k['calc.pension']).toBe('Biaya hidup × 12 × 25 (maks 70% gaji) − dana pensiun & aset investasi, dicicil sampai usia 55, hasil 7% − inflasi 4%.');
    expect(k['calc.protection']).toBe('Premi lapisan yang belum ada (b Penghasilan + c Jiwa). Kesehatan sudah ada, tidak dihitung.');
  });

  it('P19.44-T4 AC-3 the ⓘ on Dana yang perlu: ×25 = aman diambil 4% per tahun', () => {
    expect(k['pension.fund']).toBe('×25 = aman diambil 4% per tahun. Pensiun lebih awal butuh dana lebih besar.');
  });

  it('a patokan in the words carries its current value: a changed setting changes the explanation', () => {
    const changed = whyOf(KARTIKA, MOCKUP_RATES, { ...P, pensionYears: 30, pensionIncomePct: 60, investReturnPct: 8 });
    expect(changed['finding.pension']).toContain('× 30 th');
    expect(changed['finding.pension']).toContain('(maks 60% gaji)');
    expect(changed['pension.fund']).toContain('aman diambil 3,3% per tahun');
    expect(changed['flow.pension']).toContain('hasil 8% − inflasi 4%');
  });

  it('every calculated number the screens draw has one: the Temuan, the Alur uang rows, the Langkah, the santunan and premiums, line 8, the Kalkulator', () => {
    for (const key of ['finding.cashflow', 'finding.emergency', 'finding.protection', 'finding.goals', 'finding.pension', 'flow.living', 'flow.emergency',
      'flow.protection', 'flow.goals', 'flow.pension', 'strategy', 'strategy.pension', 'step.emergency', 'step.protection', 'step.pension', 'cover.income', 'cover.life',
      'premium.health', 'premium.income', 'premium.life', 'pension.need', 'pension.fund', 'pension.has', 'pension.invest', 'calc.emergency',
      'calc.protection', 'calc.goals', 'calc.pension']) {
      expect([key, typeof k[key] === 'string' && k[key].length > 10]).toEqual([key, true]);
    }
  });

  it('written for the reader: English words and figures for an English reader', () => {
    const an = analyse(KARTIKA, DEFAULT_PLAN, MOCKUP_RATES, P);
    const en = renderWhy(explain(KARTIKA, an, P), EN);
    expect(en['finding.pension']).toBe('Living costs Rp 10 jt × 12 × 25 yrs = Rp 3.0 M (max 70% of pay). Less retirement fund + investment assets Rp 60 jt.');
    expect(en['premium.income']).toContain('female 43 (next birthday) · non-smoker · 10-year term');
  });
});

/** **The profile check's *Tooltip text (ⓘ)*, where its numbers are P0's** (`fna-profile-check-2026-12-02.md`). */
describe('P19.44-T5 AC-3 the profile check’s tooltip numbers', () => {
  it('RINA: Kurang Rp 11,5 jt — target 3 bulan × Rp 4,5 jt (hidup 4 + cicilan 0,5) = Rp 13,5 jt, ada Rp 2 jt; santunan b 3 × (6 × 12 = 72 jt) = Rp 216 jt; pensiun 4 jt × 12 × 25 = Rp 1,2 M', async () => {
    const w = whyOf(PROFILES.rina.answers, await realRatesFor(PROFILES.rina.answers));
    expect(w['finding.emergency']).toBe('Target 3 bulan (lajang, karyawan) × biaya Rp 4,5 jt (hidup 4 + cicilan 0,5) = Rp 13,5 jt. Ada Rp 2 jt.');
    expect(w['cover.income']).toBe('Santunan 3 × penghasilan setahun (6 jt × 12 = 72 jt) = Rp 216 jt.');
    expect(w['premium.income']).toContain('PRUCritical Amanah · wanita 26 th (ulang tahun berikut) · tidak merokok · bayar 10 th');
    expect(w['finding.pension']).toBe('Biaya hidup Rp 4 jt × 12 × 25 th = Rp 1,2 M (maks 70% gaji). Dikurangi dana pensiun + aset investasi Rp 5 jt.');
    expect(w['finding.protection']).toContain('c Jiwa belum perlu: belum ada yang bergantung pada penghasilan.');
  });

  it('BUDI: Cicilan Rp 5 jt ÷ Rp 12 jt = 42%, batas aman 30% = Rp 3,6 jt; Dana darurat awal 1 bulan = Rp 13 jt, then 6 bulan = Rp 78 jt; Premi b · pria 35 th · merokok', async () => {
    const w = whyOf(PROFILES.budi.answers, await realRatesFor(PROFILES.budi.answers));
    expect(w['step.cashflow']).toBe('Cicilan Rp 5 jt ÷ penghasilan Rp 12 jt = 42%. Batas aman 30% = Rp 3,6 jt. Sisa −Rp 1 jt; target sisa ≥ 10% = Rp 1,2 jt.');
    expect(w['step.starter']).toBe('1 bulan biaya (hidup 8 + cicilan 5) = Rp 13 jt. Setelah proteksi aman, lanjut sampai 6 bulan = Rp 78 jt.');
    expect(w['premium.income']).toContain('pria 35 th (ulang tahun berikut) · merokok · bayar 10 th · Rp 432 jt');
    expect(w['finding.cashflow']).toContain('= −Rp 1 jt (−8%)');
  });

  it('PAK HENDRA: 9 bulan × Rp 12 jt; pensiun 12 jt × 12 × 25 = Rp 3,6 M', async () => {
    const w = whyOf(PROFILES.hendra.answers, await realRatesFor(PROFILES.hendra.answers));
    expect(w['finding.emergency']).toBe('Target 9 bulan (wiraswasta, penghasilan tidak tetap) × biaya Rp 12 jt (hidup 12 + cicilan 0) = Rp 108 jt. Ada Rp 60 jt.');
    expect(w['flow.pension']).toContain('Biaya hidup 12 jt × 12 × 25 = Rp 3,6 M');
  });

  it('IBU MARGARETHA: Sudah ada = dana pensiun Rp 600 jt + deposito 500 + reksa dana 300 + saham 200; properti and dana darurat not counted', async () => {
    const w = whyOf(PROFILES.margaretha.answers, await realRatesFor(PROFILES.margaretha.answers));
    expect(w['pension.has']).toBe('Dana pensiun Rp 600 jt + deposito 500 + reksa dana 300 + saham 200. Properti dan dana darurat tidak dihitung.');
    expect(w['finding.pension']).toContain('Rp 4,5 M');
  });

  it('PAK SLAMET: Penghasilan pensiun Rp 7 jt ≥ biaya hidup Rp 6,5 jt; b and c of a retiree', async () => {
    const w = whyOf(PROFILES.slamet.answers, await realRatesFor(PROFILES.slamet.answers));
    expect(w['finding.pension']).toBe('Penghasilan pensiun Rp 7 jt ≥ biaya hidup Rp 6,5 jt.');
    expect(w['finding.protection']).toContain('Sudah pensiun: b tidak perlu, c opsional.');
    expect(w['premium.income']).toBe('Tidak ada tabel premi untuk umur 64 th (ulang tahun berikut) di produk perusahaan.');
    const short = whyOf({ ...PROFILES.slamet.answers, pension: { ...PROFILES.slamet.answers.pension, incomeMinor: 5 * JT } }, NO_RATES);
    expect(short['finding.pension']).toContain('≈ 8 tahun → sampai usia ±72');
  });

  it('IBU DEWI: Lebih Rp 72 jt — ada Rp 150 jt − target 6 bulan × Rp 13 jt (hidup 11 + cicilan 2) = Rp 78 jt; Premi b · wanita 39 th · Rp 720 jt', async () => {
    const w = whyOf(PROFILES.dewi.answers, await realRatesFor(PROFILES.dewi.answers));
    expect(w['finding.emergency']).toBe('Ada Rp 150 jt − target 6 bulan × Rp 13 jt (hidup 11 + cicilan 2) = Rp 78 jt.');
    expect(w['step.extra']).toBe('Ada Rp 150 jt − target 6 bulan Rp 78 jt = lebih Rp 72 jt. Per bulan: Rp 1,9 jt → Rp 1,3 jt.');
    expect(w['premium.income']).toContain('wanita 39 th (ulang tahun berikut) · tidak merokok · bayar 10 th · Rp 720 jt');
  });

  it('STEFAN: b above the table — ± perkiraan, perlu cek underwriting', async () => {
    const w = whyOf(PROFILES.stefan.answers, await realRatesFor(PROFILES.stefan.answers), P, PROFILES.stefan.plan);
    expect(w['premium.income']).toBe('Tabel premi PRUCritical Amanah · pria 31 th (ulang tahun berikut) · merokok · bayar 10 th · Rp 5,04 M. Di atas tabel: ± perkiraan, perlu cek underwriting. Perkiraan, bukan penawaran.');
    expect(w['cover.income']).toBe('Santunan 3 × penghasilan setahun (140 jt × 12 = 1.680 jt) = Rp 5,04 M.');
  });

  it('the Kalkulator alone still explains its butuh', () => {
    const k = allocationOf(null, { ...EMPTY_ALLOCATION, incomeMinor: 15 * JT, livingMinor: 10 * JT, installmentMinor: 3 * JT }, NO_RATES, P);
    const w = renderWhy(explainAllocation(k, P), ID);
    expect(w['calc.emergency']).toBe('Kurang dana darurat Rp 78 jt ÷ 12 bulan.');
  });
});

describe('the figures', () => {
  it('0,1 jt, the Indonesian marks, a true minus; M with one or two decimals', () => {
    expect([fig(3.25, 'id'), fig(1800, 'id'), fig(-1, 'id'), fig(3.2, 'en')]).toEqual(['3,3', '1.800', '−1', '3.2']);
    expect([rpM(3000, 'id'), rpM(2940, 'id'), rpM(5040, 'id'), rpM(540, 'id'), rpM(3000, 'en')]).toEqual(['Rp 3,0 M', 'Rp 2,94 M', 'Rp 5,04 M', 'Rp 540 jt', 'Rp 3.0 M']);
  });
});
