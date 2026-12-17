import { refusals } from '@/common/i18n/sentence';

/**
 * **The Financial Needs Analysis' refusals** (P19.39; ADR-0298): a patokan out of its range or out of order, and answers
 * the shape check passes but the facts do not (a retirement age not after the client's age, a goal with no years).
 */
export const FNA_REFUSALS = refusals('modules/fna: refusals', {
  VALIDATION_FAILED: {
    patokan: {
      en: 'One of the rules of thumb is outside what it can be. Check the value and save again.',
      id: 'Salah satu patokan di luar batasnya. Periksa angkanya, lalu simpan lagi.',
    },
    patokanOrder: {
      en: 'The upper end of a range cannot be below its lower end.',
      id: 'Batas atas sebuah rentang tidak boleh di bawah batas bawahnya.',
    },
    retireAge: {
      en: 'The retirement age must be after the client’s age, and 75 at most.',
      id: 'Usia pensiun harus lebih dari umur klien, paling tinggi 75.',
    },
    income: {
      en: 'Enter the family income per month.',
      id: 'Isi penghasilan keluarga per bulan.',
    },
    living: {
      en: 'Enter the living costs per month.',
      id: 'Isi pengeluaran hidup per bulan.',
    },
  },
});
