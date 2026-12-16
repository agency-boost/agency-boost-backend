import type { Content, ContentTable, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { FNA, FNA_TANGGA, type FnaPatokan, type FnaTangga } from '@/domain/constants/fna';
import { PDF_FONTS } from '@/modules/proposals/proposal-pdf.layout';
import { whyText, type FnaWhys } from './fna-explain';
import type { FnaAnalysis, FnaAnswers, FnaFixOption, FnaGoalView, FnaLayer, FnaMove, FnaTone } from './fna.formulas';
import {
  ASSET_WORDS, clip, dayWords, goalFundWords, goalName, INSTALLMENT_WORDS, jt, LAYER_LETTER, LAYER_WORDS, listWords, num,
  rp, rpSigned, TANGGA_WORDS,
} from './fna-words';

/**
 * **The Financial Needs Analysis' PDF: always exactly three A4 pages** (P19.39-T3 AC-2; ADR-0298 §7; R8 *PDF (owner 27
 * Nov, redone)*; *since P19.44 (ADR-0304):* the P0 spec of 2 Dec and its mockup the 2 December pdf fna hasil mockup, P19.44-T6
 * AC-6).
 *
 * - **Page 1 *Ringkasan***: the header, the client strip (*Umur*, the age at the next birthday), the ladder with *FOKUS
 *   SEKARANG* — ***0 · Alur uang*** in red while Langkah 0 is shown (P0-4) — and 0 Alur uang's strip (*✓ Aman*, red
 *   *Minus Rp x jt / bln*, amber *Cicilan x% — maks 30%*; never *Perlu dicek*), the Temuan table with P0's words and the
 *   patokan in the Patokan column, *Sudah baik*, Alur uang's bars and table (Proteksi's *"Butuh x jt · dapat y jt dari
 *   sisa"*), the Strategi table.
 * - **Page 2 *Langkah berikutnya***: one block per `analysis.steps` entry, numbered by its tangga — 0 *Atur ulang cicilan
 *   & pengeluaran*, 1 *Dana darurat* / *Dana darurat awal 1 bulan* / *Pindahkan kelebihan dana darurat*, 2 Proteksi with
 *   the segitiga (**one triangle**, P0-9) and the company's product and premium per layer, 3 Tujuan, 4 *Atur rencana
 *   pensiun* — each with its grey *Hitungan ·* / *Kenapa ·* line, **the ⓘ text itself** (`FnaPdfModel.why`; P0-8 *PDF*),
 *   its options and the saran.
 * - **Page 3 *Kalkulator alokasi***: the base numbers with **the real sisa** (P0-7), the table per tangga with its
 *   settings (*"sudah ada (tidak dihitung)"*, *"belum perlu"*), *Dibagi* — a red *Minus x jt* pill below zero, never *Pas
 *   ✓* — and *Kebutuhan belum tertutup*, the income each tangga needs, the *Catatan* in P0's words, the signature lines
 *   and the agent.
 * - **One protection number** (P0-6): `protection.needJt` on every page; **no 10% premium budget** anywhere.
 * - **KPM name only**: the brand and the office, never the insurer's logo; never the short form of the name.
 * - **Every % and ×** is read from `patokan` or the analysis, never written here.
 * - **The overflow rules** (R8): at most three goals in a table (the top three by monthly need, then *"+n tujuan lain,
 *   total Rp x jt / bln"*); three options a langkah (four for Langkah 0 and 4, whose spec lists four); a cell's text cut to
 *   two lines (`clip`); and if a page still overflows, **the padding first, then the font**, never below 10,5 px
 *   (`FNA_DENSITIES`), the saran, the footer and the signatures always kept. The builder lays each page out alone at each
 *   density, most room first, and keeps for each the first that fits one page — so a short page is not shrunk for a
 *   long one.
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
  /** **The ⓘ texts in Indonesian** (`fna-explain.ts`): the PDF prints them as its grey *Hitungan ·* / *Kenapa ·* lines (P0-8). */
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
/** A grey *Hitungan ·* line: at most two lines (R8's cell rule). */
const WHY_MAX = 230;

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

const saran = (text: string, d: FnaDensity): Content =>
  box({ text: [{ text: 'Saran: ', bold: true, color: C.green }, { text }], fontSize: d.font } as Content, C.greenTint, d);

/** A pill: bold text on its tone's tint, a no-break space each side, never wrapped (an `auto` column would break it). */
const pill = (text: string, tone: FnaTone, d: FnaDensity): Content =>
  ({ text: `\u00A0${text}\u00A0`, bold: true, color: TONE[tone].fg, background: TONE[tone].bg, fontSize: d.font, noWrap: true }) as Content;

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
        { text: `Tangga ${focus}\n`, bold: true, color: C.navy, fontSize: d.font + 4 },
        { text: `${TANGGA_WORDS[FNA_TANGGA[focus - 1]]} · dari 5`, color: C.grey, fontSize: d.small },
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
            text: [{ text: '0 Alur uang  ', bold: true }, { text: strip.text, bold: true }],
            color: TONE[strip.tone].fg, fontSize: d.font,
          } as Content, TONE[strip.tone].bg, d, [0, 4, gap, 0]),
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

/** The Proteksi row's *Patokan*: each layer's santunan with its × (P0-2, P0-10 point 2), or why it is not needed. */
function protectionRule(m: FnaPdfModel): string {
  const p = m.patokan;
  const income = m.analysis.protection.layers.find((l) => l.key === 'income')!;
  const life = m.analysis.protection.layers.find((l) => l.key === 'life')!;
  const parts: string[] = [];
  parts.push(income.state === 'covered' || income.state === 'missing'
    ? `penghasilan ${rp(income.coverJt ?? 0)} (${p.ciCoverYears}×)` : `penghasilan ${stateWords(income)}`);
  parts.push(life.state === 'covered' || life.state === 'missing'
    ? `jiwa ${rp(life.coverJt ?? 0)} (${life.mortgageJt > 0 ? `sisa utang ${rp(life.mortgageJt)} + ` : ''}biaya hidup setahun ÷ (${num(p.investReturnPct)}% − ${num(p.inflationPct)}%)${m.answers.client.dependants ? ' · ada tanggungan' : ''})`
    : life.state === 'optional' ? 'jiwa opsional (sudah pensiun)' : 'jiwa belum perlu (tidak ada tanggungan)');
  return capital(parts.join(', '));
}

/** The pension's basis in words: *Biaya hidup Rp 10 jt* — or *70% gaji Rp 10,5 jt* where capped — and the cicilan after. */
function pensionBasis(m: FnaPdfModel): string {
  const pe = m.analysis.pension;
  const lead = pe.capped ? `${m.patokan.pensionIncomePct}% gaji ${rp(pe.capJt)}` : `Biaya hidup ${rp(pe.livingJt)}`;
  return pe.installmentsAfterJt > 0 ? `(${lead} + cicilan ${rp(pe.installmentsAfterJt)})` : lead;
}

function temuan(m: FnaPdfModel, d: FnaDensity): Content {
  const a = m.analysis;
  const p = m.patokan;
  const { cashflow: cf, emergency: em, protection: pr, goals: go, pension: pe } = a;
  const gapCell = (text: string, tone: FnaTone): TableCell => ({ text, bold: true, color: TONE[tone].fg, alignment: 'right', fontSize: d.font, noWrap: true }) as TableCell;
  const name = (n: number, label: string, tone: FnaTone): TableCell => ({ text: [badge(n, tone, d), { text: `  ${label}`, bold: true }], fontSize: d.font } as TableCell);
  const { shown, more, moreMonthlyJt } = goalsShown(go.goals);
  const goalsNow = shown.length === 0 ? 'Belum ada tujuan' : clip(
    shown.map((g, i) => goalLine(g, i === 0)).join(' · ') + (more > 0 ? ` · +${more} tujuan lain` : ''), 110,
  );
  const goalsRule = shown.length === 0 ? '—' : clip(
    `Rp ${shown.map((g) => num(g.monthlyJt)).join(' + ')}${more > 0 ? ` + ${num(moreMonthlyJt)}` : ''} = ${rp(go.monthlyJt)} / bln · mampu ${rp(go.ableJt)}`, 110,
  );
  const cashTone: FnaTone = cf.safe && cf.spareTone === 'ok' ? 'ok' : cf.spareJt > 0 ? 'warn' : 'bad';
  // P0-5: above the target, *Ada x dari n bulan* and a green *Lebih Rp y jt* — never *Kurang Rp −y*.
  const emergencyRow: TableCell[] = em.extraJt > 0
    ? [cell(`${rp(em.savedJt)} · ada ${num(em.months)} dari ${em.targetMonths} bulan`, d), gapCell(`Lebih ${rp(em.extraJt)}`, 'ok')]
    : [cell(`${rp(em.savedJt)} · cukup ${num(Math.floor(em.months))} bulan`, d), gapCell(em.done ? 'Cukup' : `Kurang ${rp(em.gapJt)}`, em.done ? 'ok' : 'bad')];
  // P0-3: the retired path — the pension income against the living cost, never a retirement age or a saving.
  const rv = pe.retiredView;
  const pensionRow: TableCell[] = rv
    ? [
      cell(rv.covered ? 'Penghasilan pensiun menutup biaya hidup' : rv.lastsToAge !== null ? `Cukup sampai usia ±${rv.lastsToAge}` : 'Penghasilan pensiun belum menutup biaya hidup', d),
      cell(rv.covered
        ? `Penghasilan pensiun ${rp(rv.incomeJt)} ≥ biaya hidup ${rp(rv.livingJt)}`
        : `Tabungan + aset ${rp(rv.savingsJt)}, kurang ${rp(rv.shortYearJt)} / th`, d),
      gapCell(rv.covered ? 'Cukup' : `Kurang ${rp(rv.shortYearJt)}/th`, rv.covered ? 'ok' : 'bad'),
    ]
    : [
      cell(`Ada ${rp(pe.hasJt)} · pensiun usia ${pe.retireAge} (${pe.yearsLeft} th lagi)`, d),
      cell(`${pensionBasis(m)} × 12 × ${p.pensionYears} = ${rp(pe.fundNeededJt)}${pe.capped ? '' : ` (maks ${p.pensionIncomePct}% gaji)`}`, d),
      gapCell(pe.done ? 'Cukup' : `Kurang ${rp(pe.gapJt)}`, pe.done ? 'ok' : 'bad'),
    ];
  const rows: TableCell[][] = [
    [
      name(0, 'Alur uang', cashTone),
      cell(`Penghasilan ${num(cf.incomeJt)} − hidup ${num(cf.livingJt)} − cicilan ${num(cf.installmentJt)} jt`, d),
      cell(`Sisa ${p.savingMinPct}–${p.savingMaxPct}%${cf.installmentOver ? ` · cicilan maks ${p.installmentMaxPct}%` : ''}`, d),
      gapCell(cf.spareJt < 0 ? `Minus ${rp(-cf.spareJt)}/bln` : `Sisa ${rp(cf.spareJt)}/bln`, cashTone),
    ],
    [
      name(1, 'Dana darurat', em.tone),
      emergencyRow[0],
      cell(`${em.targetMonths} × ${rp(em.monthlyCostJt)} = ${rp(em.targetJt)}`, d),
      emergencyRow[1],
    ],
    [
      name(2, 'Proteksi', pr.tone),
      cell(protectionNow(pr.layers, d), d),
      cell(protectionRule(m), d),
      gapCell(pr.done ? 'Lengkap' : 'Belum ada', pr.done ? 'ok' : 'bad'),
    ],
    [
      name(3, 'Tujuan', go.tone),
      cell(goalsNow, d),
      cell(goalsRule, d),
      gapCell(go.goals.length === 0 ? '—' : go.done ? 'Muat' : `Kurang ${rp(go.gapJt)}/bln`, go.goals.length === 0 ? 'none' : go.done ? 'ok' : 'bad'),
    ],
    [name(4, 'Pensiun', pe.tone), ...pensionRow],
    [
      name(5, 'Warisan', a.legacy.tone),
      cell(a.legacy.prepared ? 'Sudah disiapkan' : 'Belum direncanakan', d),
      cell('Wasiat & ahli waris', d),
      gapCell(a.legacy.prepared ? 'Ada' : 'Belum ada', a.legacy.prepared ? 'ok' : 'bad'),
    ],
  ];
  return grid([78, '*', '*', 86], [[th('Tahap', d), th('Kondisi sekarang', d), th('Patokan', d), th('Celah', d, 'right')], ...rows], d);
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
  // P0-6: Ideal's proteksi is what the order rule gives from the money left, up to the one need.
  const protectionNeed = f.needsJt[1];
  const protectionIdeal = rows.find((r) => r.key === 'protection')?.idealJt ?? 0;
  const body: TableCell[][] = [
    [th('Per bulan', d), th('Sekarang', d, 'right'), th('Ideal', d, 'right')],
    ...(tailEmpty ? rows.slice(0, 4) : rows).flatMap((r) => [
      [
        cell(words[r.key], d),
        cell({ text: amount(r.nowJt), color: r.nowJt > 0 ? C.navy : C.grey, bold: true, alignment: 'right', fontSize: d.font } as Content, d),
        cell({ text: [...arrow(r.nowJt, r.idealJt), { text: amount(r.idealJt), color: r.idealJt > 0 ? C.navy : C.grey }], bold: true, alignment: 'right', fontSize: d.font } as Content, d),
      ] as TableCell[],
      ...(r.key === 'protection' && protectionNeed > 0 ? [[
        cell({ text: `Butuh ${jt(protectionNeed)} · dapat ${jt(protectionIdeal)} dari sisa`, colSpan: 3, color: C.grey, fontSize: d.small, alignment: 'right' } as Content, d),
        {} as TableCell, {} as TableCell,
      ]] : []),
    ]),
    ...(tailEmpty ? [[cell('3 Tujuan · 4 Pensiun · 5 Warisan', d), cell({ text: '—', color: C.grey, alignment: 'right' } as Content, d), cell({ text: '—', color: C.grey, alignment: 'right' } as Content, d)]] : []),
    [cell({ text: 'Penghasilan', bold: true } as Content, d), cell({ text: jt(f.incomeJt), bold: true, alignment: 'right' } as Content, d), cell({ text: jt(f.incomeJt), bold: true, alignment: 'right' } as Content, d)],
  ];
  const parts = (side: 'nowJt' | 'idealJt') => rows.map((r) => ({ key: r.key, jt: r[side] }));
  // P0-3: a retiree's ideal living cost is today's — no *hidup maks 50%* line.
  const rule = m.analysis.pension.retired
    ? `${whyText(m.why['flow.living'])} Cicilan tetap, sisanya mengisi tangga 1 → 5 berurutan.`.trim()
    : `Ideal: hidup maks ${m.patokan.livingMaxPct}%, cicilan tetap (maks ${m.patokan.installmentMaxPct}%), sisanya mengisi tangga 1 → 5 berurutan.`;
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
          { text: rule, fontSize: d.small, color: C.grey, margin: [0, 2, 0, 0] },
        ],
      },
      { width: '*', stack: [grid(['*', 48, 56], body, d)], margin: [8, 0, 0, 0] },
    ],
  } as Content;
}

function strategy(m: FnaPdfModel, d: FnaDensity): Content {
  const names = { 2: 'Tangga 2 · Proteksi', 3: 'Tangga 3 · Tujuan', 4: 'Tangga 4 · Pensiun', 5: 'Tangga 5 · Warisan' } as const;
  const retired = m.analysis.pension.retired;
  const body: TableCell[][] = [
    [th('Sampai', d), th('Penghasilan diperlukan', d, 'right'), th('Tambahan / bln', d, 'right'), th('Atau hemat biaya hidup', d)],
    ...m.analysis.strategy.all.map((t) => [
      cell({ text: `${names[t.target]}${t.target === 4 && !retired ? ` usia ${t.retireAge}` : ''}`, bold: true } as Content, d),
      cell({ text: rp(t.requiredJt), alignment: 'right' } as Content, d),
      cell({ text: t.addJt > 0 ? `+${rp(t.addJt)}` : 'Sudah cukup', bold: true, color: t.addJt > 0 ? C.red : C.green, alignment: 'right' } as Content, d),
      cell({ text: t.addJt <= 0 ? '—' : t.saveTo === null ? 'Hemat saja tidak cukup' : `${rp(t.addJt)}, jadi ${rp(t.saveTo)}`, color: t.addJt > 0 && t.saveTo === null ? C.grey : C.ink } as Content, d),
    ] as TableCell[]),
  ];
  return grid(['*', 96, 80, 150], body, d);
}

/** A grey label box: the client strip and the Kalkulator's base numbers. */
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
    ...(chips ? [chips] : []),
    h2('Alur uang per bulan · sekarang vs ideal', d),
    flow(m, d),
    h2('Strategi · supaya sampai tangga berikutnya', d),
    strategy(m, d),
  ] as Content[];
}

// ------------------------------------------------------------------------------------------------ page 2

/** One option row: the choice, its figure, the plus and the minus; `chosen` bold with ✓ (*Pakai saran ini*). */
interface OptionRow { name: string; value: string; plus: string; minus: string; chosen?: boolean }

const optionsTable = (rows: OptionRow[], d: FnaDensity, valueHead = 'Per bulan', max: number = FNA.PDF_OPTIONS): Content => grid(
  ['*', 68, 110, 110],
  [
    [th('Pilihan', d), th(valueHead, d, 'right'), th('Kelebihan', d), th('Kekurangan', d)],
    ...rows.slice(0, max).map((o) => [
      cell({ text: clip(`${o.chosen ? '✓ ' : ''}${o.name}`, 64), bold: !!o.chosen } as Content, d),
      cell({ text: o.value, bold: true, alignment: 'right' } as Content, d),
      cell({ text: clip(o.plus, 44), color: C.green } as Content, d), cell({ text: clip(o.minus, 44), color: C.red } as Content, d),
    ] as TableCell[]),
  ],
  d,
);

/** The grey *Hitungan ·* / *Kenapa ·* line: the ⓘ texts (P0-8 *PDF*), cut to two lines. */
const whyLine = (parts: [string, string | undefined][], d: FnaDensity): Content | null => {
  const shown = parts.filter((x): x is [string, string] => !!x[1]);
  if (shown.length === 0) return null;
  return {
    text: shown.flatMap(([label, text], i) => [
      { text: `${i > 0 ? '  ' : ''}${label} · `, bold: true },
      { text: clip(text, WHY_MAX) },
    ]),
    fontSize: d.font, color: C.grey, margin: [0, 0, 0, 3],
  } as Content;
};

interface Block {
  n: number; title: string; pill: { text: string; tone: FnaTone };
  why: Content | null; table: Content | null; tips?: string; saran: string; side?: Content;
}

function langkahBlock(b: Block, d: FnaDensity): Content {
  const head: Content = {
    columns: [
      { text: [{ text: ` ${b.n} `, bold: true, color: C.orange, background: C.orangeTint }, { text: `  ${b.title}`, bold: true, fontSize: d.font + 1.5 }], fontSize: d.font },
      { ...(pill(b.pill.text, b.pill.tone, d) as object), alignment: 'right', width: 'auto' } as unknown as Content,
    ],
    margin: [0, 0, 0, 3],
  } as Content;
  const main: Content[] = [
    ...(b.table ? [b.table] : []),
    ...(b.tips ? [{ text: [{ text: 'Tips · ', bold: true }, { text: b.tips }], fontSize: d.small, color: C.grey, margin: [0, 3, 0, 0] } as Content] : []),
  ];
  const body: Content[] = [
    head,
    ...(b.why ? [b.why] : []),
    ...(b.side && main.length > 0 ? [{ columns: [{ width: SEGITIGA_WIDTH, stack: [b.side] }, { width: '*', stack: main }], columnGap: 8 } as Content] : main),
    saran(b.saran, d),
  ];
  return {
    table: { widths: ['*'], body: [[{ stack: body }]] },
    layout: {
      hLineWidth: () => 1.2, vLineWidth: () => 1.2, hLineColor: () => C.line, vLineColor: () => C.line,
      paddingLeft: () => 9, paddingRight: () => 9, paddingTop: () => d.pad + 2, paddingBottom: () => d.pad + 2,
    },
    margin: [0, 0, 0, d.gap],
  } as unknown as Content;
}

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

/** **Langkah 0's options** (P0-4; P0-10 point 1), each with its effect on sisa a month. */
function fixRow(o: FnaFixOption, m: FnaPdfModel): OptionRow {
  const value = `+${rp(o.effectJt)}`;
  if (o.kind === 'pay_card') return { name: 'Lunasi kartu kredit & paylater dulu', value, plus: 'Bunga paling tinggi hilang', minus: 'Perlu dana pelunasan' };
  if (o.kind === 'pay_smallest') return { name: `Lunasi cicilan terkecil dulu (${INSTALLMENT_WORDS[o.type!]})`, value, plus: 'Sisa langsung naik', minus: 'Perlu dana pelunasan' };
  if (o.kind === 'extend') return { name: `Perpanjang tenor / refinance (${INSTALLMENT_WORDS[o.type!]})`, value, plus: `Cicilan turun ke ${m.patokan.installmentMaxPct}%`, minus: 'Bunga total lebih besar' };
  return { name: 'Potong 1–2 pengeluaran rutin', value, plus: 'Tanpa utang baru', minus: 'Perlu disiplin' };
}

/** The saran's words for Langkah 0's first option: *lunasi cicilan kendaraan dulu*. */
function fixLead(o: FnaFixOption): string {
  if (o.kind === 'pay_card') return 'lunasi kartu kredit & paylater dulu';
  if (o.kind === 'pay_smallest') return `lunasi cicilan ${INSTALLMENT_WORDS[o.type!]} dulu`;
  if (o.kind === 'extend') return `perpanjang tenor ${INSTALLMENT_WORDS[o.type!]}`;
  return 'potong 1–2 pengeluaran rutin';
}

/** ***Pindahkan kelebihan dana darurat***'s options (P0-5), each with its new per-month figure. */
function moveRow(o: FnaMove['options'][number], m: FnaPdfModel, chosen: boolean): OptionRow {
  const goals = m.analysis.goals.goals;
  if (o.to === 'goals') {
    const g = goals[o.goal ?? 0];
    return { name: `Ke tujuan ${g ? goalName(g) : 'terdekat'} (${rp(o.amountJt)})`, value: rp(o.afterJt), plus: `Turun dari ${rp(o.beforeJt)}`, minus: 'Terpakai untuk tujuan', chosen };
  }
  if (o.to === 'pension') {
    return { name: `Ke dana pensiun (${rp(o.amountJt)})`, value: `±${rp(o.afterJt)}`, plus: `Turun dari ±${rp(o.beforeJt)}`, minus: 'Baru dipakai saat pensiun', chosen };
  }
  return { name: `Sebagian ke premi proteksi tahun pertama (${rp(o.amountJt)})`, value: rp(o.afterJt), plus: `Turun dari ${rp(o.beforeJt)}`, minus: 'Tahun berikutnya dari sisa', chosen };
}

/** Where a move option sends the money, in words: *dana pendidikan*, *dana pensiun*, *premi proteksi tahun pertama*. */
function moveWhere(o: FnaMove['options'][number], m: FnaPdfModel): string {
  if (o.to === 'goals') {
    const g = m.analysis.goals.goals[o.goal ?? 0];
    return g ? goalFundWords(g) : 'tujuan terdekat';
  }
  return o.to === 'pension' ? 'dana pensiun' : 'premi proteksi tahun pertama';
}

function pageTwo(m: FnaPdfModel, d: FnaDensity): Content[] {
  const a = m.analysis;
  const p = m.patokan;
  const why = Object.fromEntries(Object.entries(m.why).map(([k, w]) => [k, whyText(w)])) as Record<string, string>;
  const blocks: Content[] = [];
  for (const step of a.steps) {
    const n = step.tangga;
    if (step.kind === 'cashflow' && a.cashflow.fix) {
      // P0-4: Langkah 0 *Atur ulang cicilan & pengeluaran* — its options by type, each with what it adds to the sisa.
      const cf = a.cashflow;
      const fix = cf.fix!;
      const strip = cashStrip(m);
      const rows = fix.options.map((o) => fixRow(o, m));
      const first = fix.options[0];
      const lead = first ? `${fixLead(first)}, sisa naik ${rp(first.effectJt)} / bln. ` : '';
      blocks.push(langkahBlock({
        n, title: 'Atur ulang cicilan & pengeluaran', pill: strip,
        why: whyLine([['Hitungan', why['step.cashflow']]], d),
        table: optionsTable(rows, d, 'Sisa / bln', FNA.PDF_OPTIONS + 1),
        saran: `${lead}Target: cicilan ≤ ${p.installmentMaxPct}% dan sisa ≥ ${p.savingMinPct}%.`,
      }, d));
    }
    if (step.kind === 'starter' && a.emergency.starter) {
      // P0-4: while Langkah 0 is shown, one month of (hidup + cicilan) first; the full target after Proteksi.
      const e = a.emergency;
      const st = e.starter!;
      blocks.push(langkahBlock({
        n, title: `Dana darurat awal ${st.months} bulan`, pill: { text: `Rp ${num(e.savedJt)} / ${jt(st.targetJt)}`, tone: 'warn' },
        why: whyLine([['Hitungan', why['step.starter']]], d), table: null,
        saran: `kumpulkan ${rp(st.gapJt)} lagi sampai ${rp(st.targetJt)} di tabungan; penuh ${e.targetMonths} bulan (${rp(e.targetJt)}) setelah proteksi.`,
      }, d));
    }
    if (step.kind === 'emergency') {
      const e = a.emergency;
      const o = Object.fromEntries(e.options.map((x) => [x.months, x.monthlyJt]));
      const rows: OptionRow[] = [];
      if (e.depositCovers) rows.push({ name: `Pindahkan ${rp(e.gapJt)} dari deposito`, value: '—', plus: 'Langsung penuh', minus: `Deposito tinggal ${rp(Math.max(0, e.depositJt - e.gapJt))}` });
      rows.push({
        name: `Sisihkan, penuh dalam ${e.fillMonths} bulan`, value: rp(e.monthlyJt), plus: e.depositCovers ? 'Deposito utuh' : 'Penuh paling cepat',
        minus: e.monthlyJt > a.cashflow.spareJt ? `Lebih dari sisa ${rp(Math.max(0, a.cashflow.spareJt))}` : `Muat di sisa ${rp(a.cashflow.spareJt)}`,
      });
      rows.push({ name: 'Sisihkan, penuh dalam 18 / 24 bulan', value: `${rp(o[18])} / ${num(o[24])} jt`, plus: 'Lebih ringan', minus: 'Lebih lama terlindungi' });
      blocks.push(langkahBlock({
        n, title: `Dana darurat · lengkapi ${rp(e.gapJt)}`, pill: { text: `Rp ${num(e.savedJt)} / ${jt(e.targetJt)}`, tone: 'warn' },
        why: whyLine([['Kenapa', why['finding.emergency']]], d),
        table: optionsTable(rows, d),
        saran: e.depositCovers
          ? `pindahkan ${rp(e.gapJt)} dari deposito; simpan 1 bulan di tabungan, sisanya reksa dana pasar uang (cair 1–2 hari).`
          : `sisihkan ${rp(e.monthlyJt)} / bulan; simpan 1 bulan di tabungan, sisanya reksa dana pasar uang (cair 1–2 hari).`,
      }, d));
    }
    if (step.kind === 'extra' && a.move) {
      // P0-5: the extra over the target, where it can go, each with its new per-month figure; the one applied marked.
      const mv = a.move;
      const e = a.emergency;
      const chosen = mv.options.find((o) => o.to === mv.chosen) ?? null;
      const best = chosen ?? mv.options[0];
      const where = best ? ` ${rp(best.amountJt)} ke ${moveWhere(best, m)} → ${best.to === 'pension' ? '±' : ''}${rp(best.beforeJt)} jadi ${best.to === 'pension' ? '±' : ''}${rp(best.afterJt)} / bulan.` : '';
      blocks.push(langkahBlock({
        n, title: 'Pindahkan kelebihan dana darurat', pill: { text: `Lebih ${rp(mv.amountJt)}`, tone: 'ok' },
        why: whyLine([['Kenapa', 'Uang di tabungan biasa kalah dengan inflasi.'], ['Hitungan', why['step.extra']]], d),
        table: optionsTable(mv.options.map((o) => moveRow(o, m, o.to === mv.chosen)), d),
        tips: 'Simpan dalam bentuk yang sesuai jangka waktu tujuan (< 3 th deposito / RDPU / SBN; 3–5 th obligasi / RD pendapatan tetap; > 5 th RD saham / campuran).',
        saran: chosen
          ? `sudah dipakai —${where} Simpan ${rp(e.targetJt)} di tabungan / RDPU.`
          : `simpan ${rp(e.targetJt)} di tabungan / RDPU. Pindahkan${where}`,
      }, d));
    }
    if (step.kind === 'protection') {
      const pr = a.protection;
      const firstMissing = pr.missing[0]?.key ?? null;
      const rows: TableCell[][] = pr.layers.map((l) => {
        const needed = l.state === 'covered' || l.state === 'missing';
        const plan = !l.rate ? null : l.key === 'health' ? l.rate.plan : l.rate.payTermYears ? `bayar ${l.rate.payTermYears} th` : l.rate.plan;
        const product = needed && l.rate
          ? [{ text: l.rate.productName, bold: true, color: C.navy }, ...(plan ? [{ text: ` · ${plan}`, color: C.grey, fontSize: d.small }] : [])]
          : [{ text: '—', color: C.grey }];
        const target = l.state === 'not_needed' ? (l.reason === 'retired' ? 'sudah tidak bekerja' : 'belum ada yang bergantung pada penghasilan')
          : l.state === 'optional' ? 'sudah pensiun'
            : l.key === 'health' ? 'rawat inap selain BPJS'
              : l.key === 'income' ? `sakit kritis · ${p.ciCoverYears} × ${rp(pr.yearlyIncomeJt)}`
                : `santunan keluarga · ${l.mortgageJt > 0 ? `${rp(l.mortgageJt)} + ` : ''}${rp(l.livingYearJt)} ÷ (${num(p.investReturnPct)}% − ${num(p.inflationPct)}%)`;
        const above = l.state === 'missing' && l.aboveTable ? '\n± perkiraan · di atas tabel, perlu cek underwriting' : '';
        // P0-6: only a missing layer is priced into the total; P0-2: no product for the age reads so, never blank or 0.
        const premium = l.state !== 'missing' ? { text: 'tidak dihitung', color: C.grey, fontSize: d.small }
          : l.premiumJt === null ? { text: 'Tidak ada produk untuk usia ini', color: C.red, fontSize: d.small }
            : { text: `±${rp(l.premiumJt)}`, bold: true };
        const status = l.state === 'covered' ? { text: '✓ Sudah ada', color: C.green }
          : l.state === 'missing' ? (l.key === firstMissing ? { text: 'Mulai ini', color: C.red } : { text: 'Menyusul', color: C.amber })
            : { text: capital(stateWords(l)), color: C.grey };
        return [
          cell({ text: [{ text: `${LAYER_LETTER[l.key]} ${LAYER_WORDS[l.key]}\n`, bold: true }, { text: `${target}${above}`, color: C.grey, fontSize: d.small }] } as Content, d),
          cell({ text: product } as Content, d),
          cell({
            text: l.coverJt === null || !needed ? (l.key === 'health' ? 'rawat inap' : '—')
              : [{ text: rp(l.coverJt) }, ...(l.cappedFromJt !== null ? [{ text: '\nmaks perusahaan', color: C.grey, fontSize: d.small }] : [])],
            alignment: 'right', color: needed ? C.ink : C.grey,
          } as Content, d),
          cell({ ...premium, alignment: 'right' } as Content, d),
          cell({ ...status, bold: true, fontSize: d.small } as Content, d),
        ] as TableCell[];
      });
      const table = grid(['*', 90, 48, 58, 43], [
        [th('Lapisan', d), th('Rekomendasi produk', d), th('Santunan', d, 'right'), th('Premi / bln', d, 'right'), th('Status', d)],
        ...rows,
        [
          cell({ text: `Total premi ${pr.missing.map((x) => LAYER_LETTER[x.key]).join(' + ')}`, bold: true, colSpan: 3 } as Content, d), {} as TableCell, {} as TableCell,
          // A total of layers no product prices is no number (P0-2): never a bare ±Rp 0.
          cell({ text: pr.missing.some((x) => x.premiumJt !== null) ? `±${rp(pr.needJt)}` : '—', bold: true, alignment: 'right' } as Content, d), {} as TableCell,
        ],
      ], d);
      const first = pr.missing[0];
      const rest = pr.missing.slice(1).map((x) => `${LAYER_LETTER[x.key]} ${LAYER_WORDS[x.key]}`);
      const missingWords = listWords(pr.missing.map((x) => LAYER_WORDS[x.key].toLowerCase()));
      blocks.push(langkahBlock({
        n, title: `Proteksi ${missingWords} · urut a → b → c`, pill: { text: `${pr.layers.filter((l) => l.state !== 'missing').length} dari 3`, tone: 'bad' },
        why: whyLine([['Hitungan', why['step.protection']]], d),
        table,
        // P0-6's line: *"Mulai dari b Penghasilan (±Rp x jt), lalu c Jiwa. Cukup atau tidak, lihat Kalkulator."*
        saran: first
          ? `mulai dari ${LAYER_LETTER[first.key]} ${LAYER_WORDS[first.key]}${first.premiumJt !== null ? ` (±${rp(first.premiumJt)})` : ''}${rest.length > 0 ? `, lalu ${listWords(rest)}` : ''}. Cukup atau tidak, lihat Kalkulator.`
          : 'Cukup atau tidak, lihat Kalkulator.',
        side: segitiga(m),
      }, d));
    }
    if (step.kind === 'goals') {
      const g = a.goals;
      const nameOf = (i: number) => goalName(g.goals[i]);
      const rows: OptionRow[] = g.options.map((o) => (o.kind === 'first'
        ? { name: `${nameOf(o.goal)} dulu`, value: rp(o.monthlyJt), plus: `${nameOf(o.goal)} tidak tertunda`, minus: 'Tujuan lain ditunda' }
        : o.kind === 'later'
          ? { name: `Mundurkan ${nameOf(o.goal).toLowerCase()} ke ${o.years} th`, value: rp(o.monthlyJt), plus: 'Semua tujuan jalan', minus: `${nameOf(o.goal)} lebih lama` }
          : { name: `${nameOf(o.goal)} lebih kecil (${rp(o.targetJt)})`, value: rp(o.monthlyJt), plus: `Tetap ${o.years} th`, minus: `${nameOf(o.goal)} lebih kecil` }));
      const first = g.options.find((o) => o.kind === 'first');
      const later = g.options.find((o) => o.kind === 'later');
      const education = g.goals.some((x) => x.type === 'education') && m.educationProduct ? `, mis. ${m.educationProduct} untuk dana pendidikan` : '';
      blocks.push(langkahBlock({
        n, title: 'Atur ulang tujuan · pilih yang utama dulu', pill: { text: `Kurang ${rp(g.gapJt)} / bln`, tone: 'bad' },
        why: whyLine([['Hitungan', why['finding.goals']]], d),
        table: optionsTable(rows, d),
        saran: `${first ? `${nameOf(first.goal).toLowerCase()} dulu (${rp(first.monthlyJt)} / bln${education})` : `mulai dari yang paling dekat waktunya${education}`}${later ? `; mundurkan ${nameOf(later.goal).toLowerCase()} ke ${later.years} tahun` : ''}.`,
      }, d));
    }
    if (step.kind === 'pension') {
      // P0-3: *Atur rencana pensiun* — later, leaner, the assets, and adding income last.
      const pe = a.pension;
      const rows: OptionRow[] = [
        ...(pe.later ? [{ name: `Pensiun lebih lambat (usia ${pe.later.retireAge})`, value: `±${rp(pe.later.monthlyJt)}`, plus: `Waktu menabung +${pe.later.retireAge - pe.retireAge} th`, minus: 'Bekerja lebih lama' }] : []),
        ...(pe.leaner ? [{ name: `Hidup pensiun lebih hemat (${rp(pe.leaner.livingJt)})`, value: `±${rp(pe.leaner.monthlyJt)}`, plus: 'Target dana lebih kecil', minus: 'Hidup lebih hemat' }] : []),
        ...(pe.useAssets ? [{ name: `Pakai aset (${rp(pe.useAssets.assetsJt)})`, value: `±${rp(pe.useAssets.monthlyJt)}`, plus: 'Tanpa menabung lebih', minus: 'Aset dijual / disewakan' }] : []),
        { name: 'Tambah penghasilan', value: `+${rp(pe.monthlyJt)}`, plus: 'Target tetap', minus: 'Perlu usaha tambahan' },
      ];
      const saving = `Perlu menabung ±${rp(pe.monthlyJt)} / bln selama ${pe.months} bulan (hasil ${num(p.investReturnPct)}% − inflasi ${num(p.inflationPct)}%).`;
      blocks.push(langkahBlock({
        n, title: 'Atur rencana pensiun · supaya tercapai', pill: { text: `Kurang ${rp(pe.gapJt)}`, tone: 'bad' },
        why: whyLine([['Hitungan', why['finding.pension'] ? `${why['finding.pension']} ${saving}` : saving]], d),
        table: optionsTable(rows, d, 'Per bulan', FNA.PDF_OPTIONS + 1),
        saran: pe.later && pe.leaner?.laterMonthlyJt != null
          ? `gabungkan usia ${pe.later.retireAge} + hidup ${rp(pe.leaner.livingJt)} → ±${rp(pe.leaner.laterMonthlyJt)} / bln; mulai rutin sekarang.`
          : 'mulai rutin sekarang; tiap tahun menunda, beban per bulan naik.',
      }, d));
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
  const analysed = m.analysis.protection.layers;
  // P0-6: a layer already *Sudah* costs nothing here; one not needed is named so (P0-2).
  const layerSetting = (l: (typeof k.layers)[number]): string => {
    const name = `${LAYER_LETTER[l.key]} ${LAYER_WORDS[l.key]}`;
    if (l.state === 'covered') return `${name} sudah ada (tidak dihitung)`;
    if (l.state !== 'missing') return `${name} ${stateWords(analysed.find((x) => x.key === l.key)!)}`;
    if (l.premiumJt === null) return `${name}: tidak ada produk untuk usia ini`;
    return l.key === 'health' ? `${name} ±${num(l.premiumJt)}` : `${name} ${rp(l.coverJt ?? 0)} (±${num(l.premiumJt)})`;
  };
  const pension = k.pension;
  const settings: Record<FnaTangga, string> = {
    emergency: k.emergencyGapJt > 0 ? `Kurang ${rp(k.emergencyGapJt)} · penuh dalam ${k.fillMonths} bulan` : 'Sudah cukup',
    protection: k.layers.map(layerSetting).join(' · '),
    goals: k.goals.length === 0 ? '—' : clip(
      [...k.goals].sort((a, b) => b.monthlyJt - a.monthlyJt).slice(0, FNA.PDF_GOALS).map((g) => `${clip(goalName(g), 18)} ${rp(g.needJt)} · ${g.years} th (${num(g.monthlyJt)})`).join(' · ')
        + (k.goals.length > FNA.PDF_GOALS ? ` · +${k.goals.length - FNA.PDF_GOALS} tujuan lain` : ''), 120,
    ),
    // P0-3: *otomatis · biaya hidup × 12 × 25 (maks 70% gaji)*; *sudah ada* = dana pensiun + aset investasi.
    pension: pension.retired
      ? 'Sudah pensiun · tidak perlu menabung'
      : `Usia ${pension.retireAge} · dana ${rp(pension.targetJt)}${pension.targetJt === pension.autoTargetJt ? ` (biaya hidup × 12 × ${p.pensionYears}, maks ${p.pensionIncomePct}% gaji)` : ''} · sudah ada ${rp(pension.fundJt)} · hasil ${num(pension.returnPct)}%/th`,
    legacy: 'Opsional · ikut proteksi jiwa',
  };
  const rows: TableCell[][] = k.rows.map((r, i) => {
    const status = r.needJt <= 0 ? '—' : r.full ? '✓ Penuh' : r.amountJt > 0 ? `${num(r.amountJt)} / ${jt(r.needJt)}` : 'Belum';
    return [
      cell({ text: `${i + 1} ${TANGGA_WORDS[r.tangga]}`, bold: true } as Content, d),
      cell({ text: settings[r.tangga], color: C.grey, fontSize: d.small } as Content, d),
      cell({ text: r.needJt > 0 ? rp(r.needJt) : '—', alignment: 'right' } as Content, d),
      cell({ text: r.amountJt > 0 ? rp(r.amountJt) : '—', bold: true, alignment: 'right' } as Content, d),
      cell({ text: status, bold: true, color: r.needJt <= 0 ? C.grey : r.full ? C.green : r.amountJt > 0 ? C.amber : C.red, alignment: 'right' } as Content, d),
    ] as TableCell[];
  });
  const needTotal = Math.round(k.rows.reduce((s, r) => s + r.needJt, 0) * 10) / 10;
  // P0-7: below zero, a red *Minus x jt* — never *Pas ✓* or *Sisa*.
  const tag = k.minus ? { text: `Minus ${jt(-k.spareJt)}`, tone: 'bad' as const }
    : k.leftJt < 0 ? { text: `Lebih ${jt(-k.leftJt)}`, tone: 'bad' as const }
      : k.leftJt > 0 ? { text: `Sisa ${jt(k.leftJt)}`, tone: 'ok' as const } : { text: 'Pas ✓', tone: 'ok' as const };
  const incomeRows: TableCell[][] = [
    [cell({ text: 'Sekarang', color: C.grey } as Content, d), cell({ text: rp(k.incomeJt), bold: true, alignment: 'right' } as Content, d),
      cell({ text: jt(k.spareJt), alignment: 'right', color: k.minus ? C.red : C.ink } as Content, d),
      ...k.rows.slice(0, 4).map((r) => cell({ text: r.amountJt > 0 ? num(r.amountJt) : '—', alignment: 'right', color: r.amountJt > 0 ? C.amber : C.grey } as Content, d)), cell({ text: '—', color: C.grey, alignment: 'right' } as Content, d)],
    ...k.incomeFor.map((f) => [
      cell({ text: `Tangga ${f.tangga}`, bold: true } as Content, d),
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
  const pct = (value: number, over: boolean): Content[] => [{ text: `  ${value}%`, color: over ? C.red : C.green, fontSize: d.small }] as Content[];
  return [
    ...header(m, 'Kalkulator alokasi', `${m.clientName.toUpperCase()} · ${dayWords(m.day)}`, false),
    h2('Angka dasar', d, '· per bulan'),
    boxRow(['*', '*', '*', '*'], [
      boxCell('Penghasilan', rp(k.incomeJt), d),
      boxCell('Biaya hidup', [{ text: rp(k.livingJt) }, ...pct(k.livingPct, k.livingOver)], d),
      boxCell('Cicilan', [{ text: rp(k.installmentJt) }, ...pct(k.installmentPct, k.installmentOver)], d),
      // P0-7: the real sisa, never clamped for display.
      boxCell('Sisa untuk dibagi', [{ text: rpSigned(k.spareJt), color: k.minus ? C.red : C.orange }], d, k.minus ? C.redTint : C.orangeTint),
    ], [0, 0, 0, 0]),
    h2('Pembagian per tangga', d),
    grid([78, '*', 58, 58, 62], [
      [th('Tangga', d), th('Pengaturan', d), th('Butuh / bln', d, 'right'), th('Dibagi / bln', d, 'right'), th('Status', d, 'right')],
      ...rows,
      [cell({ text: 'Total', bold: true } as Content, d), cell('', d), cell({ text: rp(needTotal), bold: true, alignment: 'right' } as Content, d), cell({ text: rp(k.dividedJt), bold: true, alignment: 'right' } as Content, d), cell('', d)],
    ], d),
    {
      columns: [
        { text: [{ text: 'Dibagi ' }, { text: rp(k.dividedJt), bold: true, color: C.navy }, { text: ` dari ${rpSigned(k.spareJt)}   `, color: k.minus ? C.red : C.grey, bold: k.minus }, pill(tag.text, tag.tone, d)], fontSize: d.font, width: '*' },
        k.uncoveredJt > 0
          ? { text: [{ text: 'Kebutuhan belum tertutup  ', color: C.grey }, { text: `${rp(k.uncoveredJt)} / bln`, bold: true, color: C.red }], fontSize: d.font + 1, width: 'auto' }
          : { text: 'Semua kebutuhan tertutup ✓', bold: true, color: C.green, fontSize: d.font, width: 'auto' },
      ],
      margin: [0, d.gap / 2, 0, 0],
    },
    h2('Penghasilan yang diperlukan per tangga', d, `biaya hidup tetap ${rp(k.livingJt)}, cicilan ${rp(k.installmentJt)}`),
    grid([58, 62, 46, 54, 50, 46, 50, '*'], [
      [th('Sampai penuh', d), th('Penghasilan', d, 'right'), th('Sisa', d, 'right'), th('1 Darurat', d, 'right'), th('2 Proteksi', d, 'right'), th('3 Tujuan', d, 'right'), th('4 Pensiun', d, 'right'), th('Tambahan', d, 'right')],
      ...incomeRows,
    ], d),
    {
      text: `Penghasilan = biaya hidup ${num(k.livingJt)} + cicilan ${num(k.installmentJt)} + jumlah kebutuhan tangga 1 sampai tangga itu. Proteksi = lapisan yang belum ada; ${pension.retired ? 'sudah pensiun, tidak perlu menabung untuk pensiun' : `pensiun usia ${pension.retireAge}, dana ${rp(pension.targetJt)}, ada ${rp(pension.fundJt)}`}.`,
      fontSize: d.small, color: C.grey, margin: [0, 3, 0, 0],
    },
    box({
      text: [
        { text: 'Catatan: ', bold: true },
        { text: `analisa memakai angka yang diisi bersama klien dan patokan umum: dana darurat ${p.emergencyMonths}× biaya bulanan (hidup + cicilan); proteksi = premi lapisan yang belum ada, penghasilan ${p.ciCoverYears}× gaji setahun, jiwa = sisa utang + biaya hidup setahun ÷ (hasil − inflasi), jiwa bila ada tanggungan; pensiun = biaya hidup (maks ${p.pensionIncomePct}% gaji) × ${p.pensionYears} − dana & aset, hasil investasi ${num(p.investReturnPct)}%/th dan inflasi ${num(p.inflationPct)}%. Angka dalam nilai hari ini. Produk dan premi adalah perkiraan, bukan penawaran; angka pasti ada di proposal.` },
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
