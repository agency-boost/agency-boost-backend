import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { RequestContext } from '@/common/context/request-context';
import { PREMIUM_DERIVED } from '@/domain/constants/premium-tables';
import type { PackageAnswers } from './package-table';
import type { PremiumImportService } from './premium-import.service';
import type { RateTableService } from './rate-table.service';

/**
 * **The seven Prudential premium tables of 2 December 2026, and the upload dialog's answers to each** (P19.42-T2 AC-2,
 * AC-3; [ADR-0302](../../../../docs/04-adr/0302-one-premium-calculation-the-seven-tables-by-migration-and-the-flow-shell.md);
 * `revisions/2026-12-02/README-ENGINEER-tabel-premi.md`, *What to do on production* and its table; OD-613, OD-614,
 * OD-615). What the demo seed loads (`seed/premium-tables-fixture.ts`), what migration 0085 loads wherever Prudential's
 * product has no table (production), and what the operator's loader sends (`tools/load-premium-tables.ts`) — the same
 * files, through the same importer (`PremiumImportService.preview` then `.apply`), with **exactly the table's answers**:
 *
 * | # | Product (code · name) | File | Prices | Bulanan | 3 · 6 bulan | Other |
 * |---|---|---|---|---|---|---|
 * | 1 | `PRUFUTURE` · PRUFuture | `prufuture.csv` | 5,460 | ÷ 11 | Kosongkan | – |
 * | 2 | `PRUANUGERAH` · PRUAnugerah | `pruanugerah.csv` | 1,110 | ÷ 11 | Kosongkan | – |
 * | 3 | `PRUCINTA` · PRUCinta | `prucinta.csv` | 1,128 | in the file | Kosongkan | *Masa bayar* 10; smoker = non-smoker *Ya* |
 * | 4 | `PRUWELL_MEDICAL` · PRUWell Medical | `pruwell-medical-konvensional.csv` | 2,100 | ÷ 11 | Kosongkan | *Masa bayar* none |
 * | 5 | `PRUWELL_MEDICAL_SYARIAH` · PRUWell Medical Syariah | `pruwell-medical-syariah.csv` | 2,100 | ÷ 11 | Kosongkan | *Masa bayar* none |
 * | 6 | `PRUCRITICAL_AMANAH` · PRUCritical Amanah | `pca.csv` | 1,200 | ÷ 11 | Kosongkan | – |
 * | 7 | `PRUHERITAGE_SYARIAH` · PRUHeritage Syariah | `pruheritage.csv` | 4,800 | ÷ 11 (OD-613, flagged for the owner) | Kosongkan | – |
 *
 * *Berlaku mulai* **2 December 2026** (OD-614). PRUWell Medical's two products are **two tables, not a *Jenis***
 * (*"Upload the split files, not the combined one"*; supersedes OD-551 / ADR-0297 §12). PCB88 and *Nabung di Bank* are
 * not loaded (OD-615). The files live in **`backend/assets/premium-tables/2026-12-02/`**, which the API image ships
 * beside `dist/` (`Dockerfile`, `COPY --from=build /app/assets ./assets`) so the migration reads them in the container.
 */
export interface PackageTableFile {
  file: string;
  /** The catalogue's code, found first. */
  productCode: string;
  /** The product's name, found second, exactly but for case — production's ids and codes are not the demo's. */
  productName: string;
  /** The price count *Baca file* must show (the README's step 5), asserted before *Terapkan*. */
  prices: number;
  /** *Berlaku mulai* (OD-614). */
  effectiveFrom: string;
  answers: PackageAnswers;
}

const NONE = 'none' as const;
const ELEVEN = { divideBy: PREMIUM_DERIVED.MONTHLY_DIVISOR };
/** *3 bulan* and *6 bulan*: *Kosongkan* — not available, never Rp 0 (README §C). */
const EMPTY_3_6 = { quarterly: NONE, semiannual: NONE } as const;
export const PACKAGE_2026_12_02_DATE = '2026-12-02';

export const PACKAGE_2026_12_02: readonly PackageTableFile[] = [
  { file: 'prufuture.csv', productCode: 'PRUFUTURE', productName: 'PRUFuture', prices: 5460, effectiveFrom: PACKAGE_2026_12_02_DATE, answers: { monthly: ELEVEN, ...EMPTY_3_6 } },
  { file: 'pruanugerah.csv', productCode: 'PRUANUGERAH', productName: 'PRUAnugerah', prices: 1110, effectiveFrom: PACKAGE_2026_12_02_DATE, answers: { monthly: ELEVEN, ...EMPTY_3_6 } },
  { file: 'prucinta.csv', productCode: 'PRUCINTA', productName: 'PRUCinta', prices: 1128, effectiveFrom: PACKAGE_2026_12_02_DATE, answers: { payTerm: 10, smokerSame: 'yes', ...EMPTY_3_6 } },
  { file: 'pruwell-medical-konvensional.csv', productCode: 'PRUWELL_MEDICAL', productName: 'PRUWell Medical', prices: 2100, effectiveFrom: PACKAGE_2026_12_02_DATE, answers: { payTerm: NONE, monthly: ELEVEN, ...EMPTY_3_6 } },
  { file: 'pruwell-medical-syariah.csv', productCode: 'PRUWELL_MEDICAL_SYARIAH', productName: 'PRUWell Medical Syariah', prices: 2100, effectiveFrom: PACKAGE_2026_12_02_DATE, answers: { payTerm: NONE, monthly: ELEVEN, ...EMPTY_3_6 } },
  { file: 'pca.csv', productCode: 'PRUCRITICAL_AMANAH', productName: 'PRUCritical Amanah', prices: 1200, effectiveFrom: PACKAGE_2026_12_02_DATE, answers: { monthly: ELEVEN, ...EMPTY_3_6 } },
  { file: 'pruheritage.csv', productCode: 'PRUHERITAGE_SYARIAH', productName: 'PRUHeritage Syariah', prices: 4800, effectiveFrom: PACKAGE_2026_12_02_DATE, answers: { monthly: ELEVEN, ...EMPTY_3_6 } },
];

/**
 * **`backend/assets/premium-tables/2026-12-02/`**, found from here upward: `src/modules/product-data` in a test and the
 * seed, `dist/modules/product-data` in the image (whose `assets/` the Dockerfile copies beside `dist/`) — as the
 * proposal PDF finds its fonts.
 */
export function packageFilesDirectory(): string {
  let at = __dirname;
  for (;;) {
    const candidate = join(at, 'assets', 'premium-tables', PACKAGE_2026_12_02_DATE);
    if (existsSync(join(candidate, PACKAGE_2026_12_02[0].file))) return candidate;
    const up = dirname(at);
    if (up === at) throw new Error(`The 2 December premium tables are missing: assets/premium-tables/${PACKAGE_2026_12_02_DATE}/*.csv`);
    at = up;
  }
}

/** One file's bytes. */
export function packageFile(entry: Pick<PackageTableFile, 'file'>, directory = packageFilesDirectory()): Buffer {
  return readFileSync(join(directory, entry.file));
}

/** **Why a file was not applied**: a price count the README does not give, or a question it does not answer. */
export class PackageLoadRefused extends Error {
  constructor(readonly file: string, readonly reason: 'prices' | 'unanswered', readonly detail: string) {
    super(`${file}: ${reason === 'prices' ? `price count ${detail}` : `the importer asks ${detail}, which the tabel-premi README does not answer — check with the owner`}`);
  }
}

/**
 * **One file, through the upload's own path** (P19.42-T2 AC-2, AC-3): *Baca file* (`preview`) — the price count
 * asserted (step 5) and every question the importer asks answered by the README's table, **never answered otherwise**
 * (*"If it asks something that isn't listed here, stop and check with the owner"*) — then *Terapkan* (`apply`). A refused
 * file's draft is deleted (soft, audited, as *Batal* does) and `PackageLoadRefused` names it. Audited as an upload is:
 * `rate_table.uploaded`, `rate_table.activated` — by whoever `ctx` names (a person, or the migration).
 */
export async function loadPackageFile(input: {
  ctx: RequestContext;
  imports: PremiumImportService;
  rateTables: RateTableService;
  companyId: string;
  productId: string;
  entry: PackageTableFile;
  buffer: Buffer;
  effectiveFrom?: string;
}): Promise<{ rateTableId: string; version: number; prices: number }> {
  const { ctx, imports, rateTables, companyId, productId, entry, buffer } = input;
  const preview = await imports.preview(ctx, companyId, productId, { buffer, originalname: entry.file, size: buffer.length }, {
    effectiveFrom: input.effectiveFrom ?? entry.effectiveFrom,
  });
  const unanswered = preview.questions.map((q) => q.key).filter((key) => !(key in entry.answers));
  const refusal = preview.summary.rows !== entry.prices
    ? new PackageLoadRefused(entry.file, 'prices', `${preview.summary.rows}, the README's ${entry.prices}`)
    : unanswered.length > 0 ? new PackageLoadRefused(entry.file, 'unanswered', unanswered.join(', ')) : null;
  if (refusal) {
    await rateTables.remove(ctx, companyId, preview.rateTableId);
    throw refusal;
  }
  let applied: Awaited<ReturnType<PremiumImportService['apply']>>;
  try {
    applied = await imports.apply(ctx, companyId, preview.rateTableId, entry.answers);
  } catch (err) {
    // *Terapkan* refused: the draft goes too, so nothing is left half-made and a rerun starts clean.
    await rateTables.remove(ctx, companyId, preview.rateTableId).catch(() => undefined);
    throw err;
  }
  return { rateTableId: applied.id, version: applied.version, prices: preview.summary.rows };
}
