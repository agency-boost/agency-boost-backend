import type { Content, ContentTable, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { FNA, FNA_TANGGA, type FnaPatokan, type FnaTangga } from '@/domain/constants/fna';
import { PDF_FONTS } from '@/modules/proposals/proposal-pdf.layout';
import type { FnaAnalysis, FnaAnswers, FnaGoalView, FnaTone } from './fna.formulas';
import {
  ASSET_WORDS, clip, dayWords, goalName, jt, LAYER_LETTER, LAYER_WORDS, listWords, num, rp, TANGGA_WORDS,
} from './fna-words';

/**
 * **The Financial Needs Analysis' PDF: always exactly three A4 pages** (P19.39-T3 AC-2; ADR-0298 §7; R8 *PDF (owner 27
 * Nov, redone)* and *"PDF must ALWAYS be exactly 3 A4 pages"*; mockup `pdf-fna-hasil-2026-11-27.html`).
 *
 * - **Page 1 *Ringkasan***: the header, the client strip, the ladder with *FOKUS SEKARANG*, 0 Alur uang's strip, the
 *   Temuan table with the amounts in every cell, *Sudah baik*, Alur uang's bars and table with ▲▼, the Strategi table.
 * - **Page 2 *Langkah berikutnya***: one block per langkah — why, three options with + / −, the saran; Proteksi with the
 *   segitiga and the company's product and premium per layer; the note that products are examples and premiums
 *   estimates.
 * - **Page 3 *Kalkulator alokasi***: the base numbers, the table per tangga with its settings, *Dibagi* and *Kebutuhan
 *   belum tertutup*, the income each tangga needs, the *Catatan*, the signature lines and the agent.
 * - **KPM name only**: the brand and the office, never the insurer's logo.
 * - **The overflow rules** (R8): at most three goals in a table (the top three by monthly need, then *"+n tujuan lain,
 *   total Rp x jt / bln"*); three options a langkah; a cell's text cut to two lines (`clip`); and if a page still
 *   overflows, **the padding first, then the font**, never below 10,5 px (`FNA_DENSITIES`), the saran, the footer and
 *   the signatures always kept. The builder lays each page out alone at each density, most room first, and keeps for
 *   each the first that fits one page — so a short page is not shrunk for a long one.
 */

export interface FnaPdfModel {
  kpmName: string;
  /** The office's day, `YYYY-MM-DD`. */
  day: string;
  clientName: string;
  agent: { name: string | null; phone: string | null };
  answers: FnaAnswers;
  analysis: FnaAnalysis;
  patokan: FnaPatokan;
  /** An education product of the company's offered catalogue, for Tujuan's saran; `null` where none. */
  educationProduct: string | null;
}

/** **A page's density**: the body and small sizes in points, a cell's padding, the gap between blocks. */
export interface FnaDensity { font: number; small: number; pad: number; gap: number }

/** **Most room first.** The last: padding 4 px (3 pt) and 10,5 px (7,9 pt) — R8's floor. */
export const FNA_DENSITIES: readonly FnaDensity[] = [
  { font: 9, small: 8, pad: 4.5, gap: 9 },
  { font: 9, small: 8, pad: 3, gap: 6 },
  { font: 8.5, small: 7.9, pad: 3, gap: 5 },
  { font: 7.9, small: 7.9, pad: 3, gap: 4 },
];

/** The mockup's colours (`:root`): a file has no stylesheet, so they are named once here. */
export const FNA_PDF_COLOURS = {
  navy: '#1B2B4B', orange: '#E8873A', orangeTint: '#FDF1E6', ink: '#1E2230', grey: '#6B7080', line: '#E6E7EB',
  soft: '#F4F3EF', green: '#2E7D32', greenTint: '#E7F3E3', red: '#C62828', redTint: '#FBE9E9', amber: '#9A6A00',
  amberTint: '#FFF4D6', white: '#FFFFFF', dash: '#C9CDD6', cicilan: '#9AA3B5', tujuan: '#2E7D32', pensiun: '#7FAF4E',
  warisan: '#B9A5D6', bright: { up: '#16A34A', down: '#E5322D' },
} as const;
const C = FNA_PDF_COLOURS;

const MARGIN_X = 36;
const MARGIN_TOP = 30;
const MARGIN_BOTTOM = 34;
const PAGE_W = 595.28;
export const FNA_CONTENT_W = PAGE_W - 2 * MARGIN_X;
const W = FNA_CONTENT_W;

const TONE: Record<FnaTone, { fg: string; bg: string }> = {
  ok: { fg: C.green, bg: C.greenTint }, warn: { fg: C.amber, bg: C.amberTint }, bad: { fg: C.red, bg: C.redTint },
  none: { fg: C.grey, bg: C.soft },
};
const TANGGA_COLOUR: Record<FnaTangga | 'living' | 'installment', string> = {
  living: C.navy, installment: C.cicilan, emergency: C.amber, protection: C.orange, goals: C.tujuan, pension: C.pensiun,
  legacy: C.warisan,
};

// ------------------------------------------------------------------------------------------------ small parts

const h2 = (text: string, d: FnaDensity, extra?: string): Content => ({
  text: [
    { text: text.toUpperCase(), bold: true, color: C.orange, characterSpacing: 0.6 },
    ...(extra ? [{ text: `  ${extra}`, color: C.grey, fontSize: d.small }] : []),
  ],
  fontSize: d.small, margin: [0, d.gap, 0, d.gap / 2],
} as Content);

const cell = (text: string | Content, d: FnaDensity, extra: Record<string, unknown> = {}): TableCell =>
  (typeof text === 'string' ? { text, fontSize: d.font, ...extra } : { ...(text as object), ...extra }) as TableCell;

const th = (text: string, d: FnaDensity, align: 'left' | 'right' | 'center' = 'left'): TableCell =>
  ({ text: text.toUpperCase(), bold: true, fontSize: d.small, color: C.grey, alignment: align, characterSpacing: 0.3 }) as TableCell;

/** A table with the mockup's rules: a heavy line under the head, hairlines between rows, `pad` inside each cell. */
function grid(widths: (number | string)[], body: TableCell[][], d: FnaDensity, headRows = 1): ContentTable {
  return {
    table: { widths, body, headerRows: headRows, dontBreakRows: true },
    layout: {
      hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i === 0 ? 0 : i === headRows ? 1.2 : i === node.table.body.length ? 0.6 : 0.6),
      vLineWidth: () => 0,
      hLineColor: (i: number) => (i === headRows ? C.ink : C.line),
      paddingLeft: () => 5, paddingRight: () => 5, paddingTop: () => d.pad, paddingBottom: () => d.pad,
    },
  } as unknown as ContentTable;
}

/** A tinted box: the saran (green), the focus (orange), a note. */
function box(content: Content, fill: string, d: FnaDensity, margin: [number, number, number, number] = [0, d.gap / 2, 0, 0]): Content {
  return {
    table: { widths: ['*'], body: [[{ stack: [content], fillColor: fill }]] },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 7, paddingRight: () => 7, paddingTop: () => d.pad, paddingBottom: () => d.pad },
    margin,
  } as unknown as Content;
}

const saran = (text: string, d: FnaDensity): Content =>
  box({ text: [{ text: 'Saran: ', bold: true, color: C.green }, { text }], fontSize: d.font } as Content, C.greenTint, d);

function header(model: FnaPdfModel, title: string, sub: string, first: boolean): Content[] {
  return [
    {
      columns: [
        {
          stack: [
            { text: [{ text: 'Agency', color: C.navy }, { text: 'Boost', color: C.orange }], bold: true, fontSize: 14 },
            { text: model.kpmName || ' ', fontSize: 8.5, color: C.grey },
          ],
        },
        {
          stack: [
            { text: title, bold: true, fontSize: first ? 13 : 12, color: C.navy, alignment: 'right' },
            { text: sub, fontSize: 8.5, color: C.grey, alignment: 'right' },
          ],
          width: 'auto',
        },
      ],
    },
    { canvas: [{ type: 'line', x1: 0, y1: 4, x2: W, y2: 4, lineWidth: 2.2, lineColor: C.orange }], margin: [0, 0, 0, 2] },
  ] as Content[];
}

/** A badge: ✓ green for ok, the number in its tone otherwise. */
function badge(n: number, tone: FnaTone, d: FnaDensity): Content {
  const t = TONE[tone];
  return { text: tone === 'ok' ? '✓' : String(n), bold: true, color: tone === 'ok' ? C.white : t.fg, background: tone === 'ok' ? C.green : t.bg, fontSize: d.small } as Content;
}

/** The goals a table prints: the top three by monthly need (R8's overflow rule), and what is left out. */
export function goalsShown(goals: FnaGoalView[]): { shown: FnaGoalView[]; more: number; moreMonthlyJt: number } {
  const order = [...goals].sort((a, b) => b.monthlyJt - a.monthlyJt);
  const top = new Set(order.slice(0, FNA.PDF_GOALS));
  // The top three by monthly need, printed in the order the agent entered them.
  const shown = goals.filter((g) => top.has(g));
  const rest = order.slice(FNA.PDF_GOALS);
  return { shown, more: rest.length, moreMonthlyJt: Math.round(rest.reduce((s, g) => s + g.monthlyJt, 0) * 10) / 10 };
}

const goalLine = (g: FnaGoalView, first: boolean): string => {
  const name = first ? goalName(g) : goalName(g).toLowerCase();
  return `${name} ${rp(g.targetJt)} (${g.years} th${g.savedJt > 0 ? `, ada ${rp(g.savedJt)}` : ''})`;
};

// ------------------------------------------------------------------------------------------------ page 1

function staircase(a: FnaAnalysis, d: FnaDensity): Content {
  const stairW = W * 0.64;
  const gap = 5;
  const colW = (stairW - gap * 4) / 5;
  const heights = [26, 34, 42, 50, 58];
  const focus = a.ladder.focus;
  const rects = FNA_TANGGA.map((_, k) => {
    const done = a.ladder.done[k];
    const current = focus === k + 1;
    const h = heights[k];
    return {
      type: 'rect', x: k * (colW + gap), y: 58 - h, w: colW, h, r: 4,
      color: done ? C.navy : current ? C.orangeTint : C.white,
      lineColor: done ? C.navy : current ? C.orange : C.dash, lineWidth: current ? 1.6 : 1.2,
      ...(done || current ? {} : { dash: { length: 3 } }),
    };
  });
  const labels: TableCell[] = FNA_TANGGA.map((key, k) => {
    const done = a.ladder.done[k];
    const current = focus === k + 1;
    return {
      text: [
        { text: done ? '✓ ' : `${k + 1} `, bold: true, color: done ? C.navy : current ? C.orange : C.grey },
        { text: TANGGA_WORDS[key], bold: current, color: current ? C.orange : C.ink },
        ...(current ? [{ text: '\ndi sini', bold: true, color: C.orange }] : []),
      ],
      fontSize: d.small, alignment: 'center',
    } as TableCell;
  });
  const layers: TableCell[] = [
    { text: 'FOUNDATION', colSpan: 2, fillColor: '#E8EAF0', color: C.navy },
    {},
    { text: 'GROWTH', fillColor: C.orangeTint, color: '#A85E1B' },
    { text: 'FREEDOM', colSpan: 2, fillColor: C.greenTint, color: C.green },
    {},
  ].map((x) => ('text' in x ? { ...x, bold: true, fontSize: d.small, alignment: 'center', characterSpacing: 0.5 } : x) as TableCell);
  const noLines = { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => gap, paddingTop: () => 1, paddingBottom: () => 1 };
  const cash = a.cashflow;
  const focusWords = focus === null
    ? [{ text: 'SEMUA TANGGA\nTERPENUHI', bold: true, color: C.green, fontSize: d.font + 1 }]
    : [
      { text: 'FOKUS SEKARANG\n', bold: true, color: C.orange, fontSize: d.small, characterSpacing: 0.5 },
      { text: `Tangga ${focus} · ${TANGGA_WORDS[FNA_TANGGA[focus - 1]]}\n`, bold: true, color: C.navy, fontSize: d.font + 3 },
      { text: 'dari 5', color: C.grey, fontSize: d.small },
    ];
  return {
    columns: [
      {
        width: stairW + gap,
        stack: [
          { table: { widths: Array(5).fill(colW), body: [layers] }, layout: noLines },
          { canvas: rects, margin: [0, 4, 0, 2] },
          { table: { widths: Array(5).fill(colW), body: [labels] }, layout: noLines },
          box({
            text: [
              { text: '0 Alur uang  ', bold: true },
              { text: cash.safe ? `✓ Aman · sisa ${rp(cash.spareJt)} / bln` : `Perlu dicek · sisa ${rp(cash.spareJt)} / bln`, bold: true },
            ],
            color: cash.safe ? C.green : C.amber, fontSize: d.font,
          } as Content, cash.safe ? C.greenTint : C.amberTint, d, [0, 4, gap, 0]),
        ],
      },
      { width: '*', stack: [box({ text: focusWords } as Content, C.orangeTint, { ...d, pad: 12 }, [0, 18, 0, 0])] },
    ],
  } as Content;
}

function temuan(m: FnaPdfModel, d: FnaDensity): Content {
  const a = m.analysis;
  const { cashflow: cf, emergency: em, protection: pr, goals: go, pension: pe } = a;
  const gapCell = (text: string, ok: boolean): TableCell => ({ text, bold: true, color: ok ? C.green : C.red, alignment: 'right', fontSize: d.font, noWrap: true }) as TableCell;
  const name = (n: number, label: string, tone: FnaTone): TableCell => ({ text: [badge(n, tone, d), { text: `  ${label}`, bold: true }], fontSize: d.font } as TableCell);
  const has = pr.layers.filter((l) => l.has).map((l) => LAYER_WORDS[l.key].toLowerCase());
  const missing = pr.layers.filter((l) => !l.has).map((l) => LAYER_WORDS[l.key].toLowerCase());
  const { shown, more, moreMonthlyJt } = goalsShown(go.goals);
  const goalsNow = shown.length === 0 ? 'Belum ada tujuan' : clip(
    shown.map((g, i) => goalLine(g, i === 0)).join(' · ') + (more > 0 ? ` · +${more} tujuan lain` : ''), 110,
  );
  const goalsRule = shown.length === 0 ? '—' : clip(
    `Rp ${shown.map((g) => num(g.monthlyJt)).join(' + ')}${more > 0 ? ` + ${num(moreMonthlyJt)}` : ''} = ${rp(go.monthlyJt)} / bln · mampu ${rp(go.ableJt)}`, 110,
  );
  const income = pr.layers[1];
  const life = pr.layers[2];
  const rows: TableCell[][] = [
    [
      name(0, 'Alur uang', cf.safe && cf.spareTone === 'ok' ? 'ok' : cf.spareJt > 0 ? 'warn' : 'bad'),
      cell(`Penghasilan ${num(cf.incomeJt)} − hidup ${num(cf.livingJt)} − cicilan ${num(cf.installmentJt)} jt`, d),
      cell(`Sisa ${m.patokan.savingMinPct}–${m.patokan.savingMaxPct}%`, d),
      gapCell(cf.spareJt > 0 ? `Sisa ${rp(cf.spareJt)}/bln` : `Kurang ${rp(-cf.spareJt)}/bln`, cf.spareTone === 'ok' && cf.safe),
    ],
    [
      name(1, 'Dana darurat', em.tone),
      cell(`${rp(em.savedJt)} · cukup ${num(Math.floor(em.months))} bulan`, d),
      cell(`${em.targetMonths} × ${rp(em.monthlyCostJt)} = ${rp(em.targetJt)}`, d),
      gapCell(em.done ? 'Cukup' : `Kurang ${rp(em.gapJt)}`, em.done),
    ],
    [
      name(2, 'Proteksi', pr.tone),
      cell(missing.length === 0 ? 'Kesehatan, penghasilan & jiwa ada' : `${has.length > 0 ? `${capital(listWords(has))} ada; ` : ''}${listWords(missing)} belum`, d),
      cell(`Penghasilan ${rp(income.coverJt ?? 0)} (${m.patokan.ciCoverYears}×), jiwa ${rp(life.coverJt ?? 0)} (${m.patokan.lifeCoverYears}× gaji setahun)`, d),
      gapCell(pr.done ? 'Lengkap' : 'Belum ada', pr.done),
    ],
    [
      name(3, 'Tujuan', go.tone),
      cell(goalsNow, d),
      cell(goalsRule, d),
      gapCell(go.goals.length === 0 ? '—' : go.done ? 'Muat' : `Kurang ${rp(go.gapJt)}/bln`, go.done),
    ],
    [
      name(4, 'Pensiun', pe.tone),
      cell(`Ada ${rp(pe.fundJt)} · pensiun usia ${pe.retireAge} (${pe.yearsLeft} th lagi)`, d),
      cell(`${m.patokan.pensionIncomePct}% gaji × 12 × ${m.patokan.pensionYears} = ${rp(pe.fundNeededJt)}`, d),
      gapCell(pe.done ? 'Cukup' : `Kurang ${rp(pe.gapJt)}`, pe.done),
    ],
    [
      name(5, 'Warisan', a.legacy.tone),
      cell(a.legacy.prepared ? 'Sudah disiapkan' : 'Belum direncanakan', d),
      cell('Wasiat & ahli waris', d),
      gapCell(a.legacy.prepared ? 'Ada' : 'Belum ada', a.legacy.prepared),
    ],
  ];
  return grid([78, '*', '*', 86], [[th('Tahap', d), th('Kondisi sekarang', d), th('Patokan', d), th('Celah', d, 'right')], ...rows], d);
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function goodChips(m: FnaPdfModel, d: FnaDensity): Content | null {
  const words: string[] = [];
  const a = m.analysis;
  for (const g of a.good) {
    if (g === 'installment') words.push('Cicilan aman');
    if (g === 'saving') words.push('Menabung rutin');
    if (g === 'health') words.push('Biaya rumah sakit');
    if (g === 'income') words.push('Sakit kritis');
    if (g === 'life') words.push('Santunan jiwa');
    if (g === 'emergency') words.push('Dana darurat cukup');
    if (g === 'goals') words.push('Tujuan terjangkau');
    if (g === 'pension') words.push('Dana pensiun cukup');
    if (g === 'legacy') words.push('Warisan disiapkan');
    if (g === 'assets') words.push(`Punya ${listWords(a.assets.items.map((x) => ASSET_WORDS[x.type].toLowerCase()))}`);
  }
  if (words.length === 0) return null;
  return {
    text: words.flatMap((w, i) => [{ text: ` ✓ ${w} `, color: C.green, background: C.greenTint, bold: true }, ...(i < words.length - 1 ? [{ text: '   ' }] : [])]),
    fontSize: d.small, margin: [0, d.gap / 2, 0, 0],
  } as Content;
}

/** One stacked bar: each part's width its share of the income, its % inside when there is room. */
function bar(label: string, parts: { key: keyof typeof TANGGA_COLOUR; jt: number }[], incomeJt: number, d: FnaDensity): Content[] {
  const total = Math.max(incomeJt, parts.reduce((s, p) => s + p.jt, 0));
  const shown = parts.filter((p) => p.jt > 0);
  const room = W * 0.62 - 2 * (shown.length - 1);
  const widths = shown.map((p) => Math.max(4, (p.jt / (total || 1)) * room));
  return [
    { text: label, fontSize: d.small, color: C.grey, margin: [0, 2, 0, 1] },
    shown.length === 0 ? { text: '—', color: C.grey } : {
      table: {
        widths,
        body: [shown.map((p, i) => ({
          text: widths[i] > 22 ? `${Math.round((p.jt / (incomeJt || 1)) * 100)}%` : '', fillColor: TANGGA_COLOUR[p.key], color: C.white,
          bold: true, fontSize: d.small, alignment: 'center',
        }))],
      },
      layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === 0 || i === shown.length ? 0 : 2), vLineColor: () => C.white, paddingTop: () => 4, paddingBottom: () => 4, paddingLeft: () => 0, paddingRight: () => 0 },
    },
  ] as Content[];
}

function flow(m: FnaPdfModel, d: FnaDensity): Content {
  const f = m.analysis.flow;
  const words: Record<string, string> = { living: 'Hidup', installment: 'Cicilan', emergency: '1 Dana darurat', protection: '2 Proteksi', goals: '3 Tujuan', pension: '4 Pensiun', legacy: '5 Warisan' };
  const amount = (x: number) => (x > 0 ? jt(x) : '—');
  const arrow = (now: number, ideal: number): Content[] => (Math.abs(ideal - now) < 0.05 ? []
    : [{ text: ideal > now ? '▲ ' : '▼ ', color: ideal > now ? C.bright.up : C.bright.down, fontSize: d.small }]) as Content[];
  const rows = f.rows;
  const tail = rows.slice(4);
  const tailEmpty = tail.every((r) => r.nowJt === 0 && r.idealJt === 0);
  const body: TableCell[][] = [
    [th('Per bulan', d), th('Sekarang', d, 'right'), th('Ideal', d, 'right')],
    ...(tailEmpty ? rows.slice(0, 4) : rows).map((r) => [
      cell(words[r.key], d),
      cell({ text: amount(r.nowJt), color: r.nowJt > 0 ? C.navy : C.grey, bold: true, alignment: 'right', fontSize: d.font } as Content, d),
      cell({ text: [...arrow(r.nowJt, r.idealJt), { text: amount(r.idealJt), color: r.idealJt > 0 ? C.navy : C.grey }], bold: true, alignment: 'right', fontSize: d.font } as Content, d),
    ] as TableCell[]),
    ...(tailEmpty ? [[cell('3 Tujuan · 4 Pensiun · 5 Warisan', d), cell({ text: '—', color: C.grey, alignment: 'right' } as Content, d), cell({ text: '—', color: C.grey, alignment: 'right' } as Content, d)]] : []),
    [cell({ text: 'Penghasilan', bold: true } as Content, d), cell({ text: jt(f.incomeJt), bold: true, alignment: 'right' } as Content, d), cell({ text: jt(f.incomeJt), bold: true, alignment: 'right' } as Content, d)],
  ];
  const parts = (side: 'nowJt' | 'idealJt') => rows.map((r) => ({ key: r.key, jt: r[side] }));
  return {
    columns: [
      {
        width: W * 0.62,
        stack: [
          ...bar('Sekarang', parts('nowJt'), f.incomeJt, d),
          ...bar('Ideal', parts('idealJt'), f.incomeJt, d),
          {
            text: (['living', 'installment', ...FNA_TANGGA] as const).filter((k) => rows.some((r) => r.key === k && (r.nowJt > 0 || r.idealJt > 0)))
              .flatMap((k) => [{ text: '■ ', color: TANGGA_COLOUR[k] }, { text: `${words[k].replace(/^\d /, '')}   ` }]),
            fontSize: d.small, color: C.grey, margin: [0, 3, 0, 0],
          },
          { text: `Ideal: hidup maks ${m.patokan.livingMaxPct}%, cicilan tetap (maks ${m.patokan.installmentMaxPct}%), sisanya mengisi tangga 1 → 5 berurutan.`, fontSize: d.small, color: C.grey, margin: [0, 2, 0, 0] },
        ],
      },
      { width: '*', stack: [grid(['*', 52, 60], body, d)], margin: [8, 0, 0, 0] },
    ],
  } as Content;
}

function strategy(m: FnaPdfModel, d: FnaDensity): Content {
  const names = { 2: 'Tangga 2 · Proteksi', 3: 'Tangga 3 · Tujuan', 4: 'Tangga 4 · Pensiun' } as const;
  const body: TableCell[][] = [
    [th('Sampai', d), th('Penghasilan diperlukan', d, 'right'), th('Tambahan / bln', d, 'right'), th('Atau hemat biaya hidup', d)],
    ...m.analysis.strategy.all.map((t) => [
      cell(`${names[t.target]}${t.target === 4 ? ` usia ${t.retireAge}` : ''}`, d),
      cell({ text: rp(t.requiredJt), bold: true, alignment: 'right' } as Content, d),
      cell({ text: t.addJt > 0 ? `+${rp(t.addJt)}` : 'Sudah cukup', bold: true, color: t.addJt > 0 ? C.red : C.green, alignment: 'right' } as Content, d),
      cell(t.addJt <= 0 ? '—' : t.saveTo === null ? 'Hemat saja tidak cukup' : `${rp(t.addJt)}, jadi ${rp(t.saveTo)}`, d),
    ] as TableCell[]),
  ];
  return grid(['*', 96, 80, 150], body, d);
}

function pageOne(m: FnaPdfModel, d: FnaDensity): Content[] {
  const a = m.analysis;
  const c = m.answers.client;
  const boxCell = (label: string, value: string): TableCell => ({
    stack: [{ text: label, fontSize: d.small, color: C.grey }, { text: value, bold: true, fontSize: d.font + 1.5 }], fillColor: C.soft,
  }) as TableCell;
  const chips = goodChips(m, d);
  return [
    ...header(m, 'Financial Needs Analysis', `Laporan · ${dayWords(m.day)}`, true),
    {
      table: {
        widths: ['*', 96, 96, 110],
        body: [[
          boxCell('Klien', m.clientName.toUpperCase()),
          boxCell('Usia · status', `${c.age} th · ${c.married ? 'menikah' : 'lajang'}`),
          boxCell('Tanggungan', c.children > 0 ? `${c.children} anak` : 'Tidak ada'),
          boxCell('Penghasilan', `${rp(a.cashflow.incomeJt)} / bln`),
        ]],
      },
      layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === 0 || i === 4 ? 0 : 5), vLineColor: () => C.white, paddingLeft: () => 7, paddingRight: () => 7, paddingTop: () => 5, paddingBottom: () => 5 },
      margin: [0, 6, 0, 0],
    },
    h2('Posisi di tangga keuangan', d),
    staircase(a, d),
    h2('Temuan', d),
    temuan(m, d),
    ...(chips ? [chips] : []),
    h2('Alur uang per bulan · sekarang vs ideal', d),
    flow(m, d),
    h2('Strategi · supaya sampai tangga berikutnya', d),
    strategy(m, d),
  ] as Content[];
}

// ------------------------------------------------------------------------------------------------ page 2

function langkahBlock(n: number, title: string, right: string, why: Content | null, table: Content | null, saranText: string, d: FnaDensity, side?: Content): Content {
  const head: Content = {
    columns: [
      { text: [{ text: ` ${n} `, bold: true, color: C.orange, background: C.orangeTint }, { text: `  ${title}`, bold: true, fontSize: d.font + 1.5 }], fontSize: d.font },
      { text: right, bold: true, color: C.red, alignment: 'right', width: 'auto', fontSize: d.font },
    ],
    margin: [0, 0, 0, 3],
  } as Content;
  const body: Content[] = [head, ...(why ? [why] : []), ...(side && table ? [{ columns: [{ width: 92, stack: [side] }, { width: '*', stack: [table] }], columnGap: 8 } as Content] : table ? [table] : []), saran(saranText, d)];
  return {
    table: { widths: ['*'], body: [[{ stack: body }]] },
    layout: {
      hLineWidth: () => 1.2, vLineWidth: () => 1.2, hLineColor: () => C.line, vLineColor: () => C.line,
      paddingLeft: () => 9, paddingRight: () => 9, paddingTop: () => d.pad + 2, paddingBottom: () => d.pad + 2,
    },
    margin: [0, 0, 0, d.gap],
  } as unknown as Content;
}

const why = (label: string, text: string, d: FnaDensity): Content =>
  ({ text: [{ text: `${label} · `, bold: true, color: C.grey }, { text }], fontSize: d.font, margin: [0, 0, 0, 3] }) as Content;

const optionsTable = (rows: [string, string, string, string][], d: FnaDensity): Content => grid(
  ['*', 70, 108, 118],
  [
    [th('Pilihan', d), th('Per bulan', d, 'right'), th('Kelebihan', d), th('Kekurangan', d)],
    ...rows.slice(0, FNA.PDF_OPTIONS).map(([o, x, plus, minus]) => [
      cell(clip(o, 60), d), cell({ text: x, bold: true, alignment: 'right' } as Content, d),
      cell({ text: clip(plus, 44), color: C.green } as Content, d), cell({ text: clip(minus, 44), color: C.red } as Content, d),
    ] as TableCell[]),
  ],
  d,
);

function segitiga(m: FnaPdfModel): Content {
  const layers = m.analysis.protection.layers;
  const fill = (i: number) => (layers[i].has ? C.greenTint : C.redTint);
  const line = (i: number) => (layers[i].has ? C.green : C.red);
  return {
    stack: [
      {
        canvas: [
          { type: 'polyline', closePath: true, points: [{ x: 46, y: 2 }, { x: 66, y: 24 }, { x: 26, y: 24 }], color: fill(2), lineColor: line(2), lineWidth: 1.2 },
          { type: 'polyline', closePath: true, points: [{ x: 24, y: 27 }, { x: 68, y: 27 }, { x: 80, y: 46 }, { x: 12, y: 46 }], color: fill(1), lineColor: line(1), lineWidth: 1.2 },
          { type: 'polyline', closePath: true, points: [{ x: 10, y: 49 }, { x: 82, y: 49 }, { x: 92, y: 68 }, { x: 0, y: 68 }], color: fill(0), lineColor: line(0), lineWidth: 1.2 },
        ],
      },
      {
        text: ['life', 'income', 'health'].map((k, i) => {
          const l = layers.find((x) => x.key === k)!;
          return { text: `${LAYER_LETTER[l.key]} ${LAYER_WORDS[l.key]}${l.has ? ' ✓' : ''}${i < 2 ? '\n' : ''}`, color: l.has ? C.green : C.red, bold: true };
        }),
        fontSize: 7.9, margin: [0, 3, 0, 0],
      },
      { text: 'SEGITIGA ASURANSI', fontSize: 7.9, bold: true, color: C.grey, margin: [0, 2, 0, 0] },
    ],
  } as Content;
}

function pageTwo(m: FnaPdfModel, d: FnaDensity): Content[] {
  const a = m.analysis;
  const p = m.patokan;
  const blocks: Content[] = [];
  let n = 0;
  for (const step of a.steps) {
    n += 1;
    if (step.kind === 'emergency') {
      const e = a.emergency;
      const o = Object.fromEntries(e.options.map((x) => [x.months, x.monthlyJt]));
      const rows: [string, string, string, string][] = [];
      if (e.depositCovers) rows.push([`Pindahkan ${rp(e.gapJt)} dari deposito`, '—', 'Langsung penuh', `Deposito tinggal ${rp(Math.max(0, e.depositJt - e.gapJt))}`]);
      rows.push([`Sisihkan, penuh dalam ${p.emergencyFillMonths} bulan`, rp(e.monthlyJt), e.depositCovers ? 'Deposito utuh' : 'Penuh paling cepat',
        e.monthlyJt > a.cashflow.spareJt ? `Lebih dari sisa ${rp(Math.max(0, a.cashflow.spareJt))}` : `Muat di sisa ${rp(a.cashflow.spareJt)}`]);
      rows.push(['Sisihkan, penuh dalam 18 / 24 bulan', `${rp(o[18])} / ${num(o[24])} jt`, 'Lebih ringan', 'Lebih lama terlindungi']);
      blocks.push(langkahBlock(n, `Dana darurat · lengkapi ${rp(e.gapJt)}`, `Rp ${num(e.savedJt)} / ${jt(e.targetJt)}`,
        why('Kenapa', `target ${e.targetMonths} bulan × biaya ${rp(e.monthlyCostJt)} (hidup ${num(a.cashflow.livingJt)} + cicilan ${num(a.cashflow.installmentJt)}) = ${rp(e.targetJt)}.`, d),
        optionsTable(rows, d),
        e.depositCovers
          ? `pindahkan ${rp(e.gapJt)} dari deposito; simpan 1 bulan di tabungan, sisanya reksa dana pasar uang (cair 1–2 hari).`
          : `sisihkan ${rp(e.monthlyJt)} / bulan; simpan 1 bulan di tabungan, sisanya reksa dana pasar uang (cair 1–2 hari).`,
        d));
    }
    if (step.kind === 'protection') {
      const pr = a.protection;
      const firstFit = pr.fits[0]?.key ?? null;
      const rows: TableCell[][] = pr.layers.map((l) => {
        const fit = pr.fits.find((f) => f.key === l.key);
        const cover = fit?.coverJt ?? l.coverJt;
        const premium = fit?.premiumJt ?? l.premiumJt;
        const product = l.rate ? `${l.rate.productName}${l.rate.plan ? ` · ${l.rate.plan}` : ''}${l.rate.payTermYears ? ` · bayar ${l.rate.payTermYears} th` : ''}` : '—';
        const status = l.has ? '✓ Sudah ada' : l.key === firstFit ? 'Mulai ini' : fit ? 'Lalu ini' : 'Menyusul';
        const target = l.key === 'health' ? 'rawat inap di luar BPJS'
          : l.key === 'income' ? `sakit kritis · ${p.ciCoverYears} × ${rp(pr.yearlyIncomeJt)}` : `santunan keluarga · ${p.lifeCoverYears} × ${rp(pr.yearlyIncomeJt)}`;
        return [
          cell({ text: [{ text: `${LAYER_LETTER[l.key]} ${LAYER_WORDS[l.key]}\n`, bold: true }, { text: target, color: C.grey, fontSize: d.small }] } as Content, d),
          cell({ text: clip(product, 46), bold: true, color: C.navy } as Content, d),
          cell({ text: cover === null ? 'rawat inap' : rp(cover), alignment: 'right' } as Content, d),
          cell({ text: premium === null ? '—' : `±${rp(premium)}`, bold: true, alignment: 'right' } as Content, d),
          cell({ text: status, bold: true, color: l.has ? C.green : l.key === firstFit ? C.orange : C.grey } as Content, d),
        ] as TableCell[];
      });
      const table = grid(['*', 104, 56, 52, 50], [
        [th('Lapisan', d), th('Rekomendasi produk', d), th('Santunan', d, 'right'), th('Premi / bln', d, 'right'), th('Status', d)],
        ...rows,
        [
          cell({ text: 'Total premi yang belum ada', bold: true, colSpan: 3 } as Content, d), {} as TableCell, {} as TableCell,
          cell({ text: pr.totalJt === null ? '—' : `±${rp(pr.totalJt)}`, bold: true, alignment: 'right' } as Content, d),
          cell({ text: pr.overJt > 0 ? `+${rp(pr.overJt)} dari anggaran` : 'Muat', bold: true, color: pr.overJt > 0 ? C.red : C.green } as Content, d),
        ],
      ], d);
      const fit = pr.fits[0];
      const fitLayer = fit ? pr.layers.find((l) => l.key === fit.key) : null;
      const rest = pr.later.map((k) => `${LAYER_LETTER[k]} ${LAYER_WORDS[k]}`);
      blocks.push(langkahBlock(n, 'Proteksi penghasilan & jiwa · urut a → b → c', `${pr.has} dari 3`,
        why('Anggaran', `patokan premi ${p.premiumBudgetPct}% penghasilan = ${rp(pr.budgetJt)} / bln. Target: penghasilan ${p.ciCoverYears}–${p.ciCoverYearsMax}× dan jiwa ${p.lifeCoverYears}× gaji setahun (${rp(pr.yearlyIncomeJt)}).`, d),
        table,
        fit && fitLayer
          ? `mulai ${LAYER_LETTER[fit.key]} ${fitLayer.rate?.productName ?? LAYER_WORDS[fit.key]}${fit.coverJt !== null ? ` ${rp(fit.coverJt)}` : ''} (±${rp(fit.premiumJt)}), cocokkan dengan asuransi kantor${rest.length > 0 ? `; tambah ${listWords(rest)} saat penghasilan naik` : ''}.`
          : `cocokkan dengan asuransi kantor; mulai dari lapisan paling bawah yang belum ada saat penghasilan naik.`,
        d, segitiga(m)));
    }
    if (step.kind === 'goals') {
      const g = a.goals;
      const { shown, more, moreMonthlyJt } = goalsShown(g.goals);
      const nameOf = (i: number) => goalName(g.goals[i]);
      const rows: [string, string, string, string][] = g.options.map((o) => (o.kind === 'first'
        ? [`${nameOf(o.goal)} dulu`, rp(o.monthlyJt), `${nameOf(o.goal)} tidak tertunda`, 'Tujuan lain ditunda']
        : o.kind === 'later'
          ? [`Mundurkan ${nameOf(o.goal).toLowerCase()} ke ${o.years} th`, rp(o.monthlyJt), 'Semua tujuan jalan', `${nameOf(o.goal)} lebih lama`]
          : [`${nameOf(o.goal)} lebih kecil (${rp(o.targetJt)})`, rp(o.monthlyJt), `Tetap ${o.years} th`, `${nameOf(o.goal)} lebih kecil`]) as [string, string, string, string]);
      const first = g.options.find((o) => o.kind === 'first');
      const later = g.options.find((o) => o.kind === 'later');
      const education = g.goals.some((x) => x.type === 'education') && m.educationProduct ? `, mis. ${m.educationProduct} untuk dana pendidikan` : '';
      blocks.push(langkahBlock(n, 'Atur ulang tujuan · pilih yang utama dulu', `Kurang ${rp(g.gapJt)} / bln`,
        why('Sekarang', clip(`${shown.map((x) => `${goalName(x).toLowerCase()} ${rp(x.targetJt)}${x.savedJt > 0 ? ` (ada ${rp(x.savedJt)}, ${x.years} th)` : ` (${x.years} th)`} = ${rp(x.monthlyJt)}/bln`).join(' · ')}${more > 0 ? ` · +${more} tujuan lain, total ${rp(moreMonthlyJt)} / bln` : ''} · total ${rp(g.monthlyJt)} vs mampu ${rp(g.ableJt)}.`, 230), d),
        optionsTable(rows, d),
        `${first ? `${nameOf(first.goal).toLowerCase()} dulu (${rp(first.monthlyJt)} / bln${education})` : `mulai dari yang paling dekat waktunya${education}`}${later ? `; mundurkan ${nameOf(later.goal).toLowerCase()} ke ${later.years} tahun` : ''}.`,
        d));
    }
    if (step.kind === 'pension') {
      const pe = a.pension;
      const l = pe.later;
      const rows: [string, string, string, string][] = [
        ...(l ? [
          [`Pensiun di usia ${l.retireAge}`, `±${rp(l.monthlyJt)}`, `Waktu menabung +${l.retireAge - pe.retireAge} th`, 'Bekerja lebih lama'] as [string, string, string, string],
          [`Usia ${l.retireAge} + hidup ${l.leanerPct}%`, `±${rp(l.leanerMonthlyJt)}`, 'Paling ringan', 'Hidup pensiun lebih hemat'] as [string, string, string, string],
        ] : []),
        ['Tambah penghasilan', `+${rp(pe.monthlyJt)}`, 'Target tetap', 'Perlu usaha tambahan'],
      ];
      blocks.push(langkahBlock(n, 'Tambah penghasilan · supaya pensiun tercapai', `Kurang ${rp(pe.gapJt)}`,
        why('Hitungan', `${p.pensionIncomePct}% × ${rp(pe.incomeJt)} × 12 × ${p.pensionYears} th = ${rp(pe.fundNeededJt)} − sudah ada ${rp(pe.fundJt)} = ${rp(pe.gapJt)} → diinvestasikan ${pe.months} bulan, hasil ${num(p.investReturnPct)}%/th (inflasi ${num(p.inflationPct)}%) = ±${rp(pe.monthlyJt)} / bln.`, d),
        optionsTable(rows, d),
        l ? `gabungkan usia ${l.retireAge} + hidup ${l.leanerPct}% → cukup tambah penghasilan ±${rp(l.leanerMonthlyJt)} / bln; mulai rutin sekarang.`
          : `mulai rutin sekarang; tiap tahun menunda, beban per bulan naik.`,
        d));
    }
  }
  const c = m.answers.client;
  return [
    ...header(m, 'Langkah berikutnya', `${m.clientName.toUpperCase()} · ${dayWords(m.day)}`, false),
    h2('Langkah berikutnya', d, 'pilihan dan saran per tangga'),
    ...(blocks.length > 0 ? blocks : [{ text: 'Semua tangga 1–4 sudah terpenuhi. Pertahankan, dan tinjau lagi setiap tahun.', fontSize: d.font, margin: [0, 4, 0, 0] } as Content]),
    {
      text: `Produk = contoh dari katalog perusahaan; premi perkiraan dari tabel premi · ${c.gender === 'female' ? 'perempuan' : 'laki-laki'} ${c.age} th, ${c.smoker ? '' : 'tidak '}merokok · bukan penawaran.`,
      fontSize: d.small, color: C.grey, margin: [0, 2, 0, 0],
    },
  ] as Content[];
}

// ------------------------------------------------------------------------------------------------ page 3

function pageThree(m: FnaPdfModel, d: FnaDensity): Content[] {
  const k = m.analysis.allocation;
  const p = m.patokan;
  const settings: Record<FnaTangga, string> = {
    emergency: `Kurang ${rp(k.emergencyGapJt)} · penuh dalam ${k.fillMonths} bulan`,
    protection: k.layers.map((l) => `${LAYER_LETTER[l.key]} ${LAYER_WORDS[l.key]} ${l.key === 'health' ? `premi ${l.premiumJt === null ? '—' : rp(l.premiumJt)}` : `${rp(l.coverJt ?? 0)} (±${l.premiumJt === null ? '—' : num(l.premiumJt)})`}`).join(' · '),
    goals: k.goals.length === 0 ? '—' : clip(
      [...k.goals].sort((a, b) => b.monthlyJt - a.monthlyJt).slice(0, FNA.PDF_GOALS).map((g) => `${clip(goalName(g), 18)} ${rp(g.needJt)} · ${g.years} th (${num(g.monthlyJt)})`).join(' · ')
        + (k.goals.length > FNA.PDF_GOALS ? ` · +${k.goals.length - FNA.PDF_GOALS} tujuan lain` : ''), 120,
    ),
    pension: `Usia ${k.pension.retireAge} · dana ${rp(k.pension.targetJt)}${k.pension.targetJt === k.pension.autoTargetJt ? ' (otomatis)' : ''} · sudah ada ${rp(k.pension.fundJt)} · hasil ${num(k.pension.returnPct)}%/th`,
    legacy: 'Opsional · ikut proteksi jiwa',
  };
  const rows: TableCell[][] = k.rows.map((r, i) => {
    const status = r.needJt <= 0 ? '—' : r.full ? '✓ Penuh' : r.amountJt > 0 ? `${num(r.amountJt)} / ${jt(r.needJt)}` : 'Belum';
    return [
      cell({ text: `${i + 1} ${TANGGA_WORDS[r.tangga]}`, bold: true } as Content, d),
      cell({ text: settings[r.tangga], color: C.grey, fontSize: d.small } as Content, d),
      cell({ text: r.needJt > 0 ? rp(r.needJt) : '—', alignment: 'right' } as Content, d),
      cell({ text: r.amountJt > 0 ? rp(r.amountJt) : '—', bold: true, alignment: 'right' } as Content, d),
      cell({ text: status, bold: true, color: r.full ? C.green : r.amountJt > 0 ? C.amber : C.grey } as Content, d),
    ] as TableCell[];
  });
  const needTotal = Math.round(k.rows.reduce((s, r) => s + r.needJt, 0) * 10) / 10;
  const pill = k.leftJt < 0 ? { text: `Lebih ${jt(-k.leftJt)}`, color: C.red, bg: C.redTint }
    : k.leftJt > 0 ? { text: `Sisa ${jt(k.leftJt)}`, color: C.green, bg: C.greenTint } : { text: 'Pas ✓', color: C.green, bg: C.greenTint };
  const incomeRows: TableCell[][] = [
    [cell('Sekarang', d), cell({ text: rp(k.incomeJt), bold: true, alignment: 'right' } as Content, d), cell({ text: jt(k.spareJt), alignment: 'right' } as Content, d),
      ...k.rows.slice(0, 4).map((r) => cell({ text: r.amountJt > 0 ? num(r.amountJt) : '—', alignment: 'right' } as Content, d)), cell('—', d)],
    ...k.incomeFor.map((f) => [
      cell(`Tangga ${f.tangga}`, d),
      cell({ text: rp(f.incomeJt), bold: true, alignment: 'right' } as Content, d),
      cell({ text: jt(Math.round((f.incomeJt - k.livingJt - k.installmentJt) * 10) / 10), alignment: 'right' } as Content, d),
      ...k.rows.slice(0, 4).map((r, i) => cell({ text: i < f.tangga ? (r.needJt > 0 ? `${num(r.needJt)} ✓` : '✓') : '—', alignment: 'right', color: i < f.tangga ? C.green : C.grey } as Content, d)),
      cell({ text: f.addJt > 0 ? `+${jt(f.addJt)}` : 'Cukup', bold: true, color: f.addJt > 0 ? C.red : C.green, alignment: 'right' } as Content, d),
    ] as TableCell[]),
  ];
  const agentName = (m.agent.name ?? '').toUpperCase();
  const initials = agentName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('') || '·';
  const sign = (who: string): Content => ({
    stack: [
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: W / 2 - 24, y2: 0, lineWidth: 0.8, lineColor: C.ink }], margin: [0, 26, 0, 3] },
      { text: who, fontSize: d.small, color: C.grey },
    ],
  }) as Content;
  return [
    ...header(m, 'Kalkulator alokasi', `${m.clientName.toUpperCase()} · ${dayWords(m.day)}`, false),
    h2('Angka dasar · per bulan', d),
    grid(['*', 90, 60], [
      [th('', d), th('Jumlah', d, 'right'), th('%', d, 'right')],
      [cell('Penghasilan', d), cell({ text: rp(k.incomeJt), bold: true, alignment: 'right' } as Content, d), cell('', d)],
      [cell('Biaya hidup', d), cell({ text: rp(k.livingJt), bold: true, alignment: 'right' } as Content, d), cell({ text: `${k.livingPct}%`, bold: true, alignment: 'right', color: k.livingOver ? C.red : C.green } as Content, d)],
      [cell('Cicilan', d), cell({ text: rp(k.installmentJt), bold: true, alignment: 'right' } as Content, d), cell({ text: `${k.installmentPct}%`, bold: true, alignment: 'right', color: k.installmentOver ? C.red : C.green } as Content, d)],
      [cell({ text: 'Sisa untuk dibagi', bold: true } as Content, d), cell({ text: rp(k.spareJt), bold: true, alignment: 'right', color: C.navy } as Content, d), cell('', d)],
    ], d),
    h2('Pembagian per tangga', d),
    grid([78, '*', 58, 58, 62], [
      [th('Tangga', d), th('Pengaturan', d), th('Butuh / bln', d, 'right'), th('Dibagi / bln', d, 'right'), th('Status', d)],
      ...rows,
      [cell({ text: 'Total', bold: true } as Content, d), cell('', d), cell({ text: rp(needTotal), bold: true, alignment: 'right' } as Content, d), cell({ text: rp(k.dividedJt), bold: true, alignment: 'right' } as Content, d), cell('', d)],
    ], d),
    {
      columns: [
        { text: [{ text: 'Dibagi ' }, { text: rp(k.dividedJt), bold: true, color: C.navy }, { text: ` dari ${rp(k.spareJt)}   `, color: C.grey }, { text: ` ${pill.text} `, bold: true, color: pill.color, background: pill.bg }], fontSize: d.font, width: '*' },
        k.uncoveredJt > 0
          ? { text: [{ text: 'Kebutuhan belum tertutup  ', color: C.grey }, { text: `${rp(k.uncoveredJt)} / bln`, bold: true, color: C.red, fontSize: d.font + 2 }], fontSize: d.font, width: 'auto' }
          : { text: 'Semua kebutuhan tertutup ✓', bold: true, color: C.green, fontSize: d.font, width: 'auto' },
      ],
      margin: [0, d.gap / 2, 0, 0],
    },
    h2('Penghasilan yang diperlukan per tangga', d, `biaya hidup tetap ${rp(k.livingJt)}, cicilan ${rp(k.installmentJt)}`),
    grid([58, 62, 46, 54, 50, 46, 50, '*'], [
      [th('Sampai penuh', d), th('Penghasilan', d, 'right'), th('Sisa', d, 'right'), th('1 Darurat', d, 'right'), th('2 Proteksi', d, 'right'), th('3 Tujuan', d, 'right'), th('4 Pensiun', d, 'right'), th('Tambahan', d, 'right')],
      ...incomeRows,
    ], d),
    { text: `Penghasilan = biaya hidup ${num(k.livingJt)} + cicilan ${num(k.installmentJt)} + jumlah kebutuhan tangga 1 sampai tangga itu.`, fontSize: d.small, color: C.grey, margin: [0, 3, 0, 0] },
    box({
      text: [
        { text: 'Catatan: ', bold: true },
        { text: `analisa memakai angka yang diisi bersama klien dan patokan umum: dana darurat ${p.emergencyMonthsSingle}× (lajang) / ${p.emergencyMonthsFamily}× (keluarga) / ${p.emergencyMonthsSelfEmployed}–${p.emergencyMonthsSelfEmployedMax}× (usaha sendiri) biaya bulanan; proteksi penghasilan ${p.ciCoverYears}–${p.ciCoverYearsMax}× dan jiwa ${p.lifeCoverYears}× gaji setahun; anggaran premi ±${p.premiumBudgetPct}% penghasilan; pensiun ${p.pensionIncomePct}% gaji × ${p.pensionYears} tahun, hasil investasi ${num(p.investReturnPct)}%/th dan inflasi ${num(p.inflationPct)}%. Angka dalam nilai hari ini. Produk dan premi adalah perkiraan, bukan penawaran; angka pasti ada di proposal.` },
      ],
      fontSize: d.small, color: C.ink,
    } as Content, C.soft, d, [0, d.gap, 0, 0]),
    {
      columns: [sign(`Klien · ${m.clientName.toUpperCase()} · tanggal`), sign(`Agen · ${agentName || '—'} · tanggal`)],
      columnGap: 24,
    },
    {
      columns: [
        { width: 26, stack: [{ canvas: [{ type: 'ellipse', x: 12, y: 12, r1: 12, r2: 12, color: C.orangeTint }] }, { text: initials, bold: true, color: C.orange, fontSize: 8, alignment: 'center', relativePosition: { x: 0, y: -18 } }] },
        { width: '*', stack: [{ text: agentName || '—', bold: true, fontSize: d.font }, { text: `Agen · ${m.kpmName}${m.agent.phone ? ` · ${m.agent.phone}` : ''}`, fontSize: d.small, color: C.grey }] },
      ],
      columnGap: 8, margin: [0, d.gap, 0, 0],
    },
  ] as Content[];
}

// ------------------------------------------------------------------------------------------------ the file

/** The footer's left words: *"Financial Needs Analysis · IBU KARTIKA DEWANTI · 27 Nov 2026"*. */
export const footerWords = (m: FnaPdfModel): string => `Financial Needs Analysis · ${m.clientName.toUpperCase()} · ${dayWords(m.day)}`;

/** The three pages' builders, in order. */
export const FNA_PAGES = [pageOne, pageTwo, pageThree] as const;

/**
 * **The file's definition**: A4 portrait, the app's Inter, **each page at its own density** (`densities[i]`, the
 * builder's fit), pages 2 and 3 breaking before, the footer *"Halaman x / n"* on each. `pages` limits it to some of
 * them — the builder lays one page out alone to find its density. `createdAt` is the clock's.
 */
export function fnaDocument(
  m: FnaPdfModel, densities: readonly FnaDensity[], createdAt: Date, pages: readonly number[] = [0, 1, 2],
): TDocumentDefinitions {
  const content = pages.flatMap((page, i) => {
    const laid = FNA_PAGES[page](m, densities[page]);
    if (i > 0) (laid[0] as { pageBreak?: string }).pageBreak = 'before';
    return laid;
  });
  const left = footerWords(m);
  return {
    pageSize: 'A4',
    pageOrientation: 'portrait',
    pageMargins: [MARGIN_X, MARGIN_TOP, MARGIN_X, MARGIN_BOTTOM],
    info: {
      title: `Financial Needs Analysis ${m.clientName} ${dayWords(m.day)}`,
      author: m.kpmName || 'AgencyBoost', producer: 'AgencyBoost', creator: 'AgencyBoost', creationDate: createdAt,
    },
    defaultStyle: { font: PDF_FONTS.REGULAR, fontSize: densities[0].font, color: C.ink, lineHeight: 1.12 },
    footer: (current: number, count: number) => ({
      columns: [
        { text: left, fontSize: 7.9, color: C.grey },
        { text: `Halaman ${current} / ${count}`, fontSize: 7.9, bold: true, color: C.navy, alignment: 'right', width: 'auto' },
      ],
      margin: [MARGIN_X, 12, MARGIN_X, 0],
    }) as Content,
    content,
  };
}

/** **`Financial-Needs-Analysis-{Nama klien}-{tanggal}.pdf`**, accents off; `ascii` for `filename=`. */
export function fnaFileName(clientName: string, day: string): { name: string; ascii: string } {
  const client = clientName.normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'Klien';
  const name = `Financial-Needs-Analysis-${client}-${day}.pdf`;
  // eslint-disable-next-line no-control-regex
  return { name, ascii: name.replace(/[^\x00-\x7F]/g, '') };
}
