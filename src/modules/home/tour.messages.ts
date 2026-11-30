import { refusals } from '@/common/i18n/sentence';

/**
 * **The welcome tour's refusals, in both languages** (P19.36-T2; ADR-0295 §5): an action its state does not allow.
 * Every answer otherwise is the member's own tour.
 */
export const TOUR_REFUSALS = refusals('modules/home: tour refusals', {
  VALIDATION_FAILED: {
    action: {
      en: 'action must be start, later, next or skip.',
      id: 'action harus start, later, next atau skip.',
    },
  },
  TOUR_NOT_OFFERED: {
    notOffered: {
      en: 'The welcome tour is not offered to you.',
      id: 'Tur perkenalan tidak ditawarkan untuk Anda.',
    },
    notRunning: {
      en: 'The welcome tour is not running.',
      id: 'Tur perkenalan sedang tidak berjalan.',
    },
    alreadyRunning: {
      en: 'The welcome tour is already running.',
      id: 'Tur perkenalan sedang berjalan.',
    },
    ended: {
      en: 'The welcome tour has already ended.',
      id: 'Tur perkenalan sudah selesai.',
    },
  },
});
