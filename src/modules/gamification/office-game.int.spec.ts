import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import mongoose, { type Model } from 'mongoose';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { ActivityReadings } from '@/modules/activity/activity-readings';
import { clearCollections, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import { declaredPermissions, productionPipe, session, StubAuth } from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import {
  buildGamificationOffice, gamificationModule, NOW, type GamificationOffice, type GamificationWired, type GamWho,
} from '../../../test/gamification-office';
import { OfficeGameController } from './office-game.controller';
import { OfficeGameRepository } from './office-game.repository';
import { OfficeGame, OfficeGameSchema } from './office-game.schema';
import { OfficeGameService } from './office-game.service';

/**
 * ***Kantor Agency Saya* over HTTP** (the office game; owner 24 Dec 2026): who may play, the opening gift once, *Bangun*,
 * *Beli*, the refusals, and the upkeep charged from the activity logs once per day. The office is
 * `test/gamification-office.ts`'s; *now* is Thursday 26 November 2026, 15.00 WIB.
 */
describe('Office game', () => {
  let app: INestApplication;
  let wired: GamificationWired;
  let office: GamificationOffice;
  let offices: Model<OfficeGame>;
  const http = () => request(app.getHttpServer());
  const as = (who: GamWho) => { session.current = office.as(who); };
  const read = async () => (await http().get('/gamification/office').expect(200)).body;
  const day = (d: string) => wired.clock.set(new Date(`${d}T15:00:00+07:00`));

  beforeAll(async () => {
    await startMongo();
    wired = gamificationModule(NOW);
    offices = (mongoose.models[OfficeGame.name] ?? mongoose.model(OfficeGame.name, OfficeGameSchema)) as unknown as Model<OfficeGame>;
    await syncIndexes();
    const readings = new ActivityReadings(wired.repo.logs, null as never, null as never);
    const service = new OfficeGameService(
      new OfficeGameRepository(offices as never), wired.repo.ledger, wired.ledger, readings, wired.ledger['tenantDay'],
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [OfficeGameController],
      providers: [{ provide: OfficeGameService, useValue: service }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(productionPipe());
    app.useGlobalFilters(new DomainExceptionFilter());
    app.useGlobalGuards(new StubAuth(), new PermissionsGuard(app.get(Reflector)));
    await app.init();
    await listenOnLoopback(app);
  }, 120_000);

  afterAll(async () => {
    await app.close();
    await stopMongo();
  });

  beforeEach(async () => {
    wired.clock.set(NOW);
    await clearCollections();
    office = await buildGamificationOffice(wired);
  }, 60_000);

  it('declares a permission on every route, and the right one', () => {
    expect(declaredPermissions(OfficeGameController)).toEqual({
      read: 'gamification:read', start: 'gamification:acknowledge', build: 'gamification:acknowledge', buy: 'gamification:acknowledge',
    });
  });

  it('starts once with the +10 gift, every point a coin; the second start is refused', async () => {
    as('RINA');
    const before = await read();
    expect(before).toMatchObject({ started: false, stage: 0, condition: 'clean', starter: 10 });
    expect(before.coins).toBe(before.points);
    const started = (await http().post('/gamification/office/start').send({}).expect(200)).body;
    expect(started).toMatchObject({ started: true, coins: before.points + 10, used: 0, leveledUp: false });
    const again = await http().post('/gamification/office/start').send({}).expect(409);
    expect(again.body.error.details).toEqual({ reason: 'started' });
  });

  it('builds five coins a tap up to Ruko, and buys what the stage unlocks', async () => {
    as('RINA');
    await http().post('/gamification/office/build').send({}).expect(409)
      .expect((r) => expect(r.body.error.details).toEqual({ reason: 'notStarted' }));
    const { coins } = (await http().post('/gamification/office/start').send({}).expect(200)).body;
    await http().post('/gamification/office/decos').send({ deco: 'papan' }).expect(409)
      .expect((r) => expect(r.body.error.details).toEqual({ reason: 'tooEarly' }));
    const first = (await http().post('/gamification/office/build').send({}).expect(200)).body;
    expect(first).toMatchObject({ used: 5, built: 5, coins: coins - 5, leveledUp: false });
    const second = (await http().post('/gamification/office/build').send({}).expect(200)).body;
    expect(second).toMatchObject({ used: 5, stage: 1, built: 0, leveledUp: true });
    const bought = (await http().post('/gamification/office/decos').send({ deco: 'papan' }).expect(200)).body;
    expect(bought.owned).toEqual(['papan']);
    expect(bought.coins).toBe(coins - 15);
    await http().post('/gamification/office/decos').send({ deco: 'papan' }).expect(409)
      .expect((r) => expect(r.body.error.details).toEqual({ reason: 'owned' }));
    await http().post('/gamification/office/decos').send({ deco: 'kapal' }).expect(400);
  });

  it('charges the upkeep from the third idle day once, however often it is read, and locks a broken office', async () => {
    as('RINA');
    const { coins } = (await http().post('/gamification/office/start').send({}).expect(200)).body;
    day('2026-12-06'); // 26 Nov started; 27 Nov – 5 Dec over: 9 idle days, charged from the 3rd: 7 coins.
    const away = await read();
    expect(away).toMatchObject({ condition: 'broken', idleDays: 9 });
    expect(away.coins).toBe(coins - 7);
    expect((await read()).coins).toBe(coins - 7);
    await http().post('/gamification/office/build').send({}).expect(409)
      .expect((r) => expect(r.body.error.details).toEqual({ reason: 'broken' }));
    expect(await offices.countDocuments({ membershipId: office.people.RINA.id })).toBe(1);
  });

  it('keeps each member’s office their own', async () => {
    as('RINA');
    await http().post('/gamification/office/start').send({}).expect(200);
    as('BUDI');
    expect((await read()).started).toBe(false);
  });
});
