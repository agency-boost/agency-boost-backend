import { FNA, FNA_PATOKAN_DEFAULTS } from '@/domain/constants/fna';
import { KARTIKA, MOCKUP_RATES } from '../../../test/fna';
import { explain, explainAllocation, fig, money, whyText } from './fna-explain';
import { allocationOf, analyse, DEFAULT_PLAN, EMPTY_ALLOCATION, NO_INSTALLMENTS, NO_RATES, type FnaAnswers } from './fna.formulas';

const P = FNA_PATOKAN_DEFAULTS;
const JT = FNA.JT_MINOR;
const parts = (w: { result: string; story: string; words: string | null; numbers: string | null }) => [w.result, w.story, w.words, w.numbers];

/** **The owner case** (the 14 Dec report): 31, lajang, 140/40/KPR 40, dana darurat 500, rumah 500 jt in 3 years, pensiun 45. */
const OWNER: FnaAnswers = {
  client: { age: 31, gender: 'male', smoker: true, married: false, children: 0, job: 'employee', dependants: false },
  cashflow: {
    incomeMinor: 140 * JT, livingMinor: 40 * JT, creditCover: null,
    installments: { ...NO_INSTALLMENTS, mortgage: { amountMinor: 40 * JT, debtMinor: 1200 * JT } },
  },
  emergency: { savedMinor: 500 * JT },
  protection: { health: true, income: false, life: false },
  goals: [{ type: 'house', label: 'DP rumah', targetMinor: 500 * JT, years: 3, savedMinor: 0, loan: null }],
  assets: [{ type: 'stocks', amountMinor: 1400 * JT, debtMinor: null }, { type: 'bonds', amountMinor: 200 * JT, debtMinor: null }],
  pension: { retireAge: 45, fundMinor: 200 * JT, incomeMinor: 0 },
  legacy: { prepared: false },
};
const whyOf = (a: FnaAnswers, plan = DEFAULT_PLAN, p = P, lang: 'id' | 'en' = 'id') => explain(a, analyse(a, plan, MOCKUP_RATES, p), p, lang);

describe('R7 every calculated number in four parts (Appendix D)', () => {
  const moved = whyOf(OWNER, { ...DEFAULT_PLAN, emergencyMove: 'goals' });

  it('case 14: Temuan Pensiun, word for word', () => {
    expect(parts(moved['finding.pension'])).toEqual([
      'Kurang Rp 10,2 M', 'Dana hidup setelah pensiun, tidak habis.', 'Biaya hidup × 12 × 25 − sudah punya', '40 jt × 12 × 25 − 1,8 M = 10,2 M',
    ]);
  });

  it('Alur uang, Tujuan and Pensiun per bulan after the move', () => {
    expect(parts(moved['finding.cashflow'])).toEqual(['Sisa Rp 60 jt/bln', 'Uang yang bisa disisihkan.', 'Penghasilan − biaya hidup − cicilan', '140 − 40 − 40 = 60 jt']);
    expect(parts(moved['flow.living'])).toEqual(['40 jt (29%)', 'Batas aman 50% penghasilan.', 'Biaya hidup ÷ penghasilan', '40 ÷ 140 = 29%']);
    expect(parts(moved['finding.goals'])).toEqual(['Rp 6,7 jt/bln', 'DP rumah siap 3 tahun lagi.', '(Butuh − sudah ada) ÷ bulan', '(500 − 260) ÷ 36 = 6,7 jt']);
    expect(parts(moved['flow.pension'])).toEqual(['± Rp 35,4 jt/bln', 'Ditabung sampai usia 45, naik 3% tiap tahun.', 'Kurang ÷ bulan · tumbuh 7%, inflasi 3%', '10,2 M ÷ 180 bulan · tumbuh 7%, inflasi 3% = 35,4 jt']);
  });

  it('before the move: the extra, and Pindahkan kelebihan', () => {
    const w = whyOf(OWNER);
    expect(parts(w['finding.emergency'])).toEqual(['Lebih Rp 260 jt', 'Cadangan 3 bulan untuk musibah.', 'Sudah punya − (biaya hidup + cicilan) × 3', '500 − (40 + 40) × 3 = 260 jt']);
    expect(parts(w['move.goals'])).toEqual(['13,9 → 6,7 jt/bln', 'Kelebihan dana darurat untuk DP rumah.', '(Butuh − kelebihan) ÷ bulan', '(500 − 260) ÷ 36 = 6,7 jt']);
  });

  it('cases 12 and 13: c Jiwa with the debt, and with the KPR insured; b 5 × gaji setahun (owner, 16 Dec)', () => {
    const family = { ...OWNER, client: { ...OWNER.client, married: true, dependants: true }, cashflow: { ...OWNER.cashflow, incomeMinor: 100 * JT } };
    const w = whyOf(family);
    expect(parts(w['cover.life'])).toEqual(['± Rp 13,2 M', 'Lunasi utang dulu, keluarga hidup dari hasil investasi.', 'Sisa utang + biaya hidup setahun ÷ (hasil − inflasi)', '1,2 M + 480 jt ÷ (7% − 3%) = 13,2 M']);
    expect(parts(w['cover.income'])).toEqual(['Rp 6 M', 'Sakit kritis: 5 tahun tidak bisa kerja.', 'Gaji setahun × 5', '1,2 M × 5 = 6 M']);
    const insured = whyOf({ ...family, cashflow: { ...family.cashflow, creditCover: 'yes' } });
    expect(parts(insured['cover.life'])).toEqual(['± Rp 12 M', 'Keluarga hidup dari hasil investasi.', 'Biaya hidup setahun ÷ (hasil − inflasi)', '480 jt ÷ (7% − 3%) = 12 M']);
  });

  it('case 10: the Kalkulator alone', () => {
    const k = allocationOf(null, { ...EMPTY_ALLOCATION, incomeMinor: 140 * JT, livingMinor: 40 * JT, installmentMinor: 40 * JT }, NO_RATES, P);
    expect(parts(explainAllocation(k, P, 'id')['calc.emergency'])).toEqual(['Rp 20 jt/bln', 'Cadangan terkumpul dalam 12 bulan.', 'Kurang ÷ 12 bulan', '240 ÷ 12 = 20 jt']);
  });

  it('a changed patokan changes the words; English for an English reader; no amount from 1.000 jt written in jt', () => {
    const p = { ...P, emergencyMonths: 4, investReturnPct: 8 };
    const w = whyOf(OWNER, DEFAULT_PLAN, p);
    expect(w['finding.emergency'].story).toBe('Cadangan 4 bulan untuk musibah.');
    expect(w['flow.pension'].words).toContain('tumbuh 8%, inflasi 3%');
    expect(whyOf(OWNER, DEFAULT_PLAN, P, 'en')['finding.pension'].result).toBe('Short Rp 10.2 M');
    const all = [...Object.values(moved), ...Object.values(whyOf(KARTIKA))].flatMap(parts).join(' ');
    expect(all).not.toMatch(/\d\.\d{3}(,\d)? jt/);
  });

  it('the PDF’s grey line: parts 2–4', () => {
    expect(whyText(moved['finding.goals'])).toBe('DP rumah siap 3 tahun lagi · (Butuh − sudah ada) ÷ bulan · (500 − 260) ÷ 36 = 6,7 jt');
    expect(whyText(undefined)).toBe('');
  });

  it('the figures', () => {
    expect([fig(3.25, 'id'), fig(-1, 'id'), fig(3.2, 'en'), money(13200, 'id'), money(12000, 'id'), money(999, 'id')]).toEqual(['3,3', '−1', '3.2', '13,2 M', '12 M', '999 jt']);
  });
});
