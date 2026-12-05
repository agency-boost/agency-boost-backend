import { refusals } from '@/common/i18n/sentence';

/**
 * **Push's refusals, in both languages** (P19.41; ADR-0300): push not switched on (no VAPID keys), a subscription that is
 * not a browser's push service or whose keys cannot be used, and a switch that does not exist.
 */
export const PUSH_REFUSALS = refusals('modules/push: refusals', {
  PUSH_OFF: {
    notSwitchedOn: {
      en: 'Notifications are not switched on for this app yet.',
      id: 'Notifikasi belum dinyalakan untuk aplikasi ini.',
    },
  },
  VALIDATION_FAILED: {
    endpoint: {
      en: 'This browser’s notification address cannot be used. Open the app in Chrome, Safari, Edge or Firefox.',
      id: 'Alamat notifikasi browser ini tidak bisa dipakai. Buka aplikasi di Chrome, Safari, Edge atau Firefox.',
    },
    keys: {
      en: 'This browser sent notification keys that cannot be used. Turn notifications off and on again.',
      id: 'Kunci notifikasi dari browser ini tidak bisa dipakai. Matikan lalu nyalakan lagi notifikasi.',
    },
    device: {
      en: 'This device’s id cannot be read. Reload the page and try again.',
      id: 'ID perangkat ini tidak terbaca. Muat ulang halaman lalu coba lagi.',
    },
    switch: ({ code }: { code: string }) => ({
      en: `There is no notification called “${code}”.`,
      id: `Tidak ada notifikasi bernama “${code}”.`,
    }),
  },
});
