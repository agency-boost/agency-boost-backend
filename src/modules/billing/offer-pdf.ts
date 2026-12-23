import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import { formatDate, formatRupiah } from '@/common/format/format';
import { BILLING_ANNUAL_DISCOUNT_PCT, BILLING_BREAK_EVEN } from '@/domain/constants';
import { PDF_FONTS, proposalFileName } from '@/modules/proposals/proposal-pdf.layout';
import type { OfferPricing } from './price-offer';

/**
 * **The offer's PDF** (*Buat PDF*; P19.23-T5 AC-2; ADR-0279 §7): one A4 page in Bahasa Indonesia — the words the Owner
 * reads — built in memory from the server's figures and never kept. **The order is the client's sample of 17 December
 * 2026** (*Pricing Simple*, `pdf/penawaran-contoh`): *Rp 350.000 / leader / bulan* and the Diskon pill → the breakdown →
 * Total → the tiles → *Rincian langganan* → *Balik modal* → *Sudah termasuk*. Nothing is struck through, and **the
 * recommended Diskon is never on it**. Drawn with the proposal's own fonts and renderer
 * (`renderPdf`, ADR-0222 §3), so no other file is reachable while it is made.
 *
 * Every sum is the server's (`priceOffer`); every money figure goes through the shared formatter, *Rp 64.125.000*, and
 * every date through the shared date, *20 Nov 2026*. The colours are the product's tokens, in the hex a PDF takes.
 */

/** `--color-navy`, `--color-amber-ink`, `--color-success`, `--color-muted`: the tokens, for a PDF that reads no CSS. */
const INK = { navy: '#1b2b4b', amber: '#a85e1b', success: '#3b6d11', muted: '#5f5e5a', line: '#e4e2dc', tint: '#fdf1e6' } as const;

/** What the PDF needs beyond the figures: who it is for, the dates, the note, today and the platform's number. */
export interface OfferPdfModel {
  pricing: OfferPricing;
  kpmName: string;
  companyName: string | null;
  startDate: string;
  endDate: string;
  note: string | null;
  /** The office's today, the day the offer is dated. */
  today: string;
  /** *Nomor WhatsApp pengirim* (Pengaturan platform), or `null` when none is set. */
  whatsappNumber: string | null;
}

const rp = (minor: number) => formatRupiah(minor, 'id');

/** Tenths of a policy as the calculator writes them: one decimal below ten, a whole number from ten (*8,0*, *11*). */
export function policies(tenths: number): string {
  if (tenths >= 100) return String(Math.floor((tenths + 5) / 10));
  return `${Math.floor(tenths / 10)},${tenths % 10}`;
}

/** Tenths of a percent as the card writes them: *12,2%*, *5%*. */
export function percentText(tenths: number): string {
  return tenths % 10 === 0 ? `${tenths / 10}%` : `${Math.floor(tenths / 10)},${tenths % 10}%`;
}

/**
 * *Diskon dari AgencyBoost 12,2%*, or the words alone when the Diskon rounds to 0% (an amount below 0,05% of the
 * Harga): never *0%* beside a Diskon that is there.
 */
export function discountLabel(words: string, tenths: number): string {
  return tenths > 0 ? `${words} ${percentText(tenths)}` : words;
}

/** The breakdown's lines, as the result card draws them: Harga → Diskon dari AgencyBoost → Hemat tahunan 5%. */
export function breakdownLines(p: OfferPricing): { label: string; value: string; minus?: boolean }[] {
  const lines: { label: string; value: string; minus?: boolean }[] = [
    { label: `Harga (${p.leaders} leader × ${rp(p.priceMinor)} × ${p.months} bulan)`, value: rp(p.grossMinor) },
  ];
  if (p.discountMinor > 0) {
    lines.push({ label: discountLabel('Diskon dari AgencyBoost', p.discountTenths), value: rp(p.discountMinor), minus: true });
  }
  if (p.annualDiscountMinor > 0) {
    lines.push({ label: `Hemat tahunan ${BILLING_ANNUAL_DISCOUNT_PCT}%`, value: rp(p.annualDiscountMinor), minus: true });
  }
  return lines;
}

/** *Sudah termasuk*: what every subscription carries, as the client's sample lists it. */
export const OFFER_INCLUDES = [
  'Dashboard KPM, unit dan agent',
  'Target dan coaching per leader',
  'Training dan jalur karier',
  'Proposal dan Financial Needs Analysis di HP',
  'Laporan KPM bulanan (PDF)',
  'Pendampingan setup oleh tim AgencyBoost',
] as const;

/** The file's name: `Penawaran-{KPM}-{tanggal}.pdf`, ASCII and UTF-8, as the proposal names its own. */
export function offerFileName(kpmName: string, today: string): { name: string; ascii: string } {
  const named = proposalFileName(kpmName, today);
  return { name: named.name.replace(/^Proposal-/, 'Penawaran-'), ascii: named.ascii.replace(/^Proposal-/, 'Penawaran-') };
}

type Margin = [number, number, number, number];

/** **The document** — pure, so its words are tested without rendering a file. */
export function offerDocument(model: OfferPdfModel): TDocumentDefinitions {
  const { pricing: p } = model;
  const annual = p.plan === 'annual';
  const income = p.breakEven.incomePerPolicyMinor;
  const b = BILLING_BREAK_EVEN;
  const juta = (minor: number) => `Rp ${String(minor / 100 / 1_000_000).replace('.', ',')} jt`;

  const tiles: [string, string][] = [
    [rp(p.perMonthMinor), 'per bulan'],
    [rp(p.perLeaderPerMonthMinor), 'per leader / bulan'],
    [rp(p.perLeaderPerDayMinor), 'per leader / hari'],
    ...(p.perAgentPerDayMinor !== null ? [[rp(p.perAgentPerDayMinor), 'per agent / hari'] as [string, string]] : []),
  ];

  const facts: [string, string][] = [
    ['Periode', annual ? 'Tahunan' : '6 bulan'],
    ['Mulai – berakhir', `${formatDate(model.startDate, 'id')} – ${formatDate(model.endDate, 'id')}`],
    ['Leader dibayar', `${p.leaders} leader`],
    ...(p.agents ? [['Agent', `${p.agents} agent · gratis`] as [string, string]] : []),
    ...(model.note ? [['Catatan', model.note] as [string, string]] : []),
  ];

  const content: Content[] = [
    {
      columns: [
        { text: 'AgencyBoost', style: 'brand' },
        { text: [{ text: 'Tanggal  ', color: INK.muted }, { text: formatDate(model.today, 'id'), bold: true }], alignment: 'right', margin: [0, 4, 0, 0] },
      ],
      margin: [0, 0, 0, 12],
    },
    { text: 'Penawaran Langganan', style: 'title' },
    {
      text: [
        { text: 'Untuk  ', color: INK.muted },
        { text: model.kpmName, bold: true },
        ...(model.companyName ? [` · ${model.companyName}`] : []),
        ` · ${p.leaders} leader`,
      ],
      margin: [0, 2, 0, 14],
    },
    {
      table: {
        widths: ['*'],
        body: [[{
          stack: [
            { text: 'Harga', color: INK.muted, fontSize: 10, bold: true },
            {
              text: [
                { text: rp(p.priceMinor), fontSize: 24, bold: true, color: INK.navy },
                { text: '  / leader / bulan', color: INK.muted },
                ...(p.discountMinor > 0 ? [{ text: `    ${discountLabel('Diskon', p.discountTenths)}`, bold: true, color: INK.amber }] : []),
              ],
              margin: [0, 2, 0, 2],
            },
            { text: 'Agent di bawah leader tidak ditagih.', fontSize: 9, color: INK.muted },
          ],
          margin: [10, 10, 10, 10],
        }]],
      },
      layout: { hLineColor: INK.line, vLineColor: INK.line },
      margin: [0, 0, 0, 12],
    },
    {
      table: {
        widths: ['*', 'auto'],
        body: [
          ...breakdownLines(p).map((line) => [
            { text: line.label, color: line.minus ? INK.success : INK.navy },
            { text: `${line.minus ? '− ' : ''}${line.value}`, alignment: 'right' as const, color: line.minus ? INK.success : INK.navy, bold: true },
          ]),
          [
            { text: `Total ${annual ? '1 tahun' : '6 bulan'}`, bold: true, fontSize: 13, margin: [0, 4, 0, 0] as Margin },
            { text: rp(p.totalMinor), bold: true, fontSize: 18, alignment: 'right' as const, color: INK.amber },
          ],
        ],
      },
      layout: { hLineColor: INK.line, vLineWidth: () => 0 },
      margin: [0, 0, 0, 10],
    },
    {
      table: {
        widths: tiles.map(() => '*'),
        body: [tiles.map(([value, label]) => ({
          stack: [{ text: value, bold: true, color: INK.amber, fontSize: 12 }, { text: label, color: INK.muted, fontSize: 9 }],
          margin: [6, 6, 6, 6],
        }))],
      },
      layout: { hLineColor: INK.line, vLineColor: INK.line },
      margin: [0, 0, 0, 12],
    },
    { text: 'Rincian langganan', style: 'section' },
    {
      table: { widths: [150, '*'], body: facts.map(([label, value]) => [{ text: label, color: INK.muted }, { text: value, bold: true }]) },
      layout: 'noBorders',
      margin: [0, 0, 0, 12],
    },
    {
      table: {
        widths: ['*'],
        body: [[{
          stack: [
            { text: 'BALIK MODAL JIKA KPM JUAL TAMBAHAN', bold: true, color: INK.amber, fontSize: 10 },
            {
              text: `${policies(p.breakEven.policiesPerPeriodTenths)} polis / ${annual ? 'tahun' : '6 bulan'}  ·  ${policies(p.breakEven.policiesPerMonthTenths)} polis / bulan`,
              bold: true, fontSize: 13, margin: [0, 4, 0, 4],
            },
            {
              text: [
                `1 polis APE ${juta(b.POLICY_APE_MINOR)} = `,
                { text: juta(income), bold: true },
                ` untuk KPM (komisi ${b.COMMISSION_PCT}% + overriding ${b.OVERRIDING_PCT}% + bonus ${b.BONUS_PCT}%).`,
              ],
              fontSize: 9, color: INK.muted,
            },
          ],
          fillColor: INK.tint,
          margin: [8, 8, 8, 8],
        }]],
      },
      layout: 'noBorders',
      margin: [0, 0, 0, 12],
    },
    { text: 'Sudah termasuk', style: 'section' },
    {
      // Two columns, so the page stays one A4 page.
      columns: [
        { ul: OFFER_INCLUDES.slice(0, 3) as unknown as string[] },
        { ul: OFFER_INCLUDES.slice(3) as unknown as string[] },
      ],
      columnGap: 12,
      margin: [0, 0, 0, 10],
    },
    { text: 'Harga dalam Rupiah. Tagihan dibayar di awal periode.', fontSize: 9, color: INK.muted },
  ];

  return {
    pageSize: 'A4',
    pageMargins: [48, 36, 48, 48],
    info: { title: `Penawaran Langganan AgencyBoost · ${model.kpmName}` },
    defaultStyle: { font: PDF_FONTS.REGULAR, fontSize: 10.5, color: INK.navy, lineHeight: 1.2 },
    styles: {
      brand: { font: PDF_FONTS.SEMIBOLD, fontSize: 14, bold: true },
      title: { font: PDF_FONTS.SEMIBOLD, fontSize: 18, bold: true },
      section: { fontSize: 11, bold: true, margin: [0, 0, 0, 4] as Margin },
    },
    content,
    footer: (current: number, count: number) => ({
      columns: [
        {
          text: model.whatsappNumber ? `AgencyBoost · agencyboost.id · WhatsApp ${model.whatsappNumber}` : 'AgencyBoost · agencyboost.id',
          fontSize: 9, color: INK.muted,
        },
        { text: `hal. ${current} / ${count}`, alignment: 'right', fontSize: 9, color: INK.muted },
      ],
      margin: [48, 12, 48, 0],
    }),
  };
}
