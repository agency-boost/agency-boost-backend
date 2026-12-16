import { formatDate, formatMonth, formatTime } from '@/common/format/format';
import { PUSH_RULES, PUSH_TIMES } from '@/domain/constants';
import type { Language } from '@/domain/constants/language';

/** A notice's title and line, in each language the product speaks. */
export type PushWords = Record<Language, { title: string; body: string }>;

/** `07:30` as each language writes a time: *07.30*, *07:30*. */
function clock(hhmm: string, language: Language): string {
  return language === 'id' ? hhmm.replace(':', '.') : hhmm;
}

/**
 * **What each push says** (R12's table; the stop motion's lock screen and confirmation; ADR-0300 §6).
 *
 * **No person's name and nothing a member typed** (UU 27/2022; the security and privacy rules, *Push notifications*): a push
 * is read on a lock screen by whoever holds the phone. So N1 counts and gives the first time — never *"Presentasi BUDI
 * CONTOH"*, which is a client's name typed into an entry (OD-598) — N3 names an office event by its title, which the
 * office wrote, and a calendar entry by its time alone; N5 names nobody; N7 counts. Office content — an Agency Update's
 * title, a contest's, a product's — is not personal data and is named.
 */
export const PUSH_WORDS = {
  /** R12: *"one confirmation push 'Notifikasi AgencyBoost aktif ✓ · 07.30 jadwal hari ini · 20.00 pengingat isi aktivitas'"*. */
  confirmation: (): PushWords => ({
    id: {
      title: 'Notifikasi AgencyBoost aktif ✓',
      body: `${clock(PUSH_TIMES.MORNING, 'id')} jadwal hari ini · ${clock(PUSH_TIMES.EVENING, 'id')} pengingat isi aktivitas`,
    },
    en: {
      title: 'AgencyBoost notifications on ✓',
      body: `${clock(PUSH_TIMES.MORNING, 'en')} today’s schedule · ${clock(PUSH_TIMES.EVENING, 'en')} reminder to log activity`,
    },
  }),
  /** N1 *Ringkasan pagi*: the stop motion's *"Hari ini: 2 jadwal, 3 aksi"*, and the first item's time. */
  morning: ({ schedule, actions, firstAt, timezone }: { schedule: number; actions: number; firstAt: Date | null; timezone: string }): PushWords => ({
    id: {
      title: `Hari ini: ${schedule} jadwal, ${actions} aksi`,
      body: firstAt ? `Mulai pukul ${formatTime(firstAt, timezone, 'id')}` : 'Buka Aksi hari ini',
    },
    en: {
      title: `Today: ${schedule} ${schedule === 1 ? 'appointment' : 'appointments'}, ${actions} ${actions === 1 ? 'action' : 'actions'}`,
      body: firstAt ? `First at ${formatTime(firstAt, timezone, 'en')}` : 'Open today’s actions',
    },
  }),
  /** N2 *Isi aktivitas (+ streak)*: the stop motion's *"Isi aktivitas hari ini · Belum ada aktivitas tercatat."* */
  evening: ({ streak }: { streak: number }): PushWords => ({
    id: {
      title: 'Isi aktivitas hari ini',
      body: streak > 0 ? `Belum ada aktivitas tercatat. Jaga streak ${streak} hari Anda.` : 'Belum ada aktivitas tercatat.',
    },
    en: {
      title: 'Log today’s activity',
      body: streak > 0 ? `Nothing logged yet. Keep your ${streak}-day streak.` : 'Nothing logged yet.',
    },
  }),
  /** N3 *Pengingat jadwal*, thirty minutes before. */
  schedule: ({ startsAt, timezone, eventTitle }: { startsAt: Date; timezone: string; eventTitle: string | null }): PushWords => ({
    id: {
      title: `Jadwal ${PUSH_RULES.SCHEDULE_LEAD_MINUTES} menit lagi`,
      body: eventTitle ? `${formatTime(startsAt, timezone, 'id')} · ${eventTitle}` : `Pukul ${formatTime(startsAt, timezone, 'id')}`,
    },
    en: {
      title: `Coming up in ${PUSH_RULES.SCHEDULE_LEAD_MINUTES} minutes`,
      body: eventTitle ? `${formatTime(startsAt, timezone, 'en')} · ${eventTitle}` : `At ${formatTime(startsAt, timezone, 'en')}`,
    },
  }),
  /** N4 *Agency Update baru*: the stop motion's *"Agency Update · Kontes Q4 · Trip Bali"* — the post's title. */
  agencyUpdate: ({ title }: { title: string }): PushWords => ({
    id: { title: 'Agency Update', body: title },
    en: { title: 'Agency Update', body: title },
  }),
  /** N5 *Permintaan bergabung masuk*: nobody named. */
  joinRequest: (): PushWords => ({
    id: { title: 'Permintaan bergabung baru', body: 'Ada yang menunggu persetujuan Anda.' },
    en: { title: 'New request to join', body: 'Someone is waiting for your approval.' },
  }),
  /** N6 *Permintaan disetujui / ditolak*. */
  joinDecided: ({ approved }: { approved: boolean }): PushWords => (approved
    ? {
      id: { title: 'Permintaan Anda disetujui', body: 'Selamat bergabung. Ketuk untuk membuka AgencyBoost.' },
      en: { title: 'Your request was approved', body: 'Welcome aboard. Tap to open AgencyBoost.' },
    }
    : {
      id: { title: 'Permintaan Anda ditolak', body: 'Ketuk untuk melihat alasannya.' },
      en: { title: 'Your request was declined', body: 'Tap to see why.' },
    }),
  /** N7 *Tim belum lapor*: a count, never the names. */
  team: ({ missing }: { missing: number }): PushWords => ({
    id: { title: 'Tim belum lapor', body: `${missing} orang belum isi aktivitas hari ini.` },
    en: { title: 'Team not reported', body: `${missing} ${missing === 1 ? 'person has' : 'people have'} not logged today.` },
  }),
  /** N8 *Sesi coaching*, on the morning of it. */
  coaching: ({ startsAt, timezone }: { startsAt: Date; timezone: string }): PushWords => ({
    id: { title: 'Sesi coaching hari ini', body: `Pukul ${formatTime(startsAt, timezone, 'id')}` },
    en: { title: 'Coaching session today', body: `At ${formatTime(startsAt, timezone, 'en')}` },
  }),
  /** N9 *Hitung mundur kontes*. */
  contest: ({ title, daysLeft }: { title: string; daysLeft: number }): PushWords => ({
    id: {
      title: daysLeft === 0 ? `${title}: hari terakhir` : `${title}: ${daysLeft} hari lagi`,
      body: 'Cek posisi Anda di kontes.',
    },
    en: {
      title: daysLeft === 0 ? `${title}: last day` : `${title}: ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`,
      body: 'Check where you stand.',
    },
  }),
  /** N10 *Data bulanan belum diunggah*: the month that ended. */
  dataUpload: ({ month }: { month: string }): PushWords => ({
    id: { title: 'Data bulanan belum diunggah', body: `Data ${formatMonth(month, 'id')} belum diunggah.` },
    en: { title: 'Monthly data not uploaded', body: `${formatMonth(month, 'en')} data has not been uploaded.` },
  }),
  /** N11 *Tabel premi baru berlaku*: the product and the day. */
  premiumTable: ({ product, from }: { product: string; from: string }): PushWords => ({
    id: { title: 'Tabel premi baru berlaku', body: `${product} mulai ${formatDate(from, 'id')}` },
    en: { title: 'New premium table in force', body: `${product} from ${formatDate(from, 'en')}` },
  }),
  /** N12 *Survei baru untuk diisi*. */
  survey: ({ closesOn }: { closesOn: string }): PushWords => ({
    id: { title: 'Survei baru untuk diisi', body: `Isi sampai ${formatDate(closesOn, 'id')}.` },
    en: { title: 'New survey to fill in', body: `Fill it in by ${formatDate(closesOn, 'en')}.` },
  }),
  /** N12's reminder, three days before the last day, to whoever has not sent it. */
  surveyReminder: ({ closesOn }: { closesOn: string }): PushWords => ({
    id: {
      title: 'Survei belum diisi',
      body: `Tinggal ${PUSH_RULES.SURVEY_REMINDER_DAYS_BEFORE} hari, sampai ${formatDate(closesOn, 'id')}.`,
    },
    en: {
      title: 'Survey not filled in',
      body: `${PUSH_RULES.SURVEY_REMINDER_DAYS_BEFORE} days left, until ${formatDate(closesOn, 'en')}.`,
    },
  }),
} as const;
