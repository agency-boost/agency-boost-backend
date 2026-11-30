/**
 * **What Boost knows about using the app** (P19.40-T3 AC-2; R10 *"how to use the app (from the user guides)"*; ADR-0299
 * §5): a curated set of short answers in Bahasa Indonesia, written from the manual books (`docs/06-manuals/<role>/…`) and
 * the app's own routes. **Each answer names where to tap** — the phone's tab bar and *Lainnya*, which the laptop's sidebar
 * mirrors (ADR-0269) — and its source is the guide's page: *Panduan · Log aktivitas*.
 *
 * **Matched by words, never generated** (`TANYA_BOOST.MATCH_THRESHOLD`): an entry answers a question that holds its
 * topic word (`keys[0]`) and at least half its words, canonical (`boost-text.ts`). Below that, Boost says it does not
 * know, in one line. An entry for some readers only (`only`) answers everybody else with `otherwise`: an Agent asking how
 * to post an Agency Update is told who can, and where to read one.
 *
 * Kept short on purpose: three lines at most, the place in **bold**. When a screen moves, its entry changes here in the
 * same change as the manual (`docs-and-tests-required.md`), and `boost-guides.spec.ts` checks every link is a page the
 * app has.
 */

export type GuideAudience = 'leader' | 'author' | 'steward';

export interface BoostGuide {
  id: string;
  /** The guide's page, as the source line names it: *Panduan · <page>*. */
  page: string;
  /** Canonical words; the first is the topic and must be in the question. */
  keys: string[];
  lines: string[];
  link: { href: string; label: string } | null;
  /** For some readers only: `leader` (leads people), `author` (posts Agency Update), `steward` (Owner, Admin, core leader). */
  only?: GuideAudience;
  /** What everybody else is told instead. */
  otherwise?: string[];
}

export const BOOST_GUIDES: readonly BoostGuide[] = [
  {
    id: 'log-activity',
    page: 'Log aktivitas',
    keys: ['aktivitas', 'isi'],
    lines: [
      'Ketuk **Activity** di bar bawah, lalu **Log Activity**.',
      'Isi angka tiap aktivitas hari ini, lalu ketuk **Simpan aktivitas**.',
    ],
    link: { href: '/activity/log', label: 'Buka Log Activity' },
  },
  {
    id: 'activity-dashboard',
    page: 'Activity dashboard',
    keys: ['aktivitas', 'lihat', 'grafik'],
    lines: ['Ketuk **Activity** di bar bawah, lalu **Dashboard**: aktivitas Anda per minggu dan per bulan.'],
    link: { href: '/activity/dashboard', label: 'Buka Dashboard' },
  },
  {
    id: 'ratio',
    page: 'Rasio Anda',
    keys: ['rasio'],
    lines: ['Ketuk **Activity** di bar bawah, lalu **Ratio**: rasio Anda dibandingkan benchmark KPM.'],
    link: { href: '/activity/ratio', label: 'Buka Ratio' },
  },
  {
    id: 'add-lead',
    page: 'Leads',
    keys: ['leads', 'buat'],
    lines: [
      'Buka **Lainnya › Saya › Leads**, lalu ketuk **+ Tambah lead** di samping judul.',
      'Isi nama dan nomor WhatsApp, lalu simpan.',
    ],
    link: { href: '/leads', label: 'Buka Leads' },
  },
  {
    id: 'lead-stage',
    page: 'Leads',
    keys: ['leads', 'ubah', 'tahap'],
    lines: ['Buka **Lainnya › Saya › Leads**, ketuk lead-nya, lalu pilih tahap barunya di panel lead.'],
    link: { href: '/leads', label: 'Buka Leads' },
  },
  {
    id: 'proposal',
    page: 'Proposal',
    keys: ['proposal'],
    lines: [
      'Ketuk **Buat proposal** di Home, atau buka **Lainnya › Aktivitas › Proposal**.',
      'Pilih lead, isi data tertanggung, pilih produk, lalu lihat PDF-nya.',
    ],
    link: { href: '/proposal', label: 'Buka Proposal' },
  },
  {
    id: 'simulasi',
    page: 'Simulasi premi',
    keys: ['simulasi', 'premi'],
    lines: [
      'Buka **Lainnya › Aktivitas › Simulasi premi**: isi umur, jenis kelamin dan produk, premi langsung muncul.',
      'Atau tanya Boost: *premi PRUCinta pria 36 tahun UP 250 juta*.',
    ],
    link: null,
  },
  {
    id: 'fna',
    page: 'Financial Needs Analysis',
    keys: ['fna'],
    lines: ['Buka **Lainnya › Aktivitas › Financial Needs Analysis**, pilih lead, lalu jawab pertanyaannya langkah demi langkah.'],
    link: null,
  },
  {
    id: 'sales-attack-plan',
    page: 'Sales attack plan',
    keys: ['sales', 'plan'],
    lines: ['Buka **Lainnya › Aktivitas › Sales**: pilih kebutuhan klien, lalu baca produk dan skrip yang cocok.'],
    link: { href: '/attack-plan', label: 'Buka Sales' },
  },
  {
    id: 'product-catalog',
    page: 'Katalog produk',
    keys: ['produk', 'lihat', 'katalog'],
    lines: ['Buka **Lainnya › Aktivitas › Sales**, lalu tab **Product Catalog**: semua produk yang dijual KPM Anda.'],
    link: { href: '/product-catalog', label: 'Buka katalog' },
  },
  {
    id: 'goal',
    page: 'Goal setting',
    keys: ['goal', 'buat'],
    lines: [
      'Buka **Lainnya › Saya › Goal Setting**, isi target APE setahun, lalu ketuk **Simpan goal**.',
      'Aktivitas yang dibutuhkan per bulan dihitung otomatis.',
    ],
    link: { href: '/goals', label: 'Buka Goal Setting' },
  },
  {
    id: 'summary',
    page: 'Personal summary',
    keys: ['summary'],
    lines: ['Buka **Lainnya › Saya › Personal Summary**: target, APE dan aktivitas Anda bulan ini dan tahun ini.'],
    link: { href: '/summary', label: 'Buka Summary' },
  },
  {
    id: 'training',
    page: 'Training',
    keys: ['training', 'cara'],
    lines: ['Buka **Lainnya › Saya › Training**, pilih kategori, lalu ketuk modulnya. Tandai selesai setelah dibaca.'],
    link: { href: '/training', label: 'Buka Training' },
  },
  {
    id: 'calendar',
    page: 'Calendar',
    keys: ['calendar', 'buat'],
    lines: [
      'Ketuk **Calendar** di bar bawah, lalu **+ Event baru** (di HP: tombol **+**).',
      'Isi judul, tanggal dan jam, lalu simpan.',
    ],
    link: { href: '/calendar', label: 'Buka Calendar' },
  },
  {
    id: 'calendar-view',
    page: 'Calendar',
    keys: ['calendar', 'lihat'],
    lines: ['Ketuk **Calendar** di bar bawah: jadwal hari ini, minggu ini atau bulan ini. Tugas hari ini juga ada di Home.'],
    link: { href: '/calendar', label: 'Buka Calendar' },
  },
  {
    id: 'events',
    page: 'Event',
    keys: ['event'],
    lines: ['Buka **Lainnya › Program › Event**: ketuk event-nya untuk ikut, dan isi feedback setelah selesai.'],
    link: { href: '/events', label: 'Buka Event' },
  },
  {
    id: 'check-in',
    page: 'Event',
    keys: ['checkin'],
    lines: ['Saat event berlangsung, ketuk kartu event di Home atau **Scan QR** di layar penyelenggara untuk check-in.'],
    link: { href: '/events', label: 'Buka Event' },
  },
  {
    id: 'campaigns',
    page: 'Campaign',
    keys: ['campaign'],
    lines: ['Buka **Lainnya › Program › Campaign**, ketuk campaign-nya, lalu ketuk bintang **Kejar** untuk ikut.'],
    link: { href: '/campaigns', label: 'Buka Campaign' },
  },
  {
    id: 'agency-update-read',
    page: 'Agency Update',
    keys: ['agencyupdate', 'lihat'],
    lines: [
      'Yang terbaru ada di Home selama 7 hari. Semuanya di **Lainnya › Program › Agency Update**.',
      'Ketuk judulnya: PDF terbuka, bisa **Unduh** atau kirim ke WhatsApp.',
    ],
    link: { href: '/agency-update', label: 'Buka Agency Update' },
  },
  {
    id: 'agency-update-post',
    page: 'Agency Update',
    keys: ['agencyupdate', 'kirim', 'buat'],
    lines: [
      'Buka **Lainnya › Program › Agency Update**, ketuk **+**, isi judul dan pilih 1 PDF, lalu **Kirim**.',
      'Selalu ke seluruh KPM; semua anggota dapat notifikasi.',
    ],
    link: { href: '/agency-update/new', label: 'Buat Agency Update' },
    only: 'author',
    otherwise: [
      'Agency Update dikirim oleh KPM Owner, KPM Admin dan core leader.',
      'Anda bisa membacanya di **Lainnya › Program › Agency Update**.',
    ],
  },
  {
    id: 'surveys',
    page: 'Survei',
    keys: ['survei'],
    lines: ['Kalau ada survei, kartunya muncul paling atas di Home: ketuk **Isi**. Semua survei ada di **Lainnya › Saya › Survei**.'],
    link: { href: '/surveys', label: 'Buka Survei' },
  },
  {
    id: 'recruitment',
    page: 'Recruitment',
    keys: ['rekrut'],
    lines: ['Buka **Lainnya › Aktivitas › Recruitment**: rencana pendekatan kandidat dan materi presentasi KPM.'],
    link: { href: '/recruitment/attack-plan', label: 'Buka Recruitment' },
  },
  {
    id: 'add-agent',
    page: 'Menambah agent',
    keys: ['agen', 'buat'],
    lines: ['Buka **Lainnya › Tim saya › User Management**, lalu **Tambah agent**: kirim link undangan lewat WhatsApp.'],
    link: { href: '/user-management/add', label: 'Buka User Management' },
    only: 'leader',
    otherwise: [
      'Menambah agent dilakukan oleh leader Anda.',
      'Untuk bergabung ke KPM lain, buka **Lainnya › Tim saya › User Management**.',
    ],
  },
  {
    id: 'coaching',
    page: 'Coaching',
    keys: ['coaching'],
    lines: ['Buka **Lainnya › Tim saya › Coaching**, pilih agent, lalu **Mulai sesi**. Catatan dan tindak lanjut tersimpan di sesinya.'],
    link: { href: '/coaching', label: 'Buka Coaching' },
    only: 'leader',
    otherwise: ['Sesi coaching Anda dengan leader ada di **Calendar** dan di halaman coaching Anda, **Lainnya › Saya**.'],
  },
  {
    id: 'unit',
    page: 'Unit dashboard',
    keys: ['tim', 'lihat', 'dashboard'],
    lines: ['Ketuk **Unit** di bar bawah: aktivitas, Active Agent dan produksi tim Anda.'],
    link: { href: '/unit/dashboard', label: 'Buka Unit Dashboard' },
    only: 'leader',
    otherwise: ['Data tim hanya untuk leader. Angka Anda sendiri ada di **Summary** di bar bawah.'],
  },
  {
    id: 'activation',
    page: '90 hari pertama',
    keys: ['aktivasi'],
    lines: ['Buka **Lainnya › Saya › 90-day activation**: daftar langkah 90 hari pertama Anda; centang yang sudah selesai.'],
    link: { href: '/activation', label: 'Buka aktivasi' },
  },
  {
    id: 'password',
    page: 'Akun Anda',
    keys: ['password', 'ubah'],
    lines: [
      'Ketuk foto Anda di kanan atas (**Profil saya**), lalu **Ubah kata sandi**.',
      'Lupa kata sandi? Di halaman masuk, ketuk **Lupa kata sandi**.',
    ],
    link: { href: '/profile', label: 'Buka Profil saya' },
  },
  {
    id: 'photo',
    page: 'Akun Anda',
    keys: ['foto', 'ubah'],
    lines: ['Ketuk foto Anda di kanan atas (**Profil saya**), lalu **Ubah foto**.'],
    link: { href: '/profile', label: 'Buka Profil saya' },
  },
  {
    id: 'language',
    page: 'Akun Anda',
    keys: ['bahasa'],
    lines: ['Di HP: buka **Lainnya** dan ketuk **ID | EN**. Di laptop: menu akun di bawah sidebar.'],
    link: { href: '/profile', label: 'Buka Profil saya' },
  },
  {
    id: 'notifications',
    page: 'Notifikasi',
    keys: ['notifikasi'],
    lines: ['Ketuk lonceng di Home (di laptop: di bawah sidebar). Ketuk notifikasinya untuk membuka halamannya.'],
    link: { href: '/notifications', label: 'Buka Notifikasi' },
  },
  {
    id: 'logout',
    page: 'Akun Anda',
    keys: ['logout'],
    lines: ['Buka **Lainnya** dan ketuk **Keluar** paling bawah (di laptop: menu akun di bawah sidebar).'],
    link: null,
  },
  {
    id: 'kpm-settings',
    page: 'Pengaturan KPM',
    keys: ['pengaturan'],
    lines: ['Buka **Lainnya › Pengaturan KPM**: jenis aktivitas, status lead, training, event, campaign dan produk KPM.'],
    link: { href: '/kpm/settings', label: 'Buka Pengaturan' },
    only: 'steward',
    otherwise: ['Pengaturan KPM diatur oleh KPM Owner, KPM Admin dan core leader.'],
  },
  {
    id: 'data-upload',
    page: 'Data upload',
    keys: ['upload', 'data'],
    lines: ['Buka **Lainnya › KPM › Data upload**, unduh templatnya, isi, lalu unggah file produksi bulan ini.'],
    link: { href: '/kpm/data-upload', label: 'Buka Data upload' },
    only: 'steward',
    otherwise: ['Data produksi diunggah oleh KPM Owner, KPM Admin dan core leader.'],
  },
  {
    id: 'tanya-boost',
    page: 'Tanya Boost',
    keys: ['tanya'],
    lines: [
      'Tanya Boost soal cara pakai app, produk dan training, atau angka Anda: closing, aktivitas, leads, goal.',
      'Boost menjawab dari panduan, katalog dan data Anda, selalu dengan sumbernya.',
    ],
    link: null,
  },
];

/** Canonical words that say *how* or *what to do* and name no topic: never a guide's topic word. */
export const GENERIC_WORDS: ReadonlySet<string> = new Set(['cara', 'lihat', 'buat', 'isi', 'ubah', 'kirim', 'hapus', 'saya', 'berapa']);
