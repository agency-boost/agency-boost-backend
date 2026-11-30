import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { TANYA_BOOST } from '@/domain/constants';
import { RateLimiter } from '@/modules/auth/rate-limiter';
import {
  AAB, AB, ADMIN, AGENT, FIXTURE_KPM, OWNER, productionPipe, session, StubAuth, SUPER_ADMIN,
} from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import { BoostAnswerer } from './boost-answerer.port';
import { BoostFacts } from './boost-facts';
import { IntentBoostAnswerer } from './intent-answerer';
import { TanyaBoostController } from './tanya-boost.controller';
import { TanyaBoostService } from './tanya-boost.service';

const NOW = new Date('2026-11-26T03:00:00Z');
const TODAY = '2026-11-26';

const READ_ONLY_OWNER = new RequestContext('u-owner', 'none', {
  membershipId: 'mem-a', kpmId: FIXTURE_KPM, orgLevelCode: 'AB', hierarchyRole: 'ab', status: 'active',
  isKpmOwner: true, isKpmAdmin: false, directCount: 0,
} as never, 'root', null, false, true);
const SUPER_ADMIN_INSIDE = RequestContext.superAdminInKpm(SUPER_ADMIN, FIXTURE_KPM);

/**
 * **P19.40-T3 — Tanya Boost over HTTP** (ADR-0299 §5, §6; R10; UI-261 (26 Nov); Case 14): who may ask, the role scope of a
 * team answer — an Agent is declined and the team is never read; a leader gets their downline, recorded — the question's
 * bounds, the rate limit, and that every answer carries its source line. The facts' readers are doubled at their seams;
 * the gate on the team (`BoostFacts.team`) and the answerer are the real ones.
 */
describe('P19.40-T3 Tanya Boost (ADR-0299 §5)', () => {
  let app: INestApplication;
  const peopleReads: string[] = [];
  const recorded: { membershipId: string }[][] = [];
  let limiter: RateLimiter;

  beforeAll(async () => {
    const days = {
      for: async () => ({ today: TODAY, month: '2026-11', timezone: 'Asia/Jakarta' }),
      office: async () => ({ today: TODAY, month: '2026-11', timezone: 'Asia/Jakarta', companyId: 'co-1', settings: {} }),
    };
    const unit = {
      people: async (ctx: RequestContext) => {
        peopleReads.push(ctx.userId);
        return {
          group: ['mem-a', 'mem-rina', 'mem-budi'],
          names: new Map([['mem-rina', 'Rina Wijaya'], ['mem-budi', 'Budi Santoso']]),
        };
      },
    };
    const activity = {
      perPersonPerDay: async (_ctx: RequestContext, ids: string[]) => new Map(
        ids.filter((i) => i === 'mem-budi').map((i) => [i, new Map([[TODAY, 3]])]),
      ),
    };
    const facts = new BoostFacts(
      days as never,
      { offeredProducts: async () => [] } as never,
      {} as never,
      { inForce: async () => null } as never,
      { tree: async () => [] } as never,
      activity as never,
      { ownOpenOf: async () => 4 } as never,
      {} as never,
      unit as never,
      { recordMany: async (_ctx: RequestContext, subjects: { membershipId: string }[]) => { recorded.push(subjects); } } as never,
    );
    limiter = new RateLimiter(new FixedClock(NOW));
    const moduleRef = await Test.createTestingModule({
      controllers: [TanyaBoostController],
      providers: [
        TanyaBoostService,
        { provide: BoostFacts, useValue: facts },
        { provide: BoostAnswerer, useClass: IntentBoostAnswerer },
        { provide: RateLimiter, useValue: limiter },
      ],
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
    session.current = AGENT;
    peopleReads.length = 0;
    recorded.length = 0;
    limiter.prune();
    for (const who of ['u-owner', 'u-admin', 'u-ab', 'u-aab', 'u-agent']) limiter.reset(`tanya-boost:${who}`);
  });

  const http = () => request(app.getHttpServer());
  const ask = (question: unknown) => http().post('/tanya').send({ question });

  describe('who may ask: every member of the KPM, each within their own role', () => {
    it.each([['the Owner', OWNER], ['an Admin', ADMIN], ['an AB', AB], ['an AAB', AAB], ['an agent', AGENT]])(
      '%s asks, and the answer carries its source line', async (_n, as) => {
        session.current = as;
        const res = await ask('Cara buat proposal?');
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ kind: 'howto', source: 'Panduan · Proposal' });
        expect((await http().get('/tanya/suggestions').expect(200)).body.suggestions).toHaveLength(TANYA_BOOST.SUGGESTIONS);
      },
    );

    it.each([
      ['the Super Admin inside a KPM (nobody’s member there)', SUPER_ADMIN_INSIDE],
      ['the Super Admin in no KPM', SUPER_ADMIN],
      ['a read-only support session', READ_ONLY_OWNER],
    ])('%s is refused 403', async (_n, as) => {
      session.current = as;
      expect((await ask('Closing saya bulan ini?')).status).toBe(403);
      expect((await http().get('/tanya/suggestions')).status).toBe(403);
    });
  });

  describe('Case 14: the role scope of a team answer', () => {
    it('an agent is declined in one line and offered their own numbers — the team is never read, nothing recorded', async () => {
      const res = await ask('Siapa di tim yang belum lapor?');
      expect(res.body).toEqual({
        kind: 'refusal',
        lines: ['Data tim hanya untuk leader.', 'Aktivitas Anda hari ini: **0**.'],
        source: 'Data Anda · 26 Nov 2026',
        link: { href: '/activity/log', label: 'Buka Log Activity' },
      });
      expect(peopleReads).toEqual([]);
      expect(recorded).toEqual([]);
    });

    it('a leader gets their downline — never themselves — and each person named is recorded as read', async () => {
      session.current = AB;
      const res = await ask('Siapa di tim yang belum lapor?');
      expect(res.body).toMatchObject({ kind: 'team', lines: ['**1 dari 2** belum lapor hari ini:', 'RINA WIJAYA.'] });
      expect(res.body.source).toBe('Data tim Anda · 26 Nov 2026');
      expect(recorded).toEqual([[
        { membershipId: 'mem-rina', name: 'Rina Wijaya', today: null },
        { membershipId: 'mem-budi', name: 'Budi Santoso', today: 3 },
      ]]);
    });
  });

  describe('the question', () => {
    it.each([['no question', '   '], ['301 characters', 'a'.repeat(301)], ['not a string', 42]])('refuses %s: 400', async (_n, q) => {
      const res = await ask(q);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    });

    it('answers what it cannot in one line, saying where it looked — never a guess', async () => {
      const res = await ask('siapa juara piala dunia 2022');
      expect(res.body).toEqual({
        kind: 'out_of_scope',
        lines: ['Maaf, Boost belum bisa menjawab itu. Tanya cara pakai app, produk dan training, atau angka Anda.'],
        source: 'Dicari di: Panduan · Katalog produk · Data Anda',
        link: null,
      });
    });

    it(`limits an account to ${TANYA_BOOST.ASKS_PER_WINDOW} questions in ten minutes: then 429 with when to try again`, async () => {
      for (let i = 0; i < TANYA_BOOST.ASKS_PER_WINDOW; i += 1) expect((await ask('cara ganti password')).status).toBe(200);
      const refused = await ask('cara ganti password');
      expect(refused.status).toBe(429);
      expect(refused.body.error.code).toBe('AUTH_RATE_LIMITED');
      expect(refused.body.error.details.retryAfterSeconds).toBe(TANYA_BOOST.WINDOW_SECONDS);
      // Another account is not touched by it.
      session.current = OWNER;
      expect((await ask('cara ganti password')).status).toBe(200);
    });
  });
});
