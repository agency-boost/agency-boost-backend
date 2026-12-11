import { RATIO_BENCHMARKS } from './benchmarks';
import type { RatioDisplayUnit } from './ratio-display';

/**
 * The activity taxonomy a new office starts with (P4-T1).
 *
 * **The seed, not the truth.** Every office owns its own copy from provisioning onward and
 * may rename, reorder, add and archive freely — which is the whole point of Phase 4. This
 * is what gets copied when a company has published no template of its own (ADR-0018).
 *
 * **The KPM Owner wording wins.** The two prototypes disagree: the agent app has items 7–9
 * in English (`Recruitment presentation to prospective agent`), the Owner app has them in
 * Indonesian NBO/NPA terms. The Owner app is the configuration screen — it is the one
 * depicting what an Owner edits — so it is authoritative, and
 * the activity flow already recorded that.
 *
 * **Codes, never numbers.** The prototype keys everything off the integers 1–12: the
 * `data-item` attribute, the ratio formulas, the goal cascade chips. Those integers are
 * display order, and display order is reorderable — so they are `displayOrder` here and
 * nothing references them. `code` is the identity (ADR-0006, invariant §4).
 */

export interface SeedActivityCategory {
  readonly code: string;
  readonly label: string;
  readonly displayOrder: number;
  /**
   * The summary tile this section counts toward (ADR-0064), and that tile's label.
   *
   * **Both or neither.** Sections sharing a code share a tile, and every one of them carries the
   * same label; a section with neither gets a tile of its own under its own label. Presentation
   * only: no ratio, metric or cascade reads either field — they bind to type codes (invariant §4).
   */
  readonly summaryGroupCode: string | null;
  readonly summaryGroupLabel: string | null;
}

export interface SeedActivityType {
  readonly code: string;
  readonly categoryCode: string;
  readonly label: string;
  /**
   * ***Nama singkat*** (P19.8-T4, ADR-0229 §5; MOB UI-180): the one line the Unit Dashboard's activity table shows, the
   * full `label` on tap. A second field beside the name, never the name reworded; `null` for none, and the table then
   * shows the name on up to two lines. At most {@link ACTIVITY_TEXT}`.SHORT_LABEL_MAX` characters.
   */
  readonly shortLabel: string | null;
  readonly description: string | null;
  readonly displayOrder: number;
}

/**
 * **An activity type's *Nama singkat*** (P19.8-T4, ADR-0229 §5; MOB UI-180): one line at 13px in the activity table's
 * 132px name column — at most `SHORT_LABEL_MAX` characters of plain text, `null` for none. The office's and the template's
 * writes refuse a longer one (`400 VALIDATION_FAILED`). Pinned in `activity-taxonomy.spec.ts`; documented in
 * the metric registry.
 */
export const ACTIVITY_TEXT = {
  SHORT_LABEL_MAX: 20,
} as const;

/**
 * The KPM Owner prototype at `:1340-1440`. Five sections, and four summary tiles.
 *
 * **The last two share the tile *Development*** (ADR-0064), which is the prototype's strip:
 * *Leads Generation*, *Selling*, *Recruitment*, *Development* (the agent-app prototype at `:2720-2726`). The
 * prototype did it with item ranges — *Development* summed items 10–12 — and OD-63 took the
 * ranges out; the grouping now lives here, as data the office owns, so a section an office adds
 * is counted somewhere rather than nowhere.
 *
 * **A section with a tile of its own carries neither field** (OD-101, resolved 2026-10-01 as
 * ADR-0064 has it): its tile's label *is* the section's, so renaming *Selling* renames its tile,
 * with no second field for the Owner to remember. Only a tile of two or more sections carries a
 * code and a label.
 *
 * **In Bahasa Indonesia since P18.10-T7** (OD-238, option 1; ADR-0179 §5): the platform's Default template is
 * written in the client's default language, so a new office starts in it. The prototype's English section names
 * are `SEEDED_ACTIVITY_WORDINGS_BEFORE_OD_238`'s, which migration `0046` recognises in the Template company's
 * Default template. *Recruitment* stays, kept English by the approved glossary (§A.6).
 */
export const SEED_ACTIVITY_CATEGORIES: readonly SeedActivityCategory[] = [
  {
    code: 'LEADS_GENERATION', label: 'Pencarian leads', displayOrder: 1,
    summaryGroupCode: null, summaryGroupLabel: null,
  },
  {
    code: 'SELLING', label: 'Penjualan', displayOrder: 2,
    summaryGroupCode: null, summaryGroupLabel: null,
  },
  {
    // *Recruitment* is kept English in both languages (the approved glossary, §A.6).
    code: 'RECRUITMENT', label: 'Recruitment', displayOrder: 3,
    summaryGroupCode: null, summaryGroupLabel: null,
  },
  {
    code: 'PERSONAL_DEVELOPMENT', label: 'Pengembangan diri', displayOrder: 4,
    summaryGroupCode: 'DEVELOPMENT', summaryGroupLabel: 'Pengembangan',
  },
  {
    code: 'TEAM_DEVELOPMENT', label: 'Pengembangan tim', displayOrder: 5,
    summaryGroupCode: 'DEVELOPMENT', summaryGroupLabel: 'Pengembangan',
  },
];

/**
 * The twelve. Labels verbatim from the KPM Owner prototype, descriptions included where it has them — but
 * for items 3, 7 and 8, renamed at the client's request (below; the parity register), and item 7's
 * description, dropped with its rename (ADR-0160 §1). **Each with its *Nama singkat*** (P19.8-T4, ADR-0229 §5): the
 * owner's approved words of 7 November 2026 (MOB UI-180), by code — what a new office is given, and what migration
 * `0060` writes into an office still holding none.
 */
export const SEED_ACTIVITY_TYPES: readonly SeedActivityType[] = [
  {
    code: 'LEADS_GEN_ACTIVITY',
    categoryCode: 'LEADS_GENERATION',
    label: 'Melakukan aktivitas leads generation',
    shortLabel: 'Leads generation',
    description: 'networking, canvassing, posting social media, dll',
    displayOrder: 1,
  },
  {
    code: 'LEADS_NEW_PROSPECT',
    categoryCode: 'LEADS_GENERATION',
    label: 'Mendapatkan calon prospek baru',
    shortLabel: 'Prospek baru',
    description: null,
    displayOrder: 2,
  },
  {
    code: 'LEADS_CONTACTED',
    categoryCode: 'LEADS_GENERATION',
    /*
     * **The client's words, not the prototype's** (ADR-0160 §1, 2026-10-26): the KPM Owner prototype reads
     * *"Menghubungi prospek yang sudah ada"*. The cascade's first stage on `/goals` is *Set appointment*,
     * and the item it counts now says so. The description stays the prototype's.
     */
    label: 'Set Appointment',
    shortLabel: 'Set appointment',
    description: 'telepon, WhatsApp, tatap muka, dll',
    displayOrder: 3,
  },
  {
    code: 'SELL_PRESENTATION',
    categoryCode: 'SELLING',
    label: 'Melakukan presentasi penjualan untuk calon atau existing nasabah',
    shortLabel: 'Presentasi',
    description: null,
    displayOrder: 4,
  },
  {
    code: 'SELL_FOLLOWUP',
    categoryCode: 'SELLING',
    label: 'Melakukan diskusi follow up dari presentasi penjualan sebelumnya',
    shortLabel: 'Follow up',
    description: null,
    displayOrder: 5,
  },
  {
    code: 'SELL_SUBMISSION',
    categoryCode: 'SELLING',
    label: 'Submission polis',
    shortLabel: 'Submission polis',
    description: null,
    displayOrder: 6,
  },
  {
    code: 'RECRUIT_PRESENTATION',
    categoryCode: 'RECRUITMENT',
    /*
     * **Renamed twice at the client's request.** the KPM Owner prototype at `:1396` reads *"Presentasi NBO ke calon
     * agen"*; P13.1-T3 (2026-10-07) made it *"Proses pendaftaran kode agen"* (K3: item 7, not item 9),
     * and ADR-0160 §1 (2026-10-26) makes it the presentation it counts. The prototype's note, *"secara
     * mandiri atau melalui BOP"*, went with the second rename: it described registering an agent code.
     *
     * A default, like every label here. Migration `0032` gives the words to an office still holding
     * either seeded wording, and leaves an Owner's own; the code does not move (invariant §3).
     */
    label: 'Melakukan presentasi recruitment',
    shortLabel: 'Presentasi rekrut',
    description: null,
    displayOrder: 7,
  },
  {
    code: 'RECRUIT_FOLLOWUP',
    categoryCode: 'RECRUITMENT',
    // The KPM Owner prototype reads *"… dari presentasi NBO sebelumnya"*; the client's word since ADR-0160 §1.
    label: 'Melakukan diskusi follow up dari presentasi recruitment sebelumnya',
    shortLabel: 'Follow up rekrut',
    description: null,
    displayOrder: 8,
  },
  {
    code: 'RECRUIT_AGENT_CODE',
    categoryCode: 'RECRUITMENT',
    label: 'Proses NPA',
    shortLabel: 'Proses NPA',
    description: null,
    displayOrder: 9,
  },
  {
    code: 'DEV_TRAINING_ATTEND',
    categoryCode: 'PERSONAL_DEVELOPMENT',
    /*
     * **Our own words name no company** (the approved glossary's §C1, OD-237; P18.10-T7): the KPM Owner prototype at `:1422`
     * reads *"… dari KPM atau Prudential"*, and the platform's default is every company's starting point. The
     * company's name stays where it is data — `companies.name`, and the demo company.
     */
    label: 'Menghadiri meeting atau training dari KPM atau perusahaan',
    shortLabel: 'Meeting / training',
    description: null,
    displayOrder: 10,
  },
  {
    code: 'DEV_COACHING_RECEIVED',
    categoryCode: 'PERSONAL_DEVELOPMENT',
    label: '1-on-1 coaching dengan leader saya',
    shortLabel: '1-on-1 dgn leader',
    description: null,
    displayOrder: 11,
  },
  {
    code: 'DEV_TEAM_ACTIVITY',
    categoryCode: 'TEAM_DEVELOPMENT',
    label: 'Aktivitas team development',
    // The KPM Owner prototype at `:1440`. Dropped when this was first transcribed, and it is the one
    // description an agent most needs: without it the item reads as a category heading
    // rather than as something to log.
    shortLabel: 'Team development',
    description: '1-on-1 coaching, unit meeting, role-play, JFW, memberikan training',
    displayOrder: 12,
  },
];

/**
 * **The wordings the seed gave before ADR-0160** (2026-10-26), per code — kept only so migration `0032`
 * and the prototype spec can recognise the words an office never changed. No office is given them any more.
 *
 * Item 7 has two: the prototype's, which every office provisioned before P13.1-T3 holds, and P13.1-T3's.
 * Its description is the one both carried; it is dropped only where it is still that one.
 */
export const SEEDED_ACTIVITY_WORDINGS_BEFORE_ADR_0160: Readonly<Record<
  'LEADS_CONTACTED' | 'RECRUIT_PRESENTATION' | 'RECRUIT_FOLLOWUP',
  { readonly labels: readonly string[]; readonly description?: string }
>> = {
  LEADS_CONTACTED: { labels: ['Menghubungi prospek yang sudah ada'] },
  RECRUIT_PRESENTATION: {
    labels: ['Presentasi NBO ke calon agen', 'Proses pendaftaran kode agen'],
    description: 'secara mandiri atau melalui BOP',
  },
  RECRUIT_FOLLOWUP: { labels: ['Melakukan diskusi follow up dari presentasi NBO sebelumnya'] },
};

/**
 * **The words the seed gave before P18.10-T7** (OD-238, option 1; the approved glossary's §C1), per code — kept only
 * so migration `0046` and the prototype spec can recognise the Template company's Default template where it still
 * holds them. No office and no template is given them any more.
 *
 * The five sections' English names and the *Development* tile, which are the prototype's (the KPM Owner prototype at `:1340-1440`,
 * the agent-app prototype at `:2720-2726`), and item 10, which named the company. *Recruitment* is kept English, so it is not here.
 */
export const SEEDED_ACTIVITY_WORDINGS_BEFORE_OD_238: {
  readonly categories: Readonly<Record<string, { readonly label: string; readonly summaryGroupLabel?: string }>>;
  readonly types: Readonly<Record<string, { readonly label: string }>>;
} = {
  categories: {
    LEADS_GENERATION: { label: 'Leads Generation' },
    SELLING: { label: 'Selling' },
    PERSONAL_DEVELOPMENT: { label: 'Personal Development', summaryGroupLabel: 'Development' },
    TEAM_DEVELOPMENT: { label: 'Team Development', summaryGroupLabel: 'Development' },
  },
  types: {
    DEV_TRAINING_ATTEND: { label: 'Menghadiri meeting atau training dari KPM atau Prudential' },
  },
};

/**
 * The two lead pipelines a new office starts with (P4-T3).
 *
 * **Referenced by code, and that is the fix.** The prototype stores the status *label* on
 * the lead, so renaming a status in settings would orphan
 * every lead holding the old text. Here a lead holds `code` and the label is free to
 * change.
 *
 * **`isTerminal` is a property, not a position.** The prototype gates *mark successful* by
 * comparing against the last element of a hardcoded array. An office that adds a stage
 * after *Paid and issued* would, in that model, silently move the gate. Naming the stage
 * that closes the pipeline means adding one after it changes nothing.
 *
 * `rank` orders the ladder for sorting and for the colour ramp. It is reorderable, so
 * nothing binds to it.
 */
export interface SeedLeadStatus {
  readonly pipeline: 'sales' | 'recruitment';
  readonly code: string;
  readonly label: string;
  readonly rank: number;
  readonly isTerminal: boolean;
  /**
   * Far enough along to be expected to convert this period (ADR-0043). Feeds
   * `RECRUITMENT_EXPECTED_TO_CLOSE`. Never true where `isTerminal` is.
   */
  readonly isLateStage: boolean;
}

/**
 * The agent-app prototype at `:5366-5367`, five and seven.
 *
 * **`isLateStage` marks the stages after which the work is the counterparty's** (ADR-0043):
 * underwriting has the sales case, and a recruit with an agent code is waiting on AAJI and
 * on a field-work date. That is what *"expected to convert this month"* means, and it is
 * what the prototype's *Offer / Onboarding* stub was reaching for with stage names that
 * exist in neither ladder (the metric registry).
 *
 * The office owns these flags from provisioning onward, like every other field here.
 *
 * **Both first statuses say the same words** (ADR-0167 §10, OD-205; P18.7-T9 AC-6): the prototype's
 * recruitment ladder says *Not approached*, and the client asked for one wording. The code stays
 * `NOT_APPROACHED`, because a lead holds it.
 *
 * **In Bahasa Indonesia since P18.10-T7** (OD-238, option 1; ADR-0179 §5), in the approved glossary's words:
 * *Follow-up* and *AAJI* are kept English (§A.6, §C11), *Dibayar dan diterbitkan* is §B.10's *paid and issued*,
 * *Agen aktif baru* its *new active agent*. The English is `SEEDED_LEAD_STATUS_LABELS_BEFORE_OD_238`'s.
 */
export const SEED_LEAD_STATUSES: readonly SeedLeadStatus[] = [
  { pipeline: 'sales', code: 'NOT_YET_APPROACHED', label: 'Belum didekati', rank: 1, isTerminal: false, isLateStage: false },
  { pipeline: 'sales', code: 'FOLLOW_UP', label: 'Follow-up', rank: 2, isTerminal: false, isLateStage: false },
  { pipeline: 'sales', code: 'POLICY_SUBMITTED', label: 'Polis diajukan', rank: 3, isTerminal: false, isLateStage: true },
  { pipeline: 'sales', code: 'APPROVED_NOT_PAID', label: 'Disetujui, belum dibayar', rank: 4, isTerminal: false, isLateStage: true },
  { pipeline: 'sales', code: 'PAID_AND_ISSUED', label: 'Dibayar dan diterbitkan', rank: 5, isTerminal: true, isLateStage: false },

  { pipeline: 'recruitment', code: 'NOT_APPROACHED', label: 'Belum didekati', rank: 1, isTerminal: false, isLateStage: false },
  { pipeline: 'recruitment', code: 'MEETING_SCHEDULED', label: 'Pertemuan dijadwalkan', rank: 2, isTerminal: false, isLateStage: false },
  { pipeline: 'recruitment', code: 'RECRUITMENT_PRESENTATION', label: 'Presentasi recruitment', rank: 3, isTerminal: false, isLateStage: false },
  { pipeline: 'recruitment', code: 'AGENT_CODE_CREATED', label: 'Kode agen dibuat', rank: 4, isTerminal: false, isLateStage: true },
  { pipeline: 'recruitment', code: 'AAJI_LICENSED', label: 'Berlisensi AAJI', rank: 5, isTerminal: false, isLateStage: true },
  { pipeline: 'recruitment', code: 'JOINT_FIELD_WORK_PLANNED', label: 'Joint field work direncanakan', rank: 6, isTerminal: false, isLateStage: true },
  { pipeline: 'recruitment', code: 'NEW_ACTIVE_AGENT', label: 'Agen aktif baru', rank: 7, isTerminal: true, isLateStage: false },
];

/**
 * **The wording the seed gave before ADR-0167 §10** (2026-10-26; OD-205; the client's UI review, UI-027;
 * P18.7-T9 AC-6), per code — kept only so migration `0038` and the prototype spec can recognise the words an
 * office never changed. No office is given them any more.
 *
 * The recruitment pipeline's first status said the prototype's *Not approached*, where the sales pipeline's says
 * *Not yet approached*. Only that status of that pipeline: another code holding the same words is not it.
 */
export const SEEDED_LEAD_STATUS_LABELS_BEFORE_ADR_0167: Readonly<Record<
  'NOT_APPROACHED',
  { readonly pipeline: SeedLeadStatus['pipeline']; readonly labels: readonly string[] }
>> = {
  NOT_APPROACHED: { pipeline: 'recruitment', labels: ['Not approached'] },
};

/**
 * **The words the seed gave before P18.10-T7** (OD-238, option 1), per pipeline and code — the prototype's English
 * (the agent-app prototype at `:5366-5367`), but for the recruitment pipeline's first status, which said the sales pipeline's words
 * since ADR-0167 §10. Kept only so migration `0046` can recognise the Template company's Default template where it
 * still holds them, so `0038` still writes the words it was written for, and for the prototype spec. *Follow-up* is
 * kept English, so it is not here.
 */
export const SEEDED_LEAD_STATUS_LABELS_BEFORE_OD_238: Readonly<Record<
  SeedLeadStatus['pipeline'], Readonly<Record<string, string>>
>> = {
  sales: {
    NOT_YET_APPROACHED: 'Not yet approached',
    POLICY_SUBMITTED: 'Policy submitted',
    APPROVED_NOT_PAID: 'Approved, not paid',
    PAID_AND_ISSUED: 'Paid and issued',
  },
  recruitment: {
    NOT_APPROACHED: 'Not yet approached',
    MEETING_SCHEDULED: 'Meeting scheduled',
    RECRUITMENT_PRESENTATION: 'Recruitment presentation',
    AGENT_CODE_CREATED: 'Agent code created',
    AAJI_LICENSED: 'AAJI licensed',
    JOINT_FIELD_WORK_PLANNED: 'Joint field work planned',
    NEW_ACTIVE_AGENT: 'New active agent',
  },
};

/**
 * The five ratios a new office starts with (P4-T2).
 *
 * **Formulas reference activity `code`s, never the prototype's numbers.** the agent-app prototype
 * writes them as `6 / (4+5)` — item ids — and the same prototype lets an Owner reorder
 * those items. An office that dragged a row would silently rebind every formula in it.
 *
 * The benchmarks are `RATIO_BENCHMARKS`, the single source pinned by
 * `constants.spec.ts`; they are copied in as the office's starting values and owned by
 * the office afterwards.
 *
 * `comparison` is how a value is judged. `gte` is "at or above the benchmark"; `band` is
 * the balance ratio's `abs(sellingPct − 50) × 2 ≤ benchmark`, which is a different shape
 * and is the reason this is a named enum rather than an operator string.
 */
export interface SeedRatioDefinition {
  readonly code: string;
  readonly label: string;
  /** Activity type codes summed for the numerator. */
  readonly numerator: readonly string[];
  /** Activity type codes summed for the denominator. */
  readonly denominator: readonly string[];
  readonly benchmark: number;
  readonly comparison: 'gte' | 'band';
  /**
   * How the benchmark is written (P4-T25) — the unit the metric registry states for
   * each of the five. The stored `benchmark` is a proportion either way; this is what turns
   * `0.30` into `30.0%` on screen and leaves `1.00` as `1.00`.
   */
  readonly displayUnit: RatioDisplayUnit;
  readonly displayOrder: number;
  /**
   * Ladder rung codes this ratio is a question about (ADR-0020). Omitted means every rung.
   *
   * A **seed default**, not a rule. An office whose agents do recruit adds `AGENT` and the
   * ratio returns for everyone; nothing here is enforced after provisioning.
   */
  readonly appliesToOrgLevelCodes?: readonly string[];
}

/** The activity flow's ratio definitions, bound to codes. */
export const SEED_RATIO_DEFINITIONS: readonly SeedRatioDefinition[] = [
  {
    code: 'SELLING_VS_RECRUITMENT',
    label: 'Selling vs Recruitment',
    numerator: ['SELL_PRESENTATION', 'SELL_FOLLOWUP', 'SELL_SUBMISSION'],
    denominator: ['RECRUIT_PRESENTATION', 'RECRUIT_FOLLOWUP', 'RECRUIT_AGENT_CODE'],
    benchmark: RATIO_BENCHMARKS.BALANCE_BAND_PP,
    comparison: 'band',
    displayUnit: 'points',
    displayOrder: 1,
    /*
     * The rungs that carry a recruiting mandate on v1's ladder (ADR-0020).
     *
     * An agent with no such mandate logs no recruitment activity, so their denominator is
     * zero every month: they read 100% Selling, sit outside the ±30pp band, and carry a
     * standing alert for doing their job exactly as instructed.
     */
    appliesToOrgLevelCodes: ['AB', 'AAB'],
  },
  {
    code: 'SELLING_SUCCESS_RATE',
    label: 'Selling success rate',
    /*
     * **Submission polis ÷ Presentasi penjualan** (the owner's part D, 19 November 2026; ADR-0267 §6): a follow-up is
     * no longer counted under it. `SEEDED_RATIO_FORMULAS_BEFORE_ADR_0267` keeps the formula it replaced, for 0067.
     */
    numerator: ['SELL_SUBMISSION'],
    denominator: ['SELL_PRESENTATION'],
    benchmark: RATIO_BENCHMARKS.SELLING_SUCCESS_RATE,
    comparison: 'gte',
    displayUnit: 'percent',
    displayOrder: 2,
  },
  {
    code: 'RECRUITMENT_SUCCESS_RATE',
    label: 'Recruitment success rate',
    // **Proses NPA ÷ Presentasi rekrut** (part D; ADR-0267 §6): *Follow up rekrut* is no longer counted.
    numerator: ['RECRUIT_AGENT_CODE'],
    denominator: ['RECRUIT_PRESENTATION'],
    benchmark: RATIO_BENCHMARKS.RECRUITMENT_SUCCESS_RATE,
    comparison: 'gte',
    displayUnit: 'percent',
    displayOrder: 3,
    // Same shape, same reason: a denominator that is structurally zero for this rung.
    appliesToOrgLevelCodes: ['AB', 'AAB'],
  },
  {
    code: 'LEADS_PER_ACTIVITY',
    label: 'Leads per activity',
    numerator: ['LEADS_NEW_PROSPECT'],
    denominator: ['LEADS_GEN_ACTIVITY'],
    benchmark: RATIO_BENCHMARKS.LEADS_PER_ACTIVITY,
    comparison: 'gte',
    displayUnit: 'decimal',
    displayOrder: 4,
  },
  {
    code: 'MEETING_PER_APPROACH',
    /*
     * **The client's name, and a percent** (ADR-0160 §2, 2026-10-26). The KPM Owner prototype at `:1479` reads
     * *"Meeting per approach"*, written as the number `1.50`; item 3 is *Set Appointment* now, and the
     * share of appointments that become a meeting is a percentage. The formula is unchanged.
     */
    label: 'Set appointment to meeting',
    numerator: ['SELL_PRESENTATION', 'RECRUIT_PRESENTATION'],
    denominator: ['LEADS_CONTACTED'],
    benchmark: RATIO_BENCHMARKS.MEETING_PER_APPROACH,
    comparison: 'gte',
    displayUnit: 'percent',
    displayOrder: 5,
  },
];

/**
 * **What the seed gave before ADR-0160** (2026-10-26), per code — the benchmarks `RATIO_BENCHMARKS` held,
 * and *Meeting per approach*'s label and unit. Kept only so migration `0033` and the prototype spec can
 * recognise the values an office never changed: each is moved only where it is still this one.
 */
export const SEEDED_RATIO_VALUES_BEFORE_ADR_0160: Readonly<Record<
  'SELLING_SUCCESS_RATE' | 'RECRUITMENT_SUCCESS_RATE' | 'LEADS_PER_ACTIVITY' | 'MEETING_PER_APPROACH',
  { readonly benchmark: number; readonly label?: string; readonly displayUnit?: RatioDisplayUnit }
>> = {
  SELLING_SUCCESS_RATE: { benchmark: 0.15 },
  RECRUITMENT_SUCCESS_RATE: { benchmark: 0.15 },
  LEADS_PER_ACTIVITY: { benchmark: 0.3 },
  MEETING_PER_APPROACH: { benchmark: 1.5, label: 'Meeting per approach', displayUnit: 'decimal' },
};

/**
 * **The two success rates' formulas before ADR-0267** (the owner's part D, 19 November 2026): each divided by its
 * presentations **and its follow-ups**. Kept only so migration `0067` can recognise an office, a snapshot and a template
 * still on the standard formula, and move it; a formula an Owner chose is never this one's to move.
 */
export const SEEDED_RATIO_FORMULAS_BEFORE_ADR_0267: Readonly<Record<
  'SELLING_SUCCESS_RATE' | 'RECRUITMENT_SUCCESS_RATE',
  { readonly numerator: readonly string[]; readonly denominator: readonly string[] }
>> = {
  SELLING_SUCCESS_RATE: { numerator: ['SELL_SUBMISSION'], denominator: ['SELL_PRESENTATION', 'SELL_FOLLOWUP'] },
  RECRUITMENT_SUCCESS_RATE: { numerator: ['RECRUIT_AGENT_CODE'], denominator: ['RECRUIT_PRESENTATION', 'RECRUIT_FOLLOWUP'] },
};

/**
 * What each platform ratio measures, in the prototype's own words (the agent-app prototype at `:5215-5268`) — but for
 * *Set appointment to meeting*'s, which says *set appointment* where the prototype says *pendekatan
 * prospek*, with its name (ADR-0160 §2).
 *
 * Keyed by code and **shown only for a platform ratio whose formula the office has not changed**: an
 * office that moves `SELLING_SUCCESS_RATE` to count something else has a ratio this sentence no longer
 * describes, and the card shows its formula alone (P10-T2, ADR-0024).
 */
export const SEED_RATIO_PURPOSES: Readonly<Record<string, string>> = {
  SELLING_VS_RECRUITMENT: 'Memantau keseimbangan fokus antara aktivitas selling dan recruitment',
  SELLING_SUCCESS_RATE: 'Mengukur tingkat konversi aktivitas selling menjadi submission',
  RECRUITMENT_SUCCESS_RATE: 'Mengukur tingkat konversi aktivitas recruitment menjadi agen baru',
  LEADS_PER_ACTIVITY: 'Mengukur efektivitas aktivitas pencarian prospek dalam menghasilkan prospek baru',
  MEETING_PER_APPROACH: 'Mengukur efektivitas set appointment dalam menghasilkan pertemuan',
};

