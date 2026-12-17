import { Workbook } from 'exceljs';
import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { POINT_SOURCES, type PointSource, type Recognition } from '@/domain/constants';
import { REPORT_COLOURS as C } from '@/modules/kpm-report/kpm-report.layout';
import { monthLong } from '@/modules/kpm-report/kpm-report.words';
import { dayLong, sheetName } from '@/modules/org/temporary-passwords.layout';
import { PDF_FONTS } from '@/modules/proposals/proposal-pdf.layout';
import type { LeaderboardService, PeriodView } from './leaderboard.service';

/**
 * **The leaderboard's two files** (UI-303): the PDF to share — podium, every place, *Bintang KPM* — and the Excel to check
 * before a prize is given, a row per person with every action's count and points. Indonesian, as the KPM's other documents;
 * **SEMENTARA** on both while the period is not final.
 */
export type LeaderboardSheet = Awaited<ReturnType<LeaderboardService['sheet']>>;

const ACTION: Record<PointSource, string> = {
  activity_day: 'Catat aktivitas', lead: 'Lead baru', sales_meeting: 'Sales meeting / presentasi', coaching: 'Sesi coaching',
  event_check_in: 'Check-in event', training_module: 'Modul training selesai', closing: 'Closing (dari unggahan KPM)', recruit: 'Rekrut',
};
const STAR: Record<Recognition, { title: string; unit: string }> = {
  MOST_CLOSINGS: { title: 'Closing terbanyak', unit: 'polis' },
  MOST_PRESENTATIONS: { title: 'Presentasi terbanyak', unit: 'presentasi' },
  MOST_RECRUITS: { title: 'Rekrut terbanyak', unit: 'rekrut' },
  MOST_RECRUIT_PRESENTATIONS: { title: 'Presentasi rekrut terbanyak', unit: 'presentasi' },
  BEST_COACH: { title: 'Coach terbaik', unit: 'sesi' },
  LONGEST_STREAK: { title: 'Streak terpanjang', unit: 'hari' },
};

/** *November 2026* · *23 – 29 November 2026* · *2026*. */
export function periodName(span: Pick<PeriodView, 'period' | 'from' | 'to'>): string {
  if (span.period === 'year') return span.from.slice(0, 4);
  if (span.period === 'month') return monthLong(span.from.slice(0, 7));
  const from = dayLong(span.from);
  const keep = span.from.slice(0, 7) === span.to.slice(0, 7) ? 1 : span.from.slice(0, 4) === span.to.slice(0, 4) ? 2 : 3;
  return `${from.split(' ').slice(0, keep).join(' ')} – ${dayLong(span.to)}`;
}

/** `Leaderboard-November-2026.pdf`. */
export const leaderboardFileName = (span: Pick<PeriodView, 'period' | 'from' | 'to'>, extension: 'pdf' | 'xlsx') =>
  `Leaderboard-${periodName(span).replace(/[^\p{L}\p{N}]+/gu, '-')}.${extension}`;

const statusLine = (span: PeriodView) => (span.status === 'final'
  ? `Final · dikunci ${dayLong(span.finalOn)}`
  : `SEMENTARA · final ${dayLong(span.finalOn)}, urutan masih bisa berubah`);
const tag = (p: { leader: boolean; rungCode: string }) => (p.leader ? `${p.rungCode} ` : '');
const number = (n: number) => n.toLocaleString('id-ID');

export function leaderboardDocument(sheet: LeaderboardSheet, createdAt: Date): TDocumentDefinitions {
  const { span, rows, stars } = sheet;
  const podium = [rows[1], rows[0], rows[2]].filter(Boolean);
  const place = ['#E9ECF0', '#FBEFD2', '#F5E8DC'];
  const cell = (text: string, over: object = {}): TableCell => ({ text, fontSize: 11, ...over }) as TableCell;
  const head = (text: string, alignment: 'left' | 'right' = 'left'): TableCell =>
    ({ text: text.toUpperCase(), bold: true, fontSize: 9, color: C.headInk, fillColor: C.head, alignment }) as TableCell;
  const lines = {
    hLineWidth: (i: number) => (i < 2 ? 0 : 0.6), vLineWidth: () => 0, hLineColor: () => C.line,
    paddingTop: () => 5, paddingBottom: () => 5, paddingLeft: () => 6, paddingRight: () => 6,
  };
  const content: Content[] = [
    { text: `Leaderboard · ${periodName(span)}`, bold: true, fontSize: 18, color: C.navy },
    { text: sheet.kpmName, fontSize: 11, color: C.grey, margin: [0, 2, 0, 2] },
    { text: statusLine(span), bold: true, fontSize: 11, color: span.status === 'final' ? C.green : C.yellow, margin: [0, 0, 0, 12] },
    {
      table: {
        widths: podium.map(() => '*'),
        body: [podium.map((p) => ({
          stack: [
            { text: `#${p.rank}`, bold: true, fontSize: 12, color: C.grey },
            { text: tag(p) + sheetName(p.name), bold: true, fontSize: 11, margin: [0, 4, 0, 2] },
            { text: `${number(p.points)} poin`, bold: true, fontSize: p.rank === 1 ? 18 : 15, color: C.navy },
          ],
          alignment: 'center', fillColor: rows.length > 1 ? place[podium.indexOf(p)] : place[1], margin: [4, 8, 4, 8],
        }) as TableCell)],
      },
      layout: { hLineWidth: () => 0, vLineWidth: () => 4, vLineColor: () => C.white },
      margin: [0, 0, 0, 12],
    } as Content,
    {
      table: {
        headerRows: 1, dontBreakRows: true, widths: [26, '*', 60, 60, 60],
        body: [
          [head('#'), head('Nama'), head('Closing', 'right'), head('Rekrut', 'right'), head('Poin', 'right')],
          ...rows.map((r) => [
            cell(String(r.rank), { color: C.grey }),
            cell(tag(r) + sheetName(r.name) + (r.active ? '' : ' (tidak aktif lagi)'), { bold: true, color: r.active ? C.navy : C.grey }),
            cell(number(r.closings), { alignment: 'right' }), cell(number(r.recruits), { alignment: 'right' }),
            cell(number(r.points), { alignment: 'right', bold: true }),
          ]),
        ],
      },
      layout: lines,
    } as Content,
  ];
  const won = stars?.filter((s) => s.winner) ?? [];
  if (won.length > 0) {
    content.push(
      { text: 'Bintang KPM', bold: true, fontSize: 14, color: C.navy, margin: [0, 16, 0, 6] },
      {
        table: {
          headerRows: 1, dontBreakRows: true, widths: ['*', '*', 90],
          body: [
            [head('Penghargaan'), head('Pemenang'), head('Hasil', 'right')],
            ...won.map((s) => [
              cell(STAR[s.code].title), cell(tag(s.winner!) + sheetName(s.winner!.name), { bold: true, color: C.navy }),
              cell(`${number(s.value)} ${STAR[s.code].unit}`, { alignment: 'right' }),
            ]),
          ],
        },
        layout: lines,
      } as Content,
    );
  }
  return {
    pageSize: 'A4',
    pageMargins: [36, 36, 36, 44],
    info: { title: `Leaderboard ${periodName(span)} ${sheet.kpmName}`, author: 'AgencyBoost', producer: 'AgencyBoost', creator: 'AgencyBoost', creationDate: createdAt },
    defaultStyle: { font: PDF_FONTS.REGULAR, fontSize: 11, color: C.ink, lineHeight: 1.15 },
    footer: (page: number, pages: number) => ({
      text: `${sheet.kpmName} · Leaderboard ${periodName(span)}${span.status === 'final' ? '' : ' · SEMENTARA'} · hal. ${page} / ${pages}`,
      fontSize: 9, color: C.grey, alignment: 'right', margin: [36, 14, 36, 0],
    }) as Content,
    content,
  };
}

export async function leaderboardWorkbook(sheet: LeaderboardSheet): Promise<Buffer> {
  const { span, rows, stars } = sheet;
  const workbook = new Workbook();
  workbook.creator = 'AgencyBoost';
  const page = workbook.addWorksheet('Leaderboard', { views: [{ state: 'frozen', xSplit: 2, ySplit: 5 }] });
  page.addRow([`Leaderboard · ${periodName(span)}`]).font = { bold: true, size: 14 };
  page.addRow([sheet.kpmName]);
  page.addRow([statusLine(span)]).font = { bold: true };
  page.addRow([]);
  page.addRow(['Peringkat', 'Nama', 'Label', 'Poin', 'Closing', 'Rekrut',
    ...POINT_SOURCES.flatMap((s) => [`${ACTION[s]} (jumlah)`, `${ACTION[s]} (poin)`]), 'Status']).font = { bold: true };
  for (const r of rows) {
    const by = new Map(r.lines.map((l) => [l.source, l]));
    page.addRow([r.rank, sheetName(r.name), r.rungCode, r.points, r.closings, r.recruits,
      ...POINT_SOURCES.flatMap((s) => [by.get(s)?.count ?? 0, by.get(s)?.points ?? 0]), r.active ? 'Aktif' : 'Tidak aktif lagi']);
  }
  page.columns.forEach((column, i) => { column.width = i === 1 ? 32 : i < 6 ? 11 : 24; });
  if (stars) {
    const second = workbook.addWorksheet('Bintang KPM');
    second.addRow(['Penghargaan', 'Pemenang', 'Hasil', 'Satuan']).font = { bold: true };
    for (const s of stars) second.addRow([STAR[s.code].title, s.winner ? sheetName(s.winner.name) : 'Belum ada', s.value, STAR[s.code].unit]);
    second.columns.forEach((column, i) => { column.width = i < 2 ? 32 : 12; });
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
