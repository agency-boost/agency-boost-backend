import { english, indonesian } from '../../../test/i18n';
import { SEED_RATIO_DEFINITIONS } from './activity-taxonomy';
import { defaultDisplayUnitFor, resolveDisplayUnit, RATIO_DISPLAY_UNITS } from './ratio-display';

/**
 * P4-T25. The rule every write of a ratio goes through, and the seed it starts from.
 *
 * Each seeded ratio's default unit follows the metric registry: the
 * registry already said "a percentage to one decimal" for two ratios and "two decimals" for two more, and
 * the screens printed `0.15` for all of them because nothing read it.
 */
describe('resolveDisplayUnit', () => {
  it('knows exactly three units', () => {
    expect(RATIO_DISPLAY_UNITS).toEqual(['percent', 'decimal', 'points']);
  });

  describe('a band ratio', () => {
    it('is always shown in points', () => {
      expect(resolveDisplayUnit('band')).toEqual({ unit: 'points' });
      expect(resolveDisplayUnit('band', 'points')).toEqual({ unit: 'points' });
    });

    it('refuses any other unit, because it is judged either side of an even split', () => {
      expect(english(resolveDisplayUnit('band', 'percent').refusal)).toMatch(/percentage points/);
      expect(english(resolveDisplayUnit('band', 'decimal').refusal)).toMatch(/percentage points/);
      expect(indonesian(resolveDisplayUnit('band', 'decimal').refusal)).toMatch(/poin persentase/);
    });

    it('overrides a unit the row carried from before it was a band', () => {
      expect(resolveDisplayUnit('band', undefined, 'percent')).toEqual({ unit: 'points' });
    });
  });

  describe('an at-or-above ratio', () => {
    it('defaults to decimal, which writes the stored value unchanged', () => {
      expect(resolveDisplayUnit('gte')).toEqual({ unit: 'decimal' });
    });

    it('takes the unit it is asked for', () => {
      expect(resolveDisplayUnit('gte', 'percent')).toEqual({ unit: 'percent' });
    });

    it('keeps the unit it already had when only the rule is touched', () => {
      expect(resolveDisplayUnit('gte', undefined, 'percent')).toEqual({ unit: 'percent' });
    });

    it('drops points when it stops being a band, rather than keeping a unit that means nothing', () => {
      expect(resolveDisplayUnit('gte', undefined, 'points')).toEqual({ unit: 'decimal' });
    });

    it('refuses points', () => {
      expect(english(resolveDisplayUnit('gte', 'points').refusal)).toMatch(/Points are for the balance rule/);
      expect(indonesian(resolveDisplayUnit('gte', 'points').refusal)).toMatch(/^Poin hanya untuk aturan keseimbangan/);
    });
  });

  it('refuses a unit that is not one, naming it', () => {
    expect(english(resolveDisplayUnit('gte', 'basis_points').refusal)).toMatch(/^basis_points is not/);
    expect(indonesian(resolveDisplayUnit('gte', 'basis_points').refusal)).toMatch(/^basis_points bukan cara/);
  });
});

describe('defaultDisplayUnitFor', () => {
  it('gives each of the five its platform unit', () => {
    expect(Object.fromEntries(SEED_RATIO_DEFINITIONS.map((r) => [r.code, defaultDisplayUnitFor(r.code, r.comparison)])))
      .toEqual({
        SELLING_VS_RECRUITMENT: 'points',
        SELLING_SUCCESS_RATE: 'percent',
        RECRUITMENT_SUCCESS_RATE: 'percent',
        LEADS_PER_ACTIVITY: 'decimal',
        // *Set appointment to meeting*, a share of the appointments set (ADR-0160 §2).
        MEETING_PER_APPROACH: 'percent',
      });
  });

  it('lets the row’s rule outrank its seed', () => {
    // An Owner may have turned a seeded ratio into a band since provisioning. The seed unit
    // is a starting point; the rule is a fact about the row.
    expect(defaultDisplayUnitFor('LEADS_PER_ACTIVITY', 'band')).toBe('points');
    expect(defaultDisplayUnitFor('SELLING_VS_RECRUITMENT', 'gte')).toBe('decimal');
  });

  it('takes the rule’s default for a code the platform did not seed', () => {
    expect(defaultDisplayUnitFor('REFERRAL_RATE', 'gte')).toBe('decimal');
    expect(defaultDisplayUnitFor('REFERRAL_BALANCE', 'band')).toBe('points');
  });
});
