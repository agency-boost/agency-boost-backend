import mongoose from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { clearCollections, startMongo, stopMongo } from '../../../../test/mongo';
import { configModule } from '../../../../test/config-module';
import type { AdoptionCategoryKey } from './adoption.categories';
import type { ComplianceScope } from './compliance-category';

/** 10:00 on 17 December 2026 in Jakarta. */
const NOW = new Date('2026-12-17T03:00:00Z');
const KPM_A = '66f0000000000000000000a1';
const KPM_B = '66f0000000000000000000b1';
const [A, B, C, D, E, F, G] = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
const owner = new RequestContext('u-owner', 'none', {
  membershipId: 'owner', kpmId: KPM_A, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active', isKpmOwner: true,
  isKpmAdmin: false, directCount: 0,
} as never);
const scope = (memberIds: string[]) => ({
  ctx: owner, office: { timezone: 'Asia/Jakarta' }, today: '2026-12-17', year: {}, memberIds,
}) as unknown as ComplianceScope;
const at = (iso: string) => new Date(`${iso}T05:00:00Z`);

/** **The five cards of 17 December 2026**, read from real rows: the spec's test cases, and another KPM's rows never read. */
describe('the adoption cards (the Compliance spec, 2026-12-17)', () => {
  let wired: ReturnType<typeof configModule>;
  beforeAll(async () => { await startMongo(); wired = configModule(NOW); });
  afterAll(stopMongo);
  beforeEach(() => clearCollections());

  const put = (collection: string, rows: Record<string, unknown>[]) =>
    mongoose.connection.db!.collection(collection).insertMany(rows.map((r) => ({ kpmId: KPM_A, deletedAt: null, ...r })) as never);
  const read = async (key: AdoptionCategoryKey, ids: string[]) => {
    const { chip, cells } = await wired.adoption.reader(key).read(scope(ids), { selected: true, item: null });
    return { chip, of: (id: string) => cells!.get(id) };
  };
  const device = (membershipId: string, over: Record<string, unknown> = {}) => ({
    membershipId, deviceId: `dev-${membershipId}-${String(over.platform ?? 'android')}`, platform: 'android', permission: 'default',
    askedCount: 0, neverAsk: false, lastStandaloneAt: null, ...over,
  });

  it('Home screen: 30 days from the icon, an older one lapsed, an iPhone not installed, nobody without a device', async () => {
    await put('deviceSessions', [
      device(A, { lastStandaloneAt: at('2026-12-16') }),
      device(B, { lastStandaloneAt: at('2026-11-06') }),
      device(C, { platform: 'ios' }),
      device(D, { lastStandaloneAt: at('2026-11-17') }),
      device(E, { kpmId: KPM_B, lastStandaloneAt: at('2026-12-16') }),
    ]);
    const { chip, of } = await read('homescreen', [A, B, C, D, E]);
    expect(chip).toEqual({ count: 2, of: 5 });
    expect(of(A)).toEqual({ status: 'opened', done: true, on: '2026-12-16' });
    expect(of(B)).toEqual({ status: 'lapsed', done: false, on: '2026-11-06' });
    expect(of(C)?.status).toBe('ios_not_installed');
    // Exactly 30 days ago is still in.
    expect(of(D)?.done).toBe(true);
    expect(of(E)?.status).toBe('never');
  });

  it('Notifikasi: a live subscription is done; otherwise the first reason that applies, a phone’s before a laptop’s', async () => {
    const sub = (membershipId: string, over: Record<string, unknown> = {}) => ({ membershipId, deviceId: `d-${membershipId}`, removedReason: null, ...over });
    await put('pushSubscriptions', [
      sub(A), sub(A, { deviceId: 'second' }),
      sub(B, { deletedAt: at('2026-12-10'), removedReason: 'gone' }),
      sub(F, { deletedAt: at('2026-12-03'), removedReason: 'turned_off' }),
      sub(G, { kpmId: KPM_B }),
    ]);
    await put('deviceSessions', [
      device(B, { permission: 'denied' }), device(C, { neverAsk: true, askedCount: 2 }), device(D, { askedCount: 2 }),
      device(E, { platform: 'ios' }), device(E, { platform: 'desktop', permission: 'denied' }),
    ]);
    const { chip, of } = await read('notif', [A, B, C, D, E, F, G]);
    expect(chip).toEqual({ count: 1, of: 7 });
    expect(of(A)).toEqual({ status: 'active', done: true, on: null, count: 2 });
    expect([B, C, D, E, F, G].map((id) => of(id)?.status))
      .toEqual(['blocked', 'never_ask', 'later', 'ios_not_installed', 'turned_off', 'not_asked']);
    expect(of(D)?.count).toBe(2);
    expect(of(F)?.on).toBe('2026-12-03');
  });

  it('Calendar: an item of their own counts; one they are only invited to, or deleted, does not', async () => {
    await put('calendarEvents', [
      { organiserMembershipId: A, type: 'task', createdAt: at('2026-12-01'), attendees: [{ membershipId: B }] },
      { organiserMembershipId: A, type: 'client', createdAt: at('2026-12-14'), attendees: [] },
      { organiserMembershipId: C, type: 'task', createdAt: at('2026-12-14'), deletedAt: NOW },
      { organiserMembershipId: D, type: 'task', createdAt: at('2026-12-14'), kpmId: KPM_B },
    ]);
    const { chip, of } = await read('calendar', [A, B, C, D]);
    expect(chip).toEqual({ count: 1, of: 4 });
    expect(of(A)).toEqual({ status: 'added', done: true, on: '2026-12-14', count: 2 });
    expect(of(B)).toEqual({ status: 'none', done: false, on: null });
  });

  it('Proposal: a PDF once made counts, changed since or not; a draft alone does not', async () => {
    const proposal = (ownerMembershipId: string, over: Record<string, unknown> = {}) =>
      ({ ownerMembershipId, leadId: 'l', items: [{ id: 1 }], status: 'draft', firstDoneAt: null, doneAt: null, ...over });
    await put('proposals', [
      proposal(A, { firstDoneAt: at('2026-12-02'), doneAt: at('2026-12-12'), status: 'done' }),
      proposal(A, { firstDoneAt: at('2026-12-03') }), proposal(A),
      proposal(B), proposal(C, { items: [] }), proposal(D, { kpmId: KPM_B, firstDoneAt: at('2026-12-03') }),
    ]);
    const { chip, of } = await read('proposal', [A, B, C, D]);
    expect(chip).toEqual({ count: 1, of: 4 });
    expect(of(A)).toEqual({ status: 'made', done: true, on: '2026-12-12', count: 2 });
    expect([B, C, D].map((id) => of(id)?.status)).toEqual(['draft', 'none', 'none']);
  });

  it('Financial Needs Analysis: a saved one counts; a draft says how far it got', async () => {
    await put('fnaAnalyses', [
      { ownerMembershipId: A, leadId: 'l1', savedAt: at('2026-12-09') },
      { ownerMembershipId: D, leadId: 'l2', savedAt: at('2026-12-09'), kpmId: KPM_B },
    ]);
    await put('fnaDrafts', [
      { ownerMembershipId: A, leadId: 'l3', step: 'pertanyaan' }, { ownerMembershipId: B, leadId: 'l4', step: 'pertanyaan' },
      { ownerMembershipId: C, leadId: 'l5', step: 'hasil' }, { ownerMembershipId: C, leadId: 'l6', step: 'pertanyaan' },
    ]);
    const { chip, of } = await read('fna', [A, B, C, D]);
    expect(chip).toEqual({ count: 1, of: 4 });
    expect(of(A)).toEqual({ status: 'finished', done: true, on: '2026-12-09', count: 1 });
    expect([B, C, D].map((id) => of(id)?.status)).toEqual(['started', 'not_saved', 'none']);
  });

  it('Calendar, Proposal, FNA: 30 days (owner, 23 December 2026) — the 30th day back is in, the day before has lapsed', async () => {
    await put('calendarEvents', [
      { organiserMembershipId: A, type: 'task', createdAt: at('2026-11-18'), attendees: [] },
      { organiserMembershipId: B, type: 'task', createdAt: at('2026-11-17'), attendees: [] },
    ]);
    await put('proposals', [
      { ownerMembershipId: A, leadId: 'l', items: [{ id: 1 }], status: 'done', firstDoneAt: at('2026-11-18'), doneAt: at('2026-11-18') },
      { ownerMembershipId: B, leadId: 'l', items: [{ id: 1 }], status: 'done', firstDoneAt: at('2026-11-17'), doneAt: at('2026-11-17') },
    ]);
    await put('fnaAnalyses', [
      { ownerMembershipId: A, leadId: 'l1', savedAt: at('2026-11-18') },
      { ownerMembershipId: B, leadId: 'l2', savedAt: at('2026-11-17') },
    ]);
    for (const key of ['calendar', 'proposal', 'fna'] as const) {
      const { chip, of } = await read(key, [A, B]);
      expect([key, chip]).toEqual([key, { count: 1, of: 2 }]);
      expect([key, of(A)?.done]).toEqual([key, true]);
      expect([key, of(B)]).toEqual([key, { status: 'lapsed', done: false, on: '2026-11-17', count: 1 }]);
    }
  });
});
