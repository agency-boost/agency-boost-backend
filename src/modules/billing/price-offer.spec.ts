import fixture from './price-offer.fixture.json';
import {
  amountTenths, effectiveRateOf, keepPriceTenths, legacyPeriodTotal, OfferInputError, percentTenths, priceOffer, recommendedTenths, type OfferInput,
} from './price-offer';

/**
 * **The calculator's arithmetic** (ADR-0279 §2, as *Pricing Simple* of 17 December 2026 reads it). Every figure in the
 * shared fixture, which the frontend's copy of the function is held to as well, so the two cannot price one input
 * differently.
 */
const rp = (major: number) => major * 100;

describe('priceOffer — the shared fixture (Pricing Simple)', () => {
  it.each(fixture.cases.map((c) => [c.case, c] as const))('%s', (_name, c) => {
    const { leaders, agents, plan, ...figures } = priceOffer(c.input as unknown as OfferInput);
    expect(figures).toEqual(c.expected);
    expect([leaders, agents, plan]).toEqual([c.input.leaders, c.input.agents, c.input.plan]);
  });

  it.each(fixture.refusals.map((r) => [r.case, r] as const))('refuses %s, naming the field', (_name, r) => {
    expect(() => priceOffer(r.input as unknown as OfferInput)).toThrow(OfferInputError);
    try {
      priceOffer(r.input as unknown as OfferInput);
    } catch (err) {
      expect((err as OfferInputError).field).toBe(r.field);
    }
  });
});

describe('priceOffer — the rules, one at a time (Pricing Simple)', () => {
  const base: OfferInput = { leaders: 22, agents: null, plan: 'annual', discount: null };

  it('the breakdown sums exactly: Harga − Diskon − Hemat tahunan = Total', () => {
    for (const c of fixture.cases) {
      const p = priceOffer(c.input as unknown as OfferInput);
      expect(p.grossMinor - p.discountMinor - p.annualDiscountMinor).toBe(p.totalMinor);
    }
  });

  it('Harga is leaders × Rp 350.000 × months, whatever the size of the KPM', () => {
    expect(priceOffer(base).grossMinor).toBe(rp(92_400_000));
    expect(priceOffer({ ...base, leaders: 150, plan: 'six_months' }).grossMinor).toBe(rp(315_000_000));
  });

  it('the annual 5% is taken from what is left after the Diskon, not from the Harga', () => {
    const p = priceOffer({ ...base, discount: { type: 'percent', percent: 12.2 } });
    expect(p.discountMinor).toBe(rp(11_272_800));
    expect(p.annualDiscountMinor).toBe(rp(4_056_360));
    expect(priceOffer({ ...base, plan: 'six_months' }).annualDiscountMinor).toBe(0);
  });

  it('agents are never billed: the total is the same with or without them', () => {
    expect(priceOffer({ ...base, agents: 80 }).totalMinor).toBe(priceOffer(base).totalMinor);
    expect(priceOffer({ ...base, agents: 0 }).perAgentPerDayMinor).toBeNull();
  });

  it('a Diskon of 0, as a percent or an amount, is no Diskon', () => {
    for (const discount of [{ type: 'percent', percent: 0 }, { type: 'amount', amountMinor: 0 }] as const) {
      const p = priceOffer({ ...base, discount });
      expect([p.discount, p.discountMinor, p.discountTenths]).toEqual([null, 0, 0]);
    }
  });

  it('a Diskon in rupiah reads as its share of the Harga, in tenths of a percent', () => {
    expect(priceOffer({ ...base, discount: { type: 'amount', amountMinor: rp(9_240_000) } }).discountTenths).toBe(100);
  });
});

describe('percentTenths — at most one decimal', () => {
  it('reads 12,2 as 122 and refuses a second decimal, a negative and more than 100', () => {
    expect([0, 5, 12.2, 14.3, 100].map(percentTenths)).toEqual([0, 50, 122, 143, 1000]);
    expect([12.25, -0.1, 100.1, Number.NaN, Number.POSITIVE_INFINITY].map(percentTenths)).toEqual([null, null, null, null, null]);
  });
});

describe('the recommended Diskon (the bulb; Pricing Simple, Volume discount)', () => {
  /** The price the recommendation brings a leader to, from its tenths. */
  const priceAt = (n: number) => 350_000 * (1 - recommendedTenths(n) / 1000);

  it('matches the client’s table: 20 → 10,7%, 22 → 12,2%, 50 → 24,9%, 100 → 35,7%, 400 and above → 57,1%', () => {
    expect([1, 10, 20, 22, 30, 50, 100, 400, 1000].map(recommendedTenths)).toEqual([0, 0, 107, 122, 170, 249, 357, 571, 571]);
  });

  it('more leaders never pay more per leader, and adding one never lowers the bill', () => {
    for (let n = 1; n < 1000; n += 1) {
      expect([n, priceAt(n + 1) <= priceAt(n)]).toEqual([n, true]);
      expect([n, priceOffer({ leaders: n + 1, agents: null, plan: 'six_months', discount: { type: 'percent', percent: recommendedTenths(n + 1) / 10 } }).totalMinor
        >= priceOffer({ leaders: n, agents: null, plan: 'six_months', discount: { type: 'percent', percent: recommendedTenths(n) / 10 } }).totalMinor]).toEqual([n, true]);
    }
  });
});

describe('an amount Diskon as a percent, and the price it leaves', () => {
  it('is tenths of the Harga, half up: Rp 9.240.000 on Rp 92.400.000 is 10%, Rp 40.000 is 0 — still a Diskon', () => {
    expect([rp(9_240_000), rp(46_200), rp(46_199), rp(40_000)].map((a) => amountTenths(a, 22, 'annual'))).toEqual([100, 1, 0, 0]);
    const tiny = priceOffer({ leaders: 22, agents: null, plan: 'annual', discount: { type: 'amount', amountMinor: rp(40_000) } });
    expect([tiny.discountTenths, tiny.discountMinor, tiny.discount]).toEqual([0, rp(40_000), { type: 'amount', amountMinor: rp(40_000) }]);
  });

  it('the price stored is Rp 350.000 less the Diskon per leader per month, to the rupiah', () => {
    const p = (discount: OfferInput['discount']) => effectiveRateOf(priceOffer({ leaders: 22, agents: null, plan: 'annual', discount }));
    expect([p(null), p({ type: 'percent', percent: 12.2 }), p({ type: 'amount', amountMinor: rp(100 * 22 * 12) })])
      .toEqual([rp(350_000), rp(307_300), rp(349_900)]);
  });
});

describe('a KPM priced before Pricing Simple', () => {
  it('keeps a lower price on renewal: Rp 300.000 is a Diskon of 14,3%, Rp 349.900 one under 0,05%; Rp 350.000 or more is none', () => {
    expect([rp(300_000), rp(307_300), rp(349_900), rp(350_000), rp(400_000), null].map(keepPriceTenths)).toEqual([143, 122, 0, null, null, null]);
  });

  it('its total is its own price × leaders × months, less the annual 5%', () => {
    expect(legacyPeriodTotal(10, rp(400_000), 'annual')).toBe(rp(45_600_000));
    expect(legacyPeriodTotal(1, rp(350_000), 'six_months')).toBe(rp(2_100_000));
    expect(legacyPeriodTotal(1, 150, 'annual')).toBeNull();
  });
});
