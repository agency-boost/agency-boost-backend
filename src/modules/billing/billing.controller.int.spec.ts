import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { RequestContext } from '@/common/context/request-context';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
// Above AppModule: its import validates the configuration (test/boot-env.ts says why).
import '../../../test/boot-env';
import { AppModule } from '@/app.module';
import {
  AAB, AB, ADMIN, AGENT, declaredPermissions, FIXTURE_KPM, OWNER, productionPipe, session, StubAuth,
  SUPER_ADMIN,
} from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import { BillingController } from './billing.controller';

/** A support session: the Super Admin acting as the office's Owner, read-only or with write approved. */
const supportSession = (readOnly: boolean) => new RequestContext(
  'u-owner', 'none',
  {
    membershipId: 'mem-owner', kpmId: FIXTURE_KPM, orgLevelCode: 'AB', hierarchyRole: 'ab',
    status: 'active', isKpmOwner: true, isKpmAdmin: false, directCount: 3,
  },
  'u-root', null, false, readOnly,
);

const rp = (major: number) => major * 100;

/**
 * The quote tool's price read over HTTP (P13.2-T2 AC-2; ADR-0111 §3).
 *
 * The Super Admin reads the table; every tenant role and a support session are refused 403 by the
 * guard, before the handler runs. **Built with no providers at all**: the controller has nothing to read
 * a collection with and nothing to write an audit row with, so this module compiling is the proof that
 * it does neither (AC-2, AC-9). A dependency added to it later fails here.
 */
describe('GET /admin/billing/prices (P13.2-T2)', () => {
  let app: INestApplication;
  const url = '/admin/billing/prices';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [BillingController],
      providers: [],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(productionPipe());
    app.useGlobalFilters(new DomainExceptionFilter());
    app.useGlobalGuards(new StubAuth(), new PermissionsGuard(app.get(Reflector)));
    await app.init();
    await listenOnLoopback(app);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    session.current = SUPER_ADMIN;
  });

  it('declares billing:read_prices on its one route, and has no other', () => {
    expect(declaredPermissions(BillingController)).toEqual({ prices: 'billing:read_prices' });
  });

  it('is wired into the application', () => {
    expect(Reflect.getMetadata('controllers', AppModule)).toContain(BillingController);
  });

  it('AC-2 reads no collection and writes no audit row: the controller takes nothing to do either with', () => {
    // No constructor parameters: no model, no repository, no audit service can reach it.
    expect(Reflect.getMetadata('design:paramtypes', BillingController) ?? []).toEqual([]);
    expect(BillingController.length).toBe(0);
  });

  it('answers the Super Admin the one price (Pricing Simple), the bulb’s curve and the calculator’s numbers, in IDR minor units', async () => {
    const res = await request(app.getHttpServer()).get(url).expect(200);

    expect(res.body).toEqual({
      currency: 'IDR',
      annualDiscountPct: 5,
      pricePerLeaderMinor: rp(350_000),
      recommendation: { fromLeaders: 10, floorMinor: rp(150_000), floorAtLeaders: 400, roundingMinor: rp(100) },
      trialDays: 30,
      graceDays: 7,
      endingSoonDays: 30,
      daysPerMonth: 30,
      perDayRoundingMinor: rp(100),
      discountPercentMax: 100,
      noteMax: 500,
      kpmNameMax: 120,
      countMax: 10_000,
      breakEven: {
        policyApeMinor: rp(20_000_000), commissionPct: 20, overridingPct: 10, bonusPct: 10, incomePerPolicyMinor: rp(8_000_000),
      },
    });
  });

  it('AC-2 answers the same table twice: a caller cannot change what the next one reads', async () => {
    const first = await request(app.getHttpServer()).get(url).expect(200);
    const second = await request(app.getHttpServer()).get(url).expect(200);
    expect(second.body).toEqual(first.body);
  });

  it.each([
    ['the Owner', OWNER],
    ['the Admin', ADMIN],
    ['an AB', AB],
    ['an AAB', AAB],
    ['an Agent', AGENT],
    ['a read-only support session', supportSession(true)],
    ['a support session approved to write', supportSession(false)],
  ] as [string, RequestContext][])('AC-2 refuses %s 403, and shows them no rate', async (_name, who) => {
    session.current = who;

    const res = await request(app.getHttpServer()).get(url).expect(403);

    expect(res.body.error.code).toBe('PERM_DENIED');
    expect(res.body.error.details).toEqual({ permission: 'billing:read_prices' });
    // Not one figure: not the price, not the recommended Diskon's curve.
    expect(JSON.stringify(res.body)).not.toMatch(/Minor|recommendation/);
  });

  /*
   * P18.10-T5: billing writes no sentence of its own — the table is codes and figures — so its one refusal is the guard's,
   * and it reads in the reader's language like every other.
   */
  it('P18.10-T5 AC-7 refuses a tenant role in Indonesian: the same code and details, and still no rate', async () => {
    session.current = OWNER;
    const res = await request(app.getHttpServer()).get(url).set('Accept-Language', 'id').expect(403);
    expect(res.body.error).toMatchObject({
      code: 'PERM_DENIED', message: 'Anda tidak memiliki izin untuk melakukan tindakan ini.',
      details: { permission: 'billing:read_prices' },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/TIER_|Minor/);
    // The table itself is the same in both languages: codes and figures, no word to translate.
    session.current = SUPER_ADMIN;
    const english = await request(app.getHttpServer()).get(url).expect(200);
    expect((await request(app.getHttpServer()).get(url).set('Accept-Language', 'id').expect(200)).body).toEqual(english.body);
  });

  it('AC-9 writes nothing: the route answers GET alone', async () => {
    for (const method of ['post', 'put', 'patch', 'delete'] as const) {
      await request(app.getHttpServer())[method](url).send({}).expect(404);
    }
  });
});
