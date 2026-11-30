/**
 * **`ACHIEVED_APE` — one *achieved* number** (P19.33-T1; R3 of the 24 November 2026 brief, UI-225; ADR-0292 §1). The APE a
 * member has achieved for a period, **the same number on Goal Setting, the Personal Summary and the Unit Dashboard**:
 *
 * | Period state | Number used | Label |
 * |---|---|---|
 * | The office has not uploaded production for it | the member's own number (0 with none) | *Angka Anda* |
 * | The office uploaded | the uploaded production | *Diunggah* |
 * | Uploaded, and the member changed it by hand | the member's number | *Angka Anda*, *Diubah oleh Anda* |
 *
 * **Which of the two wins once both exist is the caller's rule, unchanged** (`own.inForce`): for the year, the newer of
 * the typed figure and the office's latest write (`typedInForce`, ADR-0230 §6); for a month, the member's figure
 * whenever there is one (`monthWithManual`, ADR-0240 §3). This function only names the answer, so the three screens read
 * one figure and one label. Pure.
 */

/** *Angka Anda* (`own`) or *Diunggah* (`uploaded`). */
export type AchievedApeSource = 'own' | 'uploaded';

export interface AchievedApe {
  /** IDR sen, never `null`: with nothing typed and nothing uploaded it is 0 (*Rp 0 / 120 Jt*, R3). */
  minor: number;
  source: AchievedApeSource;
  /** **The office holds production for the period** — in force or not. `false` is the grey *belum diunggah* tag. */
  uploaded: boolean;
  /** **The member's own number over an upload**: *Diubah oleh Anda* and *↺ Pakai otomatis*. */
  edited: boolean;
}

export function achievedApe(input: {
  /** The office's figure for the period; `null` while none is uploaded. */
  uploadedMinor: number | null;
  /** The member's own figure, and whether their period's rule puts it in force over an upload; `null` with none. */
  own: { minor: number; inForce: boolean } | null;
}): AchievedApe {
  const { uploadedMinor, own } = input;
  if (uploadedMinor === null) return { minor: Math.max(0, own?.minor ?? 0), source: 'own', uploaded: false, edited: false };
  if (own !== null && own.inForce) return { minor: Math.max(0, own.minor), source: 'own', uploaded: true, edited: true };
  return { minor: uploadedMinor, source: 'uploaded', uploaded: true, edited: false };
}

/**
 * **The year's `ACHIEVED_APE` from a plan as `GoalService` reads it for the member** — `achieved` the figure in force
 * (`memberAchievedOf`: the newer wins), `official` the office's year to date or `null`. Goal Setting, the Summary's
 * *Tahunan* and the Unit Dashboard's *Tahun ini* all answer through here.
 */
export function yearAchievedApe(plan: {
  achieved: { minor: number; provenance: string };
  official: { minor: number } | null;
}): AchievedApe {
  const typed = plan.achieved.provenance === 'self_reported';
  return achievedApe({
    uploadedMinor: plan.official?.minor ?? null,
    own: typed ? { minor: plan.achieved.minor, inForce: true } : null,
  });
}

/**
 * **A month's `ACHIEVED_APE`** — the Summary's *Bulanan* and the Unit Dashboard's *Bulan ini* and *7 hari*: the month's
 * upload, and the APE the member typed over it on their Summary, which is in force whenever there is one (ADR-0240 §3,
 * `monthWithManual`).
 */
export function monthAchievedApe(input: { uploadedMinor: number | null; manualMinor: number | null }): AchievedApe {
  return achievedApe({
    uploadedMinor: input.uploadedMinor,
    own: input.manualMinor === null ? null : { minor: input.manualMinor, inForce: true },
  });
}
