import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import mongoose, { type Model } from 'mongoose';
import type { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { AuditLog, AuditLogSchema } from '@/modules/audit/audit-log.schema';
import { AuditService } from '@/modules/audit/audit.service';
import { PACKAGE_2026_11_26 } from '@/modules/product-data/package-2026-11-26';
import { PremiumImportService } from '@/modules/product-data/premium-import.service';
import { PremiumReport, PremiumReportSchema } from '@/modules/product-data/premium-report.schema';
import { RateRow, RateRowSchema, RateTable, RateTableSchema } from '@/modules/product-data/rate-table.schema';
import { RateTableService } from '@/modules/product-data/rate-table.service';
import { OD_492_OFF } from '@/migrations/0083-product-aktif';
import { Product, ProductSchema } from '@/modules/products/product.schema';
import { User, UserSchema } from '@/modules/users/user.schema';

/**
 * **The 26 November package's premium tables, the product page's states, and *Laporan agen*** (P19.37-T2 AC-2, T4
 * AC-1; ADR-0296 §7; OD-492, OD-498). **AGENCY-MADE TABLES, NOT PRUDENTIAL'S** (the package's README): loaded on the
 * demo — and on staging through the upload (`tools/load-premium-tables.ts`) — never on production until the client
 * confirms them.
 *
 * **Through the very path of an upload**: each file is read by `PremiumImportService.preview` and applied by `.apply`
 * with the answers its notes give (`package-2026-11-26.ts`), as the Super Admin's *Unggah → Terapkan* would.
 *
 * | What | Who to sign in as, and what they see |
 * |---|---|
 * | **Seven files, eight tables** (PRUWell Medical Konvensional and Syariah in one) — PRUCinta, PRUFuture, PRUHeritage Syariah, PRUAnugerah, PRUWell Medical, PRUCritical Amanah, PCB88 — each a package version in force (PRUWell Medical from 1 April 2026, the rest from 26 November 2026); the sample versions of PCB88 and PRUCinta before them turned off and kept | `superadmin@agencyboost.test`: *Perusahaan* → *Prudential* → *Produk*: the date in *Tabel premi*; a product → *1 · Tabel premi* → *Uji coba* |
 * | **Case 12: *Aktif* off** — PRUSmart Plan, PRULink Generasi Baru (PGB), PRULink Syariah Generasi Baru (PSGB) (OD-492) | the list, greyed with the switch off; gone from `rina@kpm0417.test`'s proposal |
 * | ***Ilustrasi & manfaat*** — PRUCinta's and PRUWell Medical's bullets; the others *Belum ada* | the list's column; PRUCinta's page |
 * | **Case 10: *Laporan agen* 2** — Rina's PRUCinta, a man of 36, 500 jt, Rp 558.000 in the app against Rp 560.000; Budi's PRUWell Medical Gold, a woman of 42, Rp 2.663.000 both; one answered *Sudah benar* before | the tab *Laporan agen* |
 *
 * **Written once, until `--reset`**: a company that has a package version already is left as a walk left it.
 */
export interface PremiumTablesFixture { tables: number; rows: number; reports: number; guide: string }

const RECOMPILE = { overwriteModels: true } as const;
const FILES = join(__dirname, 'premium-tables');
const rp = (rupiah: number) => rupiah * 100;
const JT = 1_000_000;

/** *Ilustrasi & manfaat*'s bullets, typed by hand (reading files is on hold): the stop motion's for PRUCinta. */
const BENEFITS: Record<string, string[]> = {
  PRUCINTA: [
    'Santunan meninggal dunia 100% UP',
    'Tambahan 100% UP bila meninggal karena kecelakaan di bulan Ramadan',
    'Kontribusi tetap selama 10 tahun',
  ],
  PRUWELL_MEDICAL: [
    'Rawat inap dan pembedahan sesuai tagihan, sampai limit tahunan plan',
    'Pilihan plan Bronze sampai Diamond, di Indonesia atau Asia',
    'Pilihan ownrisk untuk kontribusi lebih ringan',
  ],
};

export async function seedPremiumTablesFixture(input: {
  clock: Clock;
  /** Prudential's id. */
  companyId: string;
  superAdminUserId: string;
  kpmId: string;
  /** Membership ids of the two agents whose reports *Laporan agen* shows. */
  rina: string;
  budi: string;
}): Promise<PremiumTablesFixture> {
  const { clock, companyId, superAdminUserId } = input;
  const model = (name: string, schema: mongoose.Schema): never => mongoose.model(name, schema, undefined, RECOMPILE) as never;
  const tables: Model<RateTable> = model(RateTable.name, RateTableSchema);
  const rows: Model<RateRow> = model(RateRow.name, RateRowSchema);
  const products: Model<Product> = model(Product.name, ProductSchema);
  const reports: Model<PremiumReport> = model(PremiumReport.name, PremiumReportSchema);
  const audit = new AuditService(model(AuditLog.name, AuditLogSchema));
  const rateTables = new RateTableService(tables as never, rows as never, products as never, model(User.name, UserSchema), audit, clock);
  const imports = new PremiumImportService(tables as never, rows as never, rateTables, clock);
  const ctx = RequestContext.platform(superAdminUserId);

  if (await tables.exists({ companyId, format: 'package', deletedAt: null }).exec()) {
    return { tables: 0, rows: 0, reports: 0, guide: '  premium tables (package): already loaded — left as they are' };
  }

  // OD-492: the three products the owner named are not sold; every other product stays on.
  await products.updateMany({ companyId, code: { $in: [...OD_492_OFF] } }, { $set: { offered: false, offeredChangedAt: clock.now() } }).exec();

  let count = 0;
  let rowCount = 0;
  const loaded = new Map<string, { productId: string; rateTableId: string; version: number }>();
  for (const entry of PACKAGE_2026_11_26) {
    const product = await products.findOne({ companyId, code: entry.productCode, deletedAt: null }).lean().exec();
    if (!product) continue;
    const productId = String(product._id);
    // The sample versions before it (`rate-table-fixture.ts`) are turned off — kept, as every version is.
    await tables.updateMany(
      { companyId, productId, format: { $ne: 'package' }, activatedAt: { $ne: null }, turnedOffAt: null, deletedAt: null },
      { $set: { turnedOffAt: clock.now(), turnedOffBy: superAdminUserId } },
    ).exec();
    const buffer = readFileSync(join(FILES, entry.file));
    const preview = await imports.preview(ctx, companyId, productId, { buffer, originalname: entry.file, size: buffer.length }, {
      effectiveFrom: entry.effectiveFrom,
    });
    const applied = await imports.apply(ctx, companyId, preview.rateTableId, entry.answers);
    loaded.set(entry.productCode, { productId, rateTableId: applied.id, version: applied.version });
    count += 1;
    rowCount += preview.summary.rows;
  }

  for (const [code, benefits] of Object.entries(BENEFITS)) {
    await products.updateOne({ companyId, code }, { $set: { keyBenefits: benefits } }).exec();
  }

  // Case 10: two reports open, one answered.
  let reportCount = 0;
  const cinta = loaded.get('PRUCINTA');
  const well = loaded.get('PRUWELL_MEDICAL');
  const base = { companyId, kpmId: input.kpmId, currency: 'IDR', photoKey: null, photoType: null, deletedAt: null };
  if (cinta) {
    await reports.create({
      ...base, productId: cinta.productId, rateTableId: cinta.rateTableId, rateTableVersion: cinta.version, membershipId: input.rina,
      inputs: { variant: null, plan: null, option: null, age: 36, gender: 'male', smoker: false, upMinor: rp(500 * JT), payTerm: '10', frequency: 'monthly' },
      appPremiumMinor: rp(558_000), officialPremiumMinor: rp(560_000), status: 'open',
    });
    await reports.create({
      ...base, productId: cinta.productId, rateTableId: cinta.rateTableId, rateTableVersion: cinta.version, membershipId: input.budi,
      inputs: { variant: null, plan: null, option: null, age: 30, gender: 'female', smoker: false, upMinor: rp(1000 * JT), payTerm: '10', frequency: 'monthly' },
      appPremiumMinor: rp(600_000), officialPremiumMinor: rp(600_000), status: 'correct', resolvedAt: clock.now(), resolvedBy: superAdminUserId,
    });
    reportCount += 2;
  }
  if (well) {
    await reports.create({
      ...base, productId: well.productId, rateTableId: well.rateTableId, rateTableVersion: well.version, membershipId: input.budi,
      inputs: { variant: 'Konvensional', plan: 'Gold', option: 'Tanpa ownrisk', age: 42, gender: 'female', smoker: false, upMinor: null, payTerm: null, frequency: 'monthly' },
      appPremiumMinor: rp(2_663_000), officialPremiumMinor: rp(2_663_000), status: 'open',
    });
    reportCount += 1;
  }

  return {
    tables: count,
    rows: rowCount,
    reports: reportCount,
    guide: `  premium tables (package, agency-made — OD-498): ${count} files, ${rowCount} prices; Aktif off: ${OD_492_OFF.join(', ')}; `
      + `Laporan agen: ${reportCount} reports (2 open)`,
  };
}
