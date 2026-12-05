import { nextTierOf, tierOf, tierProgress, tierRank } from './tiers';

describe('TIER (P19.35-T1 AC-3; R6)', () => {
  it('reaches each tier at exactly its threshold: 0 · 100 · 500 · 1.500 · 3.000', () => {
    expect([0, 99, 100, 499, 500, 1499, 1500, 2999, 3000, 9000].map((p) => tierOf(p).code)).toEqual([
      'BRONZE', 'BRONZE', 'SILVER', 'SILVER', 'GOLD', 'GOLD', 'PLATINUM', 'PLATINUM', 'DIAMOND', 'DIAMOND',
    ]);
  });

  it('Case 10: 503 points is Gold, 997 to Platinum', () => {
    expect(tierOf(503).name).toBe('Gold');
    expect(nextTierOf(503)?.name).toBe('Platinum');
    expect(tierProgress(503).toNext).toBe(997);
  });

  it('Case 12: the year’s first day starts at Bronze 0, 100 to Silver', () => {
    expect(tierOf(0).name).toBe('Bronze');
    expect(tierProgress(0)).toEqual({ toNext: 100, percent: 0 });
  });

  it('the bar: how far through the current tier; Diamond is full with nothing next', () => {
    expect(tierProgress(820).percent).toBe(32);
    expect(tierProgress(3000)).toEqual({ toNext: null, percent: 100 });
    expect(nextTierOf(3500)).toBeNull();
  });

  it('ranks the codes, none below Bronze', () => {
    expect(tierRank(null)).toBe(-1);
    expect(tierRank('BRONZE')).toBe(0);
    expect(tierRank('DIAMOND')).toBe(4);
  });
});
