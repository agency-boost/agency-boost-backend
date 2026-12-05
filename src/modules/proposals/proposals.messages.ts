import { refusals } from '@/common/i18n/sentence';

/**
 * **The proposal's refusals, in both languages** (P19.7-T2; ADR-0221, ADR-0225 §7). *Proposal*, *Lead* and *Sales* stay
 * English (glossary §A); *Premi* is the product's premium, *Tertanggung* the insured, *Cara bayar* the payment frequency.
 * A field is named as the API names it (`fieldValues.plan`, `insured.age`).
 */
export const PROPOSAL_REFUSALS = refusals('modules/proposals', {
  PROPOSAL_NOT_FOUND: {
    notYours: {
      en: 'No proposal of yours has that id. It may have been deleted.',
      id: 'Tidak ada proposal milik Anda dengan id ini. Mungkin sudah dihapus.',
    },
  },
  PROPOSAL_PRODUCT_WITHDRAWN: {
    notOffered: ({ reason }: { reason: string }) => ({
      en: {
        withdrawn: 'This product has been withdrawn, so it cannot be added to a proposal.',
        closed: 'This product is closed to new business, so it cannot be added to a proposal.',
        rider: 'A rider is added with its base product in the official illustration, not to a proposal on its own.',
        not_on_shelf: 'This product is not offered by your KPM.',
        age: 'The client’s age is outside this product’s entry ages.',
        no_table: 'This product has no premium table yet, so it cannot be added to a proposal.',
      }[reason] ?? 'This product cannot be added to a proposal.',
      id: {
        withdrawn: 'Produk ini sudah ditarik, jadi tidak bisa ditambahkan ke proposal.',
        closed: 'Produk ini sudah tidak menerima nasabah baru, jadi tidak bisa ditambahkan ke proposal.',
        rider: 'Rider ditambahkan bersama produk dasarnya di ilustrasi resmi, tidak sendiri ke proposal.',
        not_on_shelf: 'Produk ini tidak dijual oleh KPM Anda.',
        age: 'Usia klien di luar batas usia masuk produk ini.',
        no_table: 'Produk ini belum ada tabel premi, jadi tidak bisa ditambahkan ke proposal.',
      }[reason] ?? 'Produk ini tidak bisa ditambahkan ke proposal.',
    }),
    // P19.43-T3 AC-2 (ADR-0303 §4): a copy is a proposal too, and none is saved without a product.
    noneLeftToCopy: {
      en: 'None of this proposal’s products is offered any more, so there is nothing to copy.',
      id: 'Tidak ada produk di proposal ini yang masih tersedia, jadi tidak ada yang bisa disalin.',
    },
    noLongerOffered: ({ count }: { count: number }) => ({
      en: `${count} ${count === 1 ? 'product in this proposal is' : 'products in this proposal are'} no longer offered. `
        + 'Remove them before saving the PDF.',
      id: `${count} produk di proposal ini sudah tidak tersedia. Hapus dulu sebelum menyimpan PDF.`,
    }),
  },
  PROPOSAL_INCOMPLETE: {
    fillGaps: {
      en: 'Fill in what is still empty before saving the PDF.',
      id: 'Lengkapi dulu yang masih kosong sebelum menyimpan PDF.',
    },
    noProduct: {
      en: 'Add at least one product before saving the PDF.',
      id: 'Tambahkan minimal satu produk sebelum menyimpan PDF.',
    },
  },
  VALIDATION_FAILED: {
    notSalesLead: {
      en: 'A proposal is made for a Sales lead. Set this lead’s type to Sales first.',
      id: 'Proposal dibuat untuk lead Sales. Ubah jenis lead ini menjadi Sales dulu.',
    },
    // P19.14-T1 (ADR-0254 §2): the client's age and gender are the proposal's, asked at step 1, never the lead's.
    clientNeedsAgeAndGender: {
      en: 'A proposal needs the client’s age at the next birthday and gender.',
      id: 'Proposal memerlukan umur ulang tahun berikutnya dan jenis kelamin klien.',
    },
    clientShape: ({ field }: { field: string }) => ({
      en: `${field} has a value it cannot take.`,
      id: `${field} berisi nilai yang tidak bisa diterima.`,
    }),
    clientText: ({ field, max }: { field: string; max: number }) => ({
      en: `${field} must be text of at most ${max} characters, or null.`,
      id: `${field} harus berupa teks paling banyak ${max} karakter, atau null.`,
    }),
    // P19.14-T2 (ADR-0255 §2): pay term, cara bayar, smoker and the sum assured, each per product.
    payTermValue: {
      en: 'payTerm must be one of this product’s pay terms that the insured’s age allows.',
      id: 'payTerm harus salah satu masa bayar produk ini yang diizinkan untuk usia tertanggung.',
    },
    payFrequencyValue: {
      en: 'payFrequency must be one of the cara bayar this product offers; a single pay term is paid once.',
      id: 'payFrequency harus salah satu cara bayar produk ini; masa bayar sekali bayar dibayar sekali.',
    },
    smokerValue: {
      en: 'smoker is true or false, and only for a product whose premium differs for smokers.',
      id: 'smoker berisi true atau false, dan hanya untuk produk yang preminya berbeda bagi perokok.',
    },
    upValue: ({ max }: { max: number }) => ({
      en: `up.amountMinor must be a whole amount from 0 to ${max} minor units, or null, on a product with a sum assured.`,
      id: `up.amountMinor harus berupa jumlah bulat dari 0 sampai ${max} (satuan terkecil), atau null, pada produk dengan uang pertanggungan.`,
    }),
    insuredGender: {
      en: 'insured.gender must be male, female or null.',
      id: 'insured.gender harus male, female, atau null.',
    },
    alreadyAdded: {
      en: 'This product is already in the proposal.',
      id: 'Produk ini sudah ada di proposal.',
    },
    tooManyItems: ({ max }: { max: number }) => ({
      en: `A proposal holds at most ${max} products.`,
      id: `Satu proposal paling banyak ${max} produk.`,
    }),
    noSuchItem: {
      en: 'itemId names no product of this proposal.',
      id: 'itemId tidak menyebut produk mana pun di proposal ini.',
    },
    unknownField: ({ key }: { key: string }) => ({
      en: `fieldValues.${key} is not a field of this product.`,
      id: `fieldValues.${key} bukan kolom produk ini.`,
    }),
    fixedField: ({ key }: { key: string }) => ({
      en: `fieldValues.${key} is fixed by the product and takes no value.`,
      id: `fieldValues.${key} sudah ditetapkan oleh produk dan tidak bisa diisi.`,
    }),
    chipsValue: ({ key }: { key: string }) => ({
      en: `fieldValues.${key} must be one of the field’s options.`,
      id: `fieldValues.${key} harus salah satu pilihan kolom ini.`,
    }),
    moneyValue: ({ key, max }: { key: string; max: number }) => ({
      en: `fieldValues.${key} must be a whole amount from 0 to ${max} minor units, or null to clear it.`,
      id: `fieldValues.${key} harus berupa jumlah bulat dari 0 sampai ${max} (satuan terkecil), atau null untuk mengosongkannya.`,
    }),
    belowMinimum: ({ key, min }: { key: string; min: number }) => ({
      en: `fieldValues.${key} must be at least ${min} minor units for this product.`,
      id: `fieldValues.${key} minimal ${min} (satuan terkecil) untuk produk ini.`,
    }),
    premiumValue: ({ max }: { max: number }) => ({
      en: `premium.amountMinor must be a whole amount from 0 to ${max} minor units, or null to clear it.`,
      id: `premium.amountMinor harus berupa jumlah bulat dari 0 sampai ${max} (satuan terkecil), atau null untuk mengosongkannya.`,
    }),
    insuredName: ({ max }: { max: number }) => ({
      en: `insured.name must be text of 1 to ${max} characters, or null.`,
      id: `insured.name harus berupa teks 1 sampai ${max} karakter, atau null.`,
    }),
    insuredAgeShape: {
      en: 'insured.age must be a whole number of years, or null.',
      id: 'insured.age harus berupa bilangan bulat (tahun), atau null.',
    },
    clientTakesNoName: {
      en: 'The client is insured: insured.name, insured.age and insured.gender come from the client and are not sent.',
      id: 'Klien adalah tertanggung: insured.name, insured.age, dan insured.gender diambil dari klien dan tidak dikirim.',
    },
    // P19.38-T2 (ADR-0297 §4): ② *Data* — the insured, their age or birth date, gender and smoker.
    insuredShape: ({ field }: { field: string }) => ({
      en: `${field} has a value it cannot take.`,
      id: `${field} berisi nilai yang tidak bisa diterima.`,
    }),
    insuredNeedsName: {
      en: 'Fill in the insured person’s name: the spouse, the child or the other person.',
      id: 'Isi nama tertanggung: nama pasangan, anak, atau orang lain itu.',
    },
    insuredNeedsAgeAndGender: {
      en: 'The insured needs an age at the next birthday (or a birth date) and a gender.',
      id: 'Tertanggung memerlukan umur ulang tahun berikutnya (atau tanggal lahir) dan jenis kelamin.',
    },
    birthDate: {
      en: 'insured.birthDate must be a day (YYYY-MM-DD) that is not in the future.',
      id: 'insured.birthDate harus berupa tanggal (YYYY-MM-DD) yang tidak di masa depan.',
    },
    // P19.38-T2 (ADR-0297 §6): ③ *Produk* — the choices a package premium table prices.
    quoteShape: ({ field }: { field: string }) => ({
      en: `${field} has a value it cannot take.`,
      id: `${field} berisi nilai yang tidak bisa diterima.`,
    }),
    noPremiumTable: {
      en: 'This product has no premium table to choose from. Type its premium instead.',
      id: 'Produk ini belum punya tabel premi untuk dipilih. Ketik preminya.',
    },
    tooManyItemsAtOnce: {
      en: 'A new proposal takes at most one product at once; add the others on its product step.',
      id: 'Proposal baru hanya menerima satu produk sekaligus; tambahkan produk lain di langkah Produk.',
    },
    // P19.43-T3 AC-2 (ADR-0303 §4; §4.4 (2 Dec): "No empty drafts"): a proposal is saved with its first product.
    needsProduct: {
      en: 'A proposal is saved with its first product. Choose a product.',
      id: 'Proposal disimpan bersama produk pertamanya. Pilih produk dulu.',
    },
    lastProduct: {
      en: 'A proposal keeps at least one product. Swap it for another, or delete the proposal.',
      id: 'Proposal perlu minimal 1 produk. Ganti produknya, atau hapus proposalnya.',
    },
  },
});

/**
 * **The short link's answer** (P19.38-T3 AC-2; ADR-0297 §7): one sentence whatever the reason — unknown, expired, the
 * proposal changed or deleted — so a link says nothing of what it once pointed at.
 */
export const PROPOSAL_LINK_REFUSALS = refusals('modules/proposals/link', {
  PROPOSAL_NOT_FOUND: {
    link: {
      en: 'This proposal link is no longer valid. Ask your agent to send it again.',
      id: 'Link proposal ini sudah tidak berlaku. Minta agen Anda mengirimnya lagi.',
    },
  },
  // The permission review of Phases 19.32–19.41, finding 5: opened too often from one address, or one link too often.
  AUTH_RATE_LIMITED: {
    tooMany: ({ minutes }: { minutes: number }) => ({
      en: `This proposal link has been opened too often. Try again in ${minutes} minute(s).`,
      id: `Link proposal ini terlalu sering dibuka. Coba lagi dalam ${minutes} menit.`,
    }),
  },
});
