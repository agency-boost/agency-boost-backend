import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { FixedClock } from '@/common/clock/clock.port';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { DEFAULT_PLAN } from '@/modules/fna/fna.formulas';
import { ladderOf } from '@/modules/fna/fna-readings';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import { fnaServiceFor, KARTIKA } from '../../../test/fna';
import { productionPipe, session, StubAuth } from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import {
  CLIENT, NOW, PRODUCT_IDS as P, aab, agent, agentB, completeProposal, seedProposalOffice, type SeededLeads,
} from '../../../test/proposals';
import { LeadController } from './lead.controller';
import { LeadService } from './lead.service';

/**
 * **P19.43 — the lead's *Riwayat* and its document icon, over HTTP** (ADR-0303 §3, §5; §4.4 (2 Dec): *"Riwayat always
 * logs"*): ***Financial Needs Analysis disimpan*** on every *Simpan di lead*, ***Proposal dibuat · <produk>*** when a
 * proposal is first saved, ***Proposal dikirim lewat WhatsApp*** on every *Kirim* — written by the server, the owner's
 * alone, no lead `version` moved; and the list's `fna` carrying the saved result's ladder, the sheet's *Tangga n dari 5*.
 */
describe('P19.43 the lead’s Riwayat lines and its analysis’ ladder (HTTP)', () => {
  let app: INestApplication;
  let wired: ReturnType<typeof configModule>;
  let fna: ReturnType<typeof fnaServiceFor>;
  let leads: SeededLeads;

  beforeAll(async () => {
    await startMongo();
    wired = configModule(NOW);
    fna = fnaServiceFor(wired);
    const moduleRef = await Test.createTestingModule({
      controllers: [LeadController],
      providers: [{ provide: LeadService, useValue: wired.leadRecords }],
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
    await stopMongo();
  });
  beforeEach(async () => {
    (wired.clock as FixedClock).set(NOW);
    await clearCollections();
    leads = await seedProposalOffice(wired);
    session.current = agent();
  });

  const http = () => request(app.getHttpServer());
  const at = (iso: string) => (wired.clock as FixedClock).set(new Date(iso));
  const tools = (history: { kind: string }[]) => history.filter((h) => h.kind !== 'stage');

  it('P19.43-T3 AC-4 Riwayat always logs: each Simpan di lead, a proposal first saved, each Kirim — in order, the owner’s', async () => {
    at('2026-11-05T03:00:00Z');
    await fna.service.save(agent(), leads.budi, KARTIKA, DEFAULT_PLAN);
    at('2026-11-06T03:00:00Z');
    let p = await completeProposal(wired, agent(), leads.budi, [P.HEALTH, P.EDU]);
    at('2026-11-07T03:00:00Z');
    p = await wired.proposals.send(agent(), p.id, p.version);
    at('2026-11-08T03:00:00Z');
    p = await wired.proposals.send(agent(), p.id, p.version); // *Kirim ulang*: a line of its own
    at('2026-11-09T03:00:00Z');
    await fna.service.save(agent(), leads.budi, KARTIKA, DEFAULT_PLAN); // saved again: a line of its own

    const lead = (await http().get(`/leads/${leads.budi}`).expect(200)).body;
    expect(tools(lead.history)).toEqual([
      { kind: 'fna', at: '2026-11-05T03:00:00.000Z', proposalId: null },
      // First saved with its first product (P19.43-T3 AC-2): the second came after.
      { kind: 'proposal', at: '2026-11-06T03:00:00.000Z', proposalId: p.id, products: ['PRUWell Medical'] },
      { kind: 'proposal_sent', at: '2026-11-07T03:00:00.000Z', proposalId: p.id },
      { kind: 'proposal_sent', at: '2026-11-08T03:00:00.000Z', proposalId: p.id },
      { kind: 'fna', at: '2026-11-09T03:00:00.000Z', proposalId: null },
    ]);
    // Not a change to the lead: no version moved, no editor named.
    expect(lead.version).toBe(1);
    const stored = await mongoose.connection.db!.collection('leads').findOne({ _id: new mongoose.Types.ObjectId(leads.budi) });
    expect(stored!.historyNotes).toHaveLength(5);
    expect(stored!.historyNotes.every((n: { byMembershipId: string }) => n.byMembershipId === agent().membershipId)).toBe(true);
  });

  it('P19.43-T3 AC-4 the lines are the owner’s alone: a leader reading a downline’s lead sees none (positive and negative)', async () => {
    await fna.service.save(agent(), leads.budi, KARTIKA, DEFAULT_PLAN);
    await completeProposal(wired, agent(), leads.budi);
    session.current = aab();
    const asLeader = (await http().get(`/leads/${leads.budi}`).expect(200)).body;
    expect(tools(asLeader.history)).toEqual([]);
    expect(asLeader.fna ?? null).toBeNull();
    session.current = agentB();
    await http().get(`/leads/${leads.budi}`).expect(404);
  });

  it('P19.43-T3 AC-4 a deleted proposal’s lines stay, unlinked; one finished before 19.43 keeps its derived line, once', async () => {
    let p = await completeProposal(wired, agent(), leads.budi);
    p = await wired.proposals.send(agent(), p.id, p.version);
    await wired.proposals.remove(agent(), p.id, p.version);
    // A proposal from before 19.43: finished, its line derived from `firstDoneAt` — no note written for it.
    const old = new mongoose.Types.ObjectId();
    await mongoose.connection.db!.collection('proposals').insertOne({
      _id: old, kpmId: agent().kpmId, ownerMembershipId: agent().membershipId, leadId: leads.budi, status: 'done',
      client: { name: 'Pak Budi Santoso', ...CLIENT }, items: [{ itemId: 'x', productId: P.LIFE, snapshot: { name: 'PRULink' } }],
      firstDoneAt: new Date('2026-10-01T03:00:00Z'), firstDoneProducts: ['PRULink'], deletedAt: null, version: 1,
      createdAt: new Date('2026-10-01T03:00:00Z'), updatedAt: new Date('2026-10-01T03:00:00Z'),
    });
    const lead = (await http().get(`/leads/${leads.budi}`).expect(200)).body;
    expect(tools(lead.history)).toEqual([
      { kind: 'proposal', at: '2026-10-01T03:00:00.000Z', proposalId: String(old), products: ['PRULink'] },
      { kind: 'proposal', at: NOW.toISOString(), proposalId: null, products: ['PRUWell Medical'] },
      { kind: 'proposal_sent', at: NOW.toISOString(), proposalId: null },
    ]);
  });

  it('P19.43-T2 AC-2, AC-3 the list says which own lead has an analysis — with the saved ladder — and nobody else’s', async () => {
    await fna.service.save(agent(), leads.budi, KARTIKA, DEFAULT_PLAN);
    const saved = await mongoose.connection.db!.collection('fnaAnalyses').findOne({ leadId: leads.budi });
    const res = await http().get('/leads').expect(200);
    const row = res.body.rows.find((r: { id: string }) => r.id === leads.budi);
    // Read from the result as it was saved, never worked out again here.
    expect(row.fna).toEqual({ savedAt: NOW.toISOString(), ladder: { reached: saved!.result.ladder.reached, focus: saved!.result.ladder.focus } });
    expect(res.body.rows.find((r: { id: string }) => r.id === leads.sari).fna ?? null).toBeNull();
    session.current = aab();
    const team = await http().get('/leads?scope=team').expect(200);
    expect(team.body.rows.find((r: { id: string }) => r.id === leads.budi)?.fna ?? null).toBeNull();
  });

  it('P19.43-T2 AC-3 ladderOf reads a stored ladder and nothing else', () => {
    expect(ladderOf({ ladder: { reached: 1, focus: 2, done: [true] } })).toEqual({ reached: 1, focus: 2 });
    expect(ladderOf({ ladder: { reached: 5, focus: null } })).toEqual({ reached: 5, focus: null });
    const order = ['emergency', 'goals', 'protection', 'pension', 'legacy'];
    expect(ladderOf({ ladder: { reached: 2, focus: 2, order } })).toEqual({ reached: 2, focus: 3 });
    expect(ladderOf(null)).toBeNull();
    expect(ladderOf({})).toBeNull();
    expect(ladderOf({ ladder: { reached: 'x' } })).toBeNull();
  });
});
