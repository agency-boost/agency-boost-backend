import { HttpStatus, INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { RequestContext } from '@/common/context/request-context';
import { DomainException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { can } from '@/modules/rbac/permissions';
import {
  AAB, AB, ADMIN, AGENT, EVERY_MEMBER, FIXTURE_KPM, OWNER, SUPER_ADMIN, declaredPermissions, productionPipe, session, StubAuth,
} from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import { TourController } from './tour.controller';
import { TOUR_REFUSALS } from './tour.messages';
import { TourService, type TourView } from './tour.service';

const VIEW: TourView = { state: 'running', step: 2, steps: ['goal', 'activity', 'leads', 'calendar', 'activation'], leaderName: 'Stefan Kurniawan' };

/** A KPM's staff admin (ADR-0291 §4; R2): an Admin who is not an agent, holding no hierarchy grant. */
const STAFF = new RequestContext('u-staff', 'none', {
  membershipId: 'mem-staff', kpmId: FIXTURE_KPM, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
  isKpmOwner: false, isKpmAdmin: true, directCount: 0, isStaff: true,
} as never);

/**
 * **`GET` / `POST /home/tour` over HTTP** (P19.36-T2 AC-1; ADR-0295 §5): who may read and walk the welcome tour, positive
 * and negative, per role. What it answers is `tour.tenancy.spec.ts`'s, on real rows.
 */
describe('P19.36-T2 GET / POST /home/tour — who may read and walk the welcome tour', () => {
  let app: INestApplication;
  const read = jest.fn(async (_ctx: RequestContext) => VIEW);
  const act = jest.fn(async (_ctx: RequestContext, _action: string) => VIEW);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [TourController],
      providers: [{ provide: TourService, useValue: { read, act } }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(productionPipe());
    app.useGlobalFilters(new DomainExceptionFilter());
    app.useGlobalGuards(new StubAuth(), new PermissionsGuard(app.get(Reflector)));
    await app.init();
    await listenOnLoopback(app);
  });
  afterAll(async () => app.close());
  beforeEach(() => { read.mockClear(); act.mockClear(); });

  it('P19.36-T2 AC-1 the read is tour:read and the walk tour:update', () => {
    expect(declaredPermissions(TourController)).toEqual({ read: 'tour:read', act: 'tour:update' });
  });

  it.each(EVERY_MEMBER)('P19.36-T2 AC-1 %s reads their own tour (the Owner and an Admin through their rung)', async (_who, ctx) => {
    session.current = ctx;
    const { body } = await request(app.getHttpServer()).get('/home/tour').expect(200);
    expect(body).toEqual(VIEW);
  });

  it.each(EVERY_MEMBER)('P19.36-T2 AC-1 %s walks their own tour: the action reaches the service', async (_who, ctx) => {
    session.current = ctx;
    await request(app.getHttpServer()).post('/home/tour').send({ action: 'next' }).expect(200);
    expect(act.mock.calls[0][1]).toBe('next');
  });

  it.each([
    ['a KPM’s staff admin (not an agent, R2)', STAFF],
    ['a Super Admin, who belongs to no office', SUPER_ADMIN],
  ])('P19.36-T2 AC-1 %s is refused both: 403 PERM_DENIED, nothing runs', async (_who, ctx) => {
    session.current = ctx;
    const get = await request(app.getHttpServer()).get('/home/tour').expect(403);
    expect(get.body.error.code).toBe('PERM_DENIED');
    const post = await request(app.getHttpServer()).post('/home/tour').send({ action: 'start' }).expect(403);
    expect(post.body.error.code).toBe('PERM_DENIED');
    expect(read).not.toHaveBeenCalled();
    expect(act).not.toHaveBeenCalled();
  });

  it.each([
    ['an action it does not know', { action: 'finish' }],
    ['no action', {}],
    ['a field of any other name', { action: 'next', step: 3 }],
  ])('P19.36-T2 AC-1 %s is 400 VALIDATION_FAILED, and nothing runs', async (_, body) => {
    session.current = AGENT;
    const res = await request(app.getHttpServer()).post('/home/tour').send(body).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(act).not.toHaveBeenCalled();
  });

  it('P19.36-T2 AC-1 a query on the read is refused, not ignored', async () => {
    session.current = AGENT;
    await request(app.getHttpServer()).get('/home/tour').query({ for: 'mem-b' }).expect(400);
    expect(read).not.toHaveBeenCalled();
  });

  it('P19.36-T2 AC-1 the service’s refusal is the answer: 409 TOUR_NOT_OFFERED with the state', async () => {
    session.current = AGENT;
    act.mockRejectedValueOnce(new DomainException(
      ErrorCode.TOUR_NOT_OFFERED, TOUR_REFUSALS.TOUR_NOT_OFFERED.ended, HttpStatus.CONFLICT, { state: 'done' },
    ));
    const { body } = await request(app.getHttpServer()).post('/home/tour').send({ action: 'skip' }).expect(409);
    expect(body.error).toMatchObject({ code: 'TOUR_NOT_OFFERED', details: { state: 'done' } });
  });

  it('P19.36-T2 AC-1 a support session reads the tour and never walks it (BLOCKED_WHILE_IMPERSONATING)', () => {
    const elevated = (ctx: RequestContext) => new RequestContext(ctx.userId, 'none', ctx.membership, 'u-root');
    for (const ctx of [OWNER, ADMIN, AB, AAB, AGENT]) {
      expect(can(elevated(ctx), 'tour:read')).toBe(true);
      expect(can(elevated(ctx), 'tour:update')).toBe(false);
      expect(can(ctx, 'tour:update')).toBe(true);
    }
    expect(can(STAFF, 'tour:read')).toBe(false);
  });
});
