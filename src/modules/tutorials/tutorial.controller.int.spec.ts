import { HttpStatus, INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { RequestContext } from '@/common/context/request-context';
import { DomainException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { ASSETS_REFUSALS } from '@/modules/assets/assets.messages';
import { can } from '@/modules/rbac/permissions';
import {
  AAB, AB, ADMIN, AGENT, EVERY_MEMBER, FIXTURE_KPM, OWNER, SUPER_ADMIN, declaredPermissions, productionPipe, session, StubAuth,
} from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import { TutorialController } from './tutorial.controller';
import { TutorialService, type TutorialList } from './tutorial.service';

const LIST: TutorialList = {
  items: [{ code: 'coaching', videoUrl: 'https://signed/v', posterUrl: 'https://signed/p' }],
};

/** A KPM's staff admin: an Admin who is not an agent, holding no field rung. */
const STAFF = new RequestContext('u-staff', 'none', {
  membershipId: 'mem-staff', kpmId: FIXTURE_KPM, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
  isKpmOwner: false, isKpmAdmin: true, directCount: 0, isStaff: true,
} as never);

/** **`GET /tutorials` over HTTP** (feat-tutorial-video): who may read the video links, positive and negative. */
describe('feat-tutorial-video GET /tutorials — who may read the tutorial links', () => {
  let app: INestApplication;
  const list = jest.fn(async () => LIST);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [TutorialController],
      providers: [{ provide: TutorialService, useValue: { list } }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(productionPipe());
    app.useGlobalFilters(new DomainExceptionFilter());
    app.useGlobalGuards(new StubAuth(), new PermissionsGuard(app.get(Reflector)));
    await app.init();
    await listenOnLoopback(app);
  });
  afterAll(async () => app.close());
  beforeEach(() => list.mockClear());

  it('the read is tutorial:read', () => {
    expect(declaredPermissions(TutorialController)).toEqual({ list: 'tutorial:read' });
  });

  it.each(EVERY_MEMBER)('%s reads the list (the Owner and an Admin through their rung)', async (_who, ctx) => {
    session.current = ctx;
    const { body } = await request(app.getHttpServer()).get('/tutorials').expect(200);
    expect(body).toEqual(LIST);
  });

  it.each([
    ['a KPM’s staff admin (not an agent)', STAFF],
    ['a Super Admin, who belongs to no office', SUPER_ADMIN],
  ])('%s is refused: 403 PERM_DENIED, nothing is signed', async (_who, ctx) => {
    session.current = ctx;
    const { body } = await request(app.getHttpServer()).get('/tutorials').expect(403);
    expect(body.error.code).toBe('PERM_DENIED');
    expect(list).not.toHaveBeenCalled();
  });

  it('a query is refused, not ignored', async () => {
    session.current = AGENT;
    await request(app.getHttpServer()).get('/tutorials').query({ code: 'coaching' }).expect(400);
    expect(list).not.toHaveBeenCalled();
  });

  it('no bucket is the storage’s answer: 503 STORAGE_NOT_CONFIGURED', async () => {
    session.current = AGENT;
    list.mockRejectedValueOnce(new DomainException(
      ErrorCode.STORAGE_NOT_CONFIGURED, ASSETS_REFUSALS.STORAGE_NOT_CONFIGURED.noStorage, HttpStatus.SERVICE_UNAVAILABLE,
    ));
    const { body } = await request(app.getHttpServer()).get('/tutorials').expect(503);
    expect(body.error.code).toBe('STORAGE_NOT_CONFIGURED');
  });

  it('a support session reads the links too: watching changes nothing', () => {
    const elevated = (ctx: RequestContext) => new RequestContext(ctx.userId, 'none', ctx.membership, 'u-root');
    for (const ctx of [OWNER, ADMIN, AB, AAB, AGENT]) {
      expect(can(ctx, 'tutorial:read')).toBe(true);
      expect(can(elevated(ctx), 'tutorial:read')).toBe(true);
    }
    expect(can(STAFF, 'tutorial:read')).toBe(false);
  });
});
