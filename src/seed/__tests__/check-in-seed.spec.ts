import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import { seedDemo } from '../demo';

const RUN_MS = 240_000;
const quiet = () => undefined;
const col = (name: string) => mongoose.connection.db!.collection(name);

async function as(email: string, over: { isKpmOwner?: boolean } = {}): Promise<RequestContext> {
  const kpm = await col('kpms').findOne({ code: '0417' });
  const account = await col('users').findOne({ email });
  const member = (await col('memberships').findOne({ kpmId: String(kpm!._id), userId: String(account!._id), status: 'active' }))!;
  const direct = await col('memberships').countDocuments({ leaderId: String(member._id), status: 'active' });
  return new RequestContext(String(member.userId), 'none', {
    membershipId: String(member._id), kpmId: member.kpmId, orgLevelCode: member.orgLevelCode,
    hierarchyRole: member.role, status: 'active', isKpmOwner: over.isKpmOwner ?? false, isKpmAdmin: false, directCount: direct,
  } as never);
}

/**
 * **P19.34-T4 AC-1 — every new state, seeded** (`check-in-fixture.ts`), read back through the services the screens call:
 * the Home card for the Owner and for Rina, *Daftar hadir* in every tab, Rina's calendar in every answer, and her
 * yesterday counted from Calendar on her first open. A run at 10:00 on Sunday 29 November 2026 in Jakarta.
 */
describe('P19.34-T4 AC-1 the check-in seed', () => {
  const clock = new FixedClock(new Date('2026-11-29T03:00:00Z'));
  let wired: ReturnType<typeof configModule>;

  beforeAll(async () => {
    await startMongo();
    await clearCollections();
    await seedDemo({ clock, log: quiet });
    wired = configModule(clock.now());
    await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
  }, RUN_MS);
  afterAll(stopMongo);

  const kickoff = async () => String((await col('events').findOne({ code: 'KICKOFF_DESEMBER' }))!._id);

  it('the Owner’s Home shows the Kickoff to show its QR; Rina’s to scan', async () => {
    const owner = await as('owner@kpm0417.test', { isKpmOwner: true });
    // The soonest open event by its start (OD-604). The *Rapat leader* `configure()` writes is running too (an hour
    // before the run to six hours after); the Kickoff began before it, so it is the Owner's card, as the guide says —
    // the walk of 19.32–19.41, finding 4, found the Owner's *Tampilkan QR* opening the huddle.
    const huddle = (await col('events').findOne({ kpmId: (await as('rina@kpm0417.test')).kpmId, code: 'LEADERS_HUDDLE' }))!;
    expect(huddle.startsAt.getTime()).toBeLessThan(clock.now().getTime());
    expect(huddle.endsAt.getTime()).toBeGreaterThan(clock.now().getTime());
    expect((await wired.eventCheckIns.open(owner)).event).toMatchObject({ role: 'show', eventId: await kickoff(), title: 'Kickoff Desember 2026' });
    // Still the Kickoff five hours in, while the huddle runs.
    expect((await configModule(new Date(clock.now().getTime() + 5 * 3_600_000)).eventCheckIns.open(owner)).event)
      .toMatchObject({ eventId: await kickoff() });
    expect((await wired.eventCheckIns.open(await as('rina@kpm0417.test'))).event).toMatchObject({ role: 'scan', eventId: await kickoff() });
    // Agus, who leads and is going to both, also gets the Kickoff first.
    expect((await wired.eventCheckIns.open(await as('agus@kpm0417.test'))).event).toMatchObject({ role: 'scan', eventId: await kickoff() });
    // Sari has checked in to the Kickoff: its card is gone for her (another event's may be open).
    expect((await wired.eventCheckIns.open(await as('sari@kpm0417.test'))).event?.title).not.toBe('Kickoff Desember 2026');
  });

  it('Daftar hadir holds a check-in by QR and by hand, a Tidak datang and a Tidak ikut; the QR shows the newest first', async () => {
    const owner = await as('owner@kpm0417.test', { isKpmOwner: true });
    const id = await kickoff();
    const call = await wired.eventRollCalls.rollCall(owner, id);
    const sari = (await as('sari@kpm0417.test')).membershipId;
    expect(call.people.find((p) => p.membershipId === sari)).toMatchObject({ checkInMethod: 'qr', rsvp: 'going' });
    // Agus answered *Hadir* and stayed away: *Tidak datang* (the reporting fixture's Agus never used the app).
    const agus = (await as('agus@kpm0417.test')).membershipId;
    expect(call.people.find((p) => p.membershipId === agus)).toMatchObject({ rsvp: 'going', checkedInAt: null });
    expect(call.people.filter((p) => p.checkInMethod === 'qr')).toHaveLength(2);
    expect(call.people.filter((p) => p.checkInMethod === 'manual')).toEqual([
      expect.objectContaining({ checkedInBy: 'Wilson Tanoto', rsvp: 'going' }),
    ]);
    expect(call.people.filter((p) => p.rsvp === 'going' && !p.checkedInAt)).not.toHaveLength(0);
    expect(call.people.filter((p) => p.rsvp === 'cancelled')).not.toHaveLength(0);
    const shown = await wired.eventCheckIns.show(owner, id);
    expect(shown.open).toBe(true);
    expect(shown.checkIns).toHaveLength(3);
    expect(shown.checkIns[2].membershipId).toBe(sari);
  });

  it('Rina’s calendar holds a placed 1:1 to answer and a meeting she declined; her yesterday counts from Calendar', async () => {
    const rina = await as('rina@kpm0417.test');
    const week = await wired.calendar.read(rina, { view: 'agenda', date: '2026-11-28' });
    const byTitle = new Map(week.entries.map((e) => ['title' in e ? e.title : '', e]));
    expect(byTitle.get('1:1 dengan Sari')).toMatchObject({ readerIs: 'placed', myAnswer: 'pending' });
    expect(byTitle.get('Unit meeting')).toMatchObject({ readerIs: 'invitee', myAnswer: 'declined' });
    expect(week.events.find((e) => 'title' in e && e.title === 'Kickoff Desember 2026')).toMatchObject({ myAnswer: 'pending' });

    // Yesterday's two, and whatever other fixtures put on her calendar that has ended inside the window.
    expect(await wired.activityCredits.settle(rina)).toBeGreaterThanOrEqual(2);
    const day = await wired.activityLogs.readDay(rina, { date: '2026-11-28' });
    expect(day.entries.filter((e) => e.fromCalendar).map((e) => e.activityTypeCode))
      .toEqual(expect.arrayContaining(['DEV_COACHING_RECEIVED', 'SELL_PRESENTATION']));
  });
});
