import { refusals } from '@/common/i18n/sentence';

/**
 * **The product page's refusals, in both languages** (P19.37; ADR-0296): the package's premium tables, *Aktif*,
 * *Ilustrasi & manfaat*, the calculation and *Laporan agen*. *"File belum bisa dibaca, coba Excel/CSV"* is UI-251's own
 * fallback, verbatim (OD-497).
 */
export const PREMIUM_TABLES_REFUSALS = refusals('modules/product-data/premium-tables', {
  PREMIUM_FILE_UNREADABLE: {
    tryExcel: {
      en: 'The file cannot be read yet. Try Excel or CSV.',
      id: 'File belum bisa dibaca, coba Excel/CSV',
    },
  },
  PREMIUM_TABLE_FORMAT: {
    columns: ({ missing }: { missing: string }) => ({
      en: `This is not the premium table format: the columns ${missing} are missing.`,
      id: `File ini bukan format tabel premi: kolom ${missing} tidak ada.`,
    }),
    cells: ({ count }: { count: number }) => ({
      en: `${count} ${count === 1 ? 'cell' : 'cells'} of the file cannot be read. Fix the file and upload it again.`,
      id: `${count} sel file tidak bisa dibaca. Perbaiki file lalu unggah lagi.`,
    }),
    products: {
      en: 'The file holds more than one product. Upload one product’s table at a time.',
      id: 'File berisi lebih dari satu produk. Unggah tabel satu produk saja.',
    },
    empty: {
      en: 'The file has no premiums.',
      id: 'File tidak berisi premi.',
    },
  },
  PREMIUM_ANSWERS_INVALID: {
    unanswered: {
      en: 'Answer every question before you apply the table.',
      id: 'Jawab semua pertanyaan dulu sebelum menerapkan tabel.',
    },
    invalid: {
      en: 'One answer is not one the question takes. Check it and try again.',
      id: 'Salah satu jawaban tidak sesuai pertanyaannya. Periksa lalu coba lagi.',
    },
    declined: {
      en: 'You answered no, so the table is not applied. Check the file and upload it again.',
      id: 'Jawaban Anda tidak, jadi tabel tidak diterapkan. Periksa file lalu unggah lagi.',
    },
    notPackage: {
      en: 'This version was not uploaded in the package format.',
      id: 'Versi ini tidak diunggah dalam format paket.',
    },
  },
  PRODUCT_NOT_OFFERED: {
    off: {
      en: 'This product is not active.',
      id: 'Produk ini sedang tidak aktif.',
    },
  },
  PREMIUM_REPORT_DECIDED: {
    decided: {
      en: 'This report has already been answered.',
      id: 'Laporan ini sudah ditanggapi.',
    },
  },
  VALIDATION_FAILED: {
    noFile: {
      en: 'Choose a file to upload.',
      id: 'Pilih file yang akan diunggah.',
    },
    benefitsCount: ({ min, max }: { min: number; max: number }) => ({
      en: `Write ${min} to ${max} benefits, or none.`,
      id: `Tulis ${min} sampai ${max} manfaat, atau kosongkan semuanya.`,
    }),
    benefitLength: ({ max }: { max: number }) => ({
      en: `A benefit is at most ${max} characters.`,
      id: `Satu manfaat paling banyak ${max} karakter.`,
    }),
    resolution: {
      en: 'Answer with Sudah benar or Perbaiki tabel.',
      id: 'Pilih Sudah benar atau Perbaiki tabel.',
    },
    reportInputs: {
      en: 'The report must say the product, the premium in the app and the premium on the official illustration.',
      id: 'Laporan harus berisi produk, premi di app, dan premi di ilustrasi resmi.',
    },
  },
  ASSET_TYPE_NOT_ALLOWED: {
    illustrationIsPdf: {
      en: 'The illustration must be a PDF.',
      id: 'Ilustrasi harus berupa PDF.',
    },
    photoType: {
      en: 'The photo must be an image or a PDF.',
      id: 'Foto harus berupa gambar atau PDF.',
    },
  },
  ASSET_TOO_LARGE: {
    illustration: ({ mb }: { mb: number }) => ({
      en: `The illustration is larger than ${mb} MB.`,
      id: `Ilustrasi lebih besar dari ${mb} MB.`,
    }),
    photo: ({ mb }: { mb: number }) => ({
      en: `The photo is larger than ${mb} MB.`,
      id: `Foto lebih besar dari ${mb} MB.`,
    }),
  },
});

