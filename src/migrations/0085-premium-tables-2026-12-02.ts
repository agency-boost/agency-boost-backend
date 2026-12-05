import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { AuditLog, AuditLogSchema } from '@/modules/audit/audit-log.schema';
import { AuditService } from '@/modules/audit/audit.service';
import {
  loadPackageFile, PACKAGE_2026_12_02, packageFile, packageFilesDirectory, type PackageTableFile,
} from '@/modules/product-data/package-2026-12-02';
import { PremiumImportService } from '@/modules/product-data/premium-import.service';
import { RateRow, RateRowSchema, RateTable, RateTableSchema } from '@/modules/product-data/rate-table.schema';
import { RateTableService } from '@/modules/product-data/rate-table.service';
import { Product, ProductSchema } from '@/modules/products/product.schema';
import { User, UserSchema } from '@/modules/users/user.schema';

/** **Who the audit rows and the versions name**: this migration, as a job is named (`RequestContext.forJob`'s `job:`). */
export const MIGRATION_0085_ACTOR = 'migration:0085-premium-tables-2026-12-02';

/**
 * Why a file was not loaded. Never an error: the deploy log prints it and the run goes on. `has_table`: a version in
 * force or scheduled; `has_history`: none in force, but a version kept — turned off, ended, or a draft — which somebody
 * decided on, and the migration never decides over.
 */
export type Skip0085Reason = 'no_company' | 'no_product' | 'has_table' | 'has_history';

/** **What one run did**, printed by `run.ts`: the deploy log is the record of it. */
export interface PremiumTables0085Result {
  /** The Prudential company found, by name, or `null`. */
  company: string | null;
  loaded: { file: string; product: string; version: number; prices: number }[];
  skipped: { file: string; product: string | null; reason: Skip0085Reason }[];
}

const RECOMPILE = { overwriteModels: true } as const;

/**
 * **Prudential**, by its slug or its name exactly (any case) — **one such company, never a pick between two** — else the
 * one insurer whose name starts with it. Two of either: `null`, reported `no_company`, nothing loaded.
 */
async function prudentialOf(db: mongoose.mongo.Db): Promise<{ _id: mongoose.Types.ObjectId; name: string } | null> {
  const companies = db.collection('companies');
  const live = { deletedAt: null, kind: { $ne: 'template' } };
  const exact = await companies.find({ ...live, $or: [{ slug: 'prudential' }, { name: { $regex: /^\s*prudential\s*$/i } }] })
    .limit(2).toArray();
  if (exact.length > 1) return null;
  if (exact.length === 1) return exact[0] as never;
  const starting = await companies.find({ ...live, name: { $regex: /^\s*prudential\b/i } }).limit(2).toArray();
  return starting.length === 1 ? starting[0] as never : null;
}

/** A product of the company, **by code, then by its exact name ignoring case** — never a near match. */
async function productOf(db: mongoose.mongo.Db, companyId: string, entry: PackageTableFile): Promise<{ _id: mongoose.Types.ObjectId; name: string } | null> {
  const products = db.collection('products');
  const live = { companyId, deletedAt: null };
  const byCode = await products.findOne({ ...live, code: entry.productCode });
  if (byCode) return byCode as never;
  const escaped = entry.productName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const byName = await products.find({ ...live, name: { $regex: new RegExp(`^\\s*${escaped}\\s*$`, 'i') } }).limit(2).toArray();
  return byName.length === 1 ? byName[0] as never : null;
}

/**
 * **The seven Prudential tables of 2 December, wherever Prudential's product has none** (P19.42-T2 AC-3;
 * [ADR-0302](../../../docs/04-adr/0302-one-premium-calculation-the-seven-tables-by-migration-and-the-flow-shell.md) §4;
 * ADR-0301 §6; the tabel-premi README, *What to do on production* steps 1–7 and its table; OD-614).
 *
 * For each file of `PACKAGE_2026_12_02`, on any database — production's ids are not the demo's:
 *
 * 1. **The product is found** in the Prudential company (`prudentialOf`: one company, never a pick between two) **by
 *    code, then by its exact name** (any case). Not found — or no single Prudential — it is **skipped and reported**
 *    (`no_company`, `no_product`), never an error.
 * 2. **A product that has any version kept** — any format, any status, in force, scheduled, ended, turned off or a draft
 *    — is **skipped and reported**: `has_table` where one is in force or scheduled (staging's, applied through the dialog
 *    on 2 December, stay as they are), `has_history` where none is. A table is never overwritten, and **one somebody
 *    turned off is never brought back** as a newer version. So a second run skips all seven.
 * 3. Otherwise **the file goes through the upload's own path** (`loadPackageFile`): *Baca file*, its price count
 *    asserted (5,460 · 1,110 · 1,128 · 2,100 · 2,100 · 1,200 · 4,800), every question the importer asks answered with
 *    exactly the README's answers, *Berlaku mulai* **2 December 2026**, then *Terapkan* — **Versi 1** on a product with
 *    no version before. **A question the README does not answer, or a count that differs, fails the migration** and
 *    names it (its draft deleted): *"stop and check with the owner"*.
 *
 * **A failure is partial, and a rerun is safe.** The files load one at a time, each live once applied: a refusal on the
 * fifth leaves the first four in force and the run failed, the error naming the file, the product and those loaded
 * before it. Fixed and run again, those four are skipped (`has_table`) and the rest load — the refused file's product as
 * *Versi 2*, its refused draft (soft-deleted, kept) having taken the number 1.
 *
 * Audited as an upload is (`rate_table.uploaded`, `rate_table.activated`), the actor `MIGRATION_0085_ACTOR`. The files
 * are read from `assets/premium-tables/2026-12-02/`, in the image. On an empty database — no `companies` — it reads
 * nothing and creates no collection. **`down`** (call it by hand) turns off the versions it wrote and keeps them.
 */
export async function up(db: mongoose.mongo.Db, now: Date): Promise<PremiumTables0085Result> {
  const result: PremiumTables0085Result = { company: null, loaded: [], skipped: [] };
  const skipAll = (reason: Skip0085Reason) => {
    for (const entry of PACKAGE_2026_12_02) result.skipped.push({ file: entry.file, product: null, reason });
    return result;
  };
  const existing = await db.listCollections({ name: { $in: ['companies', 'products'] } }, { nameOnly: true }).toArray();
  if (existing.length < 2) return skipAll('no_company');
  const company = await prudentialOf(db);
  if (!company) return skipAll('no_company');
  result.company = company.name;
  const companyId = String(company._id);

  const found: { entry: PackageTableFile; productId: string; name: string }[] = [];
  for (const entry of PACKAGE_2026_12_02) {
    const product = await productOf(db, companyId, entry);
    if (!product) result.skipped.push({ file: entry.file, product: null, reason: 'no_product' });
    else found.push({ entry, productId: String(product._id), name: product.name });
  }
  if (found.length === 0) return result;

  // The importer itself, over the runner's connection — compiled only now, so an empty database gains no collection.
  const model = (name: string, schema: mongoose.Schema): never => mongoose.model(name, schema, undefined, RECOMPILE) as never;
  const clock = new FixedClock(now);
  const tables = model(RateTable.name, RateTableSchema);
  const rows = model(RateRow.name, RateRowSchema);
  const audit = new AuditService(model(AuditLog.name, AuditLogSchema));
  const rateTables = new RateTableService(tables, rows, model(Product.name, ProductSchema), model(User.name, UserSchema), audit, clock);
  const imports = new PremiumImportService(tables, rows, rateTables, clock);
  const ctx = RequestContext.platform(MIGRATION_0085_ACTOR);
  const today = rateTables.today();
  const directory = packageFilesDirectory();

  for (const { entry, productId, name } of found) {
    // Every version not deleted, whatever its format or state: a product somebody decided on is never decided over.
    const versions = await rateTables.versionsOf(companyId, productId);
    if (versions.length > 0) {
      const held = versions.some((v) => ['active', 'scheduled'].includes(rateTables.statusOf(v, today, versions)));
      result.skipped.push({ file: entry.file, product: name, reason: held ? 'has_table' : 'has_history' });
      continue;
    }
    let loaded: Awaited<ReturnType<typeof loadPackageFile>>;
    try {
      loaded = await loadPackageFile({ ctx, imports, rateTables, companyId, productId, entry, buffer: packageFile(entry, directory) });
    } catch (err) {
      throw new Migration0085Failed(entry.file, name, result.loaded.map((l) => l.file), err);
    }
    result.loaded.push({ file: entry.file, product: name, version: loaded.version, prices: loaded.prices });
  }
  return result;
}

/**
 * **A file that stopped the run, said whole** — which file and which product, what loaded before it (live now), and
 * that a rerun skips those and goes on. What failed (`PackageLoadRefused`, or anything the importer threw) is kept as `failure`.
 */
export class Migration0085Failed extends Error {
  constructor(readonly file: string, readonly product: string, readonly loadedBefore: string[], readonly failure: unknown) {
    super(`0085: ${file} for ${product} was not applied — ${failure instanceof Error ? failure.message : String(failure)}. `
      + `Loaded before it and live: ${loadedBefore.length ? loadedBefore.join(', ') : 'none'}. `
      + 'A rerun skips the loaded ones (has_table) and tries the rest.');
  }
}

/**
 * **Undoing it, by hand**: every version this migration activated turned off — kept, as every version is — and audited
 * `rate_table.turned_off` by the migration. A version somebody turned off since is left as it is.
 */
export async function down(db: mongoose.mongo.Db, now: Date): Promise<{ turnedOff: number }> {
  const existing = await db.listCollections({ name: 'rateTables' }, { nameOnly: true }).toArray();
  if (existing.length === 0) return { turnedOff: 0 };
  const written = await db.collection('rateTables').find({
    uploadedBy: MIGRATION_0085_ACTOR, activatedAt: { $ne: null }, turnedOffAt: null, deletedAt: null,
  }).toArray();
  if (written.length === 0) return { turnedOff: 0 };
  const model = (name: string, schema: mongoose.Schema): never => mongoose.model(name, schema, undefined, RECOMPILE) as never;
  const clock = new FixedClock(now);
  const tables = model(RateTable.name, RateTableSchema);
  const audit = new AuditService(model(AuditLog.name, AuditLogSchema));
  const rateTables = new RateTableService(tables, model(RateRow.name, RateRowSchema), model(Product.name, ProductSchema), model(User.name, UserSchema), audit, clock);
  const ctx = RequestContext.platform(MIGRATION_0085_ACTOR);
  for (const version of written) await rateTables.turnOff(ctx, String(version.companyId), String(version._id));
  return { turnedOff: written.length };
}
