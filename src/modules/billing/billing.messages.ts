import { refusals } from '@/common/i18n/sentence';

/**
 * **Langganan & akses' refusals** (P19.23-T5; ADR-0279): the calculator's inputs, as *Simpan ke KPM* and *Buat PDF*
 * send them. Each is said under the field it names (`details.field`), in the reader's language.
 */
export const BILLING_REFUSALS = refusals('modules/billing: refusals', {
  VALIDATION_FAILED: {
    leaders: {
      en: 'Enter the number of leaders: a whole number from 1 to 10.000.',
      id: 'Isi jumlah leader: bilangan bulat dari 1 sampai 10.000.',
    },
    agents: {
      en: 'Enter the number of agents as a whole number up to 10.000, or leave it empty.',
      id: 'Isi jumlah agent dengan bilangan bulat sampai 10.000, atau kosongkan.',
    },
    plan: {
      en: 'Choose Tahunan or 6 bulan.',
      id: 'Pilih Tahunan atau 6 bulan.',
    },
    discountType: {
      en: 'The discount is a percent or an amount in rupiah.',
      id: 'Diskon berupa persen atau jumlah rupiah.',
    },
    percent: {
      en: 'Enter a discount from 0 to 100 percent, with at most one decimal.',
      id: 'Isi diskon dari 0 sampai 100 persen, paling banyak satu angka di belakang koma.',
    },
    amount: {
      en: 'Enter a discount from Rp 0 up to the price, in whole rupiah.',
      id: 'Isi diskon dari Rp 0 sampai sebesar harganya, dalam rupiah penuh.',
    },
    date: {
      en: 'Enter a real date, YYYY-MM-DD.',
      id: 'Isi tanggal yang benar, YYYY-MM-DD.',
    },
    endBeforeStart: {
      en: 'Enter an end date on or after the start date.',
      id: 'Isi tanggal berakhir yang sama dengan atau setelah tanggal mulai.',
    },
    note: {
      en: 'Keep the note to 500 characters.',
      id: 'Catatan paling banyak 500 karakter.',
    },
    kpmName: {
      en: 'Choose a KPM or type the new KPM’s name, up to 120 characters.',
      id: 'Pilih KPM atau tulis nama KPM baru, paling banyak 120 karakter.',
    },
    filter: {
      en: 'filter must be all or needs_action.',
      id: 'filter harus all atau needs_action.',
    },
  },
});
