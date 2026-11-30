import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { RequestContext } from '@/common/context/request-context';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { FNA } from '@/domain/constants/fna';
import { can, isReadLike, scopeFor } from '@/modules/rbac/permissions';
import { clearCollections, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import { fnaServiceFor, KARTIKA } from '../../../test/fna';
import { productionPipe, session, StubAuth, SUPER_ADMIN } from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import {
  aab, ab, admin, agent, agentB, NOW, owner, seedProposalOffice, sibling, viewAsAgent, type SeededLeads,
} from '../../../test/proposals';
import { FnaController, FnaPatokanController } from './fna.controller';
import { DEFAULT_PLAN } from './fna.formulas';
import { FnaPatokanService } from './fna-patokan.service';
import { FnaService } from './fna.service';

const JT = FNA.JT_MINOR;
const body = { answers: KARTIKA, plan: DEFAULT_PLAN };

/**
 * **P19.39 — the Financial Needs Analysis over HTTP** (ADR-0298; `functional/financial-needs-analysis.md`, *Data
 * contract*): every route's happy path, each validation failure, each role allowed and refused, the cross-tenant `404`,
 * and the Super Admin's patokan — saved, ranged, ordered, audited, and refused to every tenant role.
 */
describe('P19.39 the Financial Needs Analysis over HTTP (ADR-0298)', () => {
  let app: INestApplication;
  let wired: ReturnType<typeof configModule>;
  let leads: SeededLeads;
  const http = () => request(app.getHttpServer());
  const as = (ctx: RequestContext) => { session.current = ctx; return http(); };

  beforeAll(async () => {
    await startMongo();
    wired = configModule(NOW);
    const { service, patokan } = fnaServiceFor(wired);
    await syncIndexes();
    const moduleRef = await Test.createTestingModule({
      controllers: [FnaController, FnaPatokanController],
      providers: [{ provide: FnaService, useValue: service }, { provide: FnaPatokanService, useValue: patokan }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(productionPipe());
    app.useGlobalFilters(new DomainExceptionFilter());
    app.useGlobalGuards(new StubAuth(), new PermissionsGuard(app.get(Reflector)));
    await app.init();
    await listenOnLoopback(app);
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await stopMongo();
  });

  beforeEach(async () => {
    await clearCollections();
    leads = await seedProposalOffice(wired);
  });

  describe('POST /fna/calculate', () => {
    it('P19.39-T1 AC-2 answers KARTIKA’s numbers: Bisa disisihkan 2 jt (13%), kurang 38 jt, Tangga 1 the focus', async () => {
      const res = await as(agent()).post('/fna/calculate').send(body).expect(200);
      expect(res.body.analysis.cashflow).toMatchObject({ spareJt: 2, sparePct: 13, spareTone: 'ok' });
      expect(res.body.analysis.emergency).toMatchObject({ gapJt: 38, targetMonths: 6 });
      expect(res.body.analysis.ladder).toMatchObject({ focus: 1 });
      expect(res.body.patokan).toMatchObject({ livingMaxPct: 50, installmentMaxPct: 30, premiumBudgetPct: 10 });
    });

    it('the Kalkulator alone: answers null, the allocation from the typed values', async () => {
      const res = await as(agent()).post('/fna/calculate').send({
        answers: null, plan: { ...DEFAULT_PLAN, allocation: { ...DEFAULT_PLAN.allocation, incomeMinor: 20 * JT, livingMinor: 10 * JT, installmentMinor: 3 * JT } },
      }).expect(200);
      expect(res.body.analysis).toBeNull();
      expect(res.body.allocation).toMatchObject({ spareJt: 7 });
    });

    it.each([
      ['a gender not in the list', { client: { ...KARTIKA.client, gender: 'x' } }],
      ['an age below 17', { client: { ...KARTIKA.client, age: 12 } }],
      ['a negative amount', { cashflow: { ...KARTIKA.cashflow, livingMinor: -1 } }],
      ['a goal kind not in the grid', { goals: [{ ...KARTIKA.goals[0], type: 'yacht' }] }],
      ['a goal with no years', { goals: [{ ...KARTIKA.goals[0], years: 0 }] }],
      ['eleven goals', { goals: Array(11).fill(KARTIKA.goals[0]) }],
      ['a retirement age over 75', { pension: { ...KARTIKA.pension, retireAge: 80 } }],
      ['a retirement age not after the client’s age', { pension: { ...KARTIKA.pension, retireAge: 42 } }],
      ['no income', { cashflow: { ...KARTIKA.cashflow, incomeMinor: 0 } }],
    ])('400 VALIDATION_FAILED for %s', async (_what, over) => {
      const res = await as(agent()).post('/fna/calculate').send({ answers: { ...KARTIKA, ...over }, plan: DEFAULT_PLAN }).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    });

    it('400 for a strategy target that is not 2, 3 or 4, and typed amounts that are not five', async () => {
      await as(agent()).post('/fna/calculate').send({ ...body, plan: { ...DEFAULT_PLAN, strategy: { ...DEFAULT_PLAN.strategy, target: 5 } } }).expect(400);
      await as(agent()).post('/fna/calculate').send({ ...body, plan: { ...DEFAULT_PLAN, allocation: { ...DEFAULT_PLAN.allocation, amountsMinor: [1, 2] } } }).expect(400);
    });

    it.each([['an AB', ab], ['an AAB', aab], ['the Owner on their rung', owner], ['an Admin on their rung', admin], ['a view-only session', viewAsAgent]])(
      'P19.39 %s may work it out (fna:read)', async (_who, who) => {
        await as(who()).post('/fna/calculate').send(body).expect(200);
      },
    );

    it('the Super Admin outside an office is refused 403 PERM_DENIED', async () => {
      const res = await as(SUPER_ADMIN).post('/fna/calculate').send(body).expect(403);
      expect(res.body.error.code).toBe('PERM_DENIED');
    });
  });

  describe('PUT and GET /fna/leads/:leadId', () => {
    it('P19.39-T3 AC-1 saves on the caller’s own lead, and reopens it', async () => {
      const saved = await as(agent()).put(`/fna/leads/${leads.budi}`).send(body).expect(200);
      expect(saved.body).toMatchObject({ leadId: leads.budi, version: 1 });
      const read = await as(agent()).get(`/fna/leads/${leads.budi}`).expect(200);
      expect(read.body.answers).toEqual(KARTIKA);
      expect(read.body.analysis.goals.monthlyJt).toBe(11.2);
    });

    it('404 for another member’s lead (a sibling, the AB above), another office’s, and a lead with none saved', async () => {
      await as(agent()).put(`/fna/leads/${leads.budi}`).send(body).expect(200);
      for (const who of [sibling, ab]) {
        expect((await as(who()).get(`/fna/leads/${leads.budi}`).expect(404)).body.error.code).toBe('NOT_FOUND');
        await as(who()).put(`/fna/leads/${leads.budi}`).send(body).expect(404);
      }
      await as(agentB()).get(`/fna/leads/${leads.budi}`).expect(404);
      await as(agent()).put(`/fna/leads/${leads.officeB}`).send(body).expect(404);
      await as(agent()).get(`/fna/leads/${leads.sari}`).expect(404);
    });

    it('the permission review of 19.32–19.41, finding 7: a lead reassigned takes its analysis to its new owner; the old one is 404', async () => {
      await as(agent()).put(`/fna/leads/${leads.budi}`).send(body).expect(200);
      // Budi moves from the agent to the sibling (a leader's reassignment, written as `LeadService` writes it).
      const siblingId = sibling().membershipId as string;
      await mongoose.connection.db!.collection('leads').updateOne(
        { _id: new mongoose.Types.ObjectId(leads.budi) }, { $set: { ownerMembershipId: siblingId } },
      );
      // The new owner reads what was saved, and saves over it — the same row, the next version; never a 500.
      expect((await as(sibling()).get(`/fna/leads/${leads.budi}`).expect(200)).body).toMatchObject({ version: 1, answers: KARTIKA });
      const saved = await as(sibling()).put(`/fna/leads/${leads.budi}`).send(body).expect(200);
      expect(saved.body).toMatchObject({ leadId: leads.budi, version: 2 });
      const rows = await mongoose.connection.db!.collection('fnaAnalyses').find({ leadId: leads.budi }).toArray();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ ownerMembershipId: siblingId, version: 2, deletedAt: null });
      // The old owner reaches it no more, either way.
      expect((await as(agent()).get(`/fna/leads/${leads.budi}`).expect(404)).body.error.code).toBe('NOT_FOUND');
      await as(agent()).put(`/fna/leads/${leads.budi}`).send(body).expect(404);
    });

    it('a view-only session reopens and may not save', async () => {
      await as(agent()).put(`/fna/leads/${leads.budi}`).send(body).expect(200);
      await as(viewAsAgent()).get(`/fna/leads/${leads.budi}`).expect(200);
      await as(viewAsAgent()).put(`/fna/leads/${leads.budi}`).send(body).expect(403);
    });

    it('400 for a save with no plan', async () => {
      await as(agent()).put(`/fna/leads/${leads.budi}`).send({ answers: KARTIKA }).expect(400);
    });
  });

  describe('POST /fna/pdf', () => {
    it('P19.39-T3 AC-2 answers the file: application/pdf, attachment, no-store', async () => {
      const res = await as(agent()).post('/fna/pdf').send({ ...body, leadId: leads.budi }).buffer(true)
        .parse((r, done) => { const chunks: Buffer[] = []; r.on('data', (c: Buffer) => chunks.push(c)); r.on('end', () => done(null, Buffer.concat(chunks))); })
        .expect(200);
      expect(res.headers['content-type']).toMatch(/application\/pdf/);
      expect(res.headers['content-disposition']).toMatch(/attachment; filename="Financial-Needs-Analysis-Pak-Budi-Santoso-2026-11-05\.pdf"/);
      expect(res.headers['cache-control']).toBe('no-store, private');
      expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    });

    it('a view-only session is refused (fna:download is not read-like); another office’s lead is 404; no leadId is 400', async () => {
      expect((await as(viewAsAgent()).post('/fna/pdf').send({ ...body, leadId: leads.budi }).expect(403)).body.error.code).toBe('PERM_DENIED');
      await as(agent()).post('/fna/pdf').send({ ...body, leadId: leads.officeB }).expect(404);
      await as(agent()).post('/fna/pdf').send(body).expect(400);
    });
  });

  describe('GET and PUT /admin/platform/fna-patokan', () => {
    it('ADR-0298 §4 the Super Admin reads R8’s defaults, saves a change, and the next calculation uses it; audited', async () => {
      const read = await as(SUPER_ADMIN).get('/admin/platform/fna-patokan').expect(200);
      expect(read.body.values).toMatchObject({ livingMaxPct: 50, installmentMaxPct: 30, premiumBudgetPct: 10, emergencyFillMonths: 12, pensionIncomePct: 70, pensionYears: 25, investReturnPct: 7, inflationPct: 4 });
      expect(read.body.updatedAt).toBeNull();
      const saved = await as(SUPER_ADMIN).put('/admin/platform/fna-patokan').send({ values: { livingMaxPct: 55, investReturnPct: 6.5 } }).expect(200);
      expect(saved.body.values).toMatchObject({ livingMaxPct: 55, investReturnPct: 6.5, installmentMaxPct: 30 });
      const calc = await as(agent()).post('/fna/calculate').send(body).expect(200);
      expect(calc.body.patokan.livingMaxPct).toBe(55);
      const entry = await mongoose.connection.db!.collection('auditLog').findOne({ action: 'platform_settings.fna_patokan_updated' });
      expect(entry).toMatchObject({ before: { livingMaxPct: 50, investReturnPct: 7 }, after: { livingMaxPct: 55, investReturnPct: 6.5 } });
    });

    it.each([
      ['a value out of its range', { livingMaxPct: 95 }, 'livingMaxPct'],
      ['a rate off its half-step', { inflationPct: 4.3 }, 'inflationPct'],
      ['a whole-number value with a fraction', { emergencyFillMonths: 12.5 }, 'emergencyFillMonths'],
      ['a range whose upper end falls below its lower', { savingMinPct: 25 }, 'savingMaxPct'],
    ])('400 VALIDATION_FAILED for %s, naming the field', async (_what, values, field) => {
      const res = await as(SUPER_ADMIN).put('/admin/platform/fna-patokan').send({ values }).expect(400);
      expect(res.body.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { field } });
    });

    it.each([['the Owner', owner], ['an Admin', admin], ['an AB', ab], ['an Agent', agent]])('403 to %s, read and write', async (_who, who) => {
      await as(who()).get('/admin/platform/fna-patokan').expect(403);
      await as(who()).put('/admin/platform/fna-patokan').send({ values: { livingMaxPct: 40 } }).expect(403);
    });
  });
});

/** **The three grants, per role** (roles §3.7, ADR-0298 §6): `own` for the AB, the AAB and the Agent; nobody wider. */
describe('P19.39 the fna grants (roles §3.7)', () => {
  const GRANTS = ['fna:read', 'fna:save', 'fna:download'] as const;
  it('the AB, the AAB and the Agent hold each `own`; the Owner and an Admin through their rung; the Super Admin none', () => {
    for (const permission of GRANTS) {
      for (const who of [ab, aab, agent, owner, admin]) expect([permission, scopeFor(who(), permission)]).toEqual([permission, 'own']);
      expect([permission, can(SUPER_ADMIN, permission)]).toEqual([permission, false]);
    }
  });
  it('fna:read is read-like; fna:save and fna:download are not — a view-only session holds only the read', () => {
    expect(GRANTS.map((p) => [p, isReadLike(p), can(viewAsAgent(), p)])).toEqual([
      ['fna:read', true, true], ['fna:save', false, false], ['fna:download', false, false],
    ]);
  });
});
