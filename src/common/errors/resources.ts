/**
 * **What a `404 NOT_FOUND` names, in both languages** (P18.10-T5 AC-2; the glossary for approval's §B.6,
 * *{Resource} tidak ditemukan.*). The English is the name the API has always written — *Membership not found.* — so
 * every assertion on it stands, the odd spelling included (*EventType*, *Kpm*); the Indonesian is the thing named in
 * the reader's words, a kept-English term kept (§A: *Lead*, *Event*, *Campaign*, *Goal*, *Unit*, *New hire*).
 *
 * `NotFoundException` takes only a name listed here, so a new one fails `tsc` until it has its Indonesian.
 */
export const RESOURCE_NAMES = {
  Activation: 'Activation',
  'Activation checklist': 'Activation checklist',
  'Activation item': 'Item activation',
  'Activity category': 'Kategori aktivitas',
  'Activity type': 'Jenis aktivitas',
  /* P19.5-T4: the KPM's *Advanced analytics* reads, to a field member who is not a Core Leader (roles §3.9 ¶). */
  'Advanced analytics': 'Advanced analytics',
  /* P19.40-T1 (ADR-0299 §1): a KPM's *Agency Update* post — another KPM's, or one deleted, is not found. */
  'Agency update': 'Agency Update',
  Asset: 'File',
  'Calendar entry': 'Entri kalender',
  Campaign: 'Campaign',
  CapabilityGrid: 'Capability Mapping',
  CapabilityItem: 'Item Capability Mapping',
  'Coaching session': 'Sesi coaching',
  Company: 'Perusahaan',
  Document: 'Dokumen',
  Event: 'Event',
  /* P19.39 (ADR-0298 §6): no Financial Needs Analysis saved on the lead — or on another member's lead. */
  'Financial Needs Analysis': 'Financial Needs Analysis',
  EventType: 'Jenis event',
  Goal: 'Goal',
  Group: 'Grup',
  Import: 'Impor',
  Invite: 'Undangan',
  'Join request': 'Permintaan bergabung',
  KPM: 'KPM',
  Kpm: 'KPM',
  'KPM analytics': 'KPM analytics',
  'KPM request': 'Permintaan KPM',
  Leaderboard: 'Leaderboard',
  Lead: 'Lead',
  'Lead status': 'Status lead',
  'Leader-limit request': 'Permintaan batas leader',
  Meeting: 'Rapat',
  Member: 'Anggota',
  Membership: 'Anggota',
  'New hire': 'New hire',
  'New hires': 'New hires',
  Notification: 'Notifikasi',
  'Org level': 'Jenjang',
  Override: 'Koreksi manual',
  Product: 'Produk',
  /* P19.15-T4 (ADR-0260): a person's live *Kelola data produk*, removed when there is none. */
  'Product data access': 'Akses Kelola data produk',
  /* P19.15-T1 (ADR-0258): a premium table version, by its id, within its company. */
  'Premium table': 'Tabel premi',
  /* P19.37 (ADR-0296 §8): a *Laporan agen* report, and the photo it carries. */
  'Agent report': 'Laporan agen',
  'Report photo': 'Foto ilustrasi',
  /* P19.15-T3 (ADR-0259): *Unggah file*'s upload, one of its cards, and an original file it kept. */
  Intake: 'Unggahan',
  'Intake item': 'Kartu unggahan',
  'Intake file': 'File unggahan',
  /* P19.15-T2 (ADR-0259 §8): an official illustration on the *Ilustrasi* tab. */
  Illustration: 'Ilustrasi',
  Ratio: 'Ratio',
  Session: 'Sesi',
  /* P19.3-T2 (UI-149): a page `PUT /kpm/settings/:page/reviewed` does not know — not one of the setup card's four. */
  'Settings page': 'Halaman pengaturan',
  Standing: 'Hasil campaign',
  'Support session': 'Sesi dukungan',
  /* P19.5-T4 (ADR-0216 §2): a KPM's survey run, on its own routes — `PATCH`, `DELETE` and the results' `?runId=`. */
  'Survey run': 'Periode survei',
  Template: 'Template',
  'Template library': 'Template library',
  'That row': 'Baris itu',
  'Training category': 'Kategori training',
  'Training item': 'Item training',
  'Training module': 'Modul training',
  'Training skill': 'Skill training',
  TrainingModule: 'Modul training',
  'Transfer request': 'Permintaan pemindahan',
  Unit: 'Unit',
  User: 'Pengguna',
} as const;

/** A resource a `404` may name. */
export type ResourceName = keyof typeof RESOURCE_NAMES;
