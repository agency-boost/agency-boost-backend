import { TIERS, type TierCode } from '@/domain/constants';

export type Tier = (typeof TIERS)[number];

/** The rank of a tier code: Bronze 0 … Diamond 4; `-1` for none. */
export function tierRank(code: TierCode | null | undefined): number {
  return code ? TIERS.findIndex((t) => t.code === code) : -1;
}

/** **`TIER`** (R6): the highest tier whose threshold a year's points reach — Bronze from 0. */
export function tierOf(points: number): Tier {
  return TIERS.reduce<Tier>((held, tier) => (points >= tier.min ? tier : held), TIERS[0]);
}

/** The tier after the one `points` holds; `null` at Diamond. */
export function nextTierOf(points: number): Tier | null {
  return TIERS[tierRank(tierOf(points).code) + 1] ?? null;
}

/**
 * The Poin card's line and bar (UI-240, UI-241): points to the next tier (*{n} poin lagi ke {next}*), and how far
 * through the current tier the year is, 0–100, whole; 100 at Diamond (*Tier tertinggi*).
 */
export function tierProgress(points: number): { toNext: number | null; percent: number } {
  const tier = tierOf(points);
  const next = nextTierOf(points);
  if (!next) return { toNext: null, percent: 100 };
  return {
    toNext: next.min - points,
    percent: Math.max(0, Math.min(100, Math.floor(((points - tier.min) / (next.min - tier.min)) * 100))),
  };
}
