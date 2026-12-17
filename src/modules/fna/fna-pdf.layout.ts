import type { Content, ContentTable, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { FNA_TANGGA, type FnaPatokan, type FnaTangga } from '@/domain/constants/fna';
import { PDF_FONTS } from '@/modules/proposals/proposal-pdf.layout';
import { whyText, type FnaWhys } from './fna-explain';
import type { FnaAnalysis, FnaAnswers, FnaLayer, FnaNextRow, FnaTone } from './fna.formulas';
import {
  ASSET_WORDS, clip, dayWords, goalFundWords, goalName, inSentence, jt, LAYER_LETTER, LAYER_WORDS, listWords, num, rp, TANGGA_WORDS,
  type FnaSegment,
} from './fna-words';

/**
 * **The Financial Needs Analysis' PDF: always exactly three A4 pages** (ADR-0298 §7), *since the 14 Dec flow fixes*
 * (UI-298) **in the order of the new Hasil** (R9) and of the client's *Ubah prioritas* (R11):
 *
 * - **Page 1 *Ringkasan***: the header, the client strip, the ladder in the client's order (its bands per R11, *"Urutan
 *   dipilih klien."* when changed) with *FOKUS SEKARANG*, 0 Alur uang's strip, **Temuan**, *Sudah baik*.
 * - **Page 2 *Langkah berikutnya***: **every row** of `analysis.next`, not the screen's five, each with its product and
 *   premium and its explanation; the segitiga while a layer is missing.
 * - **Page 3**: *Alur uang · ideal per bulan*, *Strategi* with its ladder, ***Kesimpulan*** — the screen's own three
 *   sentences —, the signature lines and the agent, and ***Asumsi* as the last block** (R8). No Kalkulator (R9).
 * - **The grey lines are the explanations' parts 2–4** (`fna-explain.ts`; R7), the same text the screen shows.
 * - **KPM name only**: the office, never the insurer's logo; never the short form of the name. **Every % and ×** is read
 *   from `patokan` or the analysis. Money from 1.000 jt is written M.
 * - If a page overflows, **the padding first, then the font**, never below 10,5 px (`FNA_DENSITIES`); the builder keeps for
 *   each page the first density that fits.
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
  /** The agent's company: *Belum ada produk di katalog {company}* (R13); `null` without one. */
  companyName: string | null;
  /** ***Kesimpulan***'s sentences (R16), as the screen shows them. */
  conclusion: FnaSegment[][];
  /** **The explanations in Indonesian** (`fna-explain.ts`), by key. */
  why: FnaWhys;
}

/**
 * **A page's density**: the body and small sizes in points, a cell's padding, the gap between blocks, and `lead` — the
 * line height, a multiple of Inter's own (1,21 em): the room between a text's lines, given up with the padding.
 */
export interface FnaDensity { font: number; small: number; pad: number; gap: number; lead: number }

/**
 * **Most room first** (R8: *"reduce row padding, then font size down to 10,5 px"*): the padding and the room between
 * lines first, then the font. The last: padding 4 px (3 pt), Inter's own line height and 10,5 px (7,9 pt) — the floor.
 */
export const FNA_DENSITIES: readonly FnaDensity[] = [
  { font: 9, small: 8, pad: 4.5, gap: 9, lead: 1.12 },
  { font: 9, small: 8, pad: 3, gap: 6, lead: 1.12 },
  { font: 9, small: 8, pad: 3, gap: 5, lead: 1 },
  { font: 8.5, small: 7.9, pad: 3, gap: 5, lead: 1 },
  { font: 7.9, small: 7.9, pad: 3, gap: 4, lead: 1 },
];

/**
 * The mockup's colours (`:root`): a file has no stylesheet, so they are named once here. `segitiga` holds P0-9's colours
 * per layer state (the screens' design tokens, `--fna-layer-*`): covered, missing, and not needed — *opsional* drawn as
 * not needed.
 */
export const FNA_PDF_COLOURS = {
  navy: '#1B2B4B', orange: '#E8873A', orangeTint: '#FDF1E6', ink: '#1E2230', grey: '#6B7080', line: '#E6E7EB',
  soft: '#F4F3EF', green: '#2E7D32', greenTint: '#E7F3E3', red: '#C62828', redTint: '#FBE9E9', amber: '#9A6A00',
  amberTint: '#FFF4D6', white: '#FFFFFF', dash: '#C9CDD6', cicilan: '#9AA3B5', tujuan: '#2E7D32', pensiun: '#7FAF4E',
  warisan: '#B9A5D6', bright: { up: '#16A34A', down: '#E5322D' },
  segitiga: {
    covered: { fill: '#E6F2DA', stroke: '#3B6D11', text: '#3B6D11' },
    missing: { fill: '#FCEBEB', stroke: '#A32D2D', text: '#A32D2D' },
    notNeeded: { fill: '#F1F2F4', stroke: '#B5B9C2', text: '#8A887F' },
  },
} as const;
const C = FNA_PDF_COLOURS;

const MARGIN_X = 36;
const MARGIN_TOP = 30;
const MARGIN_BOTTOM = 34;
const PAGE_W = 595.28;
export const FNA_CONTENT_W = PAGE_W - 2 * MARGIN_X;
const W = FNA_CONTENT_W;
/** A grey explanation line: at most two lines. */
const WHY_MAX = 200;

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
      hLineWidth: (i: number) => (i === 0 ? 0 : i === headRows ? 1.2 : 0.6),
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

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A layer's state in words (P0-2): *ada*, *belum*, *belum perlu*, *tidak perlu* (a retiree's b), *opsional*. */
function stateWords(l: FnaLayer): string {
  if (l.state === 'covered') return 'ada';
  if (l.state === 'missing') return 'belum';
  if (l.state === 'optional') return 'opsional';
  return l.reason === 'retired' ? 'tidak perlu' : 'belum perlu';
}

/** **0 Alur uang's strip** (P0-4): green *✓ Aman*, red *Minus* below zero or *Sisa Rp 0* at it, amber the cicilan alone. */
function cashStrip(m: FnaPdfModel): { text: string; tone: FnaTone } {
  const cf = m.analysis.cashflow;
  if (cf.spareJt < 0) return { text: `Minus ${rp(-cf.spareJt)} / bln`, tone: 'bad' };
  if (cf.spareJt <= 0) return { text: `Sisa ${rp(0)} / bln`, tone: 'bad' };
  if (cf.installmentOver) return { text: `Cicilan ${cf.installmentPct}% — maks ${m.patokan.installmentMaxPct}%`, tone: 'warn' };
  return { text: `✓ Aman · sisa ${rp(cf.spareJt)} / bln`, tone: 'ok' };
}

// ------------------------------------------------------------------------------------------------ page 1

function staircase(m: FnaPdfModel, d: FnaDensity): Content {
  const a = m.analysis;
  const stairW = W * 0.64;
  const gap = 5;
  const colW = (stairW - gap * 4) / 5;
  const heights = [26, 34, 42, 50, 58];
  const focus = a.ladder.focus;
  // R11: the steps stand in the client's order; `done` and `focus` are indexed by the step's own number.
  const at = a.ladder.order.map((key) => FNA_TANGGA.indexOf(key));
  const rects = at.map((n, k) => {
    const done = a.ladder.done[n];
    const current = focus === n + 1;
    const h = heights[k];
    return {
      type: 'rect', x: k * (colW + gap), y: 58 - h, w: colW, h, r: 4,
      color: done ? C.navy : current ? C.orangeTint : C.white,
      lineColor: done ? C.navy : current ? C.orange : C.dash, lineWidth: current ? 1.6 : 1.2,
      ...(done || current ? {} : { dash: { length: 3 } }),
    };
  });
  const labels: TableCell[] = a.ladder.order.map((key, k) => {
    const done = a.ladder.done[at[k]];
    const current = focus === at[k] + 1;
    return {
      text: [
        { text: done ? '✓ ' : `${k + 1} `, bold: true, color: done ? C.navy : current ? C.orange : C.grey },
        { text: TANGGA_WORDS[key], bold: current, color: current ? C.orange : C.ink },
        ...(current ? [{ text: '\ndi sini', bold: true, color: C.orange }] : []),
      ],
      fontSize: d.small, alignment: 'center',
    } as TableCell;
  });
  // R11's bands: as today by default; one *GROWTH & FREEDOM* while Proteksi stays first; none once it moved down.
  const growth = { fillColor: C.orangeTint, color: '#A85E1B' };
  const foundation = [{ text: 'FOUNDATION', colSpan: 2, fillColor: '#E8EAF0', color: C.navy }, {}];
  const bands = !a.priorityChanged
    ? [...foundation, { text: 'GROWTH', ...growth }, { text: 'FREEDOM', colSpan: 2, fillColor: C.greenTint, color: C.green }, {}]
    : a.priorityOrder[0] === 'proteksi' ? [...foundation, { text: 'GROWTH & FREEDOM', colSpan: 3, ...growth }, {}, {}] : null;
  const layers = bands?.map((x) => ('text' in x ? { ...x, bold: true, fontSize: d.small, alignment: 'center', characterSpacing: 0.5 } : x) as TableCell) ?? null;
  const noLines = { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => gap, paddingTop: () => 1, paddingBottom: () => 1 };
  const strip = cashStrip(m);
  // P0-4: while Langkah 0 is shown, the focus is *0 · Alur uang*, in red.
  const focusWords = a.cashflow.fix
    ? [
      { text: 'FOKUS SEKARANG\n', bold: true, color: C.orange, fontSize: d.small, characterSpacing: 0.5 },
      { text: '0 · Alur uang\n', bold: true, color: C.red, fontSize: d.font + 4 },
      { text: 'Atur ulang cicilan & pengeluaran', color: C.grey, fontSize: d.small },
    ]
    : focus === null
      ? [{ text: 'SEMUA TANGGA\nTERPENUHI', bold: true, color: C.green, fontSize: d.font + 1 }]
      : [
        { text: 'FOKUS SEKARANG\n', bold: true, color: C.orange, fontSize: d.small, characterSpacing: 0.5 },
        { text: `Tangga ${at.indexOf(focus - 1) + 1}\n`, bold: true, color: C.navy, fontSize: d.font + 4 },
        { text: `${TANGGA_WORDS[FNA_TANGGA[focus - 1]]} · dari 5`, color: C.grey, fontSize: d.small },
      ];
  return {
    columns: [
      {
        width: stairW + gap,
        stack: [
          ...(layers ? [{ table: { widths: Array(5).fill(colW), body: [layers] }, layout: noLines }] : []),
          { canvas: rects, margin: [0, 4, 0, 2] },
          { table: { widths: Array(5).fill(colW), body: [labels] }, layout: noLines },
          box({
            text: [{ text: '0 Alur uang  ', bold: true }, { text: strip.text, bold: true }],
            color: TONE[strip.tone].fg, fontSize: d.font,
          } as Content, TONE[strip.tone].bg, d, [0, 4, gap, 0]),
          ...(a.priorityChanged ? [{ text: 'Urutan dipilih klien.', fontSize: d.small, color: C.grey, margin: [0, 3, 0, 0] }] : []),
        ],
      },
      { width: '*', stack: [box({ text: focusWords, alignment: 'center' } as Content, C.orangeTint, { ...d, pad: 12 }, [0, 18, 0, 0])] },
    ],
  } as Content;
}

/** The Proteksi row's *Kondisi sekarang*: the layers grouped by state, the ones not needed in grey (P0-2). */
function protectionNow(layers: readonly FnaLayer[], d: FnaDensity): Content {
  const groups: { words: string; names: string[]; grey: boolean }[] = [];
  for (const words of ['ada', 'belum', 'belum perlu', 'tidak perlu', 'opsional']) {
    const names = layers.filter((l) => stateWords(l) === words).map((l) => LAYER_WORDS[l.key].toLowerCase());
    if (names.length > 0) groups.push({ words, names, grey: words !== 'ada' && words !== 'belum' });
  }
  return {
    text: groups.flatMap((g, i) => [
      { text: `${i === 0 ? capital(listWords(g.names)) : listWords(g.names)} ${g.words}`, color: g.grey ? C.grey : C.ink },
      ...(i < groups.length - 1 ? [{ text: '; ' }] : []),
    ]),
    fontSize: d.font,
  } as Content;
}

/** *Rp 260 jt dipindah ke dana rumah* (R3, UI-274): where the extra went. */
function movedWords(m: FnaPdfModel): string | null {
  const { move, goals } = m.analysis;
  const o = move?.options.find((x) => x.to === move.chosen);
  if (!o) return null;
  const g = o.goal === null ? undefined : goals.goals[o.goal];
  return `${rp(o.amountJt)} dipindah ke ${o.to === 'goals' ? (g ? goalFundWords(g) : 'tujuan') : o.to === 'pension' ? 'dana pensiun' : 'premi proteksi'}`;
}

/** **Temuan**: 0 and 1, then the steps in the client's order (R11), each with its explanation (R7). */
function temuan(m: FnaPdfModel, d: FnaDensity): Content {
  const a = m.analysis;
  const { cashflow: cf, emergency: em, protection: pr, goals: go, pension: pe } = a;
  const moved = movedWords(m);
  const rv = pe.retiredView;
  const row = (key: string, n: number, label: string, tone: FnaTone, now: string | Content, why: string, gap: string): TableCell[] => [
    { text: [badge(n, tone, d), { text: `  ${label}`, bold: true }], fontSize: d.font } as TableCell,
    cell(now, d),
    cell({ text: clip(whyText(m.why[key]) || why, WHY_MAX), color: C.grey, fontSize: d.small } as Content, d),
    { text: gap, bold: true, color: TONE[tone].fg, alignment: 'right', fontSize: d.font } as TableCell,
  ];
  const cashTone: FnaTone = cf.safe && cf.spareTone === 'ok' ? 'ok' : cf.spareJt > 0 ? 'warn' : 'bad';
  const rows: Record<FnaTangga, (n: number) => TableCell[]> = {
    emergency: (n) => row('finding.emergency', n, 'Dana darurat', em.tone, `Ada ${num(em.months)} dari ${em.targetMonths} bulan`, '—',
      moved ?? (em.extraJt > 0 ? `Lebih ${rp(em.extraJt)}` : em.done ? 'Cukup' : `Kurang ${rp(em.gapJt)}`)),
    protection: (n) => row('finding.protection', n, 'Proteksi', pr.tone, protectionNow(pr.layers, d), '—', pr.done ? 'Lengkap' : 'Belum ada'),
    goals: (n) => row('finding.goals', n, 'Tujuan', go.tone, go.goals.length === 0 ? 'Belum ada tujuan' : `Butuh ${rp(go.monthlyJt)}/bln`, '—',
      go.goals.length === 0 ? '—' : go.done ? 'Bisa tercapai' : `Kurang ${rp(go.gapJt)}/bln`),
    pension: (n) => row('finding.pension', n, 'Pensiun', pe.tone,
      rv ? (rv.covered ? 'Penghasilan pensiun menutup biaya hidup' : `Cukup sampai usia ±${rv.lastsToAge ?? m.answers.client.age}`) : `Ada ${rp(pe.hasJt)} · pensiun usia ${pe.retireAge}`, '—',
      rv ? (rv.covered ? 'Cukup' : `Kurang ${rp(rv.livingJt - rv.incomeJt)}/bln`) : pe.done ? 'Cukup' : `Kurang ${rp(pe.gapJt)}`),
    legacy: (n) => row('sheet.legacy', n, 'Warisan', a.legacy.tone, a.legacy.prepared ? 'Sudah disiapkan' : 'Belum direncanakan', '—', a.legacy.prepared ? 'Ada' : 'Belum ada'),
  };
  return grid([84, 120, '*', 92], [
    [th('Tahap', d), th('Kondisi sekarang', d), th('Penjelasan', d), th('Celah', d, 'right')],
    row('finding.cashflow', 0, 'Alur uang', cashTone, `Sisa ${cf.sparePct}% dari penghasilan`, '—', cf.spareJt < 0 ? `Minus ${rp(-cf.spareJt)}/bln` : `Sisa ${rp(cf.spareJt)}/bln`),
    ...a.ladder.order.map((key, i) => rows[key](i + 1)),
  ], d);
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
    if (g === 'goals') words.push('Tujuan bisa tercapai');
    if (g === 'pension') words.push('Dana pensiun cukup');
    if (g === 'legacy') words.push('Warisan disiapkan');
    if (g === 'assets') words.push(`Punya ${listWords(a.assets.items.map((x) => inSentence(ASSET_WORDS[x.type])))}`);
  }
  if (words.length === 0) return null;
  return {
    text: words.flatMap((w, i) => [{ text: ` ✓ ${w} `, color: C.green, background: C.greenTint, bold: true }, ...(i < words.length - 1 ? [{ text: '   ' }] : [])]),
    fontSize: d.small, margin: [0, d.gap / 2, 0, 0],
  } as Content;
}

/** A grey label box: the client strip. */
function boxCell(label: string, value: Content[] | string, d: FnaDensity, fill: string = C.soft): TableCell {
  return {
    stack: [
      { text: label, fontSize: d.small, color: C.grey },
      typeof value === 'string' ? { text: value, bold: true, fontSize: d.font + 1.5 } : { text: value, bold: true, fontSize: d.font + 1.5 },
    ],
    fillColor: fill,
  } as TableCell;
}

const boxRow = (widths: (number | string)[], cells: TableCell[], margin: [number, number, number, number]): Content => ({
  table: { widths, body: [cells] },
  layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === 0 || i === cells.length ? 0 : 5), vLineColor: () => C.white, paddingLeft: () => 7, paddingRight: () => 7, paddingTop: () => 5, paddingBottom: () => 5 },
  margin,
}) as Content;

function pageOne(m: FnaPdfModel, d: FnaDensity): Content[] {
  const a = m.analysis;
  const c = m.answers.client;
  const chips = goodChips(m, d);
  // P0-1: *Ada tanggungan?* — the children, the spouse, or someone else the income supports.
  const dependants = !c.dependants ? 'Tidak ada' : c.children > 0 ? `${c.children} anak` : c.married ? 'Pasangan' : 'Ada';
  return [
    ...header(m, 'Financial Needs Analysis', `Laporan · ${dayWords(m.day)}`, true),
    boxRow(['*', 96, 96, 110], [
      boxCell('Klien', m.clientName.toUpperCase(), d),
      boxCell('Usia · status', `${c.age} th · ${c.married ? 'menikah' : 'lajang'}`, d),
      boxCell('Tanggungan', dependants, d),
      boxCell('Penghasilan', `${rp(a.cashflow.incomeJt)} / bln`, d),
    ], [0, 6, 0, 0]),
    h2('Posisi di tangga keuangan', d),
    staircase(m, d),
    h2('Temuan', d),
    temuan(m, d),
    ...(chips ? [h2('Sudah baik', d), chips] : []),
  ] as Content[];
}

// ------------------------------------------------------------------------------------------------ page 2

// The segitiga (P0-9): **one triangle**, the PDF mockup's viewBox 0 0 120 104 and its points; every edge one slope.
const SEGITIGA_VIEW_W = 120;
const SEGITIGA_WIDTH = 104;
const SEGITIGA_POINTS: Record<FnaLayer['key'], [number, number][]> = {
  life: [[60, 4], [78.1, 34], [41.9, 34]],
  income: [[39.5, 38], [80.5, 38], [97.5, 66], [22.5, 66]],
  health: [[20.1, 70], [99.9, 70], [118, 100], [2, 100]],
};
/**
 * The labels' baselines, as the mockup's `<text y>` — b's lowered to where the band is wide enough for *b Penghasilan* at
 * the floor's 7,9 pt (the mockup's 56 puts its ends over the edges).
 */
const SEGITIGA_LABEL_Y: Record<FnaLayer['key'], number> = { life: 28, income: 61.5, health: 89 };
const SEGITIGA_BOTTOM = 100;
const SEGITIGA_FONT = 7.9;

/** A layer's look in the segitiga (P0-9): covered, missing, or not needed (*opsional* drawn as not needed). */
const layerLook = (l: FnaLayer) => C.segitiga[l.state === 'covered' ? 'covered' : l.state === 'missing' ? 'missing' : 'notNeeded'];

/**
 * Its label: *a Kesehatan ✓*, *b Penghasilan*, *b · tidak perlu* — and at the apex the letter alone, as the PDF mockup
 * draws it (no room for a word there): *c*, *c ✓*, its state in its colour, its words in the table beside it.
 */
function layerLabel(l: FnaLayer): string {
  const letter = LAYER_LETTER[l.key];
  if (l.key === 'life') return l.state === 'covered' ? `${letter} ✓` : letter;
  if (l.state === 'covered') return `${letter} ${LAYER_WORDS[l.key]} ✓`;
  if (l.state === 'missing') return `${letter} ${LAYER_WORDS[l.key]}`;
  return `${letter} · ${stateWords(l)}`;
}

function segitiga(m: FnaPdfModel): Content {
  const s = SEGITIGA_WIDTH / SEGITIGA_VIEW_W;
  const keys = ['life', 'income', 'health'] as const;
  const layer = (key: FnaLayer['key']) => m.analysis.protection.layers.find((x) => x.key === key)!;
  const canvas = keys.map((key) => {
    const look = layerLook(layer(key));
    return {
      type: 'polyline', closePath: true, points: SEGITIGA_POINTS[key].map(([x, y]) => ({ x: x * s, y: y * s })),
      color: look.fill, lineColor: look.stroke, lineWidth: 1.2, lineJoin: 'round',
    };
  });
  // The labels sit on the shape: detached blocks placed back up from the canvas' foot, centred on the apex.
  const labels = keys.map((key) => ({
    text: layerLabel(layer(key)), bold: true, color: layerLook(layer(key)).text, fontSize: SEGITIGA_FONT, alignment: 'center',
    relativePosition: { x: 0, y: (SEGITIGA_LABEL_Y[key] - SEGITIGA_BOTTOM) * s - SEGITIGA_FONT },
  }));
  return {
    stack: [
      { canvas },
      ...labels,
      { text: 'SEGITIGA ASURANSI', fontSize: 7.9, bold: true, color: C.grey, alignment: 'center', characterSpacing: 0.3, margin: [0, 4, 0, 0] },
    ],
  } as Content;
}

/** One row of *Langkah berikutnya* in words (UI-290): its title, its grey line, its value and its explanation. */
function nextWords(r: FnaNextRow, m: FnaPdfModel): { title: string; line: string; value: string; why: string } {
  const a = m.analysis;
  const monthly = r.monthlyJt === null ? '—' : `±${rp(r.monthlyJt)} / bln`;
  if (r.kind === 'cashflow') {
    const cf = a.cashflow;
    const debts = cf.installmentOver || cf.spareJt < 0;
    return {
      title: debts ? 'Atur ulang cicilan' : 'Atur ulang pengeluaran hidup',
      value: cf.spareJt < 0 ? `Minus ${rp(-cf.spareJt)} / bln` : debts ? `Cicilan ${cf.installmentPct}%` : `Hidup ${cf.livingPct}%`,
      line: `Hidup maks ${m.patokan.livingMaxPct}% · cicilan maks ${m.patokan.installmentMaxPct}%`,
      why: whyText(m.why[cf.spareJt < 0 ? 'finding.cashflow' : debts ? 'flow.installment' : 'flow.living']),
    };
  }
  if (r.kind === 'starter') {
    const s = a.emergency.starter!;
    return { title: `Dana darurat awal ${s.months} bulan`, line: `Target ${rp(s.targetJt)}`, value: `Kurang ${rp(s.gapJt)}`, why: whyText(m.why['step.starter']) };
  }
  if (r.kind === 'emergency') return { title: 'Lengkapi dana darurat', line: `Kurang ${rp(a.emergency.gapJt)}`, value: monthly, why: whyText(m.why['step.emergency']) };
  if (r.kind === 'extra') {
    return { title: 'Pindahkan kelebihan dana darurat', line: 'Ke tujuan, pensiun, atau premi', value: rp(a.move?.amountJt ?? 0), why: whyText(m.why['step.extra']) };
  }
  if (r.kind === 'goal') {
    const g = a.goals.goals[r.goal!];
    return { title: `Tabung ${goalName(g)}`, line: `${rp(g.targetJt)} · ${g.years} tahun lagi`, value: `${jt(g.monthlyJt)} / bln`, why: whyText(m.why[`goal.${r.goal}`]) };
  }
  if (r.kind === 'pension') {
    const pe = a.pension;
    const product = pe.product ? `${pe.product.productName} · penyisihan ${monthly} sampai usia ${pe.retireAge}` : `Belum ada produk dana pensiun di katalog ${m.companyName ?? 'perusahaan'}`;
    return { title: r.safe ? `Pensiun usia ${pe.retireAge}: aman` : 'Atur rencana pensiun', line: `Usia ${pe.retireAge} · naik ${num(m.patokan.inflationPct)}% / th · ${product}`, value: monthly, why: whyText(m.why['sheet.pension']) };
  }
  if (r.kind === 'legacy') return { title: 'Siapkan warisan', line: 'Ahli waris · wasiat · daftar harta', value: '—', why: whyText(m.why['sheet.legacy']) };
  const l = a.protection.layers.find((x) => x.key === r.kind)!;
  return {
    title: `Proteksi ${LAYER_WORDS[l.key].toLowerCase()}${l.added ? ' (opsional)' : ''}`,
    line: l.rate && l.premiumJt !== null ? `${l.rate.productName} · ${monthly}${l.aboveTable ? ' · di atas tabel, perlu cek underwriting' : ''}` : `Belum ada produk di katalog ${m.companyName ?? 'perusahaan'}`,
    value: l.coverJt === null ? 'Rawat inap' : rp(l.coverJt), why: whyText(m.why[`cover.${l.key}`]),
  };
}

function pageTwo(m: FnaPdfModel, d: FnaDensity): Content[] {
  const rows = m.analysis.next;
  const c = m.answers.client;
  // R10: the colour follows the kind of step — Foundation red, Growth / Freedom amber — never its place.
  const body = rows.map((r, i) => {
    const w = nextWords(r, m);
    const tone = r.safe ? TONE.ok : r.group === 'foundation' ? TONE.bad : TONE.warn;
    return [
      cell({ text: ` ${i + 1} `, bold: true, color: tone.fg, background: tone.bg, alignment: 'center' } as Content, d),
      cell({
        stack: [
          { text: w.title, bold: true, fontSize: d.font + 0.5 },
          { text: w.line, color: C.ink, fontSize: d.small },
          ...(w.why ? [{ text: clip(w.why, WHY_MAX), color: C.grey, fontSize: d.small }] : []),
        ],
      } as Content, d),
      cell({ text: w.value, bold: true, alignment: 'right' } as Content, d),
    ] as TableCell[];
  });
  const first = rows[0];
  const missing = m.analysis.protection.missing.length > 0;
  const list = grid([20, '*', 92], [[th('', d), th('Langkah', d), th('Nilai', d, 'right')], ...body], d);
  return [
    ...header(m, 'Langkah berikutnya', `${m.clientName.toUpperCase()} · ${dayWords(m.day)}`, false),
    h2('Langkah berikutnya', d, rows.length === 0 ? 'Semua aman' : `${rows.length} langkah · ${first.group === 'foundation' ? 'Prioritas 1' : 'Prioritas 2'}`),
    ...(rows.length === 0
      ? [{ text: `Cek ulang setahun sekali. Naikkan investasi saat gaji naik, +${num(m.patokan.inflationPct)}% / th.`, fontSize: d.font, margin: [0, 4, 0, 0] } as Content]
      : [missing ? { columns: [{ width: '*', stack: [list] }, { width: SEGITIGA_WIDTH, stack: [segitiga(m)] }], columnGap: 10 } as Content : list]),
    {
      text: `Produk = contoh dari katalog perusahaan; premi perkiraan dari tabel premi · ${c.gender === 'female' ? 'perempuan' : 'laki-laki'} ${c.age} th, ${c.smoker ? '' : 'tidak '}merokok · bukan penawaran.`,
      fontSize: d.small, color: C.grey, margin: [0, d.gap, 0, 0],
    },
  ] as Content[];
}

// ------------------------------------------------------------------------------------------------ page 3

/** ***Alur uang · ideal per bulan*** (R12, UI-293): the stacked bar, then one line per row in the client's order. */
function flow(m: FnaPdfModel, d: FnaDensity): Content[] {
  const x = m.analysis.ideal;
  const p = m.patokan;
  const share = (v: number) => `${x.incomeJt > 0 ? Math.round((v / x.incomeJt) * 100) : 0}%`;
  const line = (n: string, name: string, label: string, v: number, over: boolean, left = false): TableCell[] => [
    cell({ text: n, bold: true, color: C.grey, alignment: 'center' } as Content, d),
    cell({ text: name, bold: true } as Content, d),
    cell({ text: label, color: over ? C.red : C.grey, fontSize: d.small } as Content, d),
    cell({ text: share(v), alignment: 'right', color: over ? C.red : C.grey } as Content, d),
    cell({ text: v < 0 ? `−${jt(-v)}` : jt(v), bold: true, alignment: 'right', color: over ? C.red : left && v > 0 ? C.green : C.ink } as Content, d),
  ];
  const parts = [
    { key: 'living' as const, v: x.livingJt }, { key: 'installment' as const, v: x.installmentJt }, ...x.rows.map((r) => ({ key: r.key, v: r.amountJt })),
  ].filter((q) => q.v > 0);
  const total = Math.max(x.incomeJt, parts.reduce((s, q) => s + q.v, 0)) || 1;
  let at = 0;
  const bar = parts.map((q) => {
    const w = (q.v / total) * W;
    const rect = { type: 'rect', x: at, y: 0, w: Math.max(1, w - 1), h: 8, color: TANGGA_COLOUR[q.key] };
    at += w;
    return rect;
  });
  return [
    h2('Alur uang · ideal per bulan', d),
    { canvas: [{ type: 'rect', x: 0, y: 0, w: W, h: 8, color: C.line }, ...bar], margin: [0, 0, 0, 3] } as Content,
    grid([18, 90, '*', 40, 70], [
      [th('', d), th('Pos', d), th('Patokan', d), th('%', d, 'right'), th('Per bulan', d, 'right')],
      line('', 'Penghasilan', '', x.incomeJt, false),
      line('0', 'Hidup', `Maks ${p.livingMaxPct}% · ${jt(x.livingMaxJt)}`, x.livingJt, x.livingOver),
      line('0', 'Cicilan', `Maks ${p.installmentMaxPct}% · ${jt(x.installmentMaxJt)}`, x.installmentJt, x.installmentOver),
      ...x.rows.map((r, i) => line(String(i + 1), TANGGA_WORDS[r.key],
        `${r.shortJt > 0 ? `Kurang ${jt(r.shortJt)}` : r.key === 'legacy' ? '' : r.idealJt > 0 ? `Ideal ${jt(r.idealJt)}` : 'Cukup'}${r.manual ? ' · diisi manual' : ''}`, r.amountJt, r.shortJt > 0)),
      line('', '= Sisa', '', x.leftJt, x.leftJt < 0, true),
    ], d),
  ];
}

/** ***Strategi personal finance*** (UI-294) with ***Kesimpulan*** (R16) under it. */
function strategy(m: FnaPdfModel, d: FnaDensity): Content[] {
  const s = m.analysis.strategy;
  const enough = s.addJt <= 0;
  return [
    h2('Strategi personal finance', d, `sampai tangga ${s.target} · ${TANGGA_WORDS[s.targetKey]}`),
    {
      columns: [
        { text: enough ? 'Sudah cukup ✓' : `Tambah ${rp(s.addJt)} / bln`, bold: true, fontSize: d.font + 2, color: enough ? C.green : C.red },
        { text: `Penghasilan ${rp(m.analysis.cashflow.incomeJt)}${m.analysis.pension.retired ? '' : ` · usia pensiun ${s.retireAge} th`}`, alignment: 'right', color: C.grey },
      ],
      margin: [0, 0, 0, 2],
    } as Content,
    grid([18, '*', 130, 70], [
      [th('', d), th('Tangga', d), th('Butuh penghasilan', d, 'right'), th('', d)],
      ...s.ladder.map((r, i) => {
        const beyond = i > s.target;
        const grey = beyond ? C.grey : undefined;
        return [
          cell({ text: String(i), bold: true, color: C.grey, alignment: 'center' } as Content, d),
          cell({ text: r.key === 'cashflow' ? 'Alur uang' : TANGGA_WORDS[r.key], bold: !beyond, color: grey ?? C.ink } as Content, d),
          cell({ text: jt(r.incomeJt), alignment: 'right', color: grey ?? C.ink } as Content, d),
          cell({ text: r.ok ? '✓' : `+${jt(r.addJt)}`, bold: true, alignment: 'right', color: grey ?? (r.ok ? C.green : C.red) } as Content, d),
        ] as TableCell[];
      }),
    ], d),
    box({
      stack: [
        { text: 'KESIMPULAN', bold: true, color: C.orange, fontSize: d.small, characterSpacing: 0.5 },
        ...m.conclusion.map((sentence) => ({
          text: sentence.map((x) => ({ text: x.text, bold: !!x.strong, color: x.bad ? C.red : C.ink })), fontSize: d.font, margin: [0, 2, 0, 0],
        })),
      ],
    } as Content, C.soft, { ...d, pad: d.pad + 2 }, [0, d.gap, 0, 0]),
  ];
}

/** ***Asumsi*** (R8, UI-297), the last block: the Super Admin's values, the rupiah example moving with them. */
function assumptions(m: FnaPdfModel, d: FnaDensity): Content[] {
  const p = m.patokan;
  const real = Math.round((p.investReturnPct - p.inflationPct) * 10) / 10;
  const rows: [string, string, string][] = [
    ['Hasil investasi', `${num(p.investReturnPct)}% / th`, 'Rata-rata pasar jangka panjang.'],
    ['Inflasi', `${num(p.inflationPct)}% / th`, 'Patokan inflasi Indonesia.'],
    ['Dana hidup', `${p.pensionYears} × biaya hidup setahun`, `Contoh: dana Rp 100 jt → hasil ${num(p.investReturnPct)} jt / th → ${num(p.inflationPct)} jt kembali ke dana (ikut inflasi), ${num(real)} jt untuk hidup. Dana tidak pernah habis.`],
    ['Dana darurat', `${p.emergencyMonths} bulan`, 'Biaya hidup + cicilan.'],
    ['Proteksi penghasilan', `${p.ciCoverYears} tahun gaji`, 'Waktu pulih dari sakit kritis.'],
  ];
  return [
    h2('Asumsi', d, 'dipakai di semua hitungan'),
    grid([96, 112, '*'], rows.map(([name, value, line]) => [
      cell({ text: name, bold: true } as Content, d), cell(value, d), cell({ text: line, color: C.grey, fontSize: d.small } as Content, d),
    ]), d, 0),
    { text: 'Perkiraan, bukan janji hasil.', fontSize: d.small, color: C.grey, margin: [0, 2, 0, 0] } as Content,
  ];
}

function pageThree(m: FnaPdfModel, d: FnaDensity): Content[] {
  const agentName = (m.agent.name ?? '').toUpperCase();
  const sign = (who: string): Content => ({
    stack: [
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: W / 2 - 24, y2: 0, lineWidth: 0.8, lineColor: C.ink }], margin: [0, 26, 0, 3] },
      { text: who, fontSize: d.small, color: C.grey },
    ],
  }) as Content;
  return [
    ...header(m, 'Alur uang & strategi', `${m.clientName.toUpperCase()} · ${dayWords(m.day)}`, false),
    ...flow(m, d),
    ...strategy(m, d),
    { columns: [sign(`Klien · ${m.clientName.toUpperCase()} · tanggal`), sign(`Agen · ${agentName || '—'} · ${m.kpmName}${m.agent.phone ? ` · ${m.agent.phone}` : ''}`)], columnGap: 24 },
    ...assumptions(m, d),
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
  // Each page one stack at its own line height (the style a stack carries reaches every text inside it).
  const content: Content[] = pages.map((page, i) => ({
    stack: FNA_PAGES[page](m, densities[page]), lineHeight: densities[page].lead, ...(i > 0 ? { pageBreak: 'before' } : {}),
  }) as Content);
  const left = footerWords(m);
  return {
    pageSize: 'A4',
    pageOrientation: 'portrait',
    pageMargins: [MARGIN_X, MARGIN_TOP, MARGIN_X, MARGIN_BOTTOM],
    info: {
      title: `Financial Needs Analysis ${m.clientName} ${dayWords(m.day)}`,
      author: m.kpmName || 'AgencyBoost', producer: 'AgencyBoost', creator: 'AgencyBoost', creationDate: createdAt,
    },
    defaultStyle: { font: PDF_FONTS.REGULAR, fontSize: densities[0].font, color: C.ink, lineHeight: FNA_DENSITIES[0].lead },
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
