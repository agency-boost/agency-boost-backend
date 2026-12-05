/**
 * **How Boost reads a question** (P19.40-T3 AC-2; ADR-0299 §5): Bahasa Indonesia as people type it on a phone — short,
 * without punctuation, with *gimana* for *bagaimana*, *brp* for *berapa*, *pru cinta* for *PRUCinta*. **Pure and
 * deterministic**: the same question always reads the same way, so an answer can be tested and never drifts.
 *
 * A question becomes a set of **canonical words**: lower-cased, punctuation gone, a few suffixes taken off (*-nya*, *-kah*,
 * *-lah*), and each word mapped to the one word its synonyms share (`SYNONYMS`). The intents and the guides match on
 * those words, never on the raw text.
 */

/**
 * **Words that mean the same thing to Boost**, each mapped to one canonical word. A phrase of two words is joined first
 * (`PHRASES`), so *hari ini* is one word, `hariini`.
 */
const SYNONYMS: Record<string, string> = {
  // how-to cues
  gimana: 'cara', bagaimana: 'cara', caranya: 'cara', langkah: 'cara', tutorial: 'cara', panduan: 'cara', how: 'cara',
  gmn: 'cara', bgmn: 'cara',
  bikin: 'buat', membuat: 'buat', dibuat: 'buat', tambah: 'buat', menambah: 'buat', menambahkan: 'buat', input: 'isi',
  mengisi: 'isi', diisi: 'isi', catat: 'isi', mencatat: 'isi', simpan: 'isi', menyimpan: 'isi', lapor: 'isi',
  melapor: 'isi', laporan: 'isi',
  lihat: 'lihat', melihat: 'lihat', cek: 'lihat', buka: 'lihat', membuka: 'lihat', cari: 'lihat', mencari: 'lihat',
  ganti: 'ubah', mengganti: 'ubah', mengubah: 'ubah', edit: 'ubah', ganti2: 'ubah', reset: 'ubah', lupa: 'ubah',
  kirim: 'kirim', mengirim: 'kirim', share: 'kirim', bagikan: 'kirim', posting: 'kirim', post: 'kirim', umumkan: 'kirim',
  hapus: 'hapus', menghapus: 'hapus', delete: 'hapus',
  // the asker
  aku: 'saya', gue: 'saya', gw: 'saya', sy: 'saya', ku: 'saya', saya: 'saya', diriku: 'saya', my: 'saya',
  // quantity
  brp: 'berapa', berapakah: 'berapa', jumlah: 'berapa', total: 'berapa',
  // the team
  team: 'tim', unit: 'tim', downline: 'tim', grup: 'tim', group: 'tim', anggota: 'tim', bawahan: 'tim', anakbuah: 'tim',
  agenku: 'tim', semuaagen: 'tim', semuaagent: 'tim',
  // personal numbers
  // A closing is a policy in the office's upload (R5, R8; OD-533); a submission is *Submission polis* logged — two figures.
  closing: 'closing', closings: 'closing', close: 'closing', polis: 'closing', deal: 'closing',
  penjualan: 'closing', jualan: 'closing',
  submission: 'submission', submissions: 'submission', submit: 'submission', pengajuan: 'submission',
  aktivitas: 'aktivitas', activity: 'aktivitas', kegiatan: 'aktivitas', aktifitas: 'aktivitas',
  lead: 'leads', leads: 'leads', prospek: 'leads', calonnasabah: 'leads', nasabah: 'leads', klien: 'leads',
  goal: 'goal', goals: 'goal', target: 'goal', sasaran: 'goal',
  streak: 'streak', beruntun: 'streak', poin: 'poin', point: 'poin', points: 'poin', tier: 'poin', peringkat: 'poin',
  ape: 'ape', api: 'ape', pencapaian: 'ape', capaian: 'ape', achieved: 'ape',
  // products
  premi: 'premi', harga: 'premi', biaya: 'premi', tarif: 'premi', iuran: 'premi', kontribusi: 'premi',
  usia: 'umur', umur: 'umur', th: 'tahun', thn: 'tahun', tahun: 'tahun',
  produk: 'produk', product: 'produk', produknya: 'produk', asuransi: 'produk',
  modul: 'training', module: 'training', pelatihan: 'training', training: 'training', belajar: 'training',
  materi: 'training', kelas: 'training',
  // places in the app
  kalender: 'calendar', calendar: 'calendar', jadwal: 'calendar', agenda: 'calendar', janji: 'calendar',
  event: 'event', acara: 'event', events: 'event',
  campaign: 'campaign', kontes: 'campaign', kampanye: 'campaign', lomba: 'campaign',
  survei: 'survei', survey: 'survei', kuesioner: 'survei',
  password: 'password', sandi: 'password', katasandi: 'password', pin: 'password',
  foto: 'foto', photo: 'foto', avatar: 'foto',
  notifikasi: 'notifikasi', notif: 'notifikasi', lonceng: 'notifikasi', pemberitahuan: 'notifikasi',
  bahasa: 'bahasa', language: 'bahasa', inggris: 'bahasa', english: 'bahasa',
  proposal: 'proposal', ilustrasi: 'proposal', penawaran: 'proposal',
  simulasi: 'simulasi', hitung: 'simulasi', kalkulator: 'simulasi',
  rekrut: 'rekrut', recruitment: 'rekrut', merekrut: 'rekrut', rekrutmen: 'rekrut', recruit: 'rekrut',
  coaching: 'coaching', coach: 'coaching', bimbingan: 'coaching',
  pengumuman: 'agencyupdate', agencyupdate: 'agencyupdate', update: 'agencyupdate',
  agen: 'agen', agent: 'agen', agents: 'agen', anggotabaru: 'agen',
  rasio: 'rasio', ratio: 'rasio', ratios: 'rasio',
  aktivasi: 'aktivasi', activation: 'aktivasi', newhire: 'aktivasi', newhires: 'aktivasi',
  ringkasan: 'summary', summary: 'summary', rangkuman: 'summary', rapor: 'summary',
  keluar: 'logout', logout: 'logout', signout: 'logout',
  fna: 'fna', kebutuhan: 'fna', analisa: 'fna', analisis: 'fna',
  tahap: 'tahap', stage: 'tahap', status: 'tahap', pindah: 'tahap', memindahkan: 'tahap',
  grafik: 'grafik', chart: 'grafik', statistik: 'grafik',
  katalog: 'katalog', catalog: 'katalog', daftar: 'katalog',
  pengaturan: 'pengaturan', setting: 'pengaturan', settings: 'pengaturan', atur: 'pengaturan', mengatur: 'pengaturan',
  upload: 'upload', unggah: 'upload', mengunggah: 'upload',
  tanya: 'tanya', bertanya: 'tanya', ask: 'tanya', chatbot: 'tanya', bot: 'tanya',
};

/** **Two- and three-word phrases read as one word**, before the synonyms: `hari ini` → `hariini`. */
const PHRASES: [RegExp, string][] = [
  [/\bhari ini\b|\bhr ini\b|\btoday\b/g, ' hariini '],
  [/\bminggu ini\b|\bpekan ini\b|\bmgg ini\b|\bthis week\b/g, ' mingguini '],
  [/\bbulan ini\b|\bbln ini\b|\bthis month\b/g, ' bulanini '],
  [/\btahun ini\b|\bthn ini\b|\bth ini\b/g, ' tahunini '],
  [/\bbelum (lapor|isi|log|input|mengisi|melapor|catat)\b|\btidak (lapor|isi)\b|\bga (lapor|isi)\b|\bgak (lapor|isi)\b/g, ' belumlapor '],
  [/\banak buah\b/g, ' anakbuah '],
  [/\bcalon nasabah\b/g, ' calonnasabah '],
  [/\bkata sandi\b/g, ' katasandi '],
  [/\bagency update\b/g, ' agencyupdate '],
  [/\banggota baru\b|\bnew hires?\b/g, ' newhire '],
  [/\buang pertanggungan\b|\bsum assured\b/g, ' up '],
  [/\bsemua (agen|agent)\b/g, ' semuaagen '],
  [/\bfinancial needs analysis\b/g, ' fna '],
  [/\bsign out\b|\blog out\b/g, ' logout '],
  [/\bcheck in\b|\bcheckin\b/g, ' checkin '],
  [/\bsales attack plan\b|\battack plan\b/g, ' sales plan '],
];

/** Suffixes Indonesian adds to a word without changing what it names. */
const SUFFIXES = ['nya', 'kah', 'lah'];

/** Words too common to tell one question from another. */
const STOP = new Set([
  'apa', 'apakah', 'yang', 'di', 'ke', 'dari', 'untuk', 'dan', 'atau', 'ini', 'itu', 'mau', 'ingin', 'bisa', 'boleh',
  'tolong', 'dong', 'ya', 'yah', 'sih', 'kak', 'min', 'boost', 'nih', 'tuh', 'pak', 'bu', 'mas', 'mbak', 'dengan', 'pada',
  'adalah', 'ada', 'gak', 'ga', 'nggak', 'tidak', 'the', 'a', 'an', 'of', 'to', 'in', 'is', 'for', 'and', 'i', 'me',
  'please', 'kalau', 'kalo', 'aja', 'saja', 'juga', 'sudah', 'udah', 'belum', 'lagi', 'mana', 'dimana', 'kapan',
]);

/** Lower-cased, accents and punctuation gone, digits and letters kept, spaces single. */
export function plain(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9.,]+/g, ' ')
    .replace(/(?<!\d)[.,]|[.,](?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** One word as Boost reads it: a suffix taken off where what is left is still a word, then its synonym. */
export function canonical(word: string): string {
  if (SYNONYMS[word]) return SYNONYMS[word];
  for (const suffix of SUFFIXES) {
    if (word.length > suffix.length + 3 && word.endsWith(suffix)) {
      const stem = word.slice(0, -suffix.length);
      return SYNONYMS[stem] ?? stem;
    }
  }
  return word;
}

/** **A question's canonical words**, each once, stop words left out. */
export function wordsOf(question: string): Set<string> {
  let text = ` ${plain(question)} `;
  for (const [pattern, word] of PHRASES) text = text.replace(pattern, word);
  const words = new Set<string>();
  for (const raw of text.split(' ')) {
    if (raw === '' || STOP.has(raw)) continue;
    words.add(canonical(raw));
  }
  return words;
}

/** The question's text squeezed to letters and digits alone: what a product's name is looked for in. */
export function squeezed(text: string): string {
  return plain(text).replace(/[^a-z0-9]/g, '');
}

/** What a premium question says about the insured, each `null` where it says nothing (never guessed). */
export interface InsuredFacts {
  age: number | null;
  gender: 'male' | 'female' | null;
  smoker: boolean | null;
  /** The UP asked, minor units (IDR sen). */
  upMinor: number | null;
  frequency: 'monthly' | 'quarterly' | 'semiannual' | 'annual' | null;
}

/** IDR sen per rupiah (invariant §9: money in integer minor units). */
const SEN = 100;

/** *juta*, *jt*, *miliar*, *M*, *rb*: the multiplier a figure is written with. */
const MULTIPLIERS: [RegExp, number][] = [
  [/^(miliar|milyar|m|mi|mil|b|bn|billion)$/, 1_000_000_000],
  [/^(juta|jt|j|mio|million)$/, 1_000_000],
  [/^(ribu|rb|k)$/, 1_000],
];

/** A number as Indonesians write it: `1,5` and `1.5` are one and a half; `500.000` is five hundred thousand. */
function numberOf(text: string): number | null {
  if (/^\d{1,3}(\.\d{3})+$/.test(text)) return Number(text.replace(/\./g, ''));
  const value = Number(text.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/**
 * **The insured, as a question gives them** (R10, *premiums*): *pria 36 tahun UP 250 juta*, *wanita umur 42 up 1 M
 * bulanan*, *laki-laki 30th uang pertanggungan 500jt perokok*. Each fact `null` where the question does not say it:
 * Boost then asks for what is missing, in one line, and never assumes.
 */
export function insuredFacts(question: string): InsuredFacts {
  const text = ` ${plain(question).replace(/(\d)(tahun|thn|th|juta|jt|miliar|milyar|m|rb|ribu)\b/g, '$1 $2')} `;
  const tokens = text.trim().split(' ');

  let age: number | null = null;
  // `36 tahun`, `umur 36`, `usia 36`, `36th`.
  const ageMatch = /\b(?:umur|usia)\s+(\d{1,3})\b|\b(\d{1,3})\s+(?:tahun|thn|th)\b/.exec(text);
  if (ageMatch) age = Number(ageMatch[1] ?? ageMatch[2]);
  if (age !== null && (age < 0 || age > 120)) age = null;

  let gender: InsuredFacts['gender'] = null;
  if (/\b(pria|laki|laki laki|lelaki|cowok|cowo|male|bapak|l)\b/.test(text)) gender = 'male';
  if (/\b(wanita|perempuan|cewek|cewe|female|ibu|p)\b/.test(text)) gender = gender === null ? 'female' : null;

  let smoker: boolean | null = null;
  if (/\b(tidak merokok|bukan perokok|non perokok|nonsmoker|non smoker|tdk merokok|gak merokok|ga merokok)\b/.test(text)) {
    smoker = false;
  } else if (/\b(perokok|merokok|smoker)\b/.test(text)) {
    smoker = true;
  }

  let upMinor: number | null = null;
  const upAt = tokens.findIndex((t) => t === 'up');
  const scan = upAt >= 0 ? tokens.slice(upAt + 1, upAt + 4) : tokens;
  for (let i = 0; i < scan.length; i += 1) {
    const value = /^\d[\d.,]*$/.test(scan[i]) ? numberOf(scan[i]) : null;
    if (value === null) continue;
    const unit = MULTIPLIERS.find(([pattern]) => pattern.test(scan[i + 1] ?? ''));
    if (unit) {
      upMinor = Math.round(value * unit[1]) * SEN;
      break;
    }
    if (upAt >= 0 && value >= 1_000_000) {
      upMinor = Math.round(value) * SEN;
      break;
    }
  }

  let frequency: InsuredFacts['frequency'] = null;
  if (/\b(bulanan|per bulan|perbulan|sebulan|tiap bulan|monthly)\b/.test(text)) frequency = 'monthly';
  else if (/\b(tahunan|per tahun|pertahun|setahun|annual|yearly)\b/.test(text)) frequency = 'annual';
  else if (/\b(semesteran|per semester|6 bulanan|enam bulanan)\b/.test(text)) frequency = 'semiannual';
  else if (/\b(triwulan|kuartalan|per 3 bulan|3 bulanan|tiga bulanan)\b/.test(text)) frequency = 'quarterly';

  return { age, gender, smoker, upMinor, frequency };
}
