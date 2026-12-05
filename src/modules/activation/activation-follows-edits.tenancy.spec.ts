import mongoose from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { SOURCE_READER } from '@/common/i18n/reader';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule, provisionOffice } from '../../../test/config-module';
import { followsAdminEdits, itemsAddedOnRepin } from './activation-rules';

/** 02:00 UTC on 24 November 2026: 09:00 in Jakarta, the office's today. */
const NOW = new Date('2026-11-24T02:00:00Z');
const KPM_A = '66f0000000000000000033a1';
const KPM_B = '66f0000000000000000033b1';
const COMPANY = '66f0000000000000000033c1';

function owner(kpmId: string) {
  return new RequestContext('u1', 'none', {
    membershipId: `mem-${kpmId}`, kpmId, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
    isKpmOwner: true, isKpmAdmin: false, directCount: 0,
  }).withReader(SOURCE_READER);
}

/**
 * **P19.33-T3 — the activation checklist follows the admin's edits** (UI-226 of 24 November; ADR-0292 §4). A publish
 * re-pins every open activation inside the office's window to the new version: the ticks kept by code, each item the
 * version adds listed as *Baru*. Felicia (day 16) moves; Gita (day 120, past the 90 days) keeps her version; office B's
 * hire is never read.
 */
describe('P19.33-T3 the activation checklist follows admin edits (ADR-0292 §4)', () => {
  let wired: ReturnType<typeof configModule>;
  const db = () => mongoose.connection.db!;

  beforeAll(async () => {
    await startMongo();
    wired = configModule(NOW);
  });
  afterAll(stopMongo);

  beforeEach(async () => {
    await clearCollections();
    await provisionOffice(wired, KPM_A, COMPANY);
    await provisionOffice(wired, KPM_B, COMPANY);
    await db().collection('kpms').updateMany({}, { $set: { 'settings.activationWindowDays': 90 } });
  });

  /** An open activation pinned to the office's version 1, started `startDate`, with `INSURANCE_BASICS` ticked. */
  async function hire(kpmId: string, membershipId: string, startDate: string) {
    const v1 = await db().collection('activationTemplates').findOne({ kpmId, version: 1 });
    await db().collection('activationProgress').insertOne({
      kpmId, membershipId, templateId: String(v1!._id), templateVersion: 1, startDate, origin: 'joined',
      items: [{ code: 'INSURANCE_BASICS', done: true, doneAt: new Date('2026-11-20T03:00:00Z'), source: 'hire',
        doneByMembershipId: membershipId, recordCollection: null, recordId: null, note: null, date: null }],
      addedItems: [], note: null, graduatedAt: null, graduatedByMembershipId: null, version: 1, deletedAt: null,
      startCorrectedAt: null, startCorrectedByMembershipId: null, createdBy: null, updatedBy: null,
    });
  }

  /** The owner adds *Grow 1, 2, 3, 4* to *Pengenalan* and publishes version 2. */
  async function addGrowAndPublish(kpmId: string) {
    const view = await wired.activation.read(owner(kpmId));
    const aspects = view.published!.aspects.map((aspect, i) => ({
      code: aspect.code,
      label: aspect.label,
      items: [
        ...aspect.items.map((item) => ({ code: item.code, label: item.label, autoLink: item.autoLink })),
        ...(i === 0 ? [{ code: 'GROW_1234', label: 'Grow 1, 2, 3, 4', autoLink: null }] : []),
      ],
    }));
    await wired.activation.saveDraft(owner(kpmId), { aspects });
    return wired.activation.publish(owner(kpmId));
  }

  const row = (membershipId: string) => db().collection('activationProgress').findOne({ membershipId });

  it('P19.33-T3 AC-1 a hire inside her 90 days moves to the new version: old ticks kept, the new item listed as Baru', async () => {
    await hire(KPM_A, 'felicia', '2026-11-09'); // day 16
    await addGrowAndPublish(KPM_A);

    const felicia = await row('felicia');
    expect(felicia).toMatchObject({ templateVersion: 2, version: 2 });
    expect(felicia!.items).toEqual([expect.objectContaining({ code: 'INSURANCE_BASICS', done: true })]);
    expect(felicia!.addedItems).toEqual([{ code: 'GROW_1234', addedAt: NOW }]);
    const audit = await db().collection('auditLog').findOne({ action: 'activation_checklist.reached_open_hires' });
    expect(audit).toMatchObject({ kpmId: KPM_A, after: { version: 2, hires: 1 } });
  });

  it('P19.33-T3 AC-1 her checklist serves the new item with when it was added, and the old tick done', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const membership = await db().collection('memberships').insertOne({
      kpmId: KPM_A, userId, role: 'agent', status: 'active', joinedAs: 'new_hire', joinDate: '2026-11-09',
      orgLevelCode: 'AGENT', leaderId: null, ancestorIds: [], deletedAt: null,
    });
    const id = String(membership.insertedId);
    await hire(KPM_A, id, '2026-11-09');
    await addGrowAndPublish(KPM_A);

    const me = new RequestContext(userId, 'none', {
      membershipId: id, kpmId: KPM_A, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
      isKpmOwner: false, isKpmAdmin: false, directCount: 0,
    }).withReader(SOURCE_READER);
    const view = await wired.activationProgress.mine(me) as Awaited<ReturnType<typeof wired.activationProgress.mine>> & {
      aspects: { items: { code: string }[] }[];
    };
    const items = view.aspects.flatMap((a) => a.items);
    expect(items.find((i) => i.code === 'GROW_1234')).toMatchObject({ done: false, addedAt: NOW.toISOString(), link: null });
    expect(items.find((i) => i.code === 'INSURANCE_BASICS')).toMatchObject({ done: true, addedAt: null });
  });

  it('P19.33-T3 AC-1 a hire past the window keeps her version; office B’s hire is never touched', async () => {
    await hire(KPM_A, 'gita', '2026-07-27'); // day 121
    await hire(KPM_B, 'other', '2026-11-09');
    await addGrowAndPublish(KPM_A);

    expect(await row('gita')).toMatchObject({ templateVersion: 1, addedItems: [] });
    expect(await row('other')).toMatchObject({ templateVersion: 1, addedItems: [] });
  });

  it('P19.33-T3 AC-1 a graduated hire keeps her version', async () => {
    await hire(KPM_A, 'hana', '2026-11-09');
    await db().collection('activationProgress').updateOne({ membershipId: 'hana' }, { $set: { graduatedAt: new Date('2026-11-20T03:00:00Z') } });
    await addGrowAndPublish(KPM_A);
    expect(await row('hana')).toMatchObject({ templateVersion: 1 });
  });

  it('P19.33-T3 AC-1 the rules, pure', () => {
    expect(itemsAddedOnRepin(['A', 'B'], ['A', 'C', 'B', 'D'], [])).toEqual(['C', 'D']);
    expect(itemsAddedOnRepin(['A'], ['A', 'C'], ['C'])).toEqual([]);
    expect(followsAdminEdits({ state: 'open', day: 90, windowDays: 90 })).toBe(true);
    expect(followsAdminEdits({ state: 'open', day: 91, windowDays: 90 })).toBe(false);
    expect(followsAdminEdits({ state: 'graduated', day: 3, windowDays: 90 })).toBe(false);
    expect(followsAdminEdits({ state: 'expired', day: 3, windowDays: 90 })).toBe(false);
    expect(followsAdminEdits({ state: 'open', day: 3, windowDays: 0 })).toBe(false);
  });
});
