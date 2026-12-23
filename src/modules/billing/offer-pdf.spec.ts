import { breakdownLines, offerDocument, offerFileName, percentText, policies } from './offer-pdf';
import { priceOffer } from './price-offer';

/** Every string a document definition holds, flattened, so its words can be read without rendering it. */
function words(node: unknown): string[] {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(words);
  if (node && typeof node === 'object') return Object.values(node as Record<string, unknown>).flatMap(words);
  return [];
}

/** The spec's worked example: 22 leaders and 60 agents, Tahunan, Diskon 12,2%. */
const EXAMPLE = priceOffer({ leaders: 22, agents: 60, plan: 'annual', discount: { type: 'percent', percent: 12.2 } });

describe('the offer’s PDF (ADR-0279 §7; Pricing Simple, 17 Dec 2026)', () => {
  it('Balik modal writes one decimal below ten policies and a whole number from ten', () => {
    expect([policies(80), policies(7), policies(9), policies(110), policies(105), policies(0)])
      .toEqual(['8,0', '0,7', '0,9', '11', '11', '0,0']);
  });

  it('a percent is written with a decimal comma only when it has one', () => {
    expect([percentText(122), percentText(50), percentText(1000), percentText(143)]).toEqual(['12,2%', '5%', '100%', '14,3%']);
  });

  it('the breakdown reads as the result card: Harga → Diskon dari AgencyBoost → Hemat tahunan 5%, nothing struck', () => {
    expect(breakdownLines(EXAMPLE)).toEqual([
      { label: 'Harga (22 leader × Rp 350.000 × 12 bulan)', value: 'Rp 92.400.000' },
      { label: 'Diskon dari AgencyBoost 12,2%', value: 'Rp 11.272.800', minus: true },
      { label: 'Hemat tahunan 5%', value: 'Rp 4.056.360', minus: true },
    ]);
  });

  it('a Diskon too small for a percent (Rp 40.000 on 22 leaders, a year) is named without 0%, on the line and the pill', () => {
    const tiny = priceOffer({ leaders: 22, agents: null, plan: 'annual', discount: { type: 'amount', amountMinor: 4_000_000 } });
    expect(tiny.discountTenths).toBe(0);
    expect(breakdownLines(tiny)[1]).toEqual({ label: 'Diskon dari AgencyBoost', value: 'Rp 40.000', minus: true });
    const text = words(offerDocument({
      pricing: tiny, kpmName: 'Kelapa Gading Branch', companyName: null, startDate: '2026-11-20', endDate: '2027-11-19',
      note: null, today: '2026-12-17', whatsappNumber: null,
    }));
    expect(text.some((w) => /0%/.test(w) && /Diskon/.test(w))).toBe(false);
    expect(text.some((w) => w.trim() === 'Diskon')).toBe(true);
  });

  it('without a Diskon on 6 bulan the breakdown is the Harga alone', () => {
    const plain = priceOffer({ leaders: 11, agents: null, plan: 'six_months', discount: null });
    expect(breakdownLines(plain)).toEqual([{ label: 'Harga (11 leader × Rp 350.000 × 6 bulan)', value: 'Rp 23.100.000' }]);
  });

  it('the document carries the price and its Diskon, the total, the tiles, the details, Balik modal and the number', () => {
    const doc = offerDocument({
      pricing: EXAMPLE, kpmName: 'Kelapa Gading Branch', companyName: 'Prudential', startDate: '2026-11-20',
      endDate: '2027-11-19', note: 'Komitmen 1 tahun', today: '2026-12-17', whatsappNumber: '0811 2000 300',
    });
    const text = words(doc.content).join(' | ');
    for (const expected of [
      'Penawaran Langganan', 'Kelapa Gading Branch', ' · Prudential', ' · 22 leader', 'Rp 350.000', '  / leader / bulan',
      '    Diskon 12,2%', 'Total 1 tahun', 'Rp 77.070.840', 'Rp 6.422.570', 'Rp 291.900', 'per leader / bulan',
      'Rp 9.700', 'Rp 3.600', 'Rincian langganan', 'Tahunan', '20 Nov 2026 – 19 Nov 2027', '22 leader',
      '60 agent · gratis', 'Komitmen 1 tahun', '9,6 polis / tahun  ·  0,8 polis / bulan', 'Rp 8 jt', 'Sudah termasuk',
      'Proposal dan Financial Needs Analysis di HP',
    ]) expect(text).toContain(expected);
    expect(text).not.toMatch(/Rekomendasi|Harga normal|Hemat Rp/);
    const footer = (doc.footer as (current: number, count: number) => unknown)(1, 1);
    expect(words(footer).join(' ')).toContain('AgencyBoost · agencyboost.id · WhatsApp 0811 2000 300');
  });

  it('without agents, a Diskon, a number or a note the PDF says nothing of them', () => {
    const plain = priceOffer({ leaders: 11, agents: null, plan: 'six_months', discount: null });
    const doc = offerDocument({
      pricing: plain, kpmName: 'Serpong Branch', companyName: null, startDate: '2026-11-20', endDate: '2027-05-19',
      note: null, today: '2026-11-20', whatsappNumber: null,
    });
    const text = words(doc.content).join(' | ');
    for (const absent of ['agent / hari', 'Catatan', 'Diskon', 'Hemat tahunan', 'agent · gratis']) expect(text).not.toContain(absent);
    expect(text).toContain('2,9 polis / 6 bulan');
    expect(words((doc.footer as (c: number, n: number) => unknown)(1, 1)).join(' ')).not.toContain('WhatsApp');
  });

  it('names the file for the KPM and the day', () => {
    expect(offerFileName('BSD City Branch', '2026-11-20').name).toBe('Penawaran-BSD-City-Branch-2026-11-20.pdf');
  });
});
