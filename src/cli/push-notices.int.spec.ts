import { Writable } from 'node:stream';
import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { clearCollections, startMongo, stopMongo } from '../../test/mongo';
import { device, FakePushService, vapidKeys } from '../../test/push-office';
import { describeReport, parseArgs, run, USAGE } from './push-notices';

function capture(): Writable & { text: () => string } {
  const chunks: string[] = [];
  const stream = new Writable({ write(chunk, _e, done) { chunks.push(String(chunk)); done(); } });
  return Object.assign(stream, { text: () => chunks.join('') });
}

const KPM = '66f0000000000000000000a1';
const at = (local: string) => new Date(`${local}+07:00`);

/**
 * **`node dist/cli/push-notices.js`** (P19.41-T3 AC-1; ADR-0300 §7) — what `agencyboost-notify.timer` runs every five
 * minutes, driven here as the VM runs it: its own connection, the environment it is given, the office's clock.
 */
describe('P19.41-T3 the push notices command (ADR-0300 §7)', () => {
  let env: Record<string, string>;
  const keys = vapidKeys();

  beforeAll(async () => {
    const uri = await startMongo();
    env = { MONGODB_URI: uri, MONGODB_DB_NAME: mongoose.connection.db!.databaseName };
  }, 60_000);

  afterAll(async () => {
    await stopMongo();
  });

  beforeEach(async () => {
    await clearCollections();
  });

  it('takes no arguments but --status: --help and anything else are usage errors (2)', () => {
    expect(parseArgs([])).toEqual({ status: false });
    expect(parseArgs(['--status'])).toEqual({ status: true });
    expect(() => parseArgs(['--help'])).toThrow(USAGE);
    expect(() => parseArgs(['--today', '2026-11-30'])).toThrow(/Unknown argument --today/);
    expect(() => parseArgs(['--status', '--status'])).toThrow(/Unknown argument --status/);
    expect(() => parseArgs(['--status', 'staging'])).toThrow(/Unknown argument staging/);
  });

  it('P19.45-T2 AC-2 --status says what GET /notifications/push says — off without keys, on with all three — and reads no database', async () => {
    const off = capture();
    expect(await run(['--status'], { stdout: off, stderr: capture(), env: {} })).toBe(0);
    expect(off.text()).toBe('push: off\n');
    const on = capture();
    const stderr = capture();
    // No MONGODB_URI: --status never connects, so it answers where the run itself would fail.
    expect(await run(['--status'], {
      stdout: on, stderr, env: { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: keys.subject },
    })).toBe(0);
    expect(on.text()).toBe('push: on\n');
    expect(stderr.text()).toBe('');
    expect(on.text()).not.toContain(keys.privateKey);
  });

  it('--status with two keys of three reads as off, as the sender does (the API refuses to boot with them)', async () => {
    const out = capture();
    expect(await run(['--status'], { stdout: out, stderr: capture(), env: { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_SUBJECT: keys.subject } })).toBe(0);
    expect(out.text()).toBe('push: off\n');
  });

  it('OD-499 without VAPID keys says push is off and exits 0 — a timer enabled before the keys reports nothing', async () => {
    const stdout = capture();
    const stderr = capture();
    expect(await run([], { stdout, stderr, env })).toBe(0);
    expect(stdout.text()).toMatch(/Push is off/);
    expect(stderr.text()).toBe('');
  });

  it('without MONGODB_URI it fails (1) once push is on', async () => {
    const stderr = capture();
    expect(await run([], {
      stdout: capture(), stderr, env: { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: keys.subject },
    })).toBe(1);
    expect(stderr.text()).toMatch(/MONGODB_URI is not set/);
  });

  it('at 20.00 sends N2 to a member who has not logged, once however many times it runs', async () => {
    const phone = device();
    const memberId = new mongoose.Types.ObjectId();
    const db = mongoose.connection.db!;
    await db.collection('kpms').insertOne({ _id: new mongoose.Types.ObjectId(KPM), code: '0417', status: 'active', timezone: 'Asia/Jakarta', owners: [], deletedAt: null });
    await db.collection('memberships').insertOne({
      _id: memberId, kpmId: KPM, userId: 'u-rina', leaderCode: 'LC-RINA', status: 'active', role: 'agent', orgLevelCode: 'AGENT', leaderId: null, ancestorIds: [], deletedAt: null,
    });
    await db.collection('pushSubscriptions').insertOne({
      kpmId: KPM, membershipId: String(memberId), userId: 'u-rina', deviceId: 'rina-phone', endpoint: phone.endpoint,
      p256dh: phone.p256dh, auth: phone.auth, platform: 'android', standalone: true, deletedAt: null,
    });
    const service = new FakePushService();
    const io = (stdout = capture()) => ({
      stdout, stderr: capture(), clock: new FixedClock(at('2026-11-26T20:00:00')), transport: service,
      env: { ...env, VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: keys.subject },
    });
    const first = capture();
    expect(await run([], io(first))).toBe(0);
    expect(first.text()).toMatch(new RegExp(`${KPM}: 1 queued, 1 sent`));
    expect(await run([], io())).toBe(0);
    // The stop motion's lock screen: *20.00 · Isi aktivitas hari ini · Belum ada aktivitas tercatat.*
    expect(service.shown(phone)).toEqual([{
      title: 'Isi aktivitas hari ini', body: 'Belum ada aktivitas tercatat.', url: '/activity/log', tag: 'N2:2026-11-26',
    }]);
  });

  it('reports a KPM line only where something happened', () => {
    expect(describeReport({ push: 'on', offices: [
      { kpmId: 'a', queued: 0, sent: 0, skipped: 0, failed: 0, retried: 0 },
      { kpmId: 'b', queued: 2, sent: 1, skipped: 1, failed: 0, retried: 0 },
    ], errors: [] })).toBe('Push notices: 2 KPM(s) run, 1 with notices.\n  b: 2 queued, 1 sent, 1 skipped, 0 to retry, 0 failed\n');
  });
});
