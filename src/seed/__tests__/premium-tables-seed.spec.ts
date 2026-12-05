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
  'PRUCINTA', 'PRUFUTURE', 'PRUHERITAGE_SYARIAH', 'PRUANUGERAH', 'PRUWELL_MEDICAL', 'PRUWELL_MEDICAL_SYARIAH', 'PRUCRITICAL_AMANAH',
  'PRUCRITICAL_BENEFIT_88', 'PRUSMART_PLAN', 'PRULINK_GENERASI_BARU_PGB', 'PRULINK_SYARIAH_GENERASI_BARU_PSGB',
];
const NAMES: Record<string, string> = {
  PRUCINTA: 'PRUCinta', PRUFUTURE: 'PRUFuture', PRUHERITAGE_SYARIAH: 'PRUHeritage Syariah', PRUANUGERAH: 'PRUAnugerah',
  PRUWELL_MEDICAL: 'PRUWell Medical', PRUWELL_MEDICAL_SYARIAH: 'PRUWell Medical Syariah', PRUCRITICAL_AMANAH: 'PRUCritical Amanah',
  PRUCRITICAL_BENEFIT_88: 'PRUCritical Benefit 88',
};

/**
 * **P19.42-T2 AC-2, AC-5 — the 2 December package's tables in the demo** (`premium-tables-fixture.ts`; ADR-0302 §4;
 * P19.37-T2 AC-2, T4 AC-1 before it; OD-492, OD-613–OD-615): the seven files read and applied through the upload's own
 * path with the tabel-premi README's answers, every price read (none refused), the sample versions before them turned
 * off and kept, PCB88 loaded and turned off, *Aktif* off for OD-492's three, *Laporan agen*'s reports — and the staging
 * check's numbers, calculated from them.
 */
describe('P19.42 the 2 Dec package premium tables, seeded', () => {
  const clock = new FixedClock(new Date('2026-12-04T03:00:00Z'));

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
    const table = await col('rateTables').findOne({ productId: id, format: 'package', activatedAt: { $ne: null }, turnedOffAt: null });
    const rows = await col('rateRows').find({ rateTableId: String(table!._id), deletedAt: null, age: req.age }).toArray();
    return quote({
      id: String(table!._id), version: table!.version, effectiveFrom: table!.effectiveFrom,
      summary: table!.packageSummary as PackageSummary, rules: (table!.packageRules as PackageRules) ?? NO_PACKAGE_RULES,
      rows: rows.map((r) => packageRowOf(r as never)),
    }, req);
  }

  it('P19.42-T2 AC-2 reads every price of the seven 2 Dec files and applies each with the README’s answers, from 2 December', async () => {
    const out = await seed();
    expect(out).toMatchObject({ tables: 7, rows: 5460 + 1110 + 1128 + 2100 + 2100 + 1200 + 4800, reports: 3 });
    const versions = await col('rateTables').find({ format: 'package', turnedOffAt: null }).toArray();
    expect(versions.every((v) => v.activatedAt !== null)).toBe(true);
    const kinds = Object.fromEntries(await Promise.all(versions.map(async (v) => {
      const p = await col('products').findOne({ _id: oid(v.productId) });
      return [p!.code, [(v.packageSummary as PackageSummary).kind, v.effectiveFrom]];
    })));
    expect(kinds).toEqual({
      PRUCINTA: ['up_options', '2026-12-02'], PRUFUTURE: ['up_options', '2026-12-02'], PRUHERITAGE_SYARIAH: ['up_options', '2026-12-02'],
      PRUANUGERAH: ['up_options', '2026-12-02'], PRUWELL_MEDICAL: ['plans', '2026-12-02'], PRUWELL_MEDICAL_SYARIAH: ['plans', '2026-12-02'],
      PRUCRITICAL_AMANAH: ['plans', '2026-12-02'],
    });
    const heritage = versions.find((v) => (v.packageSummary as PackageSummary).terms.includes('to60'));
    expect((heritage!.packageSummary as PackageSummary).terms).toEqual(['5', '10', '15', 'to60', 'to99']);
    // Two products, not a Jenis: each PRUWell file carries one variant.
    for (const [code, variant] of [['PRUWELL_MEDICAL', 'Konvensional'], ['PRUWELL_MEDICAL_SYARIAH', 'Syariah']]) {
      const id = await productId(code);
      const held = versions.find((x) => x.productId === id)!;
      expect([code, (held.packageSummary as PackageSummary).variants]).toEqual([code, [variant]]);
    }
  });

  it('P19.42-T2 AC-5 Check after loading, automated against the seed: the staging check’s rows, ÷ 11 rounded, 3/6 bulan and outside the table', async () => {
    await seed();
    const rina = { age: 36, gender: 'male' as const, smoker: false };
    expect(await price('PRUFUTURE', { ...rina, variant: 'Basic', upMinor: rp(1000 * JT), payTerm: '5', frequency: 'monthly' }))
      .toMatchObject({ state: 'ok', premiumMinor: rp(1_796_000) });
    expect(await price('PRUCINTA', { ...rina, upMinor: rp(500 * JT), frequency: 'monthly' }))
      .toMatchObject({ state: 'ok', premiumMinor: rp(558_000), annualPremiumMinor: rp(6_138_000), payTerm: '10' });
    expect(await price('PRUHERITAGE_SYARIAH', { ...rina, variant: 'Essential', upMinor: rp(1000 * JT), payTerm: 'to99', frequency: 'monthly' }))
      .toMatchObject({ state: 'ok', premiumMinor: rp(505_000) });
    expect(await price('PRUWELL_MEDICAL', { ...rina, plan: 'Gold', option: 'Dengan ownrisk', frequency: 'monthly' }))
      .toMatchObject({ state: 'ok', premiumMinor: rp(1_483_000) });
    expect(await price('PRUWELL_MEDICAL_SYARIAH', { ...rina, plan: 'Gold', option: 'Dengan ownrisk', frequency: 'annual' }))
      .toMatchObject({ state: 'ok', payTerm: null, choices: { payTerms: [] } });
    expect(await price('PRUANUGERAH', { ...rina, upMinor: rp(1000 * JT), payTerm: '10', frequency: 'quarterly' }))
      .toMatchObject({ state: 'frequency_unavailable', premiumMinor: null });
    expect(await price('PRUCINTA', { age: 25, gender: 'female', smoker: false, upMinor: rp(250 * JT), frequency: 'annual' }))
      .toMatchObject({ state: 'combination_missing', premiumMinor: null });
  });

  it('P19.42-T2 AC-2 turns OD-492’s three off; turns the sample versions off and keeps them; PCB88 loaded, then off and kept (OD-615)', async () => {
    await seedRateTableFixture({ clock, companyId: PRU, superAdminUserId: ROOT });
    await seed();
    const off = await col('products').find({ offered: false }).toArray();
    expect(off.map((p) => p.code).sort()).toEqual(['PRULINK_GENERASI_BARU_PGB', 'PRULINK_SYARIAH_GENERASI_BARU_PSGB', 'PRUSMART_PLAN']);
    const pcb = await col('rateTables').find({ productId: await productId('PRUCRITICAL_BENEFIT_88') }).sort({ version: 1 }).toArray();
    expect(pcb.map((v) => [v.version, v.format ?? 'template', v.turnedOffAt !== null])).toEqual([[1, 'template', true], [2, 'template', true], [3, 'package', true]]);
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
