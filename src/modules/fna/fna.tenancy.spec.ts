import mongoose from 'mongoose';
import type { DomainException } from '@/common/errors/domain.exception';
import { FNA } from '@/domain/constants/fna';
import { clearCollections, startMongo, stopMongo, syncIndexes } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import { fnaServiceFor, KARTIKA } from '../../../test/fna';
import {
  aab, ab, admin, agent, agentB, NOW, owner, seedProposalOffice, sibling, viewAsAgent, type SeededLeads,
} from '../../../test/proposals';
import { DEFAULT_PLAN } from './fna.formulas';

/**
 * **P19.39-T3 AC-1 — the Financial Needs Analysis saved on a lead, over a real database** (ADR-0298 §6; invariant §1):
 * one live analysis per lead, the owner's alone — every other member, a leader of its owner and the Owner included,
 * `404`; another office `404`; a view-only session may look and may not save or download; the lead card's pill on the
 * owner's own rows only.
 */
describe('P19.39-T3 the Financial Needs Analysis on a lead (service, tenancy)', () => {
  let wired: ReturnType<typeof configModule>;
  let fna: ReturnType<typeof fnaServiceFor>;
  let leads: SeededLeads;
  const refusal = async (p: Promise<unknown>) => {
    try { await p; } catch (e) {
      const error = e as DomainException;
      return { code: error.code, status: error.getStatus() };
    }
    throw new Error('not refused');
  };

  beforeAll(async () => {
    await startMongo();
    wired = configModule(NOW);
    fna = fnaServiceFor(wired);
    await syncIndexes();
  });
  afterAll(stopMongo);
  beforeEach(async () => {
    await clearCollections();
    leads = await seedProposalOffice(wired);
  });

  it('P19.39-T3 AC-1 Simpan di lead stores the answers, the plan and the result; saving again replaces it (one live per lead)', async () => {
    const plan = { ...DEFAULT_PLAN, strategy: { target: 4 as const, livingMinor: 8 * FNA.JT_MINOR, retireAge: 60 } };
    const first = await fna.service.save(agent(), leads.budi, KARTIKA, plan);
    expect(first).toMatchObject({ leadId: leads.budi, version: 1, savedAt: NOW.toISOString() });
    // P19.44 (P0-6): proteksi 3,5 (no 10% budget) and the pension on today's living cost → 36,9 jt (+21,9, the stop motion's).
    expect(first.analysis?.strategy).toMatchObject({ target: 4, requiredJt: 36.9 });
    const again = await fna.service.save(agent(), leads.budi, KARTIKA, DEFAULT_PLAN);
    expect(again.version).toBe(2);
    expect(await mongoose.connection.db!.collection('fnaAnalyses').countDocuments({ leadId: leads.budi })).toBe(1);
    const row = await mongoose.connection.db!.collection('fnaAnalyses').findOne({ leadId: leads.budi });
    expect(row).toMatchObject({ kpmId: expect.any(String), ownerMembershipId: expect.any(String), deletedAt: null });
    expect(row?.result.emergency.gapJt).toBe(38);
    expect(row?.patokan.livingMaxPct).toBe(50);
  });

  it('P19.39-T3 AC-1 reopening restores the answers and the strategy and allocation values', async () => {
    const plan = { ...DEFAULT_PLAN, allocation: { ...DEFAULT_PLAN.allocation, emergencyFillMonths: 24, amountsMinor: [FNA.JT_MINOR, FNA.JT_MINOR, 0, 0, 0] } };
    await fna.service.save(agent(), leads.budi, KARTIKA, plan);
    const read = await fna.service.read(agent(), leads.budi);
    expect(read.answers).toEqual(KARTIKA);
    expect(read.plan.allocation).toMatchObject({ emergencyFillMonths: 24, amountsMinor: [FNA.JT_MINOR, FNA.JT_MINOR, 0, 0, 0] });
    expect(read.allocation).toMatchObject({ automatic: false, dividedJt: 2 });
  });

  it('a lead with none saved is 404 NOT_FOUND', async () => {
    expect(await refusal(fna.service.read(agent(), leads.sari))).toEqual({ code: 'NOT_FOUND', status: 404 });
  });

  it.each([
    ['the AB above its owner', ab], ['the AAB above its owner', aab], ['a sibling Agent', sibling],
    ['the Owner in Akun saya', owner], ['an Admin in Akun saya', admin],
  ])('P19.39-T3 AC-1 another member’s lead is 404 to %s, on every route', async (_who, who) => {
    await fna.service.save(agent(), leads.budi, KARTIKA, DEFAULT_PLAN);
    const P404 = { code: 'NOT_FOUND', status: 404 };
    expect(await refusal(fna.service.read(who(), leads.budi))).toEqual(P404);
    expect(await refusal(fna.service.save(who(), leads.budi, KARTIKA, DEFAULT_PLAN))).toEqual(P404);
    expect(await refusal(fna.service.pdf(who(), leads.budi, KARTIKA, DEFAULT_PLAN))).toEqual(P404);
    expect((await fna.service.read(agent(), leads.budi)).version).toBe(1);
  });

  it('P19.39-T3 AC-1 another KPM’s lead is 404 both ways (cross-tenant)', async () => {
    await fna.service.save(agentB(), leads.officeB, KARTIKA, DEFAULT_PLAN);
    expect(await refusal(fna.service.read(agent(), leads.officeB))).toEqual({ code: 'NOT_FOUND', status: 404 });
    expect(await refusal(fna.service.save(agent(), leads.officeB, KARTIKA, DEFAULT_PLAN))).toEqual({ code: 'NOT_FOUND', status: 404 });
    await fna.service.save(agent(), leads.budi, KARTIKA, DEFAULT_PLAN);
    expect(await refusal(fna.service.read(agentB(), leads.budi))).toEqual({ code: 'NOT_FOUND', status: 404 });
    // Office B's own stays readable by its owner: only the office decides.
    expect((await fna.service.read(agentB(), leads.officeB)).leadId).toBe(leads.officeB);
  });

  it('a malformed or unknown lead id is the same 404', async () => {
    for (const id of ['not-an-id', '66f0000000000000000009ff']) {
      expect(await refusal(fna.service.save(agent(), id, KARTIKA, DEFAULT_PLAN))).toEqual({ code: 'NOT_FOUND', status: 404 });
    }
  });

  it('a view-only session may work it out and reopen it, and may not save or download (fna:download is not read-like)', async () => {
    await fna.service.save(agent(), leads.budi, KARTIKA, DEFAULT_PLAN);
    expect((await fna.service.read(viewAsAgent(), leads.budi)).version).toBe(1);
    expect((await fna.service.calculate(viewAsAgent(), KARTIKA)).analysis?.cashflow.spareJt).toBe(2);
    expect((await refusal(fna.service.save(viewAsAgent(), leads.budi, KARTIKA, DEFAULT_PLAN))).status).toBe(403);
    expect(await refusal(fna.service.pdf(viewAsAgent(), leads.budi, KARTIKA, DEFAULT_PLAN))).toEqual({ code: 'PERM_DENIED', status: 403 });
  });

  it('P19.39-T3 AC-1 the lead card’s pill: Financial Needs Analysis · <date> on the owner’s own rows, never on a leader’s read', async () => {
    await fna.service.save(agent(), leads.budi, KARTIKA, DEFAULT_PLAN);
    const mine = await wired.leadRecords.list(agent(), {});
    expect(mine.rows.find((r) => r.id === leads.budi)?.fna).toMatchObject({ savedAt: NOW.toISOString() });
    expect(mine.rows.find((r) => r.id === leads.sari)?.fna).toBeNull();
    expect((await wired.leadRecords.read(agent(), leads.budi)).fna).toMatchObject({ savedAt: NOW.toISOString() });
    expect((await wired.leadRecords.read(ab(), leads.budi)).fna).toBeNull();
  });

  it('P19.39-T3 AC-2 the PDF: three pages named for the lead, audited', async () => {
    const file = await fna.service.pdf(agent(), leads.budi, KARTIKA, DEFAULT_PLAN);
    expect(file.name.name).toBe('Financial-Needs-Analysis-Pak-Budi-Santoso-2026-11-05.pdf');
    expect(file.bytes.subarray(0, 5).toString()).toBe('%PDF-');
    const audit = await mongoose.connection.db!.collection('auditLog').findOne({ action: 'fna.pdf_built' });
    expect(audit?.after).toMatchObject({ pages: 3 });
  });

  it('the answers’ facts: a retirement age not after the client’s age, and no income, are 400 VALIDATION_FAILED', async () => {
    const bad = { ...KARTIKA, pension: { ...KARTIKA.pension, retireAge: 42 } };
    expect(await refusal(fna.service.calculate(agent(), bad))).toEqual({ code: 'VALIDATION_FAILED', status: 400 });
    const broke = { ...KARTIKA, cashflow: { ...KARTIKA.cashflow, incomeMinor: 0 } };
    expect(await refusal(fna.service.save(agent(), leads.budi, broke, DEFAULT_PLAN))).toEqual({ code: 'VALIDATION_FAILED', status: 400 });
  });

  it('the Kalkulator alone: no answers, the allocation from what is typed, nothing saved', async () => {
    const out = await fna.service.calculate(agent(), null, {
      ...DEFAULT_PLAN, allocation: { ...DEFAULT_PLAN.allocation, incomeMinor: 15 * FNA.JT_MINOR, livingMinor: 10 * FNA.JT_MINOR, installmentMinor: 3 * FNA.JT_MINOR },
    });
    expect(out.analysis).toBeNull();
    expect(out.allocation).toMatchObject({ spareJt: 2 });
    expect(await mongoose.connection.db!.collection('fnaAnalyses').countDocuments({})).toBe(0);
  });

  it('the patokan are read from one place: a Super Admin’s change moves the next calculation', async () => {
    await mongoose.connection.db!.collection('platformSettings').insertOne({ key: 'platform', fnaPatokan: { livingMaxPct: 60 }, deletedAt: null });
    const out = await fna.service.calculate(agent(), KARTIKA);
    expect(out.patokan.livingMaxPct).toBe(60);
    expect(out.analysis?.flow.idealLivingJt).toBe(9);
  });
});
