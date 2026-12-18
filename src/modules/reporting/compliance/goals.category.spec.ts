import { FixedClock } from '@/common/clock/clock.port';
import type { ComplianceScope } from './compliance-category';
import { GoalsComplianceCategory } from './goals.category';

/**
 * **UI-307** (R2, 2026-12-17): a goal counts whoever filled it in, and the row says when it was somebody else.
 * `goalSet`'s own cases are `domain/metrics/goal-set.spec.ts`'s.
 */
describe('UI-307 Goal Setting says whether somebody else filled it in', () => {
  const SAVED = new Date('2026-11-17T23:30:00Z');
  const plan = (savedByMembershipId: string | null, annualApeTargetMinor = 100) => (
    { projected: { annualApeTargetMinor }, savedAt: SAVED.toISOString(), savedByMembershipId });
  const plans = new Map<string, unknown>([
    ['own', plan('own')], ['led', plan('leader')], ['nobody', plan(null)], ['zero', plan('leader', 0)],
  ]);
  const ids = [...plans.keys()];
  const scope = {
    ctx: {}, office: { timezone: 'Asia/Jakarta' }, today: '2026-11-20', memberIds: ids,
  } as unknown as ComplianceScope;
  const category = new GoalsComplianceCategory({ plansOf: async () => plans } as never, new FixedClock(new Date('2026-11-20T03:00:00Z')));

  it('flags a leader’s goal, not the person’s own, not one that names nobody; each of them is done', async () => {
    const { chip, cells } = await category.read(scope, { selected: true, item: null });
    const set = { status: 'set', done: true, on: '2026-11-18' };
    expect(Object.fromEntries(cells!)).toEqual({
      own: { ...set, filledByOther: false },
      led: { ...set, filledByOther: true },
      nobody: { ...set, filledByOther: false },
      // No APE target: not set, and nothing to say about who saved it.
      zero: { status: 'not_set', done: false, on: null },
    });
    expect(chip).toEqual({ count: 3, of: 4 });
  });
});
