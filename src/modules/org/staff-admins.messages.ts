import { refusals } from '@/common/i18n/sentence';

/**
 * **A KPM's staff admins, in both languages** (ADR-0291 §4; P19.32-T3; UI-221 (24 Nov)): *Tambah admin* › *Undang via
 * email*, *Kirim ulang* and *Batalkan* on a *Menunggu* row, and the link the staff member opens. Every sentence is plain:
 * the page shows it, never its code (UI-220 (24 Nov); ADR-0291 §2).
 */
export const STAFF_ADMINS_REFUSALS = refusals('modules/org: staff admins', {
  VALIDATION_FAILED: {
    fullNameEmpty: {
      en: 'Write their name.',
      id: 'Isi nama.',
    },
    emailShape: {
      en: 'Write an email address, like name@email.com.',
      id: 'Isi alamat email, misalnya nama@email.com.',
    },
  },
  AUTH_EMAIL_TAKEN: {
    /** The address already has an account: an agent, or somebody's. *Pilih anggota* is the way for a member. */
    hasAccount: {
      en: 'This email already has an AgencyBoost account. If they are a member of this KPM, choose them on Pilih anggota.',
      id: 'Email ini sudah punya akun AgencyBoost. Jika ia anggota KPM ini, pilih di tab Pilih anggota.',
    },
  },
  ORG_INVITE_PENDING: {
    waiting: {
      en: 'An invitation to this email is already waiting. Send it again from the list.',
      id: 'Undangan ke email ini masih menunggu. Kirim ulang dari daftar.',
    },
  },
  ORG_REQUEST_ALREADY_DECIDED: {
    accepted: {
      en: 'They have already made their account, so the invitation is closed.',
      id: 'Ia sudah membuat akun, jadi undangan ini sudah selesai.',
    },
    cancelled: {
      en: 'This invitation was cancelled.',
      id: 'Undangan ini sudah dibatalkan.',
    },
  },
  ORG_AGENT_ALREADY_TAGGED: {
    /** Taken up after the account found its way into a KPM another way. */
    alreadyInAKpm: {
      en: 'This account is already in a KPM, so it cannot be this KPM’s admin as well.',
      id: 'Akun ini sudah ada di sebuah KPM, jadi tidak bisa sekaligus menjadi admin KPM ini.',
    },
  },
  NOT_FOUND: {
    /** The link opens nothing — unknown, used, cancelled, expired, or a KPM that has stopped. The page says *Tautan tidak berlaku*. */
    linkNotValid: {
      en: 'This link no longer works. Ask the KPM’s owner for a new one.',
      id: 'Tautan tidak berlaku. Minta tautan baru ke owner KPM Anda.',
    },
    noInvitation: {
      en: 'No such invitation in this KPM.',
      id: 'Undangan tidak ditemukan di KPM ini.',
    },
  },
});
