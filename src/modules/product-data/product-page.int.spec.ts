import mongoose from 'mongoose';
import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { RequestContext } from '@/common/context/request-context';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { configModule } from '../../../test/config-module';
import {
  AGENT, FIXTURE_KPM, OWNER, productionPipe, session, StubAuth, SUPER_ADMIN,
} from '../../../test/http-permissions';
import { listenOnLoopback } from '../../../test/listen';
import { productDataFor } from '../../../test/product-data';
import { StubStorage } from '../../../test/stub-storage';
import { PremiumImportService } from './premium-import.service';
import { PremiumQuoteService } from './premium-quote.service';
import { MissingTenantContextError } from '@/common/tenancy/tenant-scope.error';
import { PremiumReportRepository } from './premium-report.repository';
import { PremiumReport, PremiumReportSchema } from './premium-report.schema';
import { PremiumReportService } from './premium-report.service';
import { ProductDataAccess } from './product-data-access.service';
import { ProductPageController } from './product-page.controller';
import { PremiumController } from './premium.controller';
import { ProductPageService } from './product-page.service';

/** 10:00 on 29 November 2026 in Jakarta. */
const NOW = new Date('2026-11-29T03:00:00Z');
const COMPANY = '66f0000000000000000000c1';
const OTHER = '66f0000000000000000000c2';
const OTHER_KPM = '66f0000000000000000000a2';
/** A second KPM of the same company, whose agents report on the same tables. */
const SIBLING_KPM = '66f0000000000000000000a3';
const CINTA = '66f0000000000000000003d1';
const PCB = '66f0000000000000000003d2';
const FOREIGN = '66f0000000000000000003d3';
const rp = (rupiah: number) => rupiah * 100;
const JT = 1_000_000;

const HEADER = 'product,variant,currency,gender,smoker,age_next_birthday,up,plan,premium_term_years,frequency,premium_idr,source_file,page';
/** PRUCinta's real rows for a man of 36 (`revisions/2026-11-26-Proposal/rate-tables/prucinta.csv`, agency-made). */
const CINTA_CSV = [HEADER,
  'PRUCinta,,IDR,L,N,36,250000000,,,bulanan,310000,x,4', 'PRUCinta,,IDR,L,N,36,500000000,,,bulanan,558000,x,4',
  'PRUCinta,,IDR,L,N,36,250000000,,,tahunan,3410000,x,4', 'PRUCinta,,IDR,L,N,36,500000000,,,tahunan,6138000,x,4',
].join('\n');

/** A KPM Admin holding *Kelola data produk* for the companies named (ADR-0260). */
const manager = (companies: string[]) => new RequestContext('u-maya', 'none', {
  membershipId: 'mem-maya', kpmId: FIXTURE_KPM, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
  isKpmOwner: false, isKpmAdmin: true, directCount: 0,
}, null, null, false, false, undefined, companies);
/** An agent of the company's other KPM. */
const SIBLING_AGENT = new RequestContext('u-s', 'none', {
  membershipId: 'mem-s', kpmId: SIBLING_KPM, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
  isKpmOwner: false, isKpmAdmin: false, directCount: 0,
});
/** The first bytes of a JPEG, a PNG and a Windows program — what a sniff reads (`assets/content-sniff.ts`). */
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const EXE = Buffer.from('MZ\x90\x00 this program cannot be run in DOS mode', 'latin1');
/** An agent of another company's KPM. */
const FOREIGN_AGENT = new RequestContext('u-x', 'none', {
  membershipId: 'mem-x', kpmId: OTHER_KPM, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
  isKpmOwner: false, isKpmAdmin: false, directCount: 0,
});

/**
 * **P19.37 — the product page and the premium calculation over HTTP** (ADR-0296): *Unggah* in the package format →
 * *lama → baru* → *Terapkan*; a PDF refused in one line (OD-497); *Aktif*; *Ilustrasi & manfaat*; *Laporan agen*; and
 * `POST /premiums/calculate` — every role positive and negative, another company `404`.
 */
describe('P19.37 the product page and the premium calculation (HTTP)', () => {
  let app: INestApplication;
  let storage: StubStorage;
  let reportRows: PremiumReportRepository;

  beforeAll(async () => {
    await startMongo();
    const wired = configModule(NOW);
    const pd = productDataFor(wired);
    const products = mongoose.model('ProductModel');
    const reportsModel = mongoose.models[PremiumReport.name] ?? mongoose.model(PremiumReport.name, PremiumReportSchema);
    storage = new StubStorage();
    const days = new TenantDay(wired.kpms as never, pd.clock);
    const imports = new PremiumImportService(pd.tables as never, pd.rows as never, pd.rateTables, pd.clock);
    const access = new ProductDataAccess(wired.companies as never, wired.kpms as never);
    const page = new ProductPageService(products as never, storage, wired.audit, pd.clock);
    reportRows = new PremiumReportRepository(reportsModel as never);
    const reports = new PremiumReportService(
      reportRows, products as never, pd.tables as never, wired.users as never, wired.kpms as never, wired.memberships,
      pd.rateTables, days, storage, wired.audit, pd.clock,
    );
    const quotes = new PremiumQuoteService(products as never, pd.tables as never, pd.rateTables, imports, access, days);
    const moduleRef = await Test.createTestingModule({
      controllers: [ProductPageController, PremiumController],
      providers: [
        { provide: ProductDataAccess, useValue: access },
        { provide: PremiumImportService, useValue: imports },
        { provide: ProductPageService, useValue: page },
        { provide: PremiumReportService, useValue: reports },
        { provide: PremiumQuoteService, useValue: quotes },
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
    await stopMongo();
  });
  beforeEach(async () => {
    session.current = SUPER_ADMIN;
    await clearCollections();
    const db = mongoose.connection.db!;
    await db.collection('companies').insertMany([
      { _id: new mongoose.Types.ObjectId(COMPANY), name: 'Prudential', slug: 'prudential', deletedAt: null },
      { _id: new mongoose.Types.ObjectId(OTHER), name: 'Manulife', slug: 'manulife', deletedAt: null },
    ]);
    await db.collection('kpms').insertMany([
      { _id: new mongoose.Types.ObjectId(FIXTURE_KPM), companyId: COMPANY, code: '0417', branchName: 'Bandung', timezone: 'Asia/Jakarta', deletedAt: null },
      { _id: new mongoose.Types.ObjectId(OTHER_KPM), companyId: OTHER, code: '0900', branchName: 'Medan', timezone: 'Asia/Jakarta', deletedAt: null },
      { _id: new mongoose.Types.ObjectId(SIBLING_KPM), companyId: COMPANY, code: '0418', branchName: 'Cimahi', timezone: 'Asia/Jakarta', deletedAt: null },
    ]);
    const base = (id: string, code: string, name: string, over: Record<string, unknown> = {}) => ({
      _id: new mongoose.Types.ObjectId(id), companyId: COMPANY, code, name, channel: 'conventional', category: 'life', kind: 'base',
      attachesTo: [], currencies: ['IDR'], lifecycle: 'active', sortOrder: 1, version: 1, deletedAt: null, ...over,
    });
    await mongoose.model('ProductModel').create([
      base(CINTA, 'PRUCINTA', 'PRUCinta'),
      base(PCB, 'PRUCRITICAL_BENEFIT_88', 'PRUCritical Benefit 88', { offered: false }),
      base(FOREIGN, 'ASING', 'Asing', { companyId: OTHER }),
    ]);
  });

  const api = () => request(app.getHttpServer());
  const at = `/product-data/companies/${COMPANY}`;
  const upload = (csv = CINTA_CSV, name = 'prucinta.csv', productId = CINTA) =>
    api().post(`${at}/products/${productId}/premium-tables`).attach('file', Buffer.from(csv, 'utf8'), name).field('effectiveFrom', '2026-11-26');
  const ANSWERS = { payTerm: 10, quarterly: 'none', semiannual: 'none' };
  async function applied() {
    const preview = await upload().expect(201);
    await api().post(`${at}/premium-tables/${preview.body.rateTableId}/apply`).send({ answers: ANSWERS }).expect(200);
    return preview.body;
  }

  describe('Unggah → lama → baru → Terapkan (P19.37-T1 AC-3, T2 AC-1)', () => {
    it('reads the package format, keeps a draft, says what it read and asks what the file lacks', async () => {
      const res = await upload().expect(201);
      expect(res.body).toMatchObject({
        kind: 'up_options', product: { id: CINTA, name: 'PRUCinta', fileName: 'PRUCinta' }, old: null,
        summary: { rows: 4, ups: [rp(250 * JT), rp(500 * JT)], frequencies: ['monthly', 'annual'] },
        samples: [{ gender: 'male', age: 36, upMinor: rp(500 * JT), frequency: 'monthly', oldMinor: null, newMinor: rp(558_000) }],
      });
      expect(res.body.questions.map((q: { key: string }) => q.key)).toEqual(['payTerm', 'quarterly', 'semiannual']);
      // Nothing is in force before *Terapkan*.
      session.current = AGENT;
      expect((await api().post('/premiums/calculate').send({ productId: CINTA, age: 36, gender: 'male', upMinor: rp(500 * JT), frequency: 'monthly' }).expect(200)).body)
        .toMatchObject({ state: 'no_table', table: null });
    });

    it('applies with the answers: in force, the term written, and a second Terapkan 409', async () => {
      const preview = (await upload().expect(201)).body;
      const res = await api().post(`${at}/premium-tables/${preview.rateTableId}/apply`).send({ answers: ANSWERS }).expect(200);
      expect(res.body).toMatchObject({ status: 'active', format: 'package', packageRules: { payTermYears: 10 } });
      expect(res.body.packageSummary.terms).toEqual(['10']);
      await api().post(`${at}/premium-tables/${preview.rateTableId}/apply`).send({ answers: ANSWERS }).expect(409);
    });

    it('shows lama → baru against the version in force', async () => {
      await applied();
      const res = await upload(CINTA_CSV.replace(',558000,', ',570000,')).expect(201);
      expect(res.body.old).toMatchObject({ version: 1, format: 'package' });
      expect(res.body.samples[0]).toMatchObject({ oldMinor: rp(558_000), newMinor: rp(570_000) });
      expect(res.body.diff).toEqual({ same: 3, changed: 1, added: 0, removed: 0 });
    });

    it('refuses an unanswered or declined question: 422 PREMIUM_ANSWERS_INVALID, the draft kept', async () => {
      const preview = await upload().expect(201);
      const res = await api().post(`${at}/premium-tables/${preview.body.rateTableId}/apply`).send({ answers: { payTerm: 10 } }).expect(422);
      expect(res.body.error).toMatchObject({ code: 'PREMIUM_ANSWERS_INVALID', details: { key: 'quarterly', reason: 'unanswered' } });
    });

    it('OD-497: a PDF answers “File belum bisa dibaca, coba Excel/CSV”, nothing written', async () => {
      const res = await api().post(`${at}/products/${CINTA}/premium-tables`).set('Accept-Language', 'id')
        .attach('file', Buffer.from('%PDF-1.7 table'), 'TABEL PREMI PRUCINTA.pdf').field('effectiveFrom', '2026-12-01').expect(422);
      expect(res.body.error.code).toBe('PREMIUM_FILE_UNREADABLE');
      expect(await mongoose.connection.db!.collection('rateTables').countDocuments()).toBe(0);
    });

    it('refuses a file that is not the package format, and cells it cannot read', async () => {
      const wrong = await upload('Usia;Jenis kelamin;Tarif per 1.000 UP\n30;L;12,5').expect(422);
      expect(wrong.body.error).toMatchObject({ code: 'PREMIUM_TABLE_FORMAT', details: { missing: expect.arrayContaining(['product']) } });
      const cells = await upload(`${HEADER}\nPRUCinta,,IDR,X,N,36,250000000,,,bulanan,310000,x,4`).expect(422);
      expect(cells.body.error).toMatchObject({ code: 'PREMIUM_TABLE_FORMAT', details: { count: 1 } });
    });

    it('lets a holder of Kelola data produk upload; an Owner who may only read is 403; another company 404; an agent 403', async () => {
      session.current = manager([COMPANY]);
      await upload().expect(201);
      session.current = OWNER;
      expect((await upload().expect(403)).body.error.code).toBe('PERM_DENIED');
      // A holder of it for another company, in a KPM of that company: Prudential is not theirs to read at all.
      session.current = new RequestContext('u-lin', 'none', {
        membershipId: 'mem-lin', kpmId: OTHER_KPM, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
        isKpmOwner: false, isKpmAdmin: true, directCount: 0,
      }, null, null, false, false, undefined, [OTHER]);
      await upload().expect(404);
      session.current = AGENT;
      await upload().expect(403);
    });
  });

  describe('Aktif and Ilustrasi & manfaat (P19.37-T1 AC-2, AC-3)', () => {
    it('switches Aktif on and off at once; an Owner who may only read is 403', async () => {
      await api().put(`${at}/products/${PCB}/offered`).send({ offered: true }).expect(200, { productId: PCB, offered: true });
      expect((await mongoose.model('ProductModel').findById(PCB).lean().exec() as unknown as { offered: boolean }).offered).toBe(true);
      session.current = OWNER;
      await api().put(`${at}/products/${PCB}/offered`).send({ offered: false }).expect(403);
    });

    it('keeps 3 to 5 bullets, or none', async () => {
      await api().put(`${at}/products/${CINTA}/key-benefits`).send({ benefits: ['a', 'b'] }).expect(400);
      const ok = await api().put(`${at}/products/${CINTA}/key-benefits`).send({ benefits: ['Santunan 100% UP', 'Bonus Ramadan', 'Kontribusi tetap'] }).expect(200);
      expect(ok.body.keyBenefits).toHaveLength(3);
      await api().put(`${at}/products/${CINTA}/key-benefits`).send({ benefits: [] }).expect(200, { productId: CINTA, keyBenefits: [] });
    });

    it('keeps the illustration PDF as the product’s material, and refuses anything else', async () => {
      await api().post(`${at}/products/${CINTA}/illustration-file`).attach('file', Buffer.from('hello'), 'ilustrasi.txt').expect(415);
      const res = await api().post(`${at}/products/${CINTA}/illustration-file`).attach('file', Buffer.from('%PDF-1.7 x'), 'Ilustrasi PRUCinta.pdf').expect(201);
      expect(res.body.illustration.label).toBe('Ilustrasi manfaat');
      const product = await mongoose.model('ProductModel').findById(CINTA).lean().exec() as unknown as { defaultDocuments: Record<string, { label: string }> };
      expect(product.defaultDocuments.illustration.label).toBe('Ilustrasi manfaat');
      expect((await api().get(`${at}/products/${CINTA}/illustration-file`).expect(200)).body.url).toEqual(expect.any(String));
    });
  });

  describe('POST /premiums/calculate (ADR-0296 §5)', () => {
    const ask = (body: Record<string, unknown>) => api().post('/premiums/calculate').send({ productId: CINTA, age: 36, gender: 'male', ...body });

    it('answers an agent of the company the premium, the version, and what is greyed', async () => {
      const preview = await applied();
      session.current = AGENT;
      const res = await ask({ upMinor: rp(500 * JT), frequency: 'monthly' }).expect(200);
      expect(res.body).toMatchObject({
        state: 'ok', premiumMinor: rp(558_000), annualPremiumMinor: rp(6_138_000), payTerm: '10',
        table: { id: preview.rateTableId, version: 1, effectiveFrom: '2026-11-26' },
      });
      expect(res.body.choices.frequencies.map((f: { available: boolean }) => f.available)).toEqual([true, false, false, true]);
      // Never interpolated.
      expect((await ask({ upMinor: rp(300 * JT), frequency: 'monthly' }).expect(200)).body).toMatchObject({ state: 'up_not_in_table', premiumMinor: null });
    });

    it('refuses an agent a product Aktif off (409) and another company’s (404); the Super Admin may try it', async () => {
      session.current = AGENT;
      expect((await api().post('/premiums/calculate').send({ productId: PCB, age: 36, gender: 'female' }).expect(409)).body.error.code).toBe('PRODUCT_NOT_OFFERED');
      await api().post('/premiums/calculate').send({ productId: FOREIGN, age: 36, gender: 'female' }).expect(404);
      session.current = FOREIGN_AGENT;
      await ask({}).expect(404);
      session.current = SUPER_ADMIN;
      expect((await api().post('/premiums/calculate').send({ productId: PCB, age: 36, gender: 'female' }).expect(200)).body.state).toBe('no_table');
    });

    it('validates the body: 400 for an age out of range', async () => {
      session.current = AGENT;
      await ask({ age: 200 }).expect(400);
    });
  });

  describe('Laporan agen (P19.37-T3 AC-1; R6)', () => {
    const report = (body: Record<string, unknown>) => api().post('/premium-reports').field('report', JSON.stringify({
      productId: CINTA, inputs: { age: 36, gender: 'male', smoker: false, upMinor: rp(500 * JT), payTerm: '10', frequency: 'monthly' },
      appPremiumMinor: rp(558_000), officialPremiumMinor: rp(560_000), ...body,
    }));

    it('stores an agent’s report with the version in force, lists it with a count, answers it once', async () => {
      const preview = await applied();
      session.current = AGENT;
      const made = await report({}).attach('file', JPEG, { filename: 'foto.jpg', contentType: 'image/jpeg' }).expect(201);
      expect(made.body).toMatchObject({ status: 'open', rateTable: { id: preview.rateTableId, version: 1 }, hasPhoto: true, kpm: { code: '0417' } });

      session.current = manager([COMPANY]);
      const list = await api().get(`${at}/premium-reports`).expect(200);
      expect(list.body.openCount).toBe(1);
      expect(list.body.reports[0]).toMatchObject({ officialPremiumMinor: rp(560_000), appPremiumMinor: rp(558_000), inputs: { age: 36 } });
      expect((await api().get(`${at}/premium-reports/${made.body.id}/photo`).expect(200)).body.url).toEqual(expect.any(String));

      const done = await api().post(`${at}/premium-reports/${made.body.id}/resolve`).send({ resolution: 'fix' }).expect(200);
      expect(done.body).toMatchObject({ status: 'fix', resolvedBy: { id: 'u-maya' } });
      expect((await api().post(`${at}/premium-reports/${made.body.id}/resolve`).send({ resolution: 'correct' }).expect(409)).body.error.code)
        .toBe('PREMIUM_REPORT_DECIDED');
      expect((await api().get(`${at}/premium-reports`).expect(200)).body.openCount).toBe(0);
    });

    it('shows the tab to its managers only: an Owner who may only read is 403; an agent of another company reports nothing', async () => {
      session.current = OWNER;
      await api().get(`${at}/premium-reports`).expect(403);
      session.current = FOREIGN_AGENT;
      await report({}).expect(404);
      session.current = SUPER_ADMIN;
      await report({}).expect(403);
    });

    it('refuses a report without the official premium: 400', async () => {
      session.current = AGENT;
      await report({ officialPremiumMinor: 0 }).expect(400);
    });

    it('invariant §1: the report is written in the agent’s own KPM, whatever the body claims', async () => {
      await applied();
      session.current = AGENT;
      const made = await report({ kpmId: OTHER_KPM, companyId: OTHER }).expect(201);
      const row = await mongoose.connection.db!.collection('premiumReports').findOne({ _id: new mongoose.Types.ObjectId(made.body.id) });
      expect(row).toMatchObject({ kpmId: FIXTURE_KPM, companyId: COMPANY, membershipId: 'mem-a', deletedAt: null });
    });

    it('ADR-0296 §8 the named reader: the company’s managers read every KPM’s reports about it, and nobody else does', async () => {
      await applied();
      session.current = AGENT;
      const here = (await report({}).expect(201)).body.id;
      session.current = SIBLING_AGENT;
      const there = (await report({ officialPremiumMinor: rp(561_000) }).expect(201)).body.id;

      // Over HTTP: the holder for the company reads both KPMs' reports, and answers the other KPM's.
      session.current = manager([COMPANY]);
      const list = (await api().get(`${at}/premium-reports`).expect(200)).body;
      expect(list.openCount).toBe(2);
      expect(list.reports.map((r: { id: string; kpm: { code: string } }) => [r.id, r.kpm.code]).sort())
        .toEqual([[here, '0417'], [there, '0418']].sort());
      await api().post(`${at}/premium-reports/${there}/resolve`).send({ resolution: 'correct' }).expect(200);

      // A holder for another company only: its own company path finds none of them, and this company's tab is refused.
      session.current = manager([OTHER]);
      await api().get(`${at}/premium-reports`).expect(403);
      expect((await api().get(`/product-data/companies/${OTHER}/premium-reports`).expect(200)).body).toEqual({ openCount: 0, reports: [] });
      await api().get(`/product-data/companies/${OTHER}/premium-reports/${here}/photo`).expect(404);
      await api().post(`/product-data/companies/${OTHER}/premium-reports/${here}/resolve`).send({ resolution: 'fix' }).expect(404);

      // And the repository's own answer, whoever forgets to ask `ProductDataAccess` first: a KPM Owner without *Kelola
      // data produk* for the company, its own agent, a holder for another company — refused, never an empty page.
      for (const who of [OWNER, AGENT, manager([OTHER])]) {
        await expect(reportRows.listForCompanyAcrossTenants(who, COMPANY, 10)).rejects.toBeInstanceOf(MissingTenantContextError);
        await expect(reportRows.countOpenForCompanyAcrossTenants(who, COMPANY)).rejects.toBeInstanceOf(MissingTenantContextError);
        await expect(reportRows.findForCompanyAcrossTenants(who, COMPANY, here)).rejects.toBeInstanceOf(MissingTenantContextError);
        await expect(reportRows.resolveForCompanyAcrossTenants(who, COMPANY, here, { status: 'fix', resolvedAt: NOW, resolvedBy: null }))
          .rejects.toBeInstanceOf(MissingTenantContextError);
      }
      expect((await reportRows.listForCompanyAcrossTenants(SUPER_ADMIN, COMPANY, 10)).map((r) => String(r._id)).sort()).toEqual([here, there].sort());
      expect(await reportRows.countOpenForCompanyAcrossTenants(SUPER_ADMIN, OTHER)).toBe(0);
      expect(await reportRows.findForCompanyAcrossTenants(SUPER_ADMIN, COMPANY, 'not-an-id')).toBeNull();
      // The agent's own KPM, through the inherited scoped read: never the other KPM's report.
      expect((await reportRows.find(AGENT)).map((r) => String(r._id))).toEqual([here]);
    });

    it('reads the photo’s bytes, never the claim: a renamed program is 415 and nothing is kept; a PNG named .jpg is a PNG', async () => {
      session.current = AGENT;
      const refused = await report({}).attach('file', EXE, { filename: 'foto.jpg', contentType: 'image/jpeg' }).expect(415);
      expect(refused.body.error.code).toBe('ASSET_TYPE_NOT_ALLOWED');
      expect(await mongoose.connection.db!.collection('premiumReports').countDocuments()).toBe(0);
      const made = await report({}).attach('file', PNG, { filename: 'foto.jpg', contentType: 'image/jpeg' }).expect(201);
      const row = await mongoose.connection.db!.collection('premiumReports').findOne({ _id: new mongoose.Types.ObjectId(made.body.id) });
      expect(row!.photoType).toBe('image/png');
    });
  });
});
