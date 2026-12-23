import { refusals } from '@/common/i18n/sentence';

/** **The office game's refusals, in both languages**: a tap the office's state does not allow. Nothing is written. */
export const OFFICE_GAME_REFUSALS = refusals('modules/gamification: office game refusals', {
  VALIDATION_FAILED: {
    deco: {
      en: 'deco must be one of the office decorations.',
      id: 'deco harus salah satu hiasan kantor.',
    },
  },
  OFFICE_GAME_REFUSED: {
    notStarted: { en: 'Start the game first.', id: 'Mulai game dulu.' },
    started: { en: 'The game has already started this year.', id: 'Game tahun ini sudah dimulai.' },
    broken: { en: 'Log an activity to repair your office first.', id: 'Catat aktivitas dulu untuk memperbaiki kantormu.' },
    noCoins: { en: 'Not enough Boost Coin.', id: 'Boost Coin belum cukup.' },
    finished: { en: 'Your Kantor Pusat is finished.', id: 'Kantor Pusat kamu sudah selesai.' },
    owned: { en: 'You already own it.', id: 'Hiasan ini sudah kamu miliki.' },
    tooEarly: { en: 'Your office is not big enough for it yet.', id: 'Kantormu belum cukup besar untuk hiasan ini.' },
    busy: { en: 'Your office changed meanwhile. Try again.', id: 'Kantormu baru saja berubah. Coba lagi.' },
  },
});
