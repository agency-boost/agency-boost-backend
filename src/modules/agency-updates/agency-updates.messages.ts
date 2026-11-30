import { refusals } from '@/common/i18n/sentence';

/**
 * ***Agency Update*'s and *Tanya Boost*'s refusals, in both languages** (P19.40; ADR-0299): a title that is empty or too
 * long, a change that changes nothing, a question that is empty or too long, and too many questions at once.
 */
export const AGENCY_UPDATES_REFUSALS = refusals('modules/agency-updates: refusals', {
  VALIDATION_FAILED: {
    title: {
      en: 'Write a title of at most 120 characters.',
      id: 'Tulis judul paling banyak 120 karakter.',
    },
    nothingToChange: {
      en: 'Change the title or choose another PDF.',
      id: 'Ganti judul atau pilih PDF lain.',
    },
    question: {
      en: 'Write a question of at most 300 characters.',
      id: 'Tulis pertanyaan paling banyak 300 karakter.',
    },
  },
  AUTH_RATE_LIMITED: {
    tooMany: ({ minutes }: { minutes: number }) => ({
      en: `Too many questions. Try again in ${minutes} minute(s).`,
      id: `Terlalu banyak pertanyaan. Coba lagi dalam ${minutes} menit.`,
    }),
  },
});
