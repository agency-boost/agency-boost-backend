import { RequestContext } from '@/common/context/request-context';
import { type Who } from '../../../test/coaching-office';
import { startCalendar, stopCalendar, timed, type CalendarHarness } from '../../../test/calendar-office';
import { codesFor } from './activity-credits';

type Doc = Record<string, unknown>;

/**
 * **Activity counted from Calendar** (P19.34-T3; ADR-0293 §6; the 24 Nov brief R11, UI-235): an ended *1:1 coaching* or
 * *Pertemuan nasabah* adds one to its people's Log Activity, once, marked *dari Calendar*; the count stays theirs to
 * change; *Tugas*, a future entry, a frozen day and another office's entries never count. The harness's now is Monday
 * 14 September 2026, 10:00 in Jakarta.
 */
describe('activity counted from Calendar (P19.34-T3)', () => {
  let h: CalendarHarness;

  beforeAll(async () => { h = await startCalendar(); }, 120_000);
  afterAll(() => stopCalendar(h));
  beforeEach(async () => {
    await h.reset();
    await h.col('activityLogs').deleteMany({});
    await h.col('activityCredits').deleteMany({});
  });

  const create = async (who: Who, body: Doc) => {
    h.as(who);
    return (await h.http().post('/calendar/entries').send(body).expect(201)).body as { entryId: string };
  };
  const answer = async (who: Who, entryId: string, value: 'accepted' | 'declined') => {
    h.as(who);
    await h.http().post(`/calendar/entries/${entryId}/answer`).send({ answer: value }).expect(200);
  };
  const settle = (who: Who | RequestContext) => h.wired.activityCredits.settle(typeof who === 'string' ? h.office.as(who) : who);
  const day = async (who: Who, date = '2026-09-14') => h.wired.activityLogs.readDay(h.office.as(who), { date });
  const countOf = async (who: Who, code: string, date = '2026-09-14') =>
    (await day(who, date)).entries.find((e) => e.activityTypeCode === code);

  it('P19.34-T3 AC-1 an ended 1:1: the leader who held it gets team development, the member who said Hadir coaching', async () => {
    const entry = await create('AGUS', timed(0, '08:00', '09:00', { type: 'coaching', title: '1:1', inviteeIds: [h.id('INDAH'), h.id('DIMAS')] }));
    await answer('INDAH', entry.entryId, 'accepted');

    expect(await settle('AGUS')).toBe(1);
    expect(await settle('INDAH')).toBe(1);
    // Dimas never answered: nothing is his.
    expect(await settle('DIMAS')).toBe(0);
    expect(await countOf('AGUS', 'DEV_TEAM_ACTIVITY')).toMatchObject({ count: 1, fromCalendar: true });
    expect(await countOf('INDAH', 'DEV_COACHING_RECEIVED')).toMatchObject({ count: 1, fromCalendar: true });
    expect((await day('DIMAS')).totalCount).toBe(0);
    const audit = await h.col('auditLog').find({ action: 'activity_log.counted_from_calendar' }).toArray();
    expect(audit.map((r) => r.targetMembershipId).sort()).toEqual([h.id('AGUS'), h.id('INDAH')].sort());
  });

  it('P19.34-T3 AC-1 a client meeting counts as a sales presentation for its organiser and whoever said Hadir', async () => {
    const entry = await create('INDAH', timed(0, '07:00', '08:00', { type: 'client', title: 'Presentasi Sella', inviteeIds: [h.id('DIMAS')] }));
    await answer('DIMAS', entry.entryId, 'accepted');
    await settle('INDAH');
    await settle('DIMAS');
    expect(await countOf('INDAH', 'SELL_PRESENTATION')).toMatchObject({ count: 1, fromCalendar: true });
    expect(await countOf('DIMAS', 'SELL_PRESENTATION')).toMatchObject({ count: 1, fromCalendar: true });
  });

  it('P19.34-T3 AC-1 idempotent: counted once however often it is read, and a count lowered with − is not put back', async () => {
    await create('INDAH', timed(0, '07:00', '08:00', { type: 'client', title: 'Presentasi' }));
    expect(await settle('INDAH')).toBe(1);
    expect(await settle('INDAH')).toBe(0);
    expect(await countOf('INDAH', 'SELL_PRESENTATION')).toMatchObject({ count: 1 });
    // The member lowers it to 0 and saves: the next read leaves it there, the note too (the row was counted once).
    await h.wired.activityLogs.saveDay(h.office.as('INDAH'), { date: '2026-09-14', counts: { SELL_PRESENTATION: 0 } });
    expect(await settle('INDAH')).toBe(0);
    expect(await countOf('INDAH', 'SELL_PRESENTATION')).toMatchObject({ count: 0, fromCalendar: true });
  });

  it('P19.34-T3 AC-1 the count adds to what the member logged that day, never replacing it', async () => {
    await h.wired.activityLogs.saveDay(h.office.as('INDAH'), { date: '2026-09-14', counts: { SELL_PRESENTATION: 2, LEADS_NEW_PROSPECT: 3 } });
    await create('INDAH', timed(0, '07:00', '08:00', { type: 'client', title: 'Presentasi' }));
    await settle('INDAH');
    const read = await day('INDAH');
    expect(read.entries.find((e) => e.activityTypeCode === 'SELL_PRESENTATION')).toMatchObject({ count: 3, fromCalendar: true });
    expect(read.entries.find((e) => e.activityTypeCode === 'LEADS_NEW_PROSPECT')).toMatchObject({ count: 3, fromCalendar: false });
    expect(read.totalCount).toBe(6);
  });

  it('P19.34-T3 AC-1 tasks, trips, internal meetings, a declined answer and an entry not yet ended never count', async () => {
    await create('INDAH', timed(0, '07:00', '08:00', { type: 'task', title: 'Telepon' }));
    await create('INDAH', timed(0, '06:00', '07:00', { type: 'meeting', title: 'Standup' }));
    await create('INDAH', timed(0, '11:00', '12:00', { type: 'client', title: 'Nanti' }));
    const declined = await create('AGUS', timed(0, '08:00', '09:00', { type: 'coaching', title: '1:1', inviteeIds: [h.id('INDAH')] }));
    await answer('INDAH', declined.entryId, 'declined');
    expect(await settle('INDAH')).toBe(0);
    expect((await day('INDAH')).totalCount).toBe(0);
  });

  it('P19.34-T3 AC-1 counted on the day it took place, inside the correction window — a frozen day never', async () => {
    // 10 September is inside September's window; 10 August closed on 7 September (the month and 7 days of grace).
    await create('INDAH', { type: 'client', title: 'Kamis lalu', date: '2026-09-10', start: '09:00', end: '10:00' });
    await create('INDAH', { type: 'client', title: 'Agustus', date: '2026-08-31', start: '09:00', end: '10:00' });
    expect(await settle('INDAH')).toBe(1);
    expect(await countOf('INDAH', 'SELL_PRESENTATION', '2026-09-10')).toMatchObject({ count: 1, fromCalendar: true });
    expect((await day('INDAH', '2026-08-31')).totalCount).toBe(0);
  });

  it('P19.34-T3 AC-1 an entry ended before the count existed (migration 0080’s baseline) is never counted', async () => {
    const entry = await create('INDAH', timed(0, '07:00', '08:00', { type: 'client', title: 'Sebelumnya' }));
    await h.col('activityCredits').insertOne({
      kpmId: (await h.col('calendarEvents').findOne({}))!.kpmId, membershipId: h.id('INDAH'), source: 'calendar_entry',
      sourceId: entry.entryId, localDate: null, activityTypeCode: null, baseline: true, creditedAt: new Date(), deletedAt: null,
    });
    expect(await settle('INDAH')).toBe(0);
    expect((await day('INDAH')).entries.some((e) => e.fromCalendar)).toBe(false);
  });

  it('a read-only support session counts nothing; another office’s member reaches none of this office’s entries', async () => {
    await create('INDAH', timed(0, '07:00', '08:00', { type: 'client', title: 'Presentasi' }));
    expect(await settle(h.supporting('INDAH'))).toBe(0);
    expect(await settle('B_AGENT')).toBe(0);
    expect(await h.col('activityCredits').countDocuments()).toBe(0);
  });

  it('the row an entry counts as, for each person on it (R11)', () => {
    expect(codesFor({ type: 'client', organiserMembershipId: 'a' }, 'b')).toEqual(['SELL_PRESENTATION']);
    expect(codesFor({ type: 'coaching', organiserMembershipId: 'a' }, 'a')).toEqual(['DEV_TEAM_ACTIVITY', 'DEV_COACHING_RECEIVED']);
    expect(codesFor({ type: 'coaching', organiserMembershipId: 'a' }, 'b')).toEqual(['DEV_COACHING_RECEIVED', 'DEV_TEAM_ACTIVITY']);
    expect(codesFor({ type: 'task', organiserMembershipId: 'a' }, 'a')).toEqual([]);
  });
});
