import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { AuditLog, AuditLogSchema } from '@/modules/audit/audit-log.schema';
import { AuditService } from '@/modules/audit/audit.service';
import {
  loadPackageFile, PACKAGE_2026_12_02, PackageLoadRefused, packageFile,
} from '@/modules/product-data/package-2026-12-02';
import type { PackageRules, PackageSummary } from '@/modules/product-data/package-table';
import { PremiumImportService } from '@/modules/product-data/premium-import.service';
import { RateRow, RateRowSchema, RateTable, RateTableSchema } from '@/modules/product-data/rate-table.schema';
import { RateTableService } from '@/modules/product-data/rate-table.service';
import { Product, ProductSchema } from '@/modules/products/product.schema';
import { User, UserSchema } from '@/modules/users/user.schema';
import { startMongo, stopMongo } from '../../test/mongo';
import { down, MIGRATION_0085_ACTOR, Migration0085Failed, up } from './0085-premium-tables-2026-12-02';

/**
 * **P19.42-T2 AC-3 — the seven tables reach production by a migration** (ADR-0302 §4; ADR-0301 §6; the tabel-premi
 * README, *What to do on production*): on an unknown database the products are found by code, then by exact name; one
 * missing, or one holding a table already, is skipped and reported, never an error and never overwritten; the rest go
 * through the upload's own importer with exactly the README's answers, *Berlaku mulai* 2 December 2026, *Versi 1*.
 */
describe('0085 — the 2 December premium tables wherever Prudential has none (P19.42-T2 AC-3)', () => {
  const db = () => mongoose.connection.db as mongoose.mongo.Db;
  const NOW = new Date('2026-12-05T03:00:00Z');
  const PRU = new mongoose.Types.ObjectId();
  const TEMPLATE = new mongoose.Types.ObjectId();

  beforeAll(startMongo, 60_000);
  afterAll(stopMongo);
  beforeEach(async () => {
    for (const { name } of await db().listCollections({}, { nameOnly: true }).toArray()) await db().collection(name).drop();
  });

  /** A product as production holds it: its own ids, and — for one — no catalogue code. */
  const product = (companyId: mongoose.Types.ObjectId, code: string | null, name: string) => ({
    _id: new mongoose.Types.ObjectId(), companyId: String(companyId), code, name, channel: 'conventional', category: 'life',
    kind: 'base', currencies: ['IDR'], calcType: 'up_premium', lifecycle: 'active', deletedAt: null, version: 1, offered: true,
    payTerms: [{ key: 'y10', label: '10 tahun', years: 10, toAge: null, single: false, maxEntryAge: 60, default: true }],
    entryAge: { min: 1, max: 70 },
  });

  /** Prudential (named as production might write it) with the seven — PRUCinta found only by its name — and the Template company's copy. */
  async function production(opts: { without?: string } = {}) {
    await db().collection('companies').insertMany([
      { _id: PRU, name: 'Prudential', slug: 'prudential', kind: 'insurer', deletedAt: null },
      { _id: TEMPLATE, name: 'Template', slug: 'template', kind: 'template', deletedAt: null },
    ]);
    const rows = PACKAGE_2026_12_02
      .filter((e) => e.productCode !== opts.without)
      .map((e) => (e.productCode === 'PRUCINTA' ? product(PRU, 'PRU-CINTA-01', 'prucinta') : product(PRU, e.productCode, e.productName)));
    await db().collection('products').insertMany([...rows, product(TEMPLATE, 'PRUFUTURE', 'PRUFuture')]);
  }

  const versions = () => db().collection('rateTables').find({ deletedAt: null }).toArray();

  it('P19.42-T2 AC-3 reads nothing and creates no collection on an empty database; every file reported', async () => {
    const out = await up(db(), NOW);
    expect(out.company).toBeNull();
    expect(out.loaded).toEqual([]);
    expect(out.skipped.map((s) => s.reason)).toEqual(Array(7).fill('no_company'));
    expect(await db().listCollections().toArray()).toEqual([]);
  });

  it('P19.42-T2 AC-3 loads all seven on a database with none — Versi 1, Berlaku 2 Des 2026, the README’s answers, audited — and a second run skips all seven', async () => {
    await production();
    const out = await up(db(), NOW);
    expect(out.company).toBe('Prudential');
    expect(out.skipped).toEqual([]);
    expect(out.loaded.map((l) => [l.file, l.version, l.prices])).toEqual([
      ['prufuture.csv', 1, 5460], ['pruanugerah.csv', 1, 1110], ['prucinta.csv', 1, 1128],
      ['pruwell-medical-konvensional.csv', 1, 2100], ['pruwell-medical-syariah.csv', 1, 2100], ['pca.csv', 1, 1200],
      ['pruheritage.csv', 1, 4800],
    ]);
    // PRUCinta found by its exact name, any case; the Template company's PRUFuture untouched.
    expect(out.loaded.find((l) => l.file === 'prucinta.csv')!.product).toBe('prucinta');
    const held = await versions();
    expect(held).toHaveLength(7);
    expect(held.every((v) => v.companyId === String(PRU) && v.effectiveFrom === '2026-12-02' && v.activatedAt && v.uploadedBy === MIGRATION_0085_ACTOR)).toBe(true);
    const rules = Object.fromEntries(held.map((v) => [v.source.fileName, v.packageRules as PackageRules]));
    expect(rules['prufuture.csv'].frequencies).toEqual({ monthly: { divideBy: 11 }, quarterly: null, semiannual: null });
    expect(rules['prucinta.csv']).toMatchObject({ payTermYears: 10, frequencies: { monthly: null, quarterly: null, semiannual: null } });
    expect(rules['pruheritage.csv'].frequencies.monthly).toEqual({ divideBy: 11 });
    const terms = Object.fromEntries(held.map((v) => [v.source.fileName, (v.packageSummary as PackageSummary).terms]));
    expect(terms['pruwell-medical-konvensional.csv']).toEqual([]);
    expect(terms['pruwell-medical-syariah.csv']).toEqual([]);
    expect(terms['prucinta.csv']).toEqual(['10']);
    const audit = await db().collection('auditLog').find({ actorUserId: MIGRATION_0085_ACTOR }).toArray();
    expect(audit.map((a) => a.action).sort()).toEqual([...Array(7).fill('rate_table.activated'), ...Array(7).fill('rate_table.uploaded')]);

    const again = await up(db(), NOW);
    expect(again.loaded).toEqual([]);
    expect(again.skipped.map((s) => s.reason)).toEqual(Array(7).fill('has_table'));
    expect(await versions()).toHaveLength(7);
  }, 120_000);

  it('P19.42-T2 AC-3 skips and reports a product already holding a table — never overwritten — and one it cannot find', async () => {
    await production({ without: 'PRUCRITICAL_AMANAH' });
    // Staging's PRUFuture, applied through the dialog: in force, whatever its format.
    const future = await db().collection('products').findOne({ companyId: String(PRU), code: 'PRUFUTURE' });
    await db().collection('rateTables').insertOne({
      companyId: String(PRU), productId: String(future!._id), version: 1, effectiveFrom: '2026-12-02', effectiveTo: null,
      activatedAt: new Date('2026-12-02T03:00:00Z'), turnedOffAt: null, deletedAt: null, format: 'package', uploadedBy: 'someone',
    });
    const out = await up(db(), NOW);
    expect(out.skipped).toEqual([
      { file: 'pca.csv', product: null, reason: 'no_product' },
      { file: 'prufuture.csv', product: 'PRUFuture', reason: 'has_table' },
    ]);
    expect(out.loaded).toHaveLength(5);
    const futures = await db().collection('rateTables').find({ productId: String(future!._id) }).toArray();
    expect(futures).toHaveLength(1);
    expect(futures[0].uploadedBy).toBe('someone');
  }, 120_000);

  it('P19.42-T2 AC-3 never brings back a table somebody turned off (has_history), nor gives a template-format table in force a second (has_table)', async () => {
    await production();
    const productId = async (code: string) => String((await db().collection('products').findOne({ companyId: String(PRU), code }))!._id);
    const kept = (code: string, over: Record<string, unknown>) => async () => db().collection('rateTables').insertOne({
      companyId: String(PRU), productId: await productId(code), version: 1, effectiveFrom: '2026-11-01', effectiveTo: null,
      activatedAt: new Date('2026-11-01T03:00:00Z'), turnedOffAt: null, deletedAt: null, uploadedBy: 'someone', ...over,
    });
    // PRUFuture: its only version turned off by the Super Admin. PRUAnugerah: an ADR-0258 template table, in force.
    await kept('PRUFUTURE', { format: 'package', turnedOffAt: new Date('2026-11-20T03:00:00Z') })();
    await kept('PRUANUGERAH', { format: 'template' })();
    const out = await up(db(), NOW);
    expect(out.skipped).toEqual([
      { file: 'prufuture.csv', product: 'PRUFuture', reason: 'has_history' },
      { file: 'pruanugerah.csv', product: 'PRUAnugerah', reason: 'has_table' },
    ]);
    expect(out.loaded.map((l) => l.file)).not.toContain('prufuture.csv');
    for (const code of ['PRUFUTURE', 'PRUANUGERAH']) {
      expect(await db().collection('rateTables').countDocuments({ productId: await productId(code) })).toBe(1);
    }
  }, 120_000);

  it('P19.42-T2 AC-3 two companies that are both Prudential by slug or name: no pick between them — no_company, nothing loaded', async () => {
    await production();
    await db().collection('companies').insertOne({ name: 'PRUDENTIAL', slug: 'prudential-2', kind: 'insurer', deletedAt: null });
    const out = await up(db(), NOW);
    expect(out).toMatchObject({ company: null, loaded: [] });
    expect(out.skipped.map((s) => s.reason)).toEqual(Array(7).fill('no_company'));
    expect(await db().collection('rateTables').countDocuments()).toBe(0);
  });

  it('P19.42-T2 AC-3 a failure part-way names the file, the product and what loaded before it; a rerun skips those and loads the rest', async () => {
    await production();
    const pca = PACKAGE_2026_12_02.find((e) => e.file === 'pca.csv')! as { prices: number };
    const prices = pca.prices;
    pca.prices = 1;
    let error: unknown = null;
    try {
      await up(db(), NOW);
    } catch (err) {
      error = err;
    } finally {
      pca.prices = prices;
    }
    expect(error).toBeInstanceOf(Migration0085Failed);
    expect((error as Error).message).toMatch(new RegExp(
      '^0085: pca\\.csv for PRUCritical Amanah was not applied — pca\\.csv: price count 1200, the README\'s 1\\. '
      + 'Loaded before it and live: prufuture\\.csv, pruanugerah\\.csv, prucinta\\.csv, pruwell-medical-konvensional\\.csv, '
      + 'pruwell-medical-syariah\\.csv\\. A rerun skips the loaded ones',
    ));
    // The first run left the five before PCA live, and their drafts none; PCA's draft deleted.
    const live = await db().collection('rateTables').find({ deletedAt: null }).toArray();
    expect(live.map((v) => v.source.fileName).sort()).toEqual([
      'pruanugerah.csv', 'prucinta.csv', 'prufuture.csv', 'pruwell-medical-konvensional.csv', 'pruwell-medical-syariah.csv',
    ]);
    const rerun = await up(db(), NOW);
    expect(rerun.skipped.map((s) => [s.file, s.reason])).toEqual([
      ['prufuture.csv', 'has_table'], ['pruanugerah.csv', 'has_table'], ['prucinta.csv', 'has_table'],
      ['pruwell-medical-konvensional.csv', 'has_table'], ['pruwell-medical-syariah.csv', 'has_table'],
    ]);
    // PCA's refused draft kept its number (versions only go up; the draft is soft-deleted, kept): the rerun's is Versi 2.
    expect(rerun.loaded.map((l) => [l.file, l.version])).toEqual([['pca.csv', 2], ['pruheritage.csv', 1]]);
  }, 180_000);

  it('P19.42-T2 AC-3 skips every file when no Prudential company is found', async () => {
    await db().collection('companies').insertOne({ _id: TEMPLATE, name: 'Template', slug: 'template', kind: 'template', deletedAt: null });
    await db().collection('products').insertOne(product(TEMPLATE, 'PRUFUTURE', 'PRUFuture'));
    const out = await up(db(), NOW);
    expect(out).toMatchObject({ company: null, loaded: [] });
    expect(out.skipped.every((s) => s.reason === 'no_company')).toBe(true);
    expect(await db().collection('rateTables').countDocuments()).toBe(0);
  });

  it('P19.42-T2 AC-3 fails, naming it, on a question the README does not answer — never answering it — and deletes the draft', async () => {
    await production();
    const cinta = await db().collection('products').findOne({ companyId: String(PRU), name: 'prucinta' });
    const model = (name: string, schema: mongoose.Schema): never => mongoose.model(name, schema, undefined, { overwriteModels: true }) as never;
    const clock = new FixedClock(NOW);
    const tables = model(RateTable.name, RateTableSchema);
    const rows = model(RateRow.name, RateRowSchema);
    const rateTables = new RateTableService(tables, rows, model(Product.name, ProductSchema), model(User.name, UserSchema), new AuditService(model(AuditLog.name, AuditLogSchema)), clock);
    const imports = new PremiumImportService(tables, rows, rateTables, clock);
    const entry = PACKAGE_2026_12_02.find((e) => e.file === 'prucinta.csv')!;
    const withoutSmoker = { ...entry, answers: { payTerm: 10, quarterly: 'none', semiannual: 'none' } as typeof entry.answers };
    const attempt = loadPackageFile({
      ctx: RequestContext.platform(MIGRATION_0085_ACTOR), imports, rateTables, companyId: String(PRU), productId: String(cinta!._id),
      entry: withoutSmoker, buffer: packageFile(entry),
    });
    await expect(attempt).rejects.toThrow(PackageLoadRefused);
    await expect(attempt).rejects.toThrow(/prucinta\.csv: the importer asks smokerSame/);
    const left = await db().collection('rateTables').find({}).toArray();
    expect(left).toHaveLength(1);
    expect(left[0].deletedAt).not.toBeNull();
    expect(left[0].activatedAt).toBeNull();
    // A count that differs from the README's step 5 fails as well.
    await expect(loadPackageFile({
      ctx: RequestContext.platform(MIGRATION_0085_ACTOR), imports, rateTables, companyId: String(PRU), productId: String(cinta!._id),
      entry: { ...entry, prices: 1127 }, buffer: packageFile(entry),
    })).rejects.toThrow(/price count 1128, the README's 1127/);
  }, 60_000);

  it('P19.42-T2 AC-3 down turns off the versions it wrote and keeps them', async () => {
    await production();
    await up(db(), NOW);
    expect(await down(db(), NOW)).toEqual({ turnedOff: 7 });
    const held = await versions();
    expect(held).toHaveLength(7);
    expect(held.every((v) => v.turnedOffAt !== null)).toBe(true);
    expect(await down(db(), NOW)).toEqual({ turnedOff: 0 });
  }, 120_000);
});
