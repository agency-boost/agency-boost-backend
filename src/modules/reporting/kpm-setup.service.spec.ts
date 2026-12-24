import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { PRODUCTION } from '@/domain/constants';
import { KpmSetup, type SetupFacts } from './kpm-setup.service';

const ctx = RequestContext.tenantRead('66f0000000000000000000a1', 'kpm-setup-spec');
const FACTS: SetupFacts = { today: '2026-09-14', month: '2026-09', timezone: 'Asia/Jakarta', headcount: 1, target: null, held: [] };

/** The card's reads over fakes: the office's row as given, its month rows as given, and nothing else held. */
function setup(office: Record<string, unknown> | null, months: Record<string, unknown>[]) {
  const kpms = { findById: () => ({ select: () => ({ lean: () => ({ exec: async () => office }) }) }) };
  const productionMonths = { find: jest.fn(async () => months) };
  return new KpmSetup(
    { marksOf: async () => new Map(), setOnce: jest.fn() } as never,
    kpms as never,
    { count: async () => 0 } as never,
    { exists: async () => false } as never,
    productionMonths as never,
    { count: async () => 0 } as never,
    { findOne: async () => null } as never,
    {} as never,
    new FixedClock(new Date('2026-09-14T03:00:00Z')),
  );
}

/**
 * **The setup card over an office row that says little** (P19.3-T2 AC-7; ADR-0214 §11): no creation stamp, no grace
 * of its own, a month row written before its revision was counted. The months still open are judged as the data upload
 * judges them, on the platform's grace.
 */
describe('KpmSetup.read over an office row that says little (P19.3-T2 AC-7)', () => {
  it('P19.3-T2 AC-7 an office with no creation stamp counts from January, on the platform’s grace days', async () => {
    const reading = await setup(null, []).read(ctx, FACTS);
    expect(reading.from).toBe('2026-01');
    // A month never written and past its schedule stays open `LOCK_GRACE_DAYS` (thirty) from today, 14 September;
    // August and September on their own schedules, thirty days after each ends.
    expect(PRODUCTION.LOCK_GRACE_DAYS).toBe(30);
    const closes = '2026-10-14';
    expect(reading.missing.slice(0, 7).map((m) => m.month)).toEqual(['01', '02', '03', '04', '05', '06', '07'].map((m) => `2026-${m}`));
    expect(reading.missing.slice(0, 7).every((m) => m.closesOn === closes)).toBe(true);
    expect(reading.missing[7]).toEqual({ month: '2026-08', closesOn: '2026-09-30' });
    expect(reading.missing[8]).toEqual({ month: '2026-09', closesOn: '2026-10-30' });
    expect(reading.setup).toMatchObject({ done: 0, branchFilled: false, openMonth: { month: '2026-01', closesOn: closes } });
  });

  it('ADR-0214 §11 a month row with no revision stored is a month never written: open past its schedule', async () => {
    // July's schedule closed on 30 August; never written, it stays open thirty days from today, 14 September.
    const reading = await setup({ createdAt: new Date('2026-07-02T03:00:00Z'), settings: {} }, [
      { month: '2026-07', lockOverride: null, firstWrittenOn: null },
    ]).read(ctx, FACTS);
    expect(reading.from).toBe('2026-07');
    expect(reading.missing[0]).toEqual({ month: '2026-07', closesOn: '2026-10-14' });
  });
});
