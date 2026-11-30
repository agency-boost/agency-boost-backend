import mongoose from 'mongoose';
import { FixedClock } from '@/common/clock/clock.port';
import { clearCollections, startMongo, stopMongo } from '../../../test/mongo';
import { seedPremiumTablesFixture } from '../premium-tables-fixture';
import { seedProposalFlowFixture } from '../proposal-flow-fixture';

const col = (name: string) => mongoose.connection.db!.collection(name);
const PRU = '66f0000000000000000000c1';
const ROOT = '66f0000000000000000000e1';
const KPM = '66f0000000000000000000a1';
const RINA = 'mem-rina';
const rp = (rupiah: number) => rupiah * 100;

const CODES = ['PRUCINTA', 'PRUFUTURE', 'PRUHERITAGE_SYARIAH', 'PRUANUGERAH', 'PRUWELL_MEDICAL', 'PRUCRITICAL_AMANAH', 'PRUCRITICAL_BENEFIT_88'];
const NAMES: Record<string, string> = {
  PRUCINTA: 'PRUCinta', PRUFUTURE: 'PRUFuture', PRUHERITAGE_SYARIAH: 'PRUHeritage Syariah', PRUANUGERAH: 'PRUAnugerah',
  PRUWELL_MEDICAL: 'PRUWell Medical', PRUCRITICAL_AMANAH: 'PRUCritical Amanah', PRUCRITICAL_BENEFIT_88: 'PRUCritical Benefit 88',
};

/**
 * **P19.38-T4 AC-1 — Rina's proposals through the three steps** (`proposal-flow-fixture.ts`; ADR-0297): BUDI CONTOH, a
 * *Draf* at ③ (Case 8), a *Terkirim* one, and one from Simulasi premi for a child (Case 2b) — each priced by the package
 * table in force, the numbers the stop motion quotes; written once.
 */
describe('P19.38 the proposal flow, seeded', () => {
  const clock = new FixedClock(new Date('2026-11-29T03:00:00Z'));

  beforeAll(startMongo);
  afterAll(stopMongo);
  beforeEach(async () => {
    await clearCollections();
    await col('products').insertMany(CODES.map((code, i) => ({
      _id: new mongoose.Types.ObjectId(), companyId: PRU, code, name: NAMES[code], channel: 'conventional', category: 'life',
      kind: 'base', currencies: ['IDR'], calcType: 'up_premium', lifecycle: 'active', deletedAt: null, version: 1, sortOrder: i,
      offered: true, proposalFields: [], payTerms: [], frequencies: [],
    })));
    await col('leads').insertMany(['Ibu Kartika Dewanti', 'Pak Surya Dharma'].map((name) => ({
      kpmId: KPM, ownerMembershipId: RINA, name, type: 'sales', deletedAt: null,
    })));
    await seedPremiumTablesFixture({ clock, companyId: PRU, superAdminUserId: ROOT, kpmId: KPM, rina: RINA, budi: 'mem-budi' });
  });

  const seed = () => seedProposalFlowFixture({ clock, companyId: PRU, kpm0417: KPM, rina: RINA });

  it('P19.38-T4 AC-1 writes BUDI CONTOH and three proposals, each priced from its table, once', async () => {
    expect(await seed()).toMatchObject({ leads: 1, proposals: 3 });
    const budi = await col('leads').findOne({ name: 'Budi Contoh' });
    expect(budi).toMatchObject({ type: 'sales', ownerMembershipId: RINA, contact: { phone: '+6281234567890' }, nextActionDate: null });

    const rows = await col('proposals').find({ kpmId: KPM, ownerMembershipId: RINA }).toArray();
    const byLead = new Map(await Promise.all(rows.map(async (p) => {
      const lead = await col('leads').findOne({ _id: new mongoose.Types.ObjectId(p.leadId as string) });
      return [lead!.name as string, p] as const;
    })));

    // Case 8 (and Case 1's prefill): a draft at ③, the stop motion's Rp 558.000 a month.
    const draft = byLead.get('Budi Contoh')!;
    expect(draft).toMatchObject({ status: 'draft', sentAt: null, insured: { relation: 'client', age: 36, gender: 'male', smoker: false } });
    expect(draft.items[0]).toMatchObject({ premium: { amountMinor: rp(558_000) }, payFrequency: 'monthly', payTerm: '10' });
    expect(draft.items[0].quote).toMatchObject({ state: 'ok', table: { effectiveFrom: '2026-11-26' } });

    // Terkirim: finished and sent, the stop motion's Rp 2.663.000 for a woman of 42 on Gold.
    const sent = byLead.get('Ibu Kartika Dewanti')!;
    expect(sent).toMatchObject({ status: 'done' });
    expect(sent.sentAt).toBeInstanceOf(Date);
    expect(sent.items[0]).toMatchObject({ premium: { amountMinor: rp(2_663_000) }, payFrequency: 'monthly' });

    // Case 2b: the lead the policy holder, the child insured; priced for ALYA.
    const child = byLead.get('Pak Surya Dharma')!;
    expect(child).toMatchObject({ insured: { relation: 'child', name: 'ALYA', age: 8, gender: 'female' }, client: { name: 'Pak Surya Dharma', age: null } });
    expect(child.items[0]).toMatchObject({ insured: { relation: 'child', name: 'ALYA', age: 8 }, payFrequency: 'annual', payTerm: '10' });
    expect(child.items[0].quote.state).toBe('ok');

    expect(await seed()).toMatchObject({ leads: 0, proposals: 0 });
  });
});
