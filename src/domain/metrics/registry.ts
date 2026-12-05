import { ACTIVATION, ACTIVATION_3M, PERFORMANCE, RATIO_BENCHMARKS, TIME } from '@/domain/constants';
import { COACHING_STATUS } from '@/domain/constants/coaching-status';
import { USAGE } from '@/domain/constants/usage';
import { METRIC_REGISTRY as SERVED, type MetricUnit, type Phase } from '@/domain/constants/metrics';

/**
 * The metric registry (P4-T4) — one definition per metric, and one place to find it.
 *
 * **This exists because the prototypes carry three conflicting definitions of "active
 * agent"** and nothing said which was right. `domain-invariants.md` §8 makes that a bug
 * class rather than an accident: a screen needing a variant registers a **new named
 * metric**, it does not reinterpret an existing one locally.
 *
 * Every entry mirrors a section of `metrics-and-definitions.md`, which carries the formula,
 * the prototype citation and the reasoning. This file carries what *code* needs: the id, the
 * period it is computed over, what it answers with, and the threshold — read from
 * `domain/constants`, never restated, because invariant §7 says a number lives once.
 *
 * **Most of these cannot be computed yet**, and that is deliberate rather than premature.
 * `MONTHLY_ACTIVE_AGENT` needs the production upload (Phase 9); `COACHED_7D` needs coaching
 * sessions (Phase 11 — the old plan's 13, moved by the 2026-09-29 crosswalk in P10.1-T2 AC-6).
 * Declaring them now means the phase that builds one binds to a
 * definition already agreed, instead of inventing a fourth "active agent" and discovering
 * the conflict in review.
 *
 * **What a metric is called, what it answers with and the phase that computes it live once**, in
 * `domain/constants/metrics.ts` — the list `GET /metrics` serves (P10-T8). This file adds what a
 * computation needs and that list does not: the period and the threshold.
 */

/** What a metric is computed over. Never mixed: a rolling window is not a calendar month. */
export type MetricPeriod =
  | 'CALENDAR_MONTH'
  | 'CALENDAR_YEAR'
  | 'ROLLING_7D'
  | 'ROLLING_30D'
  | 'ROLLING_12M'
  | 'POINT_IN_TIME'
  | 'PROGRAMME_WINDOW';

export type { MetricUnit };

export interface MetricDefinition {
  readonly id: string;
  /** The served name. */
  readonly label: string;
  readonly period: MetricPeriod;
  readonly unit: MetricUnit;
  /**
   * The number the metric is judged against, from `domain/constants`.
   *
   * `null` where there is no threshold — a count has nothing to be compared to. Never a
   * literal: a benchmark restated here would be a second source for it (invariant §7).
   */
  readonly threshold: number | null;
  /**
   * The phase that first computes it for real — the served list's, and the document's index.
   *
   * This was `availableFrom`, *the earliest phase whose data makes it computable*, beside a served
   * `phase` meaning the other thing: `PACING_TO_MAA` was 8 here and 13 there (the old plan's
   * coaching phase; 11 since P10.1-T2 AC-6), and a campaign asking which is true got the answer
   * from whichever list it happened to read.
   */
  readonly phase: Phase;
}

/** What a computation needs beyond the served entry. */
export interface MetricComputation {
  readonly period: MetricPeriod;
  readonly threshold: number | null;
}

/**
 * Exported for its own test. The duplicate-id throw is the one thing this registry exists
 * to prevent (§8), and it fires at module load — so the only way to assert it is to build
 * a second registry from a fixture. A rule whose enforcement is untested is a rule that
 * has never been shown to work.
 */
export function define(entries: readonly MetricDefinition[]): ReadonlyMap<string, MetricDefinition> {
  const map = new Map<string, MetricDefinition>();
  for (const entry of entries) {
    if (map.has(entry.id)) {
      // The one thing this registry exists to prevent, caught at module load rather than
      // by whichever screen happened to read the second copy.
      throw new Error(`Metric ${entry.id} is defined twice. One definition per metric.`);
    }
    map.set(entry.id, entry);
  }
  return map;
}

/**
 * **The served list and the computations, joined — or refused** (P10-T8). A served metric with no
 * period, or a period for a metric nobody serves, is two registries drifting apart again; either
 * throws at load, naming the metric. Exported so the refusal itself is tested.
 */
export function join(
  served: readonly { key: string; name: string; unit: MetricUnit; phase: Phase }[],
  computations: Readonly<Record<string, MetricComputation>>,
): MetricDefinition[] {
  const keys = new Set(served.map((m) => m.key));
  const orphan = Object.keys(computations).find((id) => !keys.has(id));
  if (orphan) {
    throw new Error(`Metric ${orphan} has a period here and no entry in domain/constants/metrics.ts. One list.`);
  }
  return served.map((m) => {
    const how = computations[m.key];
    if (!how) {
      throw new Error(`Metric ${m.key} is served with no period or threshold in domain/metrics/registry.ts.`);
    }
    return { id: m.key, label: m.name, unit: m.unit, phase: m.phase, ...how };
  });
}

/** Each metric's period and threshold, by id — the only thing this file says that the served list does not. */
const COMPUTATIONS: Record<string, MetricComputation> = {
  // ---- Production and activity ----
  /*
   * Tri-state, and the third state is the point: `null` means "no production uploaded for this
   * month", which is not `false`. An office that has not uploaded September must show an em dash,
   * never "0 active agents".
   *
   * D1 of the four readings, chosen by ADR-0054 (OD-21) and computed in one place:
   * `monthly-active-agent.ts`. No threshold — *above zero* is the definition, not a benchmark an
   * office could move. The carrier's "Monthly2 AA" is OD-22's, not this.
   */
  MONTHLY_ACTIVE_AGENT: { period: 'CALENDAR_MONTH', threshold: null },
  MAA_COUNT_IN_UNIT: { period: 'CALENDAR_MONTH', threshold: null },
  // The gate is a policy count, fixed (§B.4): computed in `domain/metrics/pacing-to-maa.ts` (P11-T6).
  PACING_TO_MAA: { period: 'CALENDAR_MONTH', threshold: PERFORMANCE.MAA_PROJECTED_SUBMISSIONS_MIN },
  ACTIVITY_COMPLIANCE_7D: { period: 'ROLLING_7D', threshold: PERFORMANCE.COMPLIANCE_WINDOW_DAYS },
  ACTIVITY_COMPLIANCE_MONTH: { period: 'CALENDAR_MONTH', threshold: null },
  ACTIVITY_COMPLIANCE_RATE: { period: 'ROLLING_7D', threshold: null },
  ACTIVITY_TOTAL_BY_CATEGORY: { period: 'ROLLING_30D', threshold: null },

  // ---- Coaching ----
  DAYS_SINCE_LAST_COACHING: { period: 'POINT_IN_TIME', threshold: PERFORMANCE.COACHING_OVERDUE_DAYS },
  COACHED_7D: { period: 'ROLLING_7D', threshold: PERFORMANCE.COACHING_OVERDUE_DAYS },
  // Served since Phase 5 and absent here until P10-T8 compared the two lists.
  COACHED_30D: { period: 'ROLLING_30D', threshold: null },
  COACHING_COVERAGE: { period: 'ROLLING_7D', threshold: null },
  /*
   * The Overview's leaderboard reads it over `ROLLING_7D` (§A.3, `KPM_Owner.html:1024-1042`, D-coverage). It
   * read `ROLLING_30D` here until P18-T1, the first task to compute it. `leader-coaching-frequency.ts`.
   */
  LEADER_COACHING_FREQUENCY: { period: 'ROLLING_7D', threshold: null },

  // ---- Goals and production ----
  APE_TARGET: { period: 'CALENDAR_YEAR', threshold: null },
  APE_ACHIEVED: { period: 'CALENDAR_YEAR', threshold: null },
  // Displayed capped, so the cap belongs to the definition rather than to a formatter.
  APE_ATTAINMENT_PCT: { period: 'CALENDAR_YEAR', threshold: PERFORMANCE.ATTAINMENT_PCT_CAP },
  APE_GAP_TO_TARGET: { period: 'CALENDAR_YEAR', threshold: null },
  POLICIES_NEEDED: { period: 'CALENDAR_YEAR', threshold: null },

  /*
   * ---- The goal cascade's three targets (P8-T5) ----
   *
   * **`POINT_IN_TIME`, not `CALENDAR_MONTH`.** They are *this month's* numbers, and they change
   * every day: `monthsLeft` shrinks, so what is left to do per month grows. A period of
   * `CALENDAR_MONTH` would say the figure belongs to a month and holds for it, which is the
   * misreading that had a plan agreed in January still claiming eleven months left in October.
   */
  POLICY_COUNT_TARGET: { period: 'POINT_IN_TIME', threshold: null },
  APPOINTMENT_TARGET: { period: 'POINT_IN_TIME', threshold: null },
  LEAD_TARGET: { period: 'POINT_IN_TIME', threshold: null },
  // Clamped, so the cascade never divides by ~0 in the last days of December.
  MONTHS_LEFT_IN_YEAR: { period: 'CALENDAR_YEAR', threshold: TIME.MONTHS_PER_YEAR },
  /*
   * **The calendar month, as the definition and the prototype's tooltip say** (ADR-0080): this month's
   * APE against this month's target, after the MAA gate. It read `CALENDAR_YEAR` until P11-T6, the
   * first task to compute it — the stale half the document named. Computed in
   * `domain/metrics/goal-pace-status.ts`.
   */
  GOAL_PACE_STATUS: { period: 'CALENDAR_MONTH', threshold: PERFORMANCE.ON_TRACK_PACE_THRESHOLD },

  /*
   * ---- The two conversion assumptions, measured (ADR-0055, P10-T9) ----
   *
   * Goal Settings prints each under the field it measures. Over the goal's own cascade codes, not the
   * office's ratios — those an office redefines and benchmarks (ADR-0024); these follow the field. No
   * threshold: the agent's own assumption is the comparison, and nothing is judged.
   */
  MEASURED_LEAD_TO_APPOINTMENT_RATE: { period: 'ROLLING_30D', threshold: null },
  MEASURED_CLOSING_RATE: { period: 'ROLLING_30D', threshold: null },

  /*
   * ---- The Personal Summary (P10-T4, ADR-0056, ADR-0109) ----
   *
   * `MONTHLY_APE_TARGET` is **not** the cascade's `POINT_IN_TIME` monthly figure: it is taken from the
   * year to date before this month, so this month's own upload cannot shrink this month's target.
   *
   * The pace sentence (ADR-0109, superseding ADR-0057): *tracking to close N* is the closings of the last
   * `SUMMARY.PACE_WINDOW_DAYS`, today included — a rolling window, never the calendar month, and with no
   * first day before which it says nothing. The needed pace is this month's.
   */
  MONTHLY_APE_TARGET: { period: 'CALENDAR_MONTH', threshold: null },
  CLOSINGS_LAST_30_DAYS: { period: 'ROLLING_30D', threshold: null },
  CLOSINGS_NEEDED_PER_WEEK: { period: 'CALENDAR_MONTH', threshold: null },
  /*
   * The Summary's activity chips (P10-T5, ADR-0056): the cascade run on `MONTHLY_APE_TARGET` for the
   * month, and on the annual target for the year to date. `CALENDAR_MONTH` is the default view; the
   * *Yearly* view is the same definition over `CALENDAR_YEAR`.
   */
  SUMMARY_ACTIVITY_TARGET: { period: 'CALENDAR_MONTH', threshold: null },
  // Capped like APE_ATTAINMENT_PCT, and `null` on a zero target — never `NaN%` (F-25).
  ACTIVITY_TARGET_ATTAINMENT_PCT: { period: 'CALENDAR_MONTH', threshold: PERFORMANCE.ATTAINMENT_PCT_CAP },
  /*
   * The coaching session's Activity card (P11-T4): this month's `SUMMARY_ACTIVITY_TARGET` pro-rated to
   * `ROLLING_7D` by `SUB_PERIOD.TARGET_SCALING`, closings floored. Computed in
   * `domain/metrics/sub-period-activity-target.ts`. No threshold: a count, and the floor is part of the
   * formula, not a benchmark it is judged against.
   */
  SUB_PERIOD_ACTIVITY_TARGET: { period: 'ROLLING_7D', threshold: null },

  // ---- Ratios. The benchmarks are the office's own; these are the platform defaults. ----
  SELLING_SUCCESS_RATE: { period: 'ROLLING_30D', threshold: RATIO_BENCHMARKS.SELLING_SUCCESS_RATE },
  RECRUITMENT_SUCCESS_RATE: { period: 'ROLLING_30D', threshold: RATIO_BENCHMARKS.RECRUITMENT_SUCCESS_RATE },
  LEADS_PER_ACTIVITY: { period: 'ROLLING_30D', threshold: RATIO_BENCHMARKS.LEADS_PER_ACTIVITY },
  MEETING_PER_APPROACH: { period: 'ROLLING_30D', threshold: RATIO_BENCHMARKS.MEETING_PER_APPROACH },
  SELLING_RECRUITMENT_BALANCE: { period: 'ROLLING_30D', threshold: RATIO_BENCHMARKS.BALANCE_BAND_PP },

  // ---- Activation, training, events, campaigns ----
  ACTIVATION_COMPLETION_PCT: { period: 'PROGRAMME_WINDOW', threshold: null },
  ACTIVATION_DAY_INDEX: { period: 'PROGRAMME_WINDOW', threshold: ACTIVATION.WINDOW_DAYS },
  TRAINING_COMPLETION_PCT: { period: 'POINT_IN_TIME', threshold: null },
  // P19.25-T4 AC-2 (ADR-0282 §2): counted members done on one module, now — `TrainingModuleFacts` its one reader.
  TRAINING_MODULE_DONE_COUNT: { period: 'POINT_IN_TIME', threshold: null },
  /*
   * P18.2-T5, T6 — **per event, never per member**, so none of the three is campaign-evaluable (D-evaluable). Each is
   * computed in one place: the status (with D-status's `unconfirmed`; only a confirmation makes `attended`, OD-31) and
   * the rate over the audience as at the start in `event-attendance.ts`; the NPS — the prototype's single rounding over
   * confirmed attendees, `null` with none — in `event-nps.ts`. `EventReadings` is their one reader.
   */
  EVENT_ATTENDANCE_STATUS: { period: 'POINT_IN_TIME', threshold: null },
  EVENT_ATTENDANCE_RATE: { period: 'POINT_IN_TIME', threshold: null },
  EVENT_NPS: { period: 'POINT_IN_TIME', threshold: null },
  // P19.25-T1, T2 (ADR-0281): the year to date or one calendar month, as `EVENT_NPS_FOR_PERIOD`; `event-kehadiran.ts` computes it,
  // `EventAnalytics` its one reader. Its colours are `EVENT_KEHADIRAN`'s bands, not a threshold a member is judged against.
  EVENT_KEHADIRAN: { period: 'CALENDAR_YEAR', threshold: null },
  /*
   * **The campaign's own window** (§A.6's definition; D-period, carry #3): it read `CALENDAR_MONTH` until P18.2-T8, the
   * first task to compute it, against its own definition. A campaign's window is its dates, a calendar year, or the
   * last twelve months held (D-windows) — `campaign-window.ts`.
   */
  CAMPAIGN_QUALIFICATION_STATUS: { period: 'PROGRAMME_WINDOW', threshold: null },

  // ---- Carrier contract ----
  MOC_STATUS: { period: 'ROLLING_12M', threshold: null },
  PRODUCTION_CLUB_TIER: { period: 'CALENDAR_YEAR', threshold: null },
  RECRUITMENT_PIPELINE_NOW: { period: 'POINT_IN_TIME', threshold: null },
  RECRUITMENT_EXPECTED_TO_CLOSE: { period: 'CALENDAR_MONTH', threshold: null },

  // ---- The Unit Dashboard (Phase 15, D-leads, D-metrics) ----
  /*
   * A lead's state now, and this office month's promises (P7-T5), whatever period the screen shows.
   * Counted per person in `domain/metrics/lead-counts.ts`, summed by the rollup rule.
   */
  OPEN_SALES_LEADS: { period: 'POINT_IN_TIME', threshold: null },
  SALES_LEADS_CLOSING_THIS_MONTH: { period: 'CALENDAR_MONTH', threshold: null },
  RECRUITMENT_NOMINATED_THIS_MONTH: { period: 'CALENDAR_MONTH', threshold: null },
  /*
   * UI V1 (Phase 18.11 T4; UI-028, O-4): the roster's *Closing* — sales leads whose first move to *Paid and issued*
   * falls in the period the screen shows: the calendar month by default, `ROLLING_7D` and the year to date as its other
   * views, as `CASCADE_ACTIVITY_TOUCHES`. Counted by `closingsIn` (`unit-dashboard/unit-figures.ts`).
   */
  SALES_LEADS_CLOSED_IN_PERIOD: { period: 'CALENDAR_MONTH', threshold: null },
  /*
   * `PACING_TO_MAA` counted over a group, so its period is that metric's. No threshold of its own: the
   * gate is `PACING_TO_MAA`'s. Computed in `domain/metrics/unit-rollup.ts`.
   */
  POTENTIAL_MAA_COUNT_IN_UNIT: { period: 'CALENDAR_MONTH', threshold: null },
  /*
   * The goal's three cascade codes logged against their summed targets, over the period the screen shows:
   * the calendar month by default, `ROLLING_7D` and the year to date as its other views, as
   * `SUMMARY_ACTIVITY_TARGET`'s *Yearly* view is the same definition. Computed in `unit-rollup.ts`.
   */
  CASCADE_ACTIVITY_TOUCHES: { period: 'CALENDAR_MONTH', threshold: null },
  NEW_ACTIVE_AGENTS: { period: 'CALENDAR_MONTH', threshold: null },
  ROLLING_PERSISTENCY: { period: 'ROLLING_12M', threshold: null },
  // OD-152 → option 3: the file's `recruitment` column, monthly and year to date, as `NEW_ACTIVE_AGENTS` (P18.2-T8).
  NEW_HIRES: { period: 'CALENDAR_MONTH', threshold: null },

  // ---- The office (P13.2-T4, ADR-0113) ----
  /*
   * The count now, at the read or the write. Its threshold is **each office's own**
   * `kpms.subscription.maxLeaders`, or none — data, not a platform constant, so `null` here (§A.9).
   * Counted by `countLeadersUsed` in `modules/org/leader-limit.ts` and nowhere else.
   */
  LEADERS_USED: { period: 'POINT_IN_TIME', threshold: null },

  // ---- The Owner's reporting (Phase 18, D-registry) ----
  /*
   * OD-24 (refined 2026-10-09): the office's active memberships on the period's last day — every rung, the
   * Owner and the Admins as the members they are; pending and removed never; a leaver until `removedAt`.
   * The one headcount every denominator reads (`office-headcount.ts`).
   */
  OFFICE_HEADCOUNT: { period: 'POINT_IN_TIME', threshold: null },
  OFFICE_NEW_MEMBERS_THIS_MONTH: { period: 'CALENDAR_MONTH', threshold: null },
  // `ACTIVITY_LOGGED_THIS_MONTH` retired (ADR-0200 §3, P19.3-T1): the Overview's first tile counts production now.
  // P19.3-T1 (ADR-0200 §5, D2): the upload's `RECRUITMENT` for the previous calendar month (`recruitment-closed.ts`).
  RECRUITMENT_CLOSED_LAST_MONTH: { period: 'CALENDAR_MONTH', threshold: null },
  // The year to date over the months it covers, run to twelve (D-figures; `ape-year-projection.ts`).
  APE_YEAR_PROJECTION: { period: 'CALENDAR_YEAR', threshold: null },
  /*
   * MOC's inputs, OD-22's stated reading (`moc-status.ts`). Their thresholds are the company's carrier rules,
   * read live (ADR-0026) — never a platform constant here — so none has one of its own.
   */
  // `NET_APE` retired (ADR-0201 §1, P19.3-T1): its definition is `MOC_APE`'s, below.
  /*
   * P19.3-T1 (ADR-0201 §4, Q6): the mean over the calendar year's months held, up to the latest — the APE criterion's
   * months — of the scope's monthly active agents, where it was the two latest months held (`CALENDAR_MONTH` twice).
   */
  MONTHLY2_AA: { period: 'CALENDAR_YEAR', threshold: null },
  MONTHLY2_AA_DU: { period: 'CALENDAR_YEAR', threshold: null },
  MONTHLY2_AA_DG: { period: 'CALENDAR_YEAR', threshold: null },
  DIRECT_AB_COUNT: { period: 'POINT_IN_TIME', threshold: null },
  MOC_PERSISTENCY: { period: 'ROLLING_12M', threshold: null },

  // ---- The Strategic Leader Forum's scorecard (Phase 18.1, P18.1-T1; D-cohort, OD-144) ----
  /*
   * **The three rows the prototype draws over *FY* and *YTD* alone** (`KPM_Owner.html:2465`, `:2468`, `:2472`, the
   * single months blocked) are `CALENDAR_YEAR`: a year, or a year to date. The cohort is read over the same periods,
   * by its start day in the office's calendar (`activation-cohort.ts`).
   */
  ACTIVATION_COHORT: { period: 'CALENDAR_YEAR', threshold: null },
  // `NEW_AGENT_3M_ACTIVE_PCT` retired (ADR-0171 §2, P18.8-T6): the row reads `ACTIVATION_3M_PCT`, below.
  PRODUCING_AGENTS: { period: 'CALENDAR_YEAR', threshold: null },
  AVERAGE_CASE_SIZE_REALISED: { period: 'CALENDAR_YEAR', threshold: null },
  // P18.9-T1 AC-5 (ADR-0175 §2): over the same periods as `PRODUCING_AGENTS`, its denominator — *Full Year* and *YTD*.
  CASES_PER_PRODUCING_AGENT: { period: 'CALENDAR_YEAR', threshold: null },
  /*
   * **The two drawn in every column** are `CALENDAR_MONTH`: each month's figure from the office's file, and over
   * *Full Year* or *YTD* the months held summed or averaged — the same definition over a year, as
   * `SUMMARY_ACTIVITY_TARGET`'s *Yearly* view is (`held-months.ts`).
   */
  // `NEW_ACTIVE_AGENTS_MONTHLY_AVG` retired (ADR-0175 §2, P18.9-T1 AC-6): no table draws *New AA (avg. monthly)*.
  MAA_MONTHLY_AVG: { period: 'CALENDAR_MONTH', threshold: null },
  CASE_SUBMISSIONS: { period: 'CALENDAR_MONTH', threshold: null },

  // ---- The Owner's compliance tree (Phase 18.3, P18.3-T1; OD-159, OD-160) ----
  /*
   * **Graduated now, over the activations of a set** (OD-159): each activation's state as `activationState` derives it
   * on the read, so `POINT_IN_TIME`. The PRD's figure is the same definition over `ACTIVATION_COHORT`'s calendar year
   * (`activation-completion-rate.ts`). No threshold here: the PRD's *≥60%* is the client's target, confirmed at the
   * phase's review, not a platform benchmark a screen judges by.
   */
  ACTIVATION_COMPLETION_RATE: { period: 'POINT_IN_TIME', threshold: null },
  // A goal saved for the office's calendar year with an annual target above zero (OD-160; `goal-set.ts`).
  GOAL_SET_RATE: { period: 'CALENDAR_YEAR', threshold: null },

  // ---- New hire activation (Phase 18.8, P18.8-T4; ADR-0171 §1) ----
  // The day of the first paid and issued case, kept on the membership and moved only earlier (`first-sale.ts`).
  FIRST_SALE_DATE: { period: 'POINT_IN_TIME', threshold: null },
  // P18.8-T5 (ADR-0172 §2): on the office's day, an existing agent, or a new hire on or after their first sale
  // (`counts-for-production.ts`) — the people a unit's production and *on pace* read.
  COUNTS_FOR_PRODUCTION: { period: 'POINT_IN_TIME', threshold: null },
  /*
   * P18.8-T6 (ADR-0171 §2; `activation-3m.ts`): **a new hire's result over their first 90 days**, the programme's own
   * window — its threshold the day it locks on — and **the share activated, by join month**: a month's new hires are
   * its cohort, and a year's or a unit's figure is the same definition over theirs.
   */
  ACTIVATION_3M: { period: 'PROGRAMME_WINDOW', threshold: ACTIVATION_3M.DAYS },
  ACTIVATION_3M_PCT: { period: 'CALENDAR_MONTH', threshold: null },

  // ---- The Unit Dashboard's *Potensi* tab (Phase 19.1, P19.1-T6; ADR-0193; `potensi.ts`) ----
  // Each over the office's calendar month, Asia/Jakarta: a new month reads off at 00:00 WIB on the 1st, nothing having run.
  LEAD_POTENSI_THIS_MONTH: { period: 'CALENDAR_MONTH', threshold: null },
  // `AA_THIS_MONTH` and `REKRUT_THIS_MONTH` retired (ADR-0271 §8, P19.18-T3): `MONTHLY_ACTIVE_AGENT`, `RECRUITS_JOINED`.

  // ---- The owner's data sources of 3 November (Phase 19.3, P19.3-T1; ADR-0201 to ADR-0203) ----
  // `NET_APE`'s definition under its own name: the calendar year to date, through the latest month held (`moc-inputs.ts`).
  MOC_APE: { period: 'CALENDAR_YEAR', threshold: null },
  // The insurer's figure on a leader's row, a month's; the carrier's own rolling window, as `MOC_PERSISTENCY`'s.
  UNIT_PERSISTENCY: { period: 'ROLLING_12M', threshold: null },
  // D7 over the forum's year columns: the hires whose join month is in the year (`new-agent-activation-3m.ts`).
  NEW_AGENT_ACTIVATION_3M_PCT: { period: 'CALENDAR_YEAR', threshold: null },
  // D2: each month's office sum, averaged over a column's months held (`held-months.ts`).
  RECRUITMENT_MONTHLY_AVG: { period: 'CALENDAR_MONTH', threshold: null },

  // ---- The surveys (Phase 19.5, P19.5-T4; ADR-0216 §4) ----
  // Each over one survey run — its own dates and its snapshot's cut-offs (R6): the programme's window, not a calendar's.
  NPS_SCORE: { period: 'PROGRAMME_WINDOW', threshold: null },
  // ---- The Data upload (Phase 19.5, P19.5-T2; ADR-0214 §10, §11): a month's state, and a year to date through a month.
  UPLOAD_MONTH_COMPLETE: { period: 'CALENDAR_MONTH', threshold: null },
  COLUMN_YEAR_TO_DATE: { period: 'CALENDAR_YEAR', threshold: null },
  // ---- The KPM's *Advanced analytics* page (Phase 19.5, P19.5-T3; ADR-0215): a run's period is January to June or to
  // December (`CALENDAR_YEAR`, through its last month); A2 and C3 the 12 months to it; Sub-group's adoption 30 days.
  MANPOWER_BY_DIMENSION: { period: 'CALENDAR_MONTH', threshold: null },
  EVENT_NPS_FOR_PERIOD: { period: 'CALENDAR_YEAR', threshold: null },
  QUANT_RECRUITS_PER_LEADER: { period: 'CALENDAR_YEAR', threshold: null },
  QUANT_ANNUAL_ACTIVE_NET_GROWTH: { period: 'ROLLING_12M', threshold: null },
  QUANT_ACTIVE_PER_LEADER: { period: 'CALENDAR_YEAR', threshold: null },
  QUANT_ACTIVATION_12M_PCT: { period: 'CALENDAR_YEAR', threshold: null },
  QUANT_TENURED_ACTIVE_PCT: { period: 'CALENDAR_YEAR', threshold: null },
  QUANT_AVG_MAA_PER_LEADER: { period: 'CALENDAR_YEAR', threshold: null },
  QUANT_AVG_ACTIVE_MONTHS: { period: 'ROLLING_12M', threshold: null },
  QUANT_PEER_MEDIAN: { period: 'CALENDAR_YEAR', threshold: null },
  QUANT_PEER_STATUS: { period: 'CALENDAR_YEAR', threshold: null },
  SUBGROUP_MAA_BASELINE: { period: 'CALENDAR_YEAR', threshold: null },
  SUBGROUP_HEAD_ACTIVE_DAYS: { period: 'ROLLING_30D', threshold: null },
  SUBGROUP_DOWNLINE_ADOPTION_PCT: { period: 'ROLLING_30D', threshold: null },
  POWER_USER_COUNT: { period: 'ROLLING_30D', threshold: null },
  SUBGROUP_ONE_ON_ONES_PER_WEEK: { period: 'ROLLING_30D', threshold: null },
  SUBGROUP_WEEKLY_ACTIVITY_TARGET: { period: 'POINT_IN_TIME', threshold: null },
  SUBGROUP_RECRUITMENT_BASELINE: { period: 'CALENDAR_YEAR', threshold: null },
  SUBGROUP_TARGET_ATTAINMENT_PCT: { period: 'CALENDAR_MONTH', threshold: null },
  SURVEY_RESPONSE_RATE: { period: 'PROGRAMME_WINDOW', threshold: null },
  QUAL_ITEM_ISSUE_PCT: { period: 'PROGRAMME_WINDOW', threshold: null },
  QUAL_PERSON_ISSUE_COUNT: { period: 'PROGRAMME_WINDOW', threshold: null },
  QUAL_LEADER_SUPPORT: { period: 'PROGRAMME_WINDOW', threshold: null },
  QUAL_COACHING_DOWNLINE_PCT: { period: 'PROGRAMME_WINDOW', threshold: null },
  // P19.22-T6, T7 (ADR-0276 §1, §5): NPS's headline and *Per orang*'s *n item*, each over the run.
  NPS_KPM_OVERALL: { period: 'PROGRAMME_WINDOW', threshold: null },
  QUAL_PERSON_ISSUE_ITEMS: { period: 'PROGRAMME_WINDOW', threshold: null },

  // ---- The proposal (Phase 19.7, P19.7-T2; ADR-0221 §7; `proposals-made.ts`) ----
  // Over the Unit Dashboard's window (`7d`, `month`, `year`), the office's calendar; its default period is the month.
  PROPOSALS_MADE: { period: 'CALENDAR_MONTH', threshold: null },

  // ---- Home (Phase 19.8, P19.8-T2; ADR-0228 §4; redefined by P19.9-T1, ADR-0232; `own-open-leads.ts`) ----
  // The leads as they stand now: every open one the reader owns, as `/leads` opens on them.
  OWN_OPEN_LEADS: { period: 'POINT_IN_TIME', threshold: null },

  // ---- The Unit Dashboard's views (Phase 19.12, P19.12-T6; ADR-0249 §4; `unit-view.ts`) ----
  // The tags as they stand now: the ABs below a head in no live group of theirs.
  ABS_NOT_IN_INFORMAL_GROUP: { period: 'POINT_IN_TIME', threshold: null },

  // ---- One definition per number (Phase 19.17, P19.17-T1; ADR-0267 §3 to §5) ----
  // Over the period a page picks, the month by default, its join dates office dates (`recruits.ts`).
  RECRUITS_JOINED: { period: 'CALENDAR_MONTH', threshold: null },
  // *Pakai* over the page's period; *Pernah pakai* ever; *Pakai 14 hari terakhir* and the status tile as of the office's
  // today, each against its own fixed days (`usage.ts`, `coaching-status.ts`); *Power user* over the last 30 days.
  APP_USE_IN_PERIOD: { period: 'CALENDAR_MONTH', threshold: null },
  APP_EVER_USED: { period: 'POINT_IN_TIME', threshold: null },
  APP_USED_LAST_14D: { period: 'POINT_IN_TIME', threshold: USAGE.RECENT_MAX_DAYS },
  POWER_USER: { period: 'ROLLING_30D', threshold: USAGE.POWER_USER_MIN_DAYS },
  COACHING_STATUS: { period: 'POINT_IN_TIME', threshold: COACHING_STATUS.RECENT_MAX_DAYS },

  // ---- The KPM Overview's second version (Phase 19.19, P19.19-T3; ADR-0272 §6) ----
  // As of the office's today: each open lead's next action set and not before it (`leads-managed.ts`).
  MANAGED_LEADS_RATE: { period: 'POINT_IN_TIME', threshold: null },

  // ---- The console's one count (Phase 19.26, P19.26-T1; ADR-0284 §1) ----
  // As of now: the memberships that are active, no test account, in a KPM that is not archived (`counted-members.ts`).
  COUNTED_MEMBERS: { period: 'POINT_IN_TIME', threshold: null },

  // ---- One achieved number, and one activation count (Phase 19.33, P19.33-T1, T3; ADR-0292 §1, §5) ----
  // The period asked — the year to date, or a month (`achieved-ape.ts`); the office's calendar year to its today
  // (`activation-3m.ts`, `newHiresActivated`).
  ACHIEVED_APE: { period: 'CALENDAR_YEAR', threshold: null },
  NEW_HIRES_ACTIVATED: { period: 'CALENDAR_YEAR', threshold: null },

  // ---- Points, the streak, tiers, the leaderboard and Bintang KPM (Phase 19.35, P19.35-T1; ADR-0294) ----
  // The office's calendar year, reset each 1 January (R6); the month or Monday-to-Sunday week (R7); the streak as of the
  // office's today (R4); *Bintang KPM* and *Naik tier* the running month, the 1st to today (R8).
  POINTS_YEAR: { period: 'CALENDAR_YEAR', threshold: null },
  POINTS_PERIOD: { period: 'CALENDAR_MONTH', threshold: null },
  STREAK_CURRENT: { period: 'POINT_IN_TIME', threshold: null },
  STREAK_RECORD: { period: 'POINT_IN_TIME', threshold: null },
  TIER: { period: 'CALENDAR_YEAR', threshold: null },
  TIER_RAISED_IN_MONTH: { period: 'CALENDAR_MONTH', threshold: null },
  KPM_STAR: { period: 'CALENDAR_MONTH', threshold: null },
};

export const METRIC_REGISTRY = define(join(SERVED, COMPUTATIONS));

/**
 * One metric, by id.
 *
 * Throws rather than returning `undefined`: a caller asking for a metric that is not
 * registered has invented one, and that is the thing invariant §8 forbids. Failing at the
 * call site names it; an `undefined` would surface three layers away as a blank card.
 */
export function metric(id: string): MetricDefinition {
  const found = METRIC_REGISTRY.get(id);
  if (!found) {
    throw new Error(
      `No metric called ${id}. A screen needing a variant registers a new named metric in `
        + 'domain/constants/metrics.ts, gives it a period in domain/metrics/registry.ts and '
        + 'documents it in metrics-and-definitions.md — it does not reinterpret an existing one '
        + 'locally (domain-invariants.md §8).',
    );
  }
  return found;
}

export const METRIC_IDS: readonly string[] = [...METRIC_REGISTRY.keys()];
