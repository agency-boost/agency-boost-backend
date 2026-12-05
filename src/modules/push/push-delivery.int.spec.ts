import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { PUSH_RULES } from '@/domain/constants';
import { clearCollections, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import { device, pushModels, pushOffice, vapidKeys, type Device } from '../../../test/push-office';
import type { PushItem } from './push-delivery';
import { OFFICE_JOIN_QUEUE } from './push-notices';
import { PUSH_WORDS } from './push-words';

const JKT = 'Asia/Jakarta';
const KPM_A = '66f0000000000000000000a1';
const KPM_B = '66f0000000000000000000b2';
const at = (local: string) => new Date(`${local}+07:00`);
const oid = () => new mongoose.Types.ObjectId();

const M = {
  owner: oid(), admin: oid(), leader: oid(), agent: oid(), asker: oid(), english: oid(), other: oid(),
};
const U = { owner: 'u-owner', admin: 'u-admin', leader: 'u-leader', agent: 'u-agent', asker: 'u-asker', other: 'u-other' };

/**
 * **P19.41-T3 — writing and sending a push** (ADR-0300 §5; R12): idempotent per notification, person and day; quiet hours
 * 21.00–07.00 queued to 07.00; five a day with N5 and N6 not counted; each switch; every live device, a dead one (404,
 * 410) ended on the spot; push off without VAPID keys. And the four sent at once — N4, N5, N6, N12 — to their audiences.
 */
describe('P19.41-T3 push delivery (ADR-0300 §5)', () => {
  const clock = new FixedClock(at('2026-11-30T10:00:00'));
  let office: ReturnType<typeof pushOffice>;
  const ctxA = RequestContext.forJob(KPM_A, 'push');
  const ctxB = RequestContext.forJob(KPM_B, 'push');
  let agentPhone: Device;

  beforeAll(async () => {
    await startMongo();
    pushModels();
    await syncIndexes();
  }, 60_000);

  afterAll(async () => {
    await stopMongo();
  });

  beforeEach(async () => {
    await clearCollections();
    clock.set(at('2026-11-30T10:00:00'));
    office = pushOffice(clock);
    const db = mongoose.connection.db!;
    await db.collection('kpms').insertMany([
      { _id: new mongoose.Types.ObjectId(KPM_A), code: '0417', status: 'active', timezone: JKT, owners: [{ userId: U.owner, since: new Date('2025-01-01') }], deletedAt: null },
      { _id: new mongoose.Types.ObjectId(KPM_B), code: '0555', status: 'active', timezone: JKT, owners: [{ userId: U.other, since: new Date('2025-01-01') }], deletedAt: null },
    ]);
    const m = (_id: mongoose.Types.ObjectId, kpmId: string, userId: string, over: Record<string, unknown> = {}) => ({
      _id, kpmId, userId, leaderCode: `LC-${userId}`, status: 'active', role: 'agent', orgLevelCode: 'AGENT', leaderId: null,
      ancestorIds: [], deletedAt: null, ...over,
    });
    await db.collection('memberships').insertMany([
      m(M.owner, KPM_A, U.owner, { role: 'ab', orgLevelCode: 'AB' }),
      m(M.admin, KPM_A, U.admin, { role: 'ab', orgLevelCode: 'AB', adminAccess: { isKpmAdmin: true } }),
      m(M.leader, KPM_A, U.leader, { role: 'ab', orgLevelCode: 'AB', directCounts: { total: 1 } }),
      m(M.agent, KPM_A, U.agent, { leaderId: String(M.leader), ancestorIds: [String(M.leader)] }),
      m(M.asker, KPM_A, U.asker, { status: 'pending' }),
      m(M.english, KPM_A, 'u-english'),
      m(M.other, KPM_B, U.other, { role: 'ab', adminAccess: { isKpmAdmin: true } }),
    ]);
    await db.collection('users').insertMany([
      { _id: oid(), email: 'en@example.test', locale: 'en' },
    ]);
    agentPhone = device();
    await subscribe(KPM_A, M.agent, U.agent, agentPhone);
  });

  async function subscribe(kpmId: string, membershipId: mongoose.Types.ObjectId, userId: string, d: Device) {
    await office.models.subscriptions.create({
      kpmId, membershipId: String(membershipId), userId, deviceId: `dev-${d.endpoint.slice(-8)}`, endpoint: d.endpoint,
      p256dh: d.p256dh, auth: d.auth, platform: 'android', standalone: false,
    });
  }

  const item = (over: Partial<PushItem> = {}): PushItem => ({
    kind: 'N4', membershipId: String(M.agent), userId: U.agent, ref: 'upd-1', day: '2026-11-30',
    url: '/agency-update/upd-1', words: PUSH_WORDS.agencyUpdate({ title: 'Kontes Q4 · Trip Bali' }), ...over,
  });
  const rows = (filter: Record<string, unknown> = {}) => office.models.notices.find(filter).lean().exec() as Promise<Array<Record<string, unknown>>>;

  it('AC-1 sends to the device: encrypted, signed, and what the phone shows is the title, one line, the path and a tag', async () => {
    await office.delivery.queue(ctxA, JKT, [item()]);
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ sent: 1, skipped: 0 });
    expect(office.service.shown(agentPhone)).toEqual([
      { title: 'Agency Update', body: 'Kontes Q4 · Trip Bali', url: '/agency-update/upd-1', tag: 'N4:upd-1' },
    ]);
    const request = office.service.received[0];
    expect(request.headers).toMatchObject({
      'Content-Encoding': 'aes128gcm', TTL: String(PUSH_RULES.TTL_SECONDS), 'Content-Type': 'application/octet-stream',
    });
    expect(request.headers.Authorization).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/);
    expect(await rows()).toEqual([expect.objectContaining({ status: 'sent', sentDay: '2026-11-30', devices: 1, counted: true })]);
  });

  it('AC-1 idempotent per notification, person and day: the same notice twice is one row and one push', async () => {
    expect(await office.delivery.queue(ctxA, JKT, [item(), item()])).toHaveLength(1);
    expect(await office.delivery.queue(ctxA, JKT, [item()])).toHaveLength(0);
    await office.delivery.deliverDue(ctxA, JKT);
    await office.delivery.deliverDue(ctxA, JKT);
    expect(office.service.received).toHaveLength(1);
    // Another day is another notice.
    expect(await office.delivery.queue(ctxA, JKT, [item({ day: '2026-12-01' })])).toHaveLength(1);
  });

  it('AC-1 quiet hours: a notice at 22.15 waits to 07.00 the next morning, then goes', async () => {
    clock.set(at('2026-11-30T22:15:00'));
    await office.delivery.queue(ctxA, JKT, [item()]);
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ sent: 0 });
    expect((await rows())[0]).toMatchObject({ status: 'queued', dueAt: at('2026-12-01T07:00:00') });
    clock.set(at('2026-12-01T06:55:00'));
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ sent: 0 });
    clock.set(at('2026-12-01T07:00:00'));
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ sent: 1 });
    // Sent on the 1st: it counts toward the 1st's five.
    expect((await rows())[0]).toMatchObject({ status: 'sent', sentDay: '2026-12-01' });
  });

  it('AC-1 a member who turned quiet hours off is sent at once, at any hour', async () => {
    await office.models.settings.create({ kpmId: KPM_A, membershipId: String(M.agent), quietHours: false });
    clock.set(at('2026-11-30T23:00:00'));
    await office.delivery.queue(ctxA, JKT, [item()]);
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ sent: 1 });
  });

  it('AC-1 five a day: the sixth counted notice is not sent; N5 and N6 are not counted', async () => {
    const six = [1, 2, 3, 4, 5, 6].map((n) => item({ ref: `upd-${n}`, url: `/agency-update/upd-${n}` }));
    await office.delivery.queue(ctxA, JKT, six);
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ sent: 5, skipped: 1 });
    expect(await rows({ status: 'skipped' })).toEqual([expect.objectContaining({ reason: 'cap', ref: 'upd-6' })]);
    await office.delivery.queue(ctxA, JKT, [
      item({ kind: 'N5', ref: 'ask-1', url: OFFICE_JOIN_QUEUE, words: PUSH_WORDS.joinRequest() }),
      item({ kind: 'N6', ref: 'approved', url: '/home', words: PUSH_WORDS.joinDecided({ approved: true }) }),
    ]);
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ sent: 2, skipped: 0 });
    // The next office day starts a new five.
    clock.set(at('2026-12-01T10:00:00'));
    await office.delivery.queue(ctxA, JKT, [item({ ref: 'upd-7', day: '2026-12-01' })]);
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ sent: 1 });
  });

  it('AC-1 a switch turned off holds, read when it is sent', async () => {
    await office.delivery.queue(ctxA, JKT, [item()]);
    await office.models.settings.create({ kpmId: KPM_A, membershipId: String(M.agent), off: ['agency_update'] });
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ sent: 0, skipped: 1 });
    expect((await rows())[0]).toMatchObject({ status: 'skipped', reason: 'muted' });
    expect(office.service.received).toHaveLength(0);
  });

  it('AC-1 a member with no device is skipped, never an error', async () => {
    await office.delivery.queue(ctxA, JKT, [item({ membershipId: String(M.leader), userId: U.leader })]);
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ skipped: 1 });
    expect((await rows())[0]).toMatchObject({ reason: 'no_device' });
  });

  it('R12 subscription cleanup: 410 from the push service ends that device on the spot; the live one still gets it', async () => {
    const laptop = device('wns2-sg2p.notify.windows.com');
    await subscribe(KPM_A, M.agent, U.agent, laptop);
    office.service.answer(agentPhone.endpoint, 410);
    await office.delivery.queue(ctxA, JKT, [item()]);
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ sent: 1 });
    const subs = await office.models.subscriptions.find({ endpoint: agentPhone.endpoint }).lean().exec();
    expect(subs[0]).toMatchObject({ removedReason: 'gone' });
    expect((subs[0] as { deletedAt?: unknown }).deletedAt).toBeInstanceOf(Date);
    expect((await rows())[0]).toMatchObject({ status: 'sent', devices: 1 });
    // Never tried again.
    await office.delivery.queue(ctxA, JKT, [item({ ref: 'upd-2' })]);
    await office.delivery.deliverDue(ctxA, JKT);
    expect(office.service.received.filter((r) => r.endpoint === agentPhone.endpoint)).toHaveLength(1);
  });

  it('R12 404 is gone too; with no live device left the notice is skipped', async () => {
    office.service.answer(agentPhone.endpoint, 404);
    await office.delivery.queue(ctxA, JKT, [item()]);
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ skipped: 1 });
    expect(await office.models.subscriptions.countDocuments({ deletedAt: null })).toBe(0);
  });

  it('a push service that fails is tried again at the next runs, three times in all, then given up', async () => {
    office.service.answer(agentPhone.endpoint, 503);
    await office.delivery.queue(ctxA, JKT, [item()]);
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ retried: 1 });
    expect((await rows())[0]).toMatchObject({ status: 'queued', attempts: 1 });
    clock.advance(PUSH_RULES.TICK_MINUTES * 60_000);
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ retried: 1 });
    clock.advance(PUSH_RULES.TICK_MINUTES * 60_000);
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ failed: 1 });
    expect((await rows())[0]).toMatchObject({ status: 'failed', attempts: 3, reason: 'refused' });
    // The device is not ended: it did not say it was gone.
    expect(await office.models.subscriptions.countDocuments({ deletedAt: null })).toBe(1);
  });

  it('N3 a reminder that would wait past its start is never sent', async () => {
    clock.set(at('2026-11-30T06:05:00'));
    await office.delivery.queue(ctxA, JKT, [item({
      kind: 'N3', ref: 'event:e1', url: '/events/e1', expiresAt: at('2026-11-30T06:30:00'),
      words: PUSH_WORDS.schedule({ startsAt: at('2026-11-30T06:30:00'), timezone: JKT, eventTitle: 'Rapat pagi' }),
    })]);
    expect((await rows())[0]).toMatchObject({ status: 'skipped', reason: 'expired' });
    clock.set(at('2026-11-30T07:00:00'));
    await office.delivery.deliverDue(ctxA, JKT);
    expect(office.service.received).toHaveLength(0);
  });

  it('writes each notice in the person’s own language (users.locale)', async () => {
    const english = await mongoose.connection.db!.collection('users').findOne({ locale: 'en' });
    const phone = device();
    await subscribe(KPM_A, M.english, String(english!._id), phone);
    await office.delivery.queue(ctxA, JKT, [item({ kind: 'N2', ref: '', membershipId: String(M.english), userId: String(english!._id),
      url: '/activity/log', words: PUSH_WORDS.evening({ streak: 4 }) })]);
    await office.delivery.deliverDue(ctxA, JKT);
    expect(office.service.shown(phone)[0]).toMatchObject({ title: 'Log today’s activity', body: 'Nothing logged yet. Keep your 4-day streak.' });
  });

  it('cross-tenant: a notice written in KPM B never reaches a device registered in KPM A', async () => {
    await office.delivery.queue(ctxB, JKT, [item()]);
    expect(await office.delivery.deliverDue(ctxB, JKT)).toMatchObject({ sent: 0, skipped: 1 });
    expect(office.service.received).toHaveLength(0);
    expect(await office.delivery.deliverDue(ctxA, JKT)).toMatchObject({ sent: 0, skipped: 0 });
  });

  it('OD-499 push off — no VAPID keys — writes nothing and sends nothing', async () => {
    const off = pushOffice(clock, null);
    expect(off.delivery.enabled).toBe(false);
    expect(await off.delivery.queue(ctxA, JKT, [item()])).toEqual([]);
    expect(await off.delivery.deliverDue(ctxA, JKT)).toEqual({ sent: 0, skipped: 0, failed: 0, retried: 0 });
    await off.notices.agencyUpdatePosted({ kpmId: KPM_A, updateId: 'u1', title: 'X' }, [{ userId: U.agent, membershipId: String(M.agent) }]);
    expect(await rows()).toEqual([]);
    expect(off.service.received).toHaveLength(0);
    expect(await off.delivery.confirm(agentPhone, PUSH_WORDS.confirmation(), 'id')).toBe(false);
  });

  it('R12 the confirmation push goes at once, whatever the hour, in no ledger', async () => {
    clock.set(at('2026-11-30T23:30:00'));
    expect(await office.delivery.confirm(agentPhone, PUSH_WORDS.confirmation(), 'id')).toBe(true);
    expect(office.service.shown(agentPhone)).toEqual([{
      title: 'Notifikasi AgencyBoost aktif ✓', body: '07.30 jadwal hari ini · 20.00 pengingat isi aktivitas', url: '/home', tag: 'confirmation',
    }]);
    expect(await rows()).toEqual([]);
  });

  describe('the four sent at once (R12 “immediately”)', () => {
    const phones: Record<string, Device> = {};

    beforeEach(async () => {
      for (const [who, id, user] of [
        ['owner', M.owner, U.owner], ['admin', M.admin, U.admin], ['leader', M.leader, U.leader], ['asker', M.asker, U.asker],
        ['other', M.other, U.other],
      ] as const) {
        phones[who] = device();
        await subscribe(who === 'other' ? KPM_B : KPM_A, id, user, phones[who]);
      }
    });

    it('N4 Agency Update: every recipient, opening the post', async () => {
      await office.notices.agencyUpdatePosted(
        { kpmId: KPM_A, updateId: '6650000000000000000000e1', title: 'Kontes Q4 · Trip Bali' },
        [{ userId: U.agent, membershipId: String(M.agent) }, { userId: U.leader, membershipId: String(M.leader) }],
      );
      await office.notices.drain();
      for (const phone of [agentPhone, phones.leader]) {
        expect(office.service.shown(phone)).toEqual([expect.objectContaining({
          title: 'Agency Update', body: 'Kontes Q4 · Trip Bali', url: '/agency-update/6650000000000000000000e1',
        })]);
      }
      expect(office.service.shown(phones.owner)).toEqual([]);
    });

    it('N5 a join request: the leader asked opens their requests; the Owner and the Admin the office queue; the asker and KPM B nobody', async () => {
      await office.notices.joinRequestReceived(KPM_A, { askerMembershipId: String(M.asker), leaderMembershipId: String(M.leader) });
      await office.notices.drain();
      expect(office.service.shown(phones.leader)).toEqual([expect.objectContaining({ title: 'Permintaan bergabung baru', url: '/new-hires?review=requests' })]);
      expect(office.service.shown(phones.owner)).toEqual([expect.objectContaining({ url: OFFICE_JOIN_QUEUE })]);
      expect(office.service.shown(phones.admin)).toEqual([expect.objectContaining({ url: OFFICE_JOIN_QUEUE })]);
      expect(office.service.shown(phones.asker)).toEqual([]);
      expect(office.service.shown(phones.other)).toEqual([]);
      // No name on a lock screen.
      expect(JSON.stringify(office.service.shown(phones.owner))).not.toMatch(/asker/i);
      expect(await rows({ kind: 'N5' })).toEqual(expect.arrayContaining([expect.objectContaining({ counted: false })]));
    });

    it('N6 approved or declined: to whoever asked — pending as they are — opening Home', async () => {
      await office.notices.joinRequestDecided(KPM_A, { membershipId: String(M.asker), userId: U.asker, approved: true });
      await office.notices.drain();
      expect(office.service.shown(phones.asker)).toEqual([{
        title: 'Permintaan Anda disetujui', body: 'Selamat bergabung. Ketuk untuk membuka AgencyBoost.', url: '/home', tag: 'N6:approved',
      }]);
      await office.notices.joinRequestDecided(KPM_A, { membershipId: String(M.asker), userId: U.asker, approved: false });
      await office.notices.drain();
      expect(office.service.shown(phones.asker)[1]).toMatchObject({ title: 'Permintaan Anda ditolak' });
    });

    it('N12 a survey opens: each person asked, opening the survey itself', async () => {
      await office.notices.surveyOpened(KPM_A, { runId: '6650000000000000000000f1', closesOn: '2026-12-10' }, [
        { membershipId: String(M.agent), userId: U.agent },
      ]);
      await office.notices.drain();
      expect(office.service.shown(agentPhone)).toEqual([{
        title: 'Survei baru untuk diisi', body: 'Isi sampai 10 Des 2026.', url: '/surveys/6650000000000000000000f1', tag: 'N12:6650000000000000000000f1',
      }]);
    });

    it('an immediate notice at night waits for 07.00 like any other', async () => {
      clock.set(at('2026-11-30T21:30:00'));
      await office.notices.joinRequestDecided(KPM_A, { membershipId: String(M.asker), userId: U.asker, approved: true });
      await office.notices.drain();
      expect(office.service.shown(phones.asker)).toEqual([]);
      clock.set(at('2026-12-01T07:00:00'));
      await office.delivery.deliverDue(ctxA, JKT);
      expect(office.service.shown(phones.asker)).toHaveLength(1);
    });
  });

  it('a fresh key pair signs: a deployment rotating keys keeps sending', () => {
    expect(pushOffice(clock, vapidKeys()).delivery.enabled).toBe(true);
  });
});
