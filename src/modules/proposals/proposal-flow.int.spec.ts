import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { FixedClock } from '@/common/clock/clock.port';
import { ViewOnlySessionGuard } from '@/common/auth/view-only-session.guard';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { RequestContext } from '@/common/context/request-context';
import { PremiumImportService } from '@/modules/product-data/premium-import.service';
import { PremiumQuoteService } from '@/modules/product-data/premium-quote.service';
import { PremiumReportRepository } from '@/modules/product-data/premium-report.repository';
import { PremiumReport, PremiumReportSchema } from '@/modules/product-data/premium-report.schema';
import { PremiumReportService } from '@/modules/product-data/premium-report.service';
import { PremiumController } from '@/modules/product-data/premium.controller';
import { ProductDataAccess } from '@/modules/product-data/product-data-access.service';
import { LeadRepository } from '@/modules/leads/lead.repository';
import { Lead, LeadSchema } from '@/modules/leads/lead.schema';
import { RateLimiter } from '@/modules/auth/rate-limiter';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { PROPOSAL_LINK } from '@/domain/constants';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import { productionPipe, session, StubAuth, SUPER_ADMIN } from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import { productDataFor } from '../../../test/product-data';
import { readPdf } from '../../../test/pdf-text';
import {
  AGENT, CLIENT, COMPANY, KPM_A, NOW, PRODUCT_IDS as P, aab, ab, agent, agentB, owner, pdfServiceFor, seedProposalOffice, sibling, viewAsAgent,
  type SeededLeads,
} from '../../../test/proposals';
import { StubStorage } from '../../../test/stub-storage';
import { ProposalController, ProposalLinkController } from './proposal.controller';
import { ProposalPdfService } from './proposal-pdf.service';
import { ProposalService } from './proposal.service';

const rp = (rupiah: number) => rupiah * 100;
const JT = 1_000_000;
const CINTA = P.CONV_SYARIAH_NAME;
const LIFE = P.LIFE;
const HEADER = 'product,variant,currency,gender,smoker,age_next_birthday,up,plan,premium_term_years,frequency,premium_idr,source_file,page';
/** PRUCinta's real rows for a man of 36 (agency-made); smokers alike (`ALL`) — Case 7. */
const CINTA_CSV = [HEADER,
  'PRUCinta,,IDR,L,ALL,36,250000000,,,bulanan,310000,x,4', 'PRUCinta,,IDR,L,ALL,36,500000000,,,bulanan,558000,x,4',
  'PRUCinta,,IDR,L,ALL,36,250000000,,,tahunan,3410000,x,4', 'PRUCinta,,IDR,L,ALL,36,500000000,,,tahunan,6138000,x,4',
].join('\n');
/** A table with a variant, terms and a smoker rate (example figures), priced for a girl of 8 and a man of 36. */
const LIFE_CSV = [HEADER,
  'PRUlink,Basic,IDR,P,N,8,1000000000,,10,tahunan,6000000,x,1', 'PRUlink,Basic,IDR,P,N,8,1000000000,,15,tahunan,4500000,x,1',
  'PRUlink,Basic,IDR,L,N,36,1000000000,,10,tahunan,9000000,x,1', 'PRUlink,Basic,IDR,L,Y,36,1000000000,,10,tahunan,11000000,x,1',
  'PRUlink,Basic,IDR,L,N,36,1000000000,,15,tahunan,7000000,x,1', 'PRUlink,Basic,IDR,L,Y,36,1000000000,,15,tahunan,8500000,x,1',
].join('\n');
const CONFIG = { get: (key: string) => ({ JWT_ACCESS_SECRET: 'a-secret-of-at-least-thirty-two-characters!', APP_ORIGIN: 'https://agencyboost.id' } as Record<string, string>)[key] };

/**
 * **Phase 19.38 — Proposal and Simulasi premi over HTTP** (ADR-0297; the 26 Nov package's R2–R6, Cases 1–12): ① the lead
 * alone, ② *Data* (the insured, a birth date or an age, *Merokok*), ③ the package premium table pricing the card, *Proposal
 * saya*'s tabs, *Kirim* and its short link, Simulasi premi's *Jadikan proposal*, *Premi tidak sesuai?* — positive and
 * negative per role, and another office's proposal `404`.
 */
describe('P19.38 proposal and Simulasi premi (HTTP)', () => {
  let app: INestApplication;
  let wired: ReturnType<typeof configModule>;
  let leads: SeededLeads;
  let imports: PremiumImportService;
  let proposals: ProposalService;
  let storage: StubStorage;
  /** The link's limiter runs on a clock of its own, so a test can start a fresh hour without moving the office's day. */
  const limitClock = new FixedClock(NOW);
  const freshHour = () => limitClock.advance(2 * PROPOSAL_LINK.OPENS_WINDOW_SECONDS * 1000);

  beforeAll(async () => {
    await startMongo();
    wired = configModule(NOW);
    const pd = productDataFor(wired);
    const products = mongoose.model('ProductModel');
    const days = new TenantDay(wired.kpms as never, pd.clock);
    const access = new ProductDataAccess(wired.companies as never, wired.kpms as never);
    imports = new PremiumImportService(pd.tables as never, pd.rows as never, pd.rateTables, pd.clock);
    const quotes = new PremiumQuoteService(products as never, pd.tables as never, pd.rateTables, imports, access, days);
    storage = new StubStorage();
    const reportsModel = mongoose.models[PremiumReport.name] ?? mongoose.model(PremiumReport.name, PremiumReportSchema);
    const reports = new PremiumReportService(
      new PremiumReportRepository(reportsModel as never), products as never, pd.tables as never, wired.users as never, wired.kpms as never, wired.memberships,
      pd.rateTables, days, storage, wired.audit, pd.clock,
    );
    proposals = new ProposalService(
      wired.proposalRows, new LeadRepository((mongoose.models[Lead.name] ?? mongoose.model(Lead.name, LeadSchema)) as never),
      wired.kpmProducts, days, wired.audit, pd.clock, products as never, pd.calculator, quotes, CONFIG as never, pd.rateTables,
    );
    const pdfs = await pdfServiceFor({ ...wired, proposals } as never);
    const moduleRef = await Test.createTestingModule({
      controllers: [ProposalController, ProposalLinkController, PremiumController],
      providers: [
        { provide: ProposalService, useValue: proposals },
        { provide: ProposalPdfService, useValue: pdfs },
        { provide: PremiumQuoteService, useValue: quotes },
        { provide: PremiumReportService, useValue: reports },
        { provide: RateLimiter, useValue: new RateLimiter(limitClock) },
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

  const platform = RequestContext.platform('u-root');
  async function load(productId: string, csv: string, name: string, answers: Record<string, unknown>) {
    const file = Buffer.from(csv, 'utf8');
    const preview = await imports.preview(platform, COMPANY, productId, { buffer: file, originalname: name, size: file.length }, { effectiveFrom: '2026-11-01' });
    await imports.apply(platform, COMPANY, preview.rateTableId, answers as never);
  }

  beforeEach(async () => {
    await clearCollections();
    leads = await seedProposalOffice(wired);
    await mongoose.connection.db!.collection('companies').updateOne(
      { _id: new mongoose.Types.ObjectId(COMPANY) }, { $set: { name: 'PT Prudential Life Assurance', slug: 'prudential', deletedAt: null } },
      { upsert: true },
    );
    await load(CINTA, CINTA_CSV, 'prucinta.csv', { payTerm: 10, quarterly: 'none', semiannual: 'none', productName: 'yes' });
    await load(LIFE, LIFE_CSV, 'prulink.csv', { monthly: { divideBy: 11 }, quarterly: 'none', semiannual: 'none' });
    session.current = agent();
  });

  const api = () => request(app.getHttpServer());
  const SELF_36 = { relation: 'client', age: 36, gender: 'male', smoker: false };

  /**
   * ① and ② save nothing; ③'s first product makes the draft with ② in it (P19.43-T3 AC-2; ADR-0303 §4). PRUCinta by
   * default, unpriced until its card asks.
   */
  async function started(insured: Record<string, unknown> = SELF_36, leadId = leads.budi, first: string = CINTA) {
    return (await api().post('/proposals').send({ leadId, insured, items: [{ productId: first }] }).expect(201)).body;
  }
  async function withCinta(asked: Record<string, unknown> = { upMinor: rp(500 * JT), frequency: 'monthly' }) {
    const p = await started();
    return (await api().patch(`/proposals/${p.id}/items/${p.items[0].itemId}`).send({ expectedVersion: p.version, quote: asked }).expect(200)).body;
  }

  describe('① and ② (T2 AC-1, AC-2)', () => {
    it('P19.43-T3 AC-2 ① and ② save nothing: the first product makes the draft, at ③, ② in it, the lead’s Riwayat told', async () => {
      await api().post('/proposals').send({ leadId: leads.budi }).expect(400);
      await api().post('/proposals').send({ leadId: leads.budi, insured: SELF_36 }).expect(400);
      expect(await mongoose.connection.db!.collection('proposals').countDocuments({})).toBe(0);
      const res = await api().post('/proposals').send({
        leadId: leads.budi, insured: SELF_36, client: { details: { city: 'Bandung', needs: ['FAMILY'] } },
        items: [{ productId: CINTA, quote: { upMinor: rp(500 * JT), frequency: 'monthly' } }],
      }).expect(201);
      expect(res.body).toMatchObject({
        version: 1, resumeStep: 'product', insured: { relation: 'client', age: 36, gender: 'male' },
        client: { name: 'Pak Budi Santoso', age: 36, gender: 'male', details: { city: 'Bandung', needs: ['FAMILY'] } },
        items: [{ productId: CINTA, premium: { amountMinor: rp(558_000) } }],
      });
      const lead = await wired.leadRecords.read(agent(), leads.budi);
      expect(lead.history.filter((h) => h.kind === 'proposal')).toEqual([
        { kind: 'proposal', at: NOW.toISOString(), proposalId: res.body.id, products: ['PRUCinta'] },
      ]);
    });

    it('P19.38-T2 AC-2 Case 3: a birth date gives the age at the next birthday (Asia/Jakarta)', async () => {
      const p = await started({ relation: 'client', birthDate: '1991-05-14', gender: 'male', smoker: false });
      expect(p.insured).toMatchObject({ age: 36, birthDate: '1991-05-14' });
      expect(p.client).toMatchObject({ age: 36, gender: 'male' });
      expect(p.resumeStep).toBe('product');
    });

    it('P19.43-T1 AC-2 Case 1: the next proposal for the lead starts ② from the last one’s insured — read off the lead', async () => {
      await started({ relation: 'child', name: 'ALYA', age: 8, gender: 'female', smoker: false }, leads.budi, LIFE);
      // No draft exists before the first product, so ② reads the lead: its answers, then the last proposal's insured.
      const lead = await wired.leadRecords.read(agent(), leads.budi);
      expect(lead.proposals).toMatchObject({ count: 1, insured: { relation: 'child', name: 'ALYA', age: 8, gender: 'female' } });
      expect(lead.clientAnswers).toBeNull();
    });

    it('P19.38-T2 AC-2 refuses an insured without a name, a future birth date, an age out of range', async () => {
      for (const [insured, field] of [
        [{ relation: 'child', age: 8, gender: 'female' }, 'insured.name'], [{ birthDate: '2030-01-01', gender: 'female' }, 'insured.birthDate'],
      ] as const) {
        const res = await api().post('/proposals').send({ leadId: leads.budi, insured, items: [{ productId: CINTA }] }).expect(400);
        expect(res.body.error.details.field).toBe(field);
      }
      const made = await started();
      const patch = (insured: unknown) => api().patch(`/proposals/${made.id}`).send({ expectedVersion: made.version, insured });
      expect((await patch({ relation: 'child', age: 8, gender: 'female' }).expect(400)).body.error.details.field).toBe('insured.name');
      expect((await patch({ birthDate: '2030-01-01', gender: 'female' }).expect(400)).body.error.details.field).toBe('insured.birthDate');
      expect((await patch({ age: 0, gender: 'female' }).expect(422)).body.error.code).toBe('LEAD_AGE_OUT_OF_RANGE');
    });
  });

  describe('③ the product card (T2 AC-3, AC-4)', () => {
    it('P19.38-T2 AC-3 the catalogue says each product’s table, benefits and materials', async () => {
      const res = await api().get('/proposals/catalog').expect(200);
      const cinta = res.body.products.find((p: { productId: string }) => p.productId === CINTA);
      expect(cinta).toMatchObject({ table: { format: 'package', effectiveFrom: '2026-11-01', ups: { min: rp(250 * JT), max: rp(500 * JT) }, smokerRated: false }, keyBenefits: [], documents: [] });
    });

    it('P19.42-T2 AC-1 the agent’s catalogue lists only products whose package table is in force (OD-616)', async () => {
      const res = await api().get('/proposals/catalog').expect(200);
      expect(res.body.products.map((p: { productId: string }) => p.productId).sort()).toEqual([CINTA, LIFE].sort());
      expect(res.body.products.every((p: { table: { format: string } | null }) => p.table?.format === 'package')).toBe(true);
    });

    it('P19.38-T2 AC-3 Case 5: UP 500 jt is Rp 558.000 a month; Tahunan works it out again; the version is kept', async () => {
      let p = await withCinta();
      expect(p.items[0]).toMatchObject({
        premium: { amountMinor: rp(558_000) }, up: { amountMinor: rp(500 * JT) }, payFrequency: 'monthly', payTerm: '10',
        quote: { state: 'ok', asked: { upMinor: rp(500 * JT), frequency: 'monthly' } },
      });
      const table = p.items[0].quote.table.id;
      p = (await api().patch(`/proposals/${p.id}/items/${p.items[0].itemId}`).send({ expectedVersion: p.version, quote: { frequency: 'annual' } }).expect(200)).body;
      expect(p.items[0]).toMatchObject({ premium: { amountMinor: rp(6_138_000) }, payFrequency: 'annual', rateTableVersionId: table });
      expect(p.items[0].totalPaid).toEqual({ amountMinor: rp(6_138_000) * 10, years: 10 });
    });

    it('P19.38-T2 AC-3 greys what the table does not price: 3 and 6 bulan unavailable, no interpolated UP', async () => {
      const p = await withCinta({ upMinor: rp(300 * JT), frequency: 'monthly' });
      expect(p.items[0].quote).toMatchObject({ state: 'up_not_in_table' });
      expect(p.items[0].premium).toBeNull();
      expect(p.items[0].quote.choices.frequencies).toEqual([
        { value: 'monthly', available: true }, { value: 'quarterly', available: false },
        { value: 'semiannual', available: false }, { value: 'annual', available: true },
      ]);
      // Simpan PDF / Kirim need it priced.
      expect((await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version }).expect(422)).body.error.code).toBe('PROPOSAL_INCOMPLETE');
    });

    it('P19.38-T2 AC-4 Case 7: Merokok Ya on a table without smoker rates changes nothing; with them it does', async () => {
      let p = await withCinta();
      p = (await api().patch(`/proposals/${p.id}`).send({ expectedVersion: p.version, insured: { smoker: true } }).expect(200)).body;
      expect(p.items[0].premium.amountMinor).toBe(rp(558_000));
      p = (await api().post(`/proposals/${p.id}/items`).send({ expectedVersion: p.version, productId: LIFE, quote: { payTerm: '10', frequency: 'annual' } }).expect(201)).body;
      expect(p.items[1]).toMatchObject({ premium: { amountMinor: rp(11_000_000) }, smoker: true });
      p = (await api().patch(`/proposals/${p.id}`).send({ expectedVersion: p.version, insured: { smoker: false } }).expect(200)).body;
      expect(p.items[1].premium.amountMinor).toBe(rp(9_000_000));
    });

    it('P19.38-T2 AC-4 going back to ② keeps every card and prices it again — none is removed', async () => {
      let p = await withCinta();
      p = (await api().patch(`/proposals/${p.id}`).send({ expectedVersion: p.version, insured: { age: 50 } }).expect(200)).body;
      expect(p.items).toHaveLength(1);
      expect(p.items[0].quote).toMatchObject({ state: 'age_outside', asked: { upMinor: rp(500 * JT) } });
      p = (await api().patch(`/proposals/${p.id}`).send({ expectedVersion: p.version, insured: { age: 36 } }).expect(200)).body;
      expect(p.items[0].premium.amountMinor).toBe(rp(558_000));
    });

    it('P19.42-T2 AC-1 the API refuses a product with no table in force, as it refuses one not Aktif: 422 no_table', async () => {
      const p = await started();
      const res = await api().post(`/proposals/${p.id}/items`).send({ expectedVersion: p.version, productId: P.HEALTH }).expect(422);
      expect(res.body.error).toMatchObject({ code: 'PROPOSAL_PRODUCT_WITHDRAWN', details: { reason: 'no_table' } });
      const id = await api().post(`/proposals/${p.id}/items`).set('Accept-Language', 'id').send({ expectedVersion: p.version, productId: P.HEALTH }).expect(422);
      expect(id.body.error.message).toBe('Produk ini belum ada tabel premi, jadi tidak bisa ditambahkan ke proposal.');
    });

    it('P19.42-T2 AC-1 a duplicate leaves out a product with no table in force (OD-625), and keeps one with a table', async () => {
      let p = await withCinta();
      p = await wired.proposals.addItem(agent(), p.id, p.version, P.HEALTH);
      const copy = (await api().post(`/proposals/${p.id}/duplicate`).expect(201)).body;
      expect(copy.items.map((i: { productId: string }) => i.productId)).toEqual([CINTA]);
      expect(copy.droppedProductIds).toEqual([P.HEALTH]);
    });

    it('P19.43-T3 AC-2 a duplicate with nothing left to copy is 422 PROPOSAL_PRODUCT_WITHDRAWN, productIds, and writes nothing', async () => {
      // Made before 19.42, its one product with no table in force (ADR-0297 §5): nothing of it is offered any more.
      const made = await wired.proposals.create(agent(), leads.budi, CLIENT);
      const source = await wired.proposals.addItem(agent(), made.id, made.version, P.HEALTH);
      const before = await mongoose.connection.db!.collection('proposals').countDocuments({});
      const audits = await mongoose.connection.db!.collection('auditLog').countDocuments({ action: 'proposal.created' });
      const res = await api().post(`/proposals/${source.id}/duplicate`).expect(422);
      expect(res.body.error).toMatchObject({ code: 'PROPOSAL_PRODUCT_WITHDRAWN', details: { productIds: [P.HEALTH] } });
      const id = await api().post(`/proposals/${source.id}/duplicate`).set('Accept-Language', 'id').expect(422);
      expect(id.body.error.message).toBe('Tidak ada produk di proposal ini yang masih tersedia, jadi tidak ada yang bisa disalin.');
      expect(await mongoose.connection.db!.collection('proposals').countDocuments({})).toBe(before);
      expect(await mongoose.connection.db!.collection('auditLog').countDocuments({ action: 'proposal.created' })).toBe(audits);
    });

    it('P19.42-T2 AC-1 a proposal already holding a product with no table keeps its item, read as stored (Case 6, R3)', async () => {
      // Made and filled before 19.42, when a product without a table took a typed premium (ADR-0297 §5).
      const made = await wired.proposals.create(agent(), leads.budi, CLIENT);
      await wired.proposals.addItem(agent(), made.id, made.version, P.HEALTH);
      let p = (await api().get(`/proposals/${made.id}`).expect(200)).body;
      expect(p.items.map((i: { productId: string }) => i.productId)).toEqual([P.HEALTH]);
      expect(p.items[0].quote).toBeNull();
      const res = await api().patch(`/proposals/${p.id}/items/${p.items[0].itemId}`).send({ expectedVersion: p.version, quote: { frequency: 'monthly' } }).expect(400);
      expect(res.body.error.details.field).toBe('quote');
      p = (await api().patch(`/proposals/${p.id}/items/${p.items[0].itemId}`).send({ expectedVersion: p.version, premium: { amountMinor: rp(500_000) } }).expect(200)).body;
      expect(p.items[0].premium.amountMinor).toBe(rp(500_000));
    });

    it('P19.38-T2 AC-3 a package card takes its choices only', async () => {
      const p = await withCinta();
      const res = await api().patch(`/proposals/${p.id}/items/${p.items[0].itemId}`)
        .send({ expectedVersion: p.version, quote: { frequency: 'annual' }, premium: { amountMinor: 1 } }).expect(400);
      expect(res.body.error.details.field).toBe('premium');
      await api().patch(`/proposals/${p.id}/items/${p.items[0].itemId}`).send({ expectedVersion: p.version, premium: { amountMinor: 1 } }).expect(400);
    });

    it('P19.38-T2 AC-3 Urungkan: a removed card comes back with the same choices', async () => {
      let p = await withCinta();
      p = (await api().post(`/proposals/${p.id}/items`).send({ expectedVersion: p.version, productId: LIFE }).expect(201)).body;
      const asked = p.items[0].quote.asked;
      p = (await api().delete(`/proposals/${p.id}/items/${p.items[0].itemId}?expectedVersion=${p.version}`).expect(200)).body;
      p = (await api().post(`/proposals/${p.id}/items`).send({ expectedVersion: p.version, productId: CINTA, quote: asked }).expect(201)).body;
      expect(p.items.find((i: { productId: string }) => i.productId === CINTA).premium.amountMinor).toBe(rp(558_000));
    });

    it('P19.43-T3 AC-2 ⇄ on the only product: the new one is added first, then the old one goes — never none', async () => {
      let p = await withCinta();
      const only = p.items[0].itemId;
      expect((await api().delete(`/proposals/${p.id}/items/${only}?expectedVersion=${p.version}`).expect(400)).body.error.details.field).toBe('itemId');
      p = (await api().post(`/proposals/${p.id}/items`).send({ expectedVersion: p.version, productId: LIFE }).expect(201)).body;
      p = (await api().delete(`/proposals/${p.id}/items/${only}?expectedVersion=${p.version}`).expect(200)).body;
      expect(p.items.map((i: { productId: string }) => i.productId)).toEqual([LIFE]);
    });
  });

  describe('Case 2b and Case 9: a child, and Simulasi premi’s Jadikan proposal (T3 AC-3)', () => {
    it('P19.38-T3 AC-3 Case 9: the numbers Simulasi priced arrive at ③ unchanged', async () => {
      const sim = (await api().post('/premiums/calculate').send({
        productId: LIFE, age: 8, gender: 'female', smoker: false, variant: 'Basic', upMinor: rp(1000 * JT), payTerm: '10', frequency: 'monthly',
      }).expect(200)).body;
      // Rp 6.000.000 ÷ 11 = Rp 545.454,5, half up to the nearest Rp 1.000 (P19.42-T1 AC-2, OD-612).
      expect(sim).toMatchObject({ state: 'ok', premiumMinor: rp(545_000) });
      const res = await api().post('/proposals').send({
        leadId: leads.budi, from: 'simulasi',
        insured: { relation: 'child', name: 'ALYA', age: 8, gender: 'female', smoker: false },
        items: [{ productId: LIFE, quote: { variant: 'Basic', upMinor: rp(1000 * JT), payTerm: '10', frequency: 'monthly' } }],
      }).expect(201);
      expect(res.body).toMatchObject({ insured: { relation: 'child', name: 'ALYA' }, client: { name: 'Pak Budi Santoso', age: null }, resumeStep: 'product' });
      expect(res.body.items[0]).toMatchObject({ premium: { amountMinor: sim.premiumMinor }, insured: { relation: 'child', name: 'ALYA', age: 8 } });
      expect(res.body.items[0].quote.table).toEqual(sim.table);
    });

    it('P19.38-T3 AC-3 refuses more than one product, and a product without the insured', async () => {
      await api().post('/proposals').send({ leadId: leads.budi, items: [{ productId: LIFE }] }).expect(400);
      await api().post('/proposals').send({
        leadId: leads.budi, insured: SELF_36, items: [{ productId: LIFE }, { productId: CINTA }],
      }).expect(400);
    });

    it('P19.38-T2 AC-2 Case 2b: the PDF names the policy holder and the child', async () => {
      const made = (await api().post('/proposals').send({
        leadId: leads.budi, insured: { relation: 'child', name: 'ALYA', age: 8, gender: 'female', smoker: false },
        items: [{ productId: LIFE, quote: { variant: 'Basic', upMinor: rp(1000 * JT), payTerm: '10', frequency: 'annual' } }],
      }).expect(201)).body;
      const res = await api().get(`/proposals/${made.id}/pdf`).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      const text = readPdf(res.body as Buffer).pages.map((page) => page.text).join(' ').replace(/\s+/g, ' ');
      expect(text).toContain('Budi Santoso');
      expect(text).toContain('Tertanggung:');
      expect(text).toContain('ALYA (anak, 8 th) · Perempuan · Tidak merokok');
      expect(text).not.toContain('Kode');
    });
  });

  describe('Proposal saya, Kirim and the short link (T3 AC-1, AC-2)', () => {
    it('P19.38-T3 AC-1 Case 8: Draf and Terkirim, each counted; a draft resumes at ③', async () => {
      const p = await withCinta();
      const draft = (await api().get('/proposals?box=draft').expect(200)).body;
      expect(draft).toMatchObject({ total: 1, rows: [{ id: p.id, resumeStep: 'product', sentAt: null }] });
      expect((await api().get('/proposals?box=sent').expect(200)).body.total).toBe(0);
      await api().get('/proposals?box=other').expect(400);
    });

    it('P19.38-T3 AC-2 Kirim finishes a draft and moves it to Terkirim; an edit moves it back', async () => {
      let p = await withCinta();
      p = (await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version }).expect(200)).body;
      expect(p).toMatchObject({ status: 'done', link: null, resumeStep: 'pdf' });
      expect(p.sentAt).not.toBeNull();
      expect((await api().get('/proposals?box=sent').expect(200)).body.rows.map((r: { id: string }) => r.id)).toEqual([p.id]);
      p = (await api().patch(`/proposals/${p.id}`).send({ expectedVersion: p.version, showTotal: true }).expect(200)).body;
      expect(p.status).toBe('draft');
      expect((await api().get('/proposals?box=draft').expect(200)).body.total).toBe(1);
    });

    it('P19.38-T3 AC-2 the short link opens this PDF for anyone, inline — until the proposal changes', async () => {
      let p = await withCinta();
      p = (await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version, link: true }).expect(200)).body;
      expect(p.link.url).toMatch(/^https:\/\/agencyboost\.id\/p\/[A-Za-z0-9_-]{68}$/);
      const token = p.link.url.split('/p/')[1];
      // Anyone: here an agent of another office, who could read none of its proposals through the app.
      session.current = agentB();
      const opened = await api().get(`/proposal-links/${token}/pdf`).expect(200);
      expect(opened.headers['content-type']).toContain('application/pdf');
      expect(opened.headers['content-disposition']).toMatch(/^inline/);
      expect(opened.headers['x-robots-tag']).toContain('noindex');
      // A resend keeps it; an edit closes it; another resend does not reopen the old one.
      session.current = agent();
      p = (await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version }).expect(200)).body;
      await api().get(`/proposal-links/${token}/pdf`).expect(200);
      p = (await api().patch(`/proposals/${p.id}`).send({ expectedVersion: p.version, showTotal: true }).expect(200)).body;
      const gone = await api().get(`/proposal-links/${token}/pdf`).set('Accept-Language', 'id').expect(404);
      expect(gone.body.error).toMatchObject({ code: 'PROPOSAL_NOT_FOUND', message: 'Link proposal ini sudah tidak berlaku. Minta agen Anda mengirimnya lagi.' });
      p = (await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version }).expect(200)).body;
      await api().get(`/proposal-links/${token}/pdf`).expect(404);
      await api().get('/proposal-links/not-a-token/pdf').expect(404);
    });

    it('the permission review of 19.32–19.41, finding 5: an agent no longer active takes their links with them — the dead link’s 404', async () => {
      freshHour();
      let p = await withCinta();
      p = (await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version, link: true }).expect(200)).body;
      const token = p.link.url.split('/p/')[1];
      await api().get(`/proposal-links/${token}/pdf`).expect(200);
      const agentRow = { _id: new mongoose.Types.ObjectId(AGENT) };
      for (const status of ['removed', 'pending']) {
        await mongoose.connection.db!.collection('memberships').updateOne(agentRow, { $set: { status } });
        const gone = await api().get(`/proposal-links/${token}/pdf`).set('Accept-Language', 'id').expect(404);
        expect(gone.body.error).toMatchObject({ code: 'PROPOSAL_NOT_FOUND', message: 'Link proposal ini sudah tidak berlaku. Minta agen Anda mengirimnya lagi.' });
      }
      await mongoose.connection.db!.collection('memberships').updateOne(agentRow, { $set: { status: 'active' } });
      await api().get(`/proposal-links/${token}/pdf`).expect(200);
    });

    it('the permission review of 19.32–19.41, finding 5: one link opens 20 times an hour, then 429 — another link still answers', async () => {
      freshHour();
      let p = await withCinta();
      p = (await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version, link: true }).expect(200)).body;
      const token = p.link.url.split('/p/')[1];
      for (let i = 0; i < PROPOSAL_LINK.OPENS_PER_LINK; i += 1) await api().get(`/proposal-links/${token}/pdf`).expect(200);
      const limited = await api().get(`/proposal-links/${token}/pdf`).set('Accept-Language', 'id').expect(429);
      expect(limited.body.error).toMatchObject({
        code: 'AUTH_RATE_LIMITED', message: 'Link proposal ini terlalu sering dibuka. Coba lagi dalam 60 menit.',
        details: { retryAfterSeconds: PROPOSAL_LINK.OPENS_WINDOW_SECONDS },
      });
      // The limit is the link's, not the address's: another link from the same address is answered as ever.
      await api().get('/proposal-links/not-a-token/pdf').expect(404);
      // And the next hour, it opens again.
      freshHour();
      await api().get(`/proposal-links/${token}/pdf`).expect(200);
    });

    it('the permission review of 19.32–19.41, finding 5: one address opens 60 links an hour, then 429 for any link', async () => {
      freshHour();
      for (let i = 0; i < PROPOSAL_LINK.OPENS_PER_ADDRESS; i += 1) await api().get(`/proposal-links/guess-${i}/pdf`).expect(404);
      const limited = await api().get('/proposal-links/one-more/pdf').expect(429);
      expect(limited.body.error.code).toBe('AUTH_RATE_LIMITED');
      expect(limited.body.error.details.retryAfterSeconds).toBeGreaterThan(0);
      freshHour();
    });

    it('P19.38-T3 AC-2 Case 12: Aktif off — gone from the catalogue; a sent proposal still opens and sends again', async () => {
      let p = await withCinta();
      p = (await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version }).expect(200)).body;
      await mongoose.model('ProductModel').updateOne({ _id: CINTA }, { $set: { offered: false } });
      const catalog = (await api().get('/proposals/catalog').expect(200)).body.products.map((x: { productId: string }) => x.productId);
      expect(catalog).not.toContain(CINTA);
      expect((await api().get(`/proposals/${p.id}`).expect(200)).body.items[0].premium.amountMinor).toBe(rp(558_000));
      await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version }).expect(200);
      await api().post('/premiums/calculate').send({ productId: CINTA, age: 36, gender: 'male' }).expect(409);
    });
  });

  describe('Premi tidak sesuai? (T3 AC-4)', () => {
    it('P19.38-T3 AC-4 Case 10: the sheet’s report is stored with the version and every input', async () => {
      const p = await withCinta();
      const report = {
        productId: CINTA, rateTableId: p.items[0].quote.table.id,
        inputs: { variant: null, plan: null, option: null, age: 36, gender: 'male', smoker: false, upMinor: rp(500 * JT), payTerm: '10', frequency: 'monthly' },
        appPremiumMinor: rp(558_000), officialPremiumMinor: rp(541_000),
      };
      const res = await api().post('/premium-reports').field('report', JSON.stringify(report))
        .attach('file', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), { filename: 'ilustrasi.jpg', contentType: 'image/jpeg' }).expect(201);
      expect(res.body).toMatchObject({ officialPremiumMinor: rp(541_000), appPremiumMinor: rp(558_000), hasPhoto: true, status: 'open' });
    });
  });

  describe('who may (T0 AC-2): positive and negative per role, and another office', () => {
    it.each([['an Agent', agent], ['an AAB', aab], ['an AB', ab], ['the Owner on their own rung', owner]])(
      'P19.38 %s makes, prices and sends their own proposal', async (_label, who) => {
        session.current = who();
        const q = (await api().post('/proposals').send({
          leadId: who === agent ? leads.budi : await ownLead(who()), insured: SELF_36,
          items: [{ productId: CINTA, quote: { upMinor: rp(500 * JT), frequency: 'monthly' } }],
        }).expect(201)).body;
        await api().post(`/proposals/${q.id}/send`).send({ expectedVersion: q.version }).expect(200);
      },
    );

    it('P19.38 refuses Kirim to the Super Admin (403), a view-only session (403), another member and another office (404)', async () => {
      let p = await withCinta();
      session.current = SUPER_ADMIN;
      expect((await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version }).expect(403)).body.error.code).toBe('PERM_DENIED');
      session.current = viewAsAgent();
      expect((await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version }).expect(403)).body.error.code).toBe('IMPERSONATION_READ_ONLY');
      session.current = sibling();
      expect((await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version }).expect(404)).body.error.code).toBe('PROPOSAL_NOT_FOUND');
      session.current = agentB();
      expect((await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version }).expect(404)).body.error.code).toBe('PROPOSAL_NOT_FOUND');
      await api().post('/proposals').send({ leadId: leads.budi, insured: SELF_36, items: [{ productId: CINTA }] }).expect(404);
      session.current = agent();
      p = (await api().get(`/proposals/${p.id}`).expect(200)).body;
      expect(p.status).toBe('draft');
    });

    it('P19.38 the short link names one office: a token signed for another office opens nothing', async () => {
      let p = await withCinta();
      p = (await api().post(`/proposals/${p.id}/send`).send({ expectedVersion: p.version, link: true }).expect(200)).body;
      // The same proposal id, claimed in another office, is not found there.
      const forged = (proposals as unknown as { links: { sign: (c: unknown, n: Date) => { token: string } } }).links
        .sign({ kpmId: '66f0000000000000000000b1', proposalId: p.id, doneAt: new Date(p.doneAt) }, NOW).token;
      await api().get(`/proposal-links/${forged}/pdf`).expect(404);
      expect(KPM_A).not.toBe('66f0000000000000000000b1');
    });
  });

  /** A Sales lead of the reader's own. */
  async function ownLead(ctx: RequestContext): Promise<string> {
    return (await wired.leadRecords.create(ctx, { name: 'Ibu Contoh', type: 'sales' })).id;
  }
});
