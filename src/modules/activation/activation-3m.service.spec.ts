import { RequestContext } from '@/common/context/request-context';
import type { ProductionReadings } from '@/modules/production/production-readings';
import { Activation3MService, type Activation3MMember } from './activation-3m.service';

/** Edge 14 (owner, 23 Dec 2026): *not activated* waits for every month of the 90 days in the office's file. */
describe('Activation3MService.settle — Data belum lengkap', () => {
  const office = { today: '2026-12-20', month: '2026-12', timezone: 'Asia/Jakarta' };
  const ctx = RequestContext.forJob('kpm-a', 'spec');
  // Joined 1 June: day 90 is 29 August, so June, July and August make the window.
  const hire = (id: string, firstSaleDate: string | null = null): Activation3MMember => ({
    _id: id, joinedAs: 'new_hire', joinDate: '2026-06-01', firstSaleDate, leftAt: null, activation3M: null,
  } as Activation3MMember);

  function service(heldMonths: readonly string[]) {
    const writes: unknown[] = [];
    const memberships = { updateMany: async (_c: unknown, filter: unknown, update: unknown) => { writes.push({ filter, update }); } };
    const production = {
      officeMonths: async () => new Map(heldMonths.map((m) => [m, { held: true }])),
    } as unknown as ProductionReadings;
    return { svc: new Activation3MService(memberships as never, {} as never, { now: () => new Date() } as never, production), writes };
  }

  it('a month of the 90 days not uploaded: in progress, kept nowhere, named incomplete', async () => {
    const { svc, writes } = service(['2026-06', '2026-08']);
    const incomplete = new Set<string>();
    const results = await svc.settle(ctx, [hire('a')], office, { incomplete });
    expect(results.get('a')).toBe('in_progress');
    expect([...incomplete]).toEqual(['a']);
    expect(writes).toEqual([]);
  });

  it('every month uploaded: not activated, kept', async () => {
    const { svc, writes } = service(['2026-06', '2026-07', '2026-08']);
    const incomplete = new Set<string>();
    const results = await svc.settle(ctx, [hire('a')], office, { incomplete });
    expect(results.get('a')).toBe('not_activated');
    expect(incomplete.size).toBe(0);
    expect(writes).toHaveLength(1);
  });

  it('a first sale by day 90 activates whatever the file holds', async () => {
    const { svc } = service([]);
    const incomplete = new Set<string>();
    expect((await svc.settle(ctx, [hire('a', '2026-07-10')], office, { incomplete })).get('a')).toBe('activated');
    expect(incomplete.size).toBe(0);
  });

  it('keepBeforeChange keeps nothing for somebody who joined today: their file\'s first sale decides (two clocks)', async () => {
    const writes: unknown[] = [];
    const joinedToday = { ...hire('a'), joinedAt: new Date('2026-12-20T03:00:00Z') };
    const joinedBefore = { ...hire('b'), joinedAt: new Date('2026-11-02T03:00:00Z') };
    const svc = new Activation3MService(
      { find: async () => [joinedToday, joinedBefore], updateMany: async (_c: unknown, filter: unknown) => { writes.push(filter); } } as never,
      { for: async () => office } as never,
      { now: () => new Date(), localDateFor: (_tz: string, at: Date) => at.toISOString().slice(0, 10) } as never,
    );
    await svc.keepBeforeChange(ctx, ['a', 'b']);
    expect(writes).toEqual([expect.objectContaining({ _id: { $in: ['b'] } })]);
  });
});
