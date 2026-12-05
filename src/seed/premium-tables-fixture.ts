import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import mongoose, { type Model } from 'mongoose';
import type { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { AuditLog, AuditLogSchema } from '@/modules/audit/audit-log.schema';
import { AuditService } from '@/modules/audit/audit.service';
import { PACKAGE_2026_11_26 } from '@/modules/product-data/package-2026-11-26';
import { loadPackageFile, PACKAGE_2026_12_02, packageFile } from '@/modules/product-data/package-2026-12-02';
import { PremiumImportService } from '@/modules/product-data/premium-import.service';
import { PremiumReport, PremiumReportSchema } from '@/modules/product-data/premium-report.schema';
import { RateRow, RateRowSchema, RateTable, RateTableSchema } from '@/modules/product-data/rate-table.schema';
import { RateTableService } from '@/modules/product-data/rate-table.service';
import { OD_492_OFF } from '@/migrations/0083-product-aktif';
import { Product, ProductSchema } from '@/modules/products/product.schema';
import { User, UserSchema } from '@/modules/users/user.schema';

/**
 * **The 2 December package's seven premium tables, the product page's states, and *Laporan agen*** (P19.37-T2 AC-2, T4
 * AC-1; *since P19.42-T2 AC-2, ADR-0302 §4:* the 2 Dec files in place of the 26 Nov ones; OD-492, OD-613–OD-615).
 * **Agency-made tables** (the package's notes) — on the demo, on staging through the dialog, and on production by
 * migration 0085 (ADR-0301 §6).
 *
 * **Through the very path of an upload**: each file goes through `loadPackageFile` — `PremiumImportService.preview`, its
 * price count and its questions checked against the tabel-premi README's table, then `.apply` with exactly those answers
 * (`package-2026-12-02.ts`) — as the Super Admin's *Unggah → Terapkan* would, and as migration 0085 does.
 *
 * | What | Who to sign in as, and what they see |
 * |---|---|
 * | **Seven files, seven tables** — PRUFuture, PRUAnugerah, PRUCinta, **PRUWell Medical** (`pruwell-medical-konvensional.csv`) and **PRUWell Medical Syariah** (`pruwell-medical-syariah.csv`, a product of its own, no *Jenis*), PRUCritical Amanah, PRUHeritage Syariah — each a package version in force from 2 December 2026, *Bulanan* ÷ 11 (PRUCinta's printed), *3 · 6 bulan* empty; the sample versions before them turned off and kept | `superadmin@agencyboost.test`: *Perusahaan* → *Prudential* → *Produk*: *Tabel premi* dated on all seven; a product → *1 · Tabel premi* → *Uji coba* |
 * | **PCB88 waits (OD-615)**: 19.37's version of `pcb88.csv` loaded and **turned off, kept**, its samples off too — *Belum ada tabel premi* for the Super Admin, **hidden from Rina** with the 24 other products that have no table (OD-616) | the Super Admin's *Produk*; `rina@kpm0417.test`'s *Pilih produk* lists only the seven |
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
  // *Berlaku mulai* 2 December 2026 (OD-614) — or the run's own day, should its clock stand before it, so the demo's
  // tables are in force on the day it is seeded.
  const today = rateTables.today();
  const offSamples = (productId: string) => tables.updateMany(
    // The sample versions before it (`rate-table-fixture.ts`) are turned off — kept, as every version is.
    { companyId, productId, format: { $ne: 'package' }, activatedAt: { $ne: null }, turnedOffAt: null, deletedAt: null },
    { $set: { turnedOffAt: clock.now(), turnedOffBy: superAdminUserId } },
  ).exec();
  for (const entry of PACKAGE_2026_12_02) {
    const product = await products.findOne({ companyId, code: entry.productCode, deletedAt: null }).lean().exec();
    if (!product) continue;
    const productId = String(product._id);
    await offSamples(productId);
    const applied = await loadPackageFile({
      ctx, imports, rateTables, companyId, productId, entry, buffer: packageFile(entry),
      effectiveFrom: entry.effectiveFrom <= today ? entry.effectiveFrom : today,
    });
    loaded.set(entry.productCode, { productId, rateTableId: applied.rateTableId, version: applied.version });
    count += 1;
    rowCount += applied.prices;
  }

  // OD-615: PCB88 waits on the owner — 19.37's version loaded as it was, then turned off and kept, its samples off too.
  const pcb88 = PACKAGE_2026_11_26.find((e) => e.productCode === 'PRUCRITICAL_BENEFIT_88')!;
  const pcb = await products.findOne({ companyId, code: pcb88.productCode, deletedAt: null }).lean().exec();
  if (pcb) {
    const productId = String(pcb._id);
    await offSamples(productId);
    const buffer = readFileSync(join(FILES, pcb88.file));
    const preview = await imports.preview(ctx, companyId, productId, { buffer, originalname: pcb88.file, size: buffer.length }, {
      effectiveFrom: pcb88.effectiveFrom <= today ? pcb88.effectiveFrom : today,
    });
    const applied = await imports.apply(ctx, companyId, preview.rateTableId, pcb88.answers);
    await rateTables.turnOff(ctx, companyId, applied.id);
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
    guide: `  premium tables (package, 2 Dec — ADR-0302): ${count} files, ${rowCount} prices, Berlaku 2 Des 2026; PCB88 off (OD-615); `
      + `Aktif off: ${OD_492_OFF.join(', ')}; Laporan agen: ${reportCount} reports (2 open)`,
  };
}
