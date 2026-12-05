import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { ViewOnlySessionGuard } from '@/common/auth/view-only-session.guard';
import { RequestContext } from '@/common/context/request-context';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { ProposalPdfService } from '@/modules/proposals/proposal-pdf.service';
import { ProposalController } from '@/modules/proposals/proposal.controller';
import { ProposalService } from '@/modules/proposals/proposal.service';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import { NO_CLASS, productionPipe, session, StubAuth } from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import {
  KPM_A, NOW, OWNER, PRODUCT_IDS, aab, ab, agent, agentB, ctxFor, owner, seedProposalOffice, sibling, viewAsAgent, type SeededLeads,
} from '../../../test/proposals';
import { LeadController } from './lead.controller';
import { LeadService } from './lead.service';

/**
 * **P19.42-T4 AC-3 — one answer for both flows** (ADR-0302 §6; OD-618; §3 (2 Dec): *"Answering in one fills in the
 * other"*): the client's age, gender and smoker answer kept on the lead — written by the Financial Needs Analysis'
 * *Tentang klien* (`PUT /leads/:id/client-answers`) and by Proposal ② when the insured is *Diri sendiri* — the latest from
 * either winning, read back by both (`GET /leads/:id`'s `clientAnswers`, Proposal's `prefill`). The owner's own lead
 * only: a coachee's, another member's and another office's are `404`, and a leader reads `null`.
 */
describe('P19.42-T4 AC-3 the client’s answers, kept on the lead for both flows (HTTP)', () => {
  let app: INestApplication;
  let wired: ReturnType<typeof configModule>;
  let leads: SeededLeads;

  beforeAll(async () => {
    await startMongo();
    wired = configModule(NOW);
    const moduleRef = await Test.createTestingModule({
      controllers: [LeadController, ProposalController],
      providers: [
        { provide: LeadService, useValue: wired.leadRecords },
        { provide: ProposalService, useValue: wired.proposals },
        { provide: ProposalPdfService, useValue: {} },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(productionPipe());
    app.useGlobalFilters(new DomainExceptionFilter());
    const reflector = app.get(Reflector);
    app.useGlobalGuards(new StubAuth(), new ViewOnlySessionGuard(reflector), new PermissionsGuard(reflector));
    await app.init();
    await listenOnLoopback(app);
  });
  afterAll(async () => {
    await app.close();
    await stopMongo();
  });
  beforeEach(async () => {
    await clearCollections();
    leads = await seedProposalOffice(wired);
    session.current = agent();
  });

  const http = () => request(app.getHttpServer());
  const put = (leadId: string, body: Record<string, unknown>) => http().put(`/leads/${leadId}/client-answers`).send(body);
  const answersOf = async (leadId: string) => (await http().get(`/leads/${leadId}`).expect(200)).body.clientAnswers;

  it('P19.42-T4 AC-3 the Financial Needs Analysis’ Tentang klien is kept on the owner’s lead and read back; no version moves', async () => {
    const before = (await http().get(`/leads/${leads.budi}`).expect(200)).body;
    expect(before.clientAnswers).toBeNull();
    const res = await put(leads.budi, { age: 36, gender: 'male', smoker: false }).expect(200);
    expect(res.body.clientAnswers).toMatchObject({ age: 36, birthDate: null, gender: 'male', smoker: false, from: 'fna' });
    const after = (await http().get(`/leads/${leads.budi}`).expect(200)).body;
    expect(after.clientAnswers).toMatchObject({ age: 36, gender: 'male', smoker: false, from: 'fna' });
    expect(after.version).toBe(before.version);
    // Any of them, the rest kept.
    expect((await put(leads.budi, { smoker: true }).expect(200)).body.clientAnswers).toMatchObject({ age: 36, gender: 'male', smoker: true });
  });

  it('P19.42-T4 AC-1 a date of birth fills in the age at the next birthday on the office’s day (Asia/Jakarta)', async () => {
    // 5 November 2026: born 20 December 1990 is 35 whole years — 36 at the next birthday.
    const res = await put(leads.budi, { birthDate: '1990-12-20', gender: 'female' }).expect(200);
    expect(res.body.clientAnswers).toMatchObject({ age: 36, birthDate: '1990-12-20', gender: 'female' });
    // An age stepped afterwards clears the date of birth.
    expect((await put(leads.budi, { age: 37 }).expect(200)).body.clientAnswers).toMatchObject({ age: 37, birthDate: null });
  });

  it('P19.42-T4 AC-3 refuses what is not an answer: 422 for an age outside 1–100, 400 for a bad date, gender or field', async () => {
    expect((await put(leads.budi, { age: 0 }).expect(422)).body.error).toMatchObject({ code: 'LEAD_AGE_OUT_OF_RANGE', details: { field: 'age' } });
    expect((await put(leads.budi, { birthDate: '2030-01-01' }).expect(400)).body.error.details.field).toBe('birthDate');
    expect((await put(leads.budi, { birthDate: '1990-02-30' }).expect(400)).body.error.details.field).toBe('birthDate');
    await put(leads.budi, { gender: 'x' }).expect(400);
    await put(leads.budi, { smoker: 'yes' }).expect(400);
    await put(leads.budi, { income: 1 }).expect(400);
    expect(await answersOf(leads.budi)).toBeNull();
  });

  it('P19.42-T4 AC-3 the owner’s own lead only: a leader’s write is 404 and their read null; a sibling’s 404', async () => {
    await put(leads.budi, { age: 36, gender: 'male', smoker: false }).expect(200);
    for (const who of [aab, ab, sibling]) {
      session.current = who();
      await put(leads.budi, { age: 50 }).expect(404);
    }
    session.current = aab();
    expect((await http().get(`/leads/${leads.budi}`).expect(200)).body.clientAnswers).toBeNull();
    session.current = agent();
    expect(await answersOf(leads.budi)).toMatchObject({ age: 36 });
  });

  it('P19.42-T4 AC-3 cross-tenant: KPM B cannot read or write KPM A’s lead’s answers (404), nor KPM A KPM B’s', async () => {
    await put(leads.budi, { age: 36, gender: 'male' }).expect(200);
    session.current = agentB();
    await put(leads.budi, { age: 50 }).expect(404);
    await http().get(`/leads/${leads.budi}`).expect(404);
    session.current = agent();
    await put(leads.officeB, { age: 50 }).expect(404);
    expect(await answersOf(leads.budi)).toMatchObject({ age: 36 });
  });

  it('P19.42-T4 AC-3 who may (negative): no field rung — 403; a view-only session writes nothing — 403', async () => {
    session.current = ctxFor(OWNER, 'AB', KPM_A, { isKpmOwner: true, hierarchyRole: NO_CLASS }) as RequestContext;
    expect((await put(leads.budi, { age: 40 }).expect(403)).body.error.code).toBe('PERM_DENIED');
    session.current = viewAsAgent();
    await put(leads.budi, { age: 40 }).expect(403);
    session.current = agent();
    expect(await answersOf(leads.budi)).toBeNull();
  });

  it('P19.42-T4 AC-3 who may (positive): each rung that carries leads keeps answers on its own lead', async () => {
    for (const who of [ab, aab, owner]) {
      session.current = who();
      const lead = await wired.leadRecords.create(who(), { name: 'Klien', type: 'sales' });
      await put(lead.id, { age: 30, gender: 'female', smoker: false }).expect(200);
    }
  });

  describe('Proposal ② and the analysis fill each other in', () => {
    /** ③'s first product makes the draft with ② in it (P19.43-T3 AC-2; ADR-0303 §4). */
    const start = async (insured: Record<string, unknown>, leadId = leads.budi) =>
      (await http().post('/proposals').send({ leadId, insured, items: [{ productId: PRODUCT_IDS.HEALTH }] }).expect(201)).body;
    const insure = async (p: { id: string; version: number }, insured: Record<string, unknown>) =>
      (await http().patch(`/proposals/${p.id}`).send({ expectedVersion: p.version, insured }).expect(200)).body;

    it('P19.42-T4 AC-3 Proposal ② for Diri sendiri writes the lead’s answers, which the analysis reads', async () => {
      await start({ relation: 'client', age: 40, gender: 'female', smoker: true });
      expect(await answersOf(leads.budi)).toMatchObject({ age: 40, gender: 'female', smoker: true, from: 'proposal' });
    });

    it('P19.42-T4 AC-3 an insured who is not the lead writes nothing to the lead; the proposal keeps its own insured', async () => {
      const written = await start({ relation: 'child', name: 'ALYA', age: 8, gender: 'female', smoker: false });
      expect(written.insured).toMatchObject({ relation: 'child', age: 8 });
      expect(await answersOf(leads.budi)).toBeNull();
    });

    it('P19.42-T4 AC-3, P19.43-T1 AC-2 the analysis’ answer fills in Proposal ②, read off the lead — no draft made for it', async () => {
      await put(leads.budi, { age: 43, gender: 'female', smoker: false }).expect(200);
      const lead = (await http().get(`/leads/${leads.budi}`).expect(200)).body;
      expect(lead.clientAnswers).toMatchObject({ age: 43, gender: 'female', smoker: false });
      expect(lead.proposals).toBeNull();
      expect((await http().get('/proposals').expect(200)).body.total).toBe(0);
    });

    it('P19.42-T4 AC-3, OD-624 the latest answer wins, per answer: ② changing the age keeps a newer Merokok from the analysis', async () => {
      const first = await start({ relation: 'client', age: 40, gender: 'male', smoker: false });
      // The analysis, after the draft: Merokok Ya.
      await put(leads.budi, { smoker: true }).expect(200);
      expect(await answersOf(leads.budi)).toMatchObject({ age: 40, gender: 'male', smoker: true, from: 'fna' });
      // ② on the draft changes the age alone — its own Merokok (Tidak) is what it started from, not a new answer.
      await insure(first, { relation: 'client', age: 42, gender: 'male', smoker: false });
      expect(await answersOf(leads.budi)).toMatchObject({ age: 42, gender: 'male', smoker: true, from: 'proposal' });
      // ② changing Merokok is a new answer, and wins: Ya, then Tidak.
      let read = (await http().get(`/proposals/${first.id}`).expect(200)).body;
      read = await insure(read, { smoker: true });
      await insure(read, { smoker: false });
      expect(await answersOf(leads.budi)).toMatchObject({ age: 42, gender: 'male', smoker: false, from: 'proposal' });
    });

    it('OD-624 a new proposal writes back only what ② changed from the lead’s answers', async () => {
      await put(leads.budi, { age: 43, gender: 'female', smoker: true }).expect(200);
      // ② started from 43 · Perempuan · Ya; the agent changed the age only.
      await start({ relation: 'client', age: 44, gender: 'female', smoker: true });
      expect(await answersOf(leads.budi)).toMatchObject({ age: 44, gender: 'female', smoker: true, from: 'proposal' });
    });
  });
});
