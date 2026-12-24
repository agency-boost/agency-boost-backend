/**
 * The monthly production upload (P9-T3, P9-T4).
 *
 * **Why a ceiling at all.** The file is read into memory and parsed in one request, so something has
 * to bound it — and the bound is generous on purpose. A row of the template is about a hundred bytes;
 * a megabyte is ten thousand agents, which is more than any office this product serves. A file that
 * size is not a bigger office, it is the wrong file.
 */
export const PRODUCTION_UPLOAD = {
  /** 1 MiB. Refused with `ASSET_TOO_LARGE` before a byte of it is parsed. */
  MAX_BYTES: 1024 * 1024,
  /**
   * How long an import may sit half-written before the next write to its month finishes it off.
   *
   * An import that fails in the middle puts back what it changed before it answers. One whose
   * process dies cannot, so the next commit or revert of that month does it — but only for an
   * import this old, so that it never undoes one another request is still writing (P9-T4 AC-7).
   */
  STRANDED_AFTER_MINUTES: 10,
} as const;

/** A month's production, once written (ADR-0050). */
export const PRODUCTION = {
  /**
   * Days after a month ends that it stays open to imports and corrections; after that it locks.
   *
   * The platform default, seeded into `kpms.settings.productionLockGraceDays` and the office's
   * thereafter. **Thirty days** (owner, 24 December 2026): the carrier's monthly reports reach the office
   * weeks after the month ends, so seven days closed a month before its data could arrive. It no longer
   * matches `ACTIVITY.BACKDATE_GRACE_DAYS` (ADR-0050 had them equal): an agent's own activity log keeps
   * its seven days. Migration `0088` moves every office still on the old seven.
   */
  LOCK_GRACE_DAYS: 30,
  /**
   * **The first month every KPM's production is required from** (P19.21-T1 AC-1, AC-8; ADR-0274 §3;
   * the 19 November data definitions, *Data upload month status*: "data required from Jan 2024"). The same
   * month for every KPM, whenever it joined — it replaced "twelve months before the KPM's first month" (ADR-0214 §11,
   * R5). The month grid starts here; a month from here on that was never written stays open until its first upload.
   */
  HISTORY_FROM: '2024-01',
} as const;
