import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { quote } from '@/modules/product-data/premium-quote';
import { packageRowOf } from '@/modules/product-data/premium-import.service';
import { NO_PACKAGE_RULES, type PackageRules, type PackageSummary } from '@/modules/product-data/package-table';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { seedPremiumTablesFixture } from '../premium-tables-fixture';
import { seedRateTableFixture } from '../rate-table-fixture';

const col = (name: string) => mongoose.connection.db!.collection(name);
const oid = (id: string) => new mongoose.Types.ObjectId(id);
const PRU = '66f0000000000000000000c1';
const ROOT = '66f0000000000000000000e1';
const KPM = '66f0000000000000000000a1';
const rp = (rupiah: number) => rupiah * 100;
const JT = 1_000_000;

const CODES = [
  'PRUCINTA', 'PRUFUTURE', 'PRUHERITAGE_SYARIAH', 'PRUANUGERAH', 'PRUWELL_MEDICAL', 'PRUCRITICAL_AMANAH',
  'PRUCRITICAL_BENEFIT_88', 'PRUSMART_PLAN', 'PRULINK_GENERASI_BARU_PGB', 'PRULINK_SYARIAH_GENERASI_BARU_PSGB',
];
const NAMES: Record<string, string> = {
  PRUCINTA: 'PRUCinta', PRUFUTURE: 'PRUFuture', PRUHERITAGE_SYARIAH: 'PRUHeritage Syariah', PRUANUGERAH: 'PRUAnugerah',
  PRUWELL_MEDICAL: 'PRUWell Medical', PRUCRITICAL_AMANAH: 'PRUCritical Amanah', PRUCRITICAL_BENEFIT_88: 'PRUCritical Benefit 88',
};

/**
 * **P19.37-T2 AC-2, T4 AC-1 — the 26 November package's tables in the demo** (`premium-tables-fixture.ts`; ADR-0296 §7;
 * OD-492, OD-498): the seven files read and applied through the upload's own path with their notes' answers, every price
 * read (none refused), the sample versions before them turned off and kept, *Aktif* off for OD-492's three, *Laporan
 * agen*'s reports — and the numbers the stop motion quotes, calculated from them.
 */
describe('P19.37 the package premium tables, seeded', () => {
  const clock = new FixedClock(new Date('2026-11-29T03:00:00Z'));

  beforeAll(startMongo);
  afterAll(stopMongo);
  beforeEach(async () => {
    await clearCollections();
    await col('products').insertMany(CODES.map((code, i) => ({
      _id: new mongoose.Types.ObjectId(), companyId: PRU, code, name: NAMES[code] ?? code, channel: 'conventional', category: 'life',
      kind: 'base', currencies: ['IDR'], calcType: 'up_premium', lifecycle: 'active', deletedAt: null, version: 1, sortOrder: i,
      payTerms: [{ key: 'y10', label: '10 tahun', years: 10, toAge: null, single: false, maxEntryAge: 60, default: true }],
      entryAge: { min: 1, max: 60 },
    })));
  });

  const seed = () => seedPremiumTablesFixture({ clock, companyId: PRU, superAdminUserId: ROOT, kpmId: KPM, rina: 'mem-rina', budi: 'mem-budi' });
  const productId = async (code: string) => String((await col('products').findOne({ code }))!._id);

  /** The version in force for a product, its rows for an age, and the calculation. */
  async function price(code: string, req: Parameters<typeof quote>[1]) {
    const id = await productId(code);
    const table = await col('rateTables').findOne({ productId: id, format: 'package', activatedAt: { $ne: null } });
    const rows = await col('rateRows').find({ rateTableId: String(table!._id), deletedAt: null, age: req.age }).toArray();
    return quote({
      id: String(table!._id), version: table!.version, effectiveFrom: table!.effectiveFrom,
      summary: table!.packageSummary as PackageSummary, rules: (table!.packageRules as PackageRules) ?? NO_PACKAGE_RULES,
      rows: rows.map((r) => packageRowOf(r as never)),
    }, req);
  }

  it('P19.37-T2 AC-1, AC-2 reads every price of the seven files and applies each with its notes’ answers', async () => {
    const out = await seed();
    expect(out).toMatchObject({ tables: 7, rows: 1128 + 5460 + 4800 + 1110 + 4200 + 1200 + 120, reports: 3 });
    const versions = await col('rateTables').find({ format: 'package' }).toArray();
    expect(versions.every((v) => v.activatedAt !== null)).toBe(true);
    const kinds = Object.fromEntries(await Promise.all(versions.map(async (v) => {
      const p = await col('products').findOne({ _id: oid(v.productId) });
      return [p!.code, [(v.packageSummary as PackageSummary).kind, v.effectiveFrom]];
    })));
    expect(kinds).toEqual({
      PRUCINTA: ['up_options', '2026-11-26'], PRUFUTURE: ['up_options', '2026-11-26'], PRUHERITAGE_SYARIAH: ['up_options', '2026-11-26'],
      PRUANUGERAH: ['up_options', '2026-11-26'], PRUWELL_MEDICAL: ['plans', '2026-04-01'], PRUCRITICAL_AMANAH: ['plans', '2026-11-26'],
      PRUCRITICAL_BENEFIT_88: ['fixed_premium', '2026-11-26'],
    });
    const heritage = versions.find((v) => (v.packageSummary as PackageSummary).terms.includes('to60'));
    expect((heritage!.packageSummary as PackageSummary).terms).toEqual(['5', '10', '15', 'to60', 'to99']);
  });

  it('P19.37 calculates the stop motion’s numbers from the loaded tables', async () => {
    await seed();
    // PRUCinta, a man of 36, non-smoker, 500 jt: Rp 558.000 a month, Rp 6.138.000 a year; 10 th only.
    expect(await price('PRUCINTA', { age: 36, gender: 'male', smoker: false, upMinor: rp(500 * JT), frequency: 'monthly' }))
      .toMatchObject({ state: 'ok', premiumMinor: rp(558_000), annualPremiumMinor: rp(6_138_000), payTerm: '10' });
    // PRUWell Medical Gold, a woman of 42: the annual premium ÷ 11 a month.
    expect(await price('PRUWELL_MEDICAL', { variant: 'Konvensional', plan: 'Gold', option: 'Tanpa ownrisk', age: 42, gender: 'female', frequency: 'monthly' }))
      .toMatchObject({ state: 'ok', premiumMinor: rp(2_663_000) });
    // PRUAnugerah 2 M, 10 th, a man of 36: Rp 44.352.000 ÷ 11.
    expect(await price('PRUANUGERAH', { age: 36, gender: 'male', upMinor: rp(2000 * JT), payTerm: '10', frequency: 'monthly' }))
      .toMatchObject({ state: 'ok', premiumMinor: rp(4_032_000) });
    // PRUHeritage: tahunan only — Bulanan greyed.
    const heritage = await price('PRUHERITAGE_SYARIAH', { variant: 'Essential', age: 30, gender: 'male', smoker: false, upMinor: rp(1000 * JT), payTerm: 'to60', frequency: 'monthly' });
    expect(heritage).toMatchObject({ state: 'frequency_unavailable' });
    // PCB88: the fixed Rp 500.000 buys a woman of 36 Rp 159 jt; its Cara bayar not stated.
    expect(await price('PRUCRITICAL_BENEFIT_88', { age: 36, gender: 'female' }))
      .toMatchObject({ state: 'ok', premiumMinor: rp(500_000), upMinor: rp(159 * JT), frequency: null });
  });

  it('P19.37-T1 AC-2 turns OD-492’s three off, leaves the rest on; turns the sample versions off and keeps them', async () => {
    await seedRateTableFixture({ clock, companyId: PRU, superAdminUserId: ROOT });
    await seed();
    const off = await col('products').find({ offered: false }).toArray();
    expect(off.map((p) => p.code).sort()).toEqual(['PRULINK_GENERASI_BARU_PGB', 'PRULINK_SYARIAH_GENERASI_BARU_PSGB', 'PRUSMART_PLAN']);
    const pcb = await col('rateTables').find({ productId: await productId('PRUCRITICAL_BENEFIT_88') }).sort({ version: 1 }).toArray();
    expect(pcb.map((v) => [v.version, v.format ?? 'template', v.turnedOffAt !== null])).toEqual([[1, 'template', true], [2, 'template', true], [3, 'package', false]]);
  });

  it('P19.37-T3 AC-1 seeds Laporan agen: two open, one answered; and is written once', async () => {
    await seed();
    const reports = await col('premiumReports').find({}).toArray();
    expect(reports.map((r) => r.status).sort()).toEqual(['correct', 'open', 'open']);
    expect(reports.find((r) => r.membershipId === 'mem-rina')).toMatchObject({ appPremiumMinor: rp(558_000), officialPremiumMinor: rp(560_000) });
    expect((await seed()).tables).toBe(0);
    expect(await col('premiumReports').countDocuments()).toBe(3);
  });
});
