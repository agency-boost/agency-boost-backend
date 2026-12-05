import mongoose from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { campaignCodeFrom } from '@/domain/constants';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import { CampaignAgentService } from './campaign-agent.service';

const NOW = new Date('2026-11-24T02:00:00Z');
const KPM_A = '66f0000000000000000033e1';
const KPM_B = '66f0000000000000000033e2';
const COMPANY = '66f0000000000000000033e3';

const owner = (kpmId: string) => new RequestContext('u1', 'none', {
  membershipId: `mem-${kpmId}`, kpmId, orgLevelCode: 'AB', hierarchyRole: 'ab',
  status: 'active', isKpmOwner: true, isKpmAdmin: false, directCount: 0,
} as never);
const agent = (kpmId: string) => new RequestContext('u2', 'none', {
  membershipId: `agent-${kpmId}`, kpmId, orgLevelCode: 'AGENT', hierarchyRole: 'agent',
  status: 'active', isKpmOwner: false, isKpmAdmin: false, directCount: 0,
} as never);

/**
 * **P19.33-T4 — the campaign form's small changes** (UI-227 of 24 November; ADR-0292 §7): the code generated from the
 * title, whole months, *Semua* by default, the picture in place of the emoji and the colour, no requirement at all.
 */
describe('P19.33-T4 the campaign form (UI-227, ADR-0292 §7)', () => {
  let wired: ReturnType<typeof configModule>;

  beforeAll(async () => {
    await startMongo();
    wired = configModule(NOW);
  });
  afterAll(stopMongo);

  beforeEach(async () => {
    await clearCollections();
    await (wired.kpms as { create: (d: unknown) => Promise<unknown> }).create([
      { _id: KPM_A, companyId: COMPANY, code: '0417', branchName: 'A', timezone: 'Asia/Jakarta' },
      { _id: KPM_B, companyId: COMPANY, code: '0999', branchName: 'B', timezone: 'Asia/Jakarta' },
    ]);
  });

  /** *Pruprosper*, December 2026 — whole months, open to everybody, a customer cashback with no requirement. */
  const pruprosper = (over: Record<string, unknown> = {}) => ({
    title: 'Pruprosper',
    startsAt: '2026-11-30T17:00:00Z',
    endsAt: '2026-12-31T16:59:59Z',
    reward: 'Customer 25% cashback',
    requirements: [],
    appliesToOrgLevelCodes: [],
    ...over,
  });

  it('P19.33-T4 AC-1 the code is generated from the title, then _2 for a second of the same name', async () => {
    const first = await wired.campaigns.create(owner(KPM_A), pruprosper());
    const second = await wired.campaigns.create(owner(KPM_A), pruprosper());
    expect([first.code, second.code]).toEqual(['PRUPROSPER', 'PRUPROSPER_2']);
    // Another office's own *Pruprosper* is its own name.
    expect((await wired.campaigns.create(owner(KPM_B), pruprosper())).code).toBe('PRUPROSPER');
    expect(campaignCodeFrom('Pruprosper Des 2026')).toBe('PRUPROSPER_DES_2026');
    expect(campaignCodeFrom('10 Tips')).toBe('TIPS');
    expect(campaignCodeFrom('!!')).toBe('CAMPAIGN');
  });

  it('P19.33-T4 AC-1 a campaign with no requirement, open to everybody, over whole months — Mulai 1 Des for an agent', async () => {
    const saved = await wired.campaigns.create(owner(KPM_A), pruprosper());
    expect(saved).toMatchObject({ requirements: [], appliesToOrgLevelCodes: [], phase: 'upcoming' });
    await wired.campaignAgent.chase(agent(KPM_A), saved.code);
    const chasing = await wired.campaignAgent.chasing(agent(KPM_A), undefined);
    expect(chasing.campaigns.find((c) => c.code === saved.code)).toMatchObject({ runs: 'Mulai 1 Des' });
  });

  it('P19.33-T4 AC-1 refuses part of a month, whatever the campaign asks for', async () => {
    await expect(wired.campaigns.create(owner(KPM_A), pruprosper({ startsAt: '2026-12-04T17:00:00Z' })))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('P19.33-T4 AC-1 the picture: signed into the office’s folder, confirmed on the save, drawn for an agent', async () => {
    const signed = await wired.campaigns.requestPosterUpload(owner(KPM_A), { filename: 'pruprosper.png', mimeType: 'image/png', bytes: 200_000 });
    expect(signed.storageKey).toContain('campaign-posters');
    const saved = await wired.campaigns.create(owner(KPM_A), pruprosper({ poster: { image: signed.storageKey } }));
    expect(saved.poster).toMatchObject({ emoji: '🎯', color: 'navy', imageUrl: expect.stringContaining(signed.storageKey) });
    const list = await wired.campaignAgent.list(agent(KPM_A));
    expect(list.campaigns.find((c) => c.code === saved.code)!.poster.imageUrl).toContain(signed.storageKey);
    // Taken off: the card draws the emoji tile again.
    const off = await wired.campaigns.update(owner(KPM_A), saved.id, { poster: { image: null } });
    expect(off.poster.imageUrl).toBeNull();
  });

  it('P19.33-T4 AC-1 a poster whose picture fails to sign reads imageUrl null, the campaign still answers', async () => {
    const picture = async (filename: string) =>
      (await wired.campaigns.requestPosterUpload(owner(KPM_A), { filename, mimeType: 'image/png', bytes: 1000 })).storageKey;
    const [fine, broken] = [await picture('pruprosper.png'), await picture('tahun-baru.png')];
    const kept = await wired.campaigns.create(owner(KPM_A), pruprosper({ poster: { image: fine } }));
    const lost = await wired.campaigns.create(owner(KPM_A), pruprosper({ title: 'Tahun Baru', poster: { image: broken } }));

    // The link service refuses one key (a storage outage, a file gone): that picture alone goes unsigned.
    const urlFor = wired.assets.urlFor.bind(wired.assets);
    const signing = jest.spyOn(wired.assets, 'urlFor').mockImplementation(async (ctx, key) => {
      if (key === broken) throw new Error('signing failed');
      return urlFor(ctx, key);
    });
    try {
      const list = await wired.campaignAgent.list(agent(KPM_A));
      const poster = (code: string) => list.campaigns.find((c) => c.code === code)!.poster;
      expect(poster(kept.code).imageUrl).toContain(fine);
      expect(poster(lost.code)).toEqual({ emoji: '🎯', color: 'navy', imageUrl: null });
      expect((await wired.campaignAgent.detail(agent(KPM_A), lost.code)).poster.imageUrl).toBeNull();
    } finally {
      signing.mockRestore();
    }
  });

  it('P19.33-T4 AC-1 without the asset service a campaign’s picture is never drawn: the emoji tile, imageUrl null', async () => {
    const signed = await wired.campaigns.requestPosterUpload(owner(KPM_A), { filename: 'pruprosper.png', mimeType: 'image/png', bytes: 1000 });
    const saved = await wired.campaigns.create(owner(KPM_A), pruprosper({ poster: { image: signed.storageKey } }));
    // The service as a module without `AssetService` builds it: the token is optional (P19.33-T4, ADR-0292 §7).
    const unsigned = new CampaignAgentService(
      wired.campaignRows, wired.campaignChases, wired.campaignChaseReadings, wired.campaignEvaluation, wired.coach,
      wired.memberships, wired.audit, new TenantDay(wired.kpms as never, wired.clock), wired.clock,
    );

    const list = await unsigned.list(agent(KPM_A));
    expect(list.campaigns.find((c) => c.code === saved.code)!.poster).toEqual({ emoji: '🎯', color: 'navy', imageUrl: null });
  });

  it('P19.33-T4 AC-1 refuses a picture of another type or over 5 MB before anything is signed', async () => {
    await expect(wired.campaigns.requestPosterUpload(owner(KPM_A), { filename: 'x.pdf', mimeType: 'application/pdf', bytes: 1000 }))
      .rejects.toMatchObject({ code: 'ASSET_TYPE_NOT_ALLOWED' });
    await expect(wired.campaigns.requestPosterUpload(owner(KPM_A), { filename: 'x.png', mimeType: 'image/png', bytes: 6 * 1024 * 1024 }))
      .rejects.toMatchObject({ code: 'ASSET_TOO_LARGE' });
  });

  it('P19.33-T4 AC-1 another office’s picture is never attached: 404, and nothing saved', async () => {
    const theirs = await wired.campaigns.requestPosterUpload(owner(KPM_B), { filename: 'b.png', mimeType: 'image/png', bytes: 1000 });
    await expect(wired.campaigns.create(owner(KPM_A), pruprosper({ poster: { image: theirs.storageKey } })))
      .rejects.toMatchObject({ status: 404 });
    expect(await wired.campaigns.list(owner(KPM_A))).toEqual([]);
  });

  it('the permission review of 19.32–19.41, finding 8: the office’s own picture from another folder is never a poster — 404', async () => {
    // An image this office uploaded for something else (an event's picture): its own key, an image, but not `campaign-posters`.
    const elsewhere = await wired.assets.requestUpload(owner(KPM_A), { folder: 'events', filename: 'acara.png', mimeType: 'image/png', bytes: 1000 });
    expect(elsewhere.storageKey).toContain(`/${KPM_A}/events/`);
    await expect(wired.campaigns.create(owner(KPM_A), pruprosper({ poster: { image: elsewhere.storageKey } })))
      .rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(await wired.campaigns.list(owner(KPM_A))).toEqual([]);

    // And on a change: the stored poster stays, and the other file is neither confirmed nor held.
    const signed = await wired.campaigns.requestPosterUpload(owner(KPM_A), { filename: 'poster.png', mimeType: 'image/png', bytes: 1000 });
    const saved = await wired.campaigns.create(owner(KPM_A), pruprosper({ poster: { image: signed.storageKey } }));
    await expect(wired.campaigns.update(owner(KPM_A), saved.id, { poster: { image: elsewhere.storageKey } }))
      .rejects.toMatchObject({ status: 404 });
    expect((await wired.campaigns.list(owner(KPM_A)))[0].poster.imageUrl).toContain(signed.storageKey);
    expect(await mongoose.connection.db!.collection('assets').findOne({ storageKey: elsewhere.storageKey }))
      .toMatchObject({ uploadState: 'pending', refCount: 0 });
  });
});
