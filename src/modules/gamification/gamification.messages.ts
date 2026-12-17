import { refusals } from '@/common/i18n/sentence';

/**
 * **Gamification's refusals, in both languages** (P19.35; ADR-0294): a period, a month, a day or a tier the routes do
 * not know. Every other answer is a reading — nothing here refuses a member their own points.
 */
export const GAMIFICATION_REFUSALS = refusals('modules/gamification: refusals', {
  VALIDATION_FAILED: {
    period: {
      en: 'period must be week, month or year.',
      id: 'period harus week, month atau year.',
    },
    on: {
      en: 'on must be a day written YYYY-MM-DD.',
      id: 'on harus tanggal dengan format YYYY-MM-DD.',
    },
    membershipId: {
      en: 'membershipId must be a membership’s id.',
      id: 'membershipId harus id keanggotaan.',
    },
    format: {
      en: 'format must be pdf or xlsx.',
      id: 'format harus pdf atau xlsx.',
    },
    stars: {
      en: 'stars must be yes or no.',
      id: 'stars harus yes atau no.',
    },
    month: {
      en: 'month must be a month written YYYY-MM.',
      id: 'month harus bulan dengan format YYYY-MM.',
    },
    before: {
      en: 'before must be a day written YYYY-MM-DD.',
      id: 'before harus tanggal dengan format YYYY-MM-DD.',
    },
    tier: {
      en: 'tier must be BRONZE, SILVER, GOLD, PLATINUM or DIAMOND.',
      id: 'tier harus BRONZE, SILVER, GOLD, PLATINUM atau DIAMOND.',
    },
  },
});
