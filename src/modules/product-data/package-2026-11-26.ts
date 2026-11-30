import type { PackageAnswers } from './package-table';

/**
 * **The 26 November 2026 package's premium tables, and the answers their notes give** (P19.37-T2 AC-2; ADR-0296 §7;
 * OD-498): what the demo seed loads (`seed/premium-tables-fixture.ts`) and what the operator's loader sends to staging's
 * upload (`tools/load-premium-tables.ts`) — the same files, through the same reading, with the same answers.
 *
 * **Agency-made tables, not Prudential's** (the package's README; PRUCinta's is from about 2020). Loaded on the demo and
 * on staging; on production only when the client confirms them or uploads official ones (OD-498). Each answer is what
 * the table's `*-notes.md` states — nothing more:
 *
 * | File | Product (code) | Answers |
 * |---|---|---|
 * | `prucinta.csv` | PRUCinta (`PRUCINTA`) | 10 th (R3: *"PRUCinta: 10 th only (entered at upload)"*); smoker = non-smoker, *Ya*; 3 and 6 bulan empty — it prices *Bulanan* itself |
 * | `prufuture.csv` | PRUFuture (`PRUFUTURE`) | *Bulanan* = tahunan ÷ 11 (its header); 3 and 6 bulan empty |
 * | `pruheritage.csv` | PRUHeritage Syariah (`PRUHERITAGE_SYARIAH`) | *Kontribusi Tahunan* only, *"no rule for converting"*: every other *Cara bayar* empty |
 * | `pruanugerah.csv` | PRUAnugerah (`PRUANUGERAH`) | ÷ 11 (*"dibagi dgn 11 bulan"*); 3 and 6 bulan empty |
 * | `pruwell-medical.csv` | PRUWell Medical (`PRUWELL_MEDICAL`), Konvensional and Syariah | no pay term; ÷ 11; 3 and 6 bulan empty |
 * | `pca.csv` | PRUCritical Amanah (`PRUCRITICAL_AMANAH`) | ÷ 11 (*"dibagi dengan 11 bulan"*); 3 and 6 bulan empty |
 * | `pcb88.csv` | PRUCritical Benefit 88 (`PRUCRITICAL_BENEFIT_88`) | inverted; its *Cara bayar* and term not stated: both empty, greyed |
 *
 * `prucinta-nabung.csv` is a sales comparison, not a price, and is not loaded.
 */
export interface PackageTableFile {
  file: string;
  productCode: string;
  /** *Berlaku mulai*: PRUWell Medical's own date (*tarif 1 April 2026*); the package's date for the rest. */
  effectiveFrom: string;
  answers: PackageAnswers;
}

const NONE = 'none' as const;
const ELEVEN = { divideBy: 11 };

export const PACKAGE_2026_11_26: readonly PackageTableFile[] = [
  { file: 'prucinta.csv', productCode: 'PRUCINTA', effectiveFrom: '2026-11-26', answers: { payTerm: 10, smokerSame: 'yes', quarterly: NONE, semiannual: NONE } },
  { file: 'prufuture.csv', productCode: 'PRUFUTURE', effectiveFrom: '2026-11-26', answers: { monthly: ELEVEN, quarterly: NONE, semiannual: NONE } },
  { file: 'pruheritage.csv', productCode: 'PRUHERITAGE_SYARIAH', effectiveFrom: '2026-11-26', answers: { monthly: NONE, quarterly: NONE, semiannual: NONE } },
  { file: 'pruanugerah.csv', productCode: 'PRUANUGERAH', effectiveFrom: '2026-11-26', answers: { monthly: ELEVEN, quarterly: NONE, semiannual: NONE } },
  { file: 'pruwell-medical.csv', productCode: 'PRUWELL_MEDICAL', effectiveFrom: '2026-04-01', answers: { payTerm: NONE, monthly: ELEVEN, quarterly: NONE, semiannual: NONE } },
  { file: 'pca.csv', productCode: 'PRUCRITICAL_AMANAH', effectiveFrom: '2026-11-26', answers: { monthly: ELEVEN, quarterly: NONE, semiannual: NONE } },
  { file: 'pcb88.csv', productCode: 'PRUCRITICAL_BENEFIT_88', effectiveFrom: '2026-11-26', answers: { payTerm: NONE, fixedPremiumFrequency: NONE } },
];
