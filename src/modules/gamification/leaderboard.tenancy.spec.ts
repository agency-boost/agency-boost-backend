import mongoose from 'mongoose';
import { Workbook } from 'exceljs';
import { renderPdf } from '@/modules/proposals/proposal-pdf.builder';
import { clearCollections, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import { buildGamificationOffice, gamificationModule, KPM_A, type GamificationOffice, type GamificationWired } from '../../../test/gamification-office';
import { leaderboardDocument, leaderboardFileName, leaderboardWorkbook } from './leaderboard-file';

/** **The leaderboard's history** (UI-300 to UI-304; the spec of 17 December 2026, §8) over `test/gamification-office.ts`. */
describe('the leaderboard, past periods', () => {
  let w: GamificationWired;
  let office: GamificationOffice;
  const at = (iso: string) => w.clock.set(new Date(`${iso}:00+07:00`));
  const col = (name: string) => mongoose.connection.db!.collection(name);
  const board = (who: 'RINA' | 'WILSON' | 'STAF' | 'BEA' | 'AGUS', period: 'week' | 'month' | 'year' = 'month', on?: string) =>
    w.leaderboard.leaderboard(office.as(who), { period, on });
  const places = (b: Awaited<ReturnType<typeof board>>) => b.rows.map((r) => [r.name.split(' ')[0], r.points]);
  const NOVEMBER = [['Agus', 456], ['Sari', 35], ['Rina', 29], ['Budi', 21]];

  beforeAll(async () => { await startMongo(); w = gamificationModule(); await syncIndexes(); }, 120_000);
  afterAll(stopMongo);
  beforeEach(async () => {
    await clearCollections();
    at('2026-11-26T15:00');
    office = await buildGamificationOffice(w);
    await board('RINA');
  }, 60_000);

  it('November runs, waits three days, and is final from 00.05 on the 4th — written once', async () => {
    const status = async (iso: string) => { at(iso); const b = await board('RINA', 'month', '2026-11-01'); return [b.status, b.finalOn]; };
    expect(await status('2026-11-30T23:59')).toEqual(['running', '2026-12-04']);
    expect(await status('2026-12-03T23:59')).toEqual(['provisional', '2026-12-04']);
    expect(await col('leaderboardResults').countDocuments()).toBe(0);
    expect(await status('2026-12-04T00:05')).toEqual(['final', '2026-12-04']);
    await Promise.all([board('RINA', 'month', '2026-11-01'), board('AGUS', 'month', '2026-11-01')]);
    expect(await col('leaderboardResults').countDocuments({ period: 'month' })).toBe(1);
  });

  it('a day logged late moves a provisional month, and never a final one — read that day or a week after', async () => {
    const lateDay = async (day: string) => {
      await office.logDays('RINA', day, 1);
      await w.ledger.changed(office.as('RINA'), { membershipIds: [office.people.RINA.id], sources: ['activity_day'], from: day, to: day });
    };
    at('2026-12-02T10:00');
    await lateDay('2026-11-27');
    const changed = NOVEMBER.map(([n, p]) => [n, n === 'Rina' ? 30 : p]);
    expect(places(await board('RINA', 'month', '2026-11-01'))).toEqual(changed);
    // Nobody opens it on the 4th. On the 9th a late day is logged, and only then is November read.
    at('2026-12-09T10:00');
    const before = (await w.service.me(office.as('RINA'))).points;
    await lateDay('2026-11-28');
    expect(places(await board('RINA', 'month', '2026-11-01'))).toEqual(changed);
    expect((await w.leaderboard.breakdown(office.as('RINA'), { on: '2026-11-01', membershipId: office.people.RINA.id })).person.points).toBe(30);
    expect((await w.service.me(office.as('RINA'))).points).toBe(before + 1);
  });

  it('in January a December day logged late still counts while December is provisional', async () => {
    at('2027-01-02T09:00');
    await office.logDays('RINA', '2026-12-31', 1);
    await w.ledger.changed(office.as('RINA'), { membershipIds: [office.people.RINA.id], sources: ['activity_day'], from: '2026-12-31', to: '2026-12-31' });
    const december = await board('RINA', 'month', '2026-12-31');
    expect([december.status, places(december)]).toEqual(['provisional', [['Rina', 1]]]);
    const year = await board('RINA', 'year', '2026-12-31');
    expect([year.status, year.finalOn, year.me!.tier]).toEqual(['provisional', '2027-01-04', 'Bronze']);
  });

  it('steps back to one empty period before points began, and forward to the running one', async () => {
    at('2026-12-17T10:00');
    expect(await board('RINA')).toMatchObject({ status: 'running', previous: '2026-11-01', next: null, startedOn: '2026-11-24' });
    expect(await board('RINA', 'month', '2026-11-01')).toMatchObject({ status: 'final', previous: '2026-10-01', next: '2026-12-01' });
    expect(await board('RINA', 'month', '2026-10-01')).toMatchObject({ status: 'empty', rows: [], previous: null, next: '2026-11-01' });
    at('2028-01-10T10:00');
    expect((await board('RINA', 'month', '2027-01-01')).previous).toBeNull();
    // Further back than a year is answered with the oldest there is.
    expect((await board('RINA', 'month', '2026-11-01')).from).toBe('2027-01-01');
  });

  it('never ranks the Owner, an Admin, staff or a test account; keeps somebody who left, marked', async () => {
    await col('memberships').updateOne({ _id: new mongoose.Types.ObjectId(office.people.BUDI.id) }, { $set: { status: 'removed' } });
    const b = await board('WILSON');
    expect(places(b)).toEqual(NOVEMBER);
    expect(b.rows.map((r) => r.active)).toEqual([true, true, true, false]);
    expect([b.me, b.breakdown, b.canExport]).toEqual([null, 'all', true]);
    await col('memberships').updateOne({ _id: new mongoose.Types.ObjectId(office.people.SARI.id) }, { $set: { 'adminAccess.isKpmAdmin': true } });
    expect(places(await board('WILSON')).map(([n]) => n)).toEqual(['Agus', 'Rina', 'Budi']);
  });

  it('a breakdown adds up to the points; an agent opens their own alone, and no other KPM’s', async () => {
    const mine = await w.leaderboard.breakdown(office.as('RINA'), { membershipId: office.people.RINA.id });
    expect(mine.lines).toEqual([
      { source: 'activity_day', count: 12, each: 1, points: 12 }, { source: 'lead', count: 2, each: 2, points: 4 },
      { source: 'coaching', count: 1, each: 3, points: 3 }, { source: 'event_check_in', count: 1, each: 5, points: 5 },
      { source: 'training_module', count: 1, each: 5, points: 5 },
    ]);
    expect(mine.lines.reduce((n, l) => n + l.points, 0)).toBe(mine.person.points);
    await expect(w.leaderboard.breakdown(office.as('RINA'), { membershipId: office.people.AGUS.id })).rejects.toMatchObject({ code: 'PERM_DENIED' });
    await expect(w.leaderboard.sheet(office.as('AGUS'), { stars: true })).rejects.toMatchObject({ code: 'PERM_DENIED' });
    expect((await w.leaderboard.breakdown(office.as('STAF'), { membershipId: office.people.AGUS.id })).person.points).toBe(456);
    await expect(w.leaderboard.breakdown(office.as('WILSON'), { membershipId: office.people.BEA.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('Bintang KPM is frozen with its month', async () => {
    at('2026-12-05T10:00');
    const stars = async () => (await w.leaderboard.stars(office.as('RINA'), '2026-11')).recognitions.map((r) => [r.code, r.value, r.winner?.name ?? null]);
    const first = await stars();
    expect(first[0]).toEqual(['MOST_CLOSINGS', 2, 'Agus Prasetyo']);
    await col('activityLogs').deleteMany({ kpmId: KPM_A });
    expect(await stars()).toEqual(first);
  });

  it('neither the Owner nor an Admin wins a Bintang KPM, in the running month or a final one: the next best member does', async () => {
    const past = async (on: string) => (await w.leaderboard.stars(office.as('RINA'), on)).recognitions.find((r) => r.code === 'LONGEST_STREAK')!;
    const running = async () => (await w.service.recognitions(office.as('RINA'))).recognitions.find((r) => r.code === 'LONGEST_STREAK')!;
    expect([(await running()).winner!.name, (await past('2026-11')).winner!.name]).toEqual(['Agus Prasetyo', 'Agus Prasetyo']);
    const agus = { _id: new mongoose.Types.ObjectId(office.people.AGUS.id) };
    await col('memberships').updateOne(agus, { $set: { 'adminAccess.isKpmAdmin': true } });
    expect((await running()).winner!.name).not.toBe('Agus Prasetyo');
    expect((await running()).winner).not.toBeNull();
    await col('memberships').updateOne(agus, { $set: { 'adminAccess.isKpmAdmin': false } });
    const { userId } = (await col('memberships').findOne(agus))!;
    const owners = (await col('kpms').findOne({ _id: new mongoose.Types.ObjectId(KPM_A) }))!.owners as Record<string, unknown>[];
    await col('kpms').updateOne({ _id: new mongoose.Types.ObjectId(KPM_A) }, { $set: { owners: [{ ...owners[0], userId }] } });
    expect((await running()).winner!.name).not.toBe('Agus Prasetyo');
    at('2026-12-05T10:00');
    const final = await past('2026-11');
    expect(final.winner!.name).not.toBe('Agus Prasetyo');
    expect(final.value).toBeGreaterThan(0);
  });

  it('the Overview shows last month’s first three until the 10th', async () => {
    const card = async (iso: string) => { at(iso); return (await w.leaderboard.champions(office.as('WILSON'))).champions; };
    expect(await card('2026-12-02T10:00')).toMatchObject({ status: 'provisional', from: '2026-11-01' });
    const final = await card('2026-12-04T00:05');
    expect([final!.status, final!.rows.map((r) => r.name)]).toEqual(['final', ['Agus Prasetyo', 'Sari Puspita', 'Rina Wijaya']]);
    expect(await card('2026-12-10T23:59')).not.toBeNull();
    expect(await card('2026-12-11T00:00')).toBeNull();
  });

  it('both files name the period, carry everybody, and say SEMENTARA until it is final', async () => {
    const sheet = await w.leaderboard.sheet(office.as('WILSON'), { stars: true });
    expect(leaderboardFileName(sheet.span, 'pdf')).toBe('Leaderboard-November-2026.pdf');
    expect(leaderboardFileName({ period: 'week', from: '2026-11-30', to: '2026-12-06' }, 'xlsx')).toBe('Leaderboard-30-November-6-Desember-2026.xlsx');
    const definition = leaderboardDocument(sheet, new Date('2026-11-26T08:00:00Z'));
    expect(JSON.stringify(definition.content)).toContain('SEMENTARA');
    expect((await renderPdf(definition)).bytes.subarray(0, 4).toString()).toBe('%PDF');
    const book = new Workbook();
    await book.xlsx.load((await leaderboardWorkbook(sheet)) as never);
    const page = book.getWorksheet('Leaderboard')!;
    expect(String(page.getCell('A3').value)).toContain('SEMENTARA');
    expect((page.getRow(6).values as unknown[]).slice(1, 7)).toEqual([1, 'AGUS PRASETYO', 'AB', 456, 2, 0]);
    expect(page.rowCount).toBe(9);
    expect(book.getWorksheet('Bintang KPM')!.rowCount).toBe(7);
    at('2026-12-05T10:00');
    const final = await w.leaderboard.sheet(office.as('WILSON'), { on: '2026-11-01', stars: false });
    expect(JSON.stringify(leaderboardDocument(final, w.clock.now()).content)).toContain('Final · dikunci 4 Desember 2026');
    expect(final.stars).toBeNull();
  });
});
