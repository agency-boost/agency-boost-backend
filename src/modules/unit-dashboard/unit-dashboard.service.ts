import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import {
  DomainException, NoMembershipException, NotFoundException, PermissionDeniedException,
} from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import type { Sentence } from '@/common/i18n/sentence';
import { calendarMonth, localDayOf, rollingWindow, type LocalDate } from '@/common/time/local-day';
import { stewardsWholeOffice } from '@/common/auth/office-steward';
import {
  MDRT_CAMPAIGN_CODE, PERIOD, UNIT_DASHBOARD, type UnitDashboardPeriod, type UnitView,
} from '@/domain/constants';
import type { CoachingStatus } from '@/domain/constants/coaching-status';
import { UNIT_DASHBOARD_MESSAGES } from '@/domain/constants/unit-dashboard.messages';
import { oneOnOneOverdue } from '@/domain/metrics/coaching-recency';
import { newHireBeforeFirstSale, type ProductionStanding } from '@/domain/metrics/counts-for-production';
import type { GoalPaceStatus } from '@/domain/metrics/goal-pace-status';
import { subPeriodActivityTarget } from '@/domain/metrics/sub-period-activity-target';
import {
  cascadeActivityTouches, rollUpCounts, rollUpLeadCounts, rollUpProduction,
  type CountAgainst, type LeadCountsRow, type PairedGoal,
} from '@/domain/metrics/unit-rollup';
import {
  absNotInInformalGroup, directGroup, directUnit, informalGroup, placeView, viewChosen, viewsOffered,
  type ViewMember, type ViewPlacement, type ViewReader, type ViewsOffered,
} from '@/domain/metrics/unit-view';
import { ActivityReadings } from '@/modules/activity/activity-readings';
import { SubjectReadAudit } from '@/modules/audit/subject-read-audit';
import { CampaignChaseReadings, type ChaseReading } from '@/modules/campaigns/campaign-chase-readings';
import { CoachingReadings } from '@/modules/coaching/coaching-readings';
import type { FollowUp } from '@/modules/coaching/follow-up';
import { knowsTheLeads, leadsReached } from '@/modules/coaching/lead-visibility';
import { PaceStatusReadings } from '@/modules/coaching/pace-status';
import { GoalService } from '@/modules/goals/goal.service';
import { LeadReadings } from '@/modules/leads/lead-readings';
import { ProposalReadings } from '@/modules/proposals/proposal-readings';
import { CoachResolver, type Coachee } from '@/modules/org/coach-resolver';
import { withoutTestAccounts } from '@/modules/org/counted-members';
import { recruitsJoined } from '@/modules/org/recruits';
import { MemberNames } from '@/modules/org/member-names.service';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { GroupRepository } from '@/modules/org/org.repositories';
import { OfficeGroups } from '@/modules/reporting/office-groups';
import type { Provenance } from '@/modules/production/monthly-agent-data.schema';
import { DataUploadBatchRepository } from '@/modules/production/data-upload-batch.repository';
import { ProductionCorrections } from '@/modules/production/production-correction.service';
import { type MonthState, ProductionMonths } from '@/modules/production/production-months.service';
import { OfficialApe } from '@/modules/production/official-ape';
import { activeAgentsIn, type ActiveAgentsReading } from '@/modules/production/active-agents';
import type { MonthLedger, ReadCell } from '@/modules/production/production-readings';
import { can, scopeFor, type Scope } from '@/modules/rbac/permissions';
import {
  activityTargets, goalFigures, madeFigures, monthWithManual, periodFigures, type FigureSource,
} from '@/modules/summary/summary-figures';
import { monthAchievedApe, type AchievedApe } from '@/domain/metrics/achieved-ape';
import { OrgLevelService } from '@/modules/tenants/org-level.service';
import { defaultBinding } from '@/modules/config/activity-binding';
import { ActivityBindingService } from '@/modules/config/activity-binding.service';
import { TenantDay, type Office } from '@/modules/tenants/tenant-day.service';
import { UNIT_DASHBOARD_REFUSALS } from './unit-dashboard.messages';
import { classRank, closingsIn, inOwnRows, officialCells, rosterScopes } from './unit-figures';

/** A member, by the membership that identifies them (invariant §2). */
export interface UnitPerson {
  membershipId: string;
  name: string;
}

/** One cell of the office's month table, this office month (P15-T3). `null` is *Not uploaded yet*, never 0. */
export interface ProductionCell {
  valueMinor: number | null;
  provenance: Provenance | null;
  /** Who corrected it, for a correction; `null` otherwise, or when their membership can no longer be named. */
  correctedBy: UnitPerson | null;
  correctedAt: string | null;
}

/** The Summary's figures for the period — the month's under *Last 7 days* (D-period). */
export interface GoalCell {
  /** A goal saved for the year; without one the row reads *No goal set* (ADR-0080). */
  set: boolean;
  period: 'month' | 'year';
  targetMinor: number | null;
  actualMinor: number | null;
  attainmentPct: number | null;
  gapMinor: number | null;
  overMinor: number | null;
  policiesNeeded: number | null;
  caseSizeMinor: number;
  targetMet: boolean;
  /** The Summary's `FigureSource` — who corrected it and when included; `null` until the month's file arrives. */
  source: FigureSource | null;
  /**
   * **`ACHIEVED_APE` for the period** (P19.33-T1; R3, ADR-0292 §1): the member's own number — Goal Setting's for the year,
   * the Summary's *Bulanan* for the month — and its label. `actualMinor` is it, never `null`: *Rp 0 / 120 Jt* with the grey
   * *belum diunggah* tag while nothing is uploaded (`uploaded: false`).
   */
  achievedApe: AchievedApe;
}

/** `DAYS_SINCE_LAST_COACHING`, as the coaching roster serves it. */
export interface UnitLastOneOnOne {
  days: number;
  date: LocalDate;
  overdue: boolean;
  coach: UnitPerson | null;
}

/**
 * ***The coaching status tile*** on a row (P19.18-T1 AC-8, AC-9; ADR-0267 §5, `COACHING_STATUS`): red *Belum pernah
 * coaching*, green *Coaching n hari lalu* up to 14 days, yellow after — the reader's own row included, coached by whoever
 * coached them.
 */
export interface UnitCoachingStatus {
  status: CoachingStatus;
  /** `DAYS_SINCE_LAST_COACHING`; `null` for *Belum pernah coaching*. */
  days: number | null;
  /** Who led that 1:1; `null` with none, or when their membership can no longer be named. */
  coach: UnitPerson | null;
}

/** One person on the roster: the reader, the unit's head, or somebody below them. */
export interface UnitRow extends UnitPerson {
  /** Their profile photo as a signed link (UI V1, UI-111); `null` for none: the row draws initials. */
  photoUrl: string | null;
  /**
   * ***WhatsApp*** (P19.9-T4 AC-1; ADR-0235, OD-291): the number on their account, for the roster's WhatsApp button at
   * every period and size. `null` without one — the button then offers *Isi nomor WhatsApp* to a reader who may save one
   * (`member:update_phone`) — and always on the reader's own row, for an inactive membership, and in the office's
   * read-only view of another leader's unit, which draws no button.
   */
  phone: string | null;
  /** The reader's own row: *You ({first name})*, no *Last 1:1*, and it drills to the reader's own screens. */
  isReader: boolean;
  /**
   * The reader, or somebody they coach (`CoachResolver.coacheesOf(reader)`) whose coaching tabs their grants
   * open (`personal_summary:read` wider than `own`): the row may drill into coaching's pages. `false` for an
   * Owner or an Admin reading a unit outside their own downline, where coaching would answer *not found*. An
   * Agent-rung leader's coachees are `true` since P19.9-T6 (ADR-0234): every upline coaches.
   */
  coached: boolean;
  rung: { code: string; label: string };
  /** Edges from the unit's head: the head is 0. */
  depth: number;
  /** Leads somebody: a unit head, whose own row is tagged *Personal*. */
  leads: boolean;
  goal: GoalCell;
  production: { monthly: ProductionCell; ytd: ProductionCell };
  leadsCounts: LeadCountsRow;
  /**
   * ***Closing*** (UI V1, UI-028; O-4): their sales leads that reached *Paid and issued* within the period's `window` —
   * the roster's *Closing* column, beside *Leads penjualan*, *Leads rekrut* and *Potensi rekrut* (`leadsCounts`).
   */
  closings: number;
  /**
   * ***Proposal*** (P19.7-T2 AC-13; ADR-0221 §7): `PROPOSALS_MADE` — their live proposals first saved as a PDF within the
   * period's `window`. A count, and nothing about any client, product or premium (decision 4).
   */
  proposalsMade: number;
  activity: { leads: CountAgainst; appointments: CountAgainst; closings: CountAgainst; touches: CountAgainst };
  /** Coaching's; `null` on the reader's own row, and before a first finalized session (*No 1:1 yet*). */
  lastOneOnOne: UnitLastOneOnOne | null;
  /** `COACHING_STATUS` (P19.18-T1 AC-8): the tile under the bar on a tablet and a laptop, and in the person card. */
  coaching: UnitCoachingStatus;
  /**
   * ***Leads sales n · Leads rekrut n*** (P19.18-T1 AC-8; ADR-0271 §5): their leads registered within the period's
   * `window`, by type (`LeadReadings.registeredInMany`) — the line under the coaching tile, and the person card's two
   * lead numbers.
   */
  periodLeads: { sales: number; recruitment: number };
  /**
   * ***n potensi*** in the person card (P19.18-T1 AC-9): `LEAD_POTENSI_THIS_MONTH` — their leads of each type switched on
   * for the office's month and still open — the *Potensi* tab's own count.
   */
  potensi: { sales: number; recruitment: number };
  /** ***Aktivitas · 7 hari terakhir*** in the person card (AC-9): every activity they logged in the last 7 office days. */
  activity7d: number;
  status: GoalPaceStatus;
  /** `PACING_TO_MAA`; `null` without a target. */
  pacingToMaa: boolean | null;
  /**
   * ***New hire*** (ADR-0172 §2–3, P18.8-T5 AC-3): a new hire with no first sale by the office's today —
   * `!COUNTS_FOR_PRODUCTION`. The row is in the team and tagged; every total above it leaves it out of the production
   * and of *On pace to be active*. `false` from the first sale's day.
   */
  newHireBeforeFirstSale: boolean;
  /** The next open action item of their latest finalized session (OD-140). */
  followUp: FollowUp | null;
  /**
   * ***Chasing MDRT*** (P18.2-T7 AC-7, ADR-0122): chasing the office's `MDRT_QUALIFICATION`, not ended. `null` for a
   * row beyond the reader's `campaign_qualification:read`, drawn as — (an Agent-rung leader's coachees were, until
   * P19.9-T6 gave the Agent `own-downline` there; ADR-0234).
   */
  chasingMdrt: boolean | null;
  /** ***Campaigns they're chasing*** (AC-8): their chases of campaigns not ended, by title; `null` as above. */
  campaigns: { code: string; title: string }[] | null;
}

/**
 * A total row: the rows' figures by the rollup rule (`unit-rollup.ts`), its goal paired (ADR-0165 §1) — the goal and
 * *on pace* over the people who count for production (ADR-0172 §2), the leads and the goal activities over everybody.
 */
export interface UnitTotal {
  goal: PairedGoal;
  leadsCounts: LeadCountsRow;
  /** The rows' *Closing* summed (UI-028). */
  closings: number;
  /** The rows' *Proposal* summed (P19.7-T2 AC-13). */
  proposalsMade: number;
  touches: CountAgainst;
  potentialActive: { count: number; of: number };
  /** The new hires before a first sale the goal and *on pace* leave out — named in their ⓘ (P18.8-T5 AC-4). */
  newHires: number;
}

/** A unit below the reader: its head, the head's members who lead nobody, and the units of those who do. */
export interface UnitGroup {
  head: UnitRow;
  members: UnitRow[];
  units: UnitGroup[];
  /** The head and everybody below them. */
  total: UnitTotal;
}

export interface UnitDashboardView {
  today: LocalDate;
  month: string;
  year: string;
  period: UnitDashboardPeriod;
  /** The activity window for the period, in the office's calendar. */
  window: { from: LocalDate; to: LocalDate };
  overdueAfterDays: number;
  /** Whose unit it is. */
  head: UnitPerson & { isReader: boolean };
  /** The head leads nobody: no rows, and the screen draws its empty state. */
  empty: boolean;
  /**
   * **Drawn as that leader sees it, with no write** (P19.3-T3 AC-3; UI-152's Appendix D row): the Owner or an Admin reading
   * another leader's unit (`for`) through the office's own grant — from KPM Analytics' leader sheet, the member page or the
   * org tree. `production.canUpdate` is then false, and a save that names this unit (`PATCH … { for }`) is refused 403.
   * A leader reading a unit below their own keeps their writes.
   */
  readOnly: boolean;
  /**
   * **A person card before the profile** (P19.18-T1 AC-9; ADR-0271 §6): the reader runs the whole office — the KPM Owner or
   * an Admin (`stewardsWholeOffice`) — so tapping a person first opens a card; anybody else goes straight to the
   * Personal Summary, as before.
   */
  personCard: boolean;
  tiles: {
    /**
     * Everybody on the roster, a new hire from their join date (ADR-0172 §1); `newHires` of them before a first sale,
     * whom *Direct Group production* leaves out (§2) — and *Active Agent*'s count, never its `of` (UI-013).
     */
    team: {
      total: number; direct: number; units: number; underUnits: number;
      /**
       * ***Tim Anda*'s chips** (ADR-0249 §3): *{direct} langsung · {aab} AAB*, and *{ab} AB* while somebody outside
       * `DIRECT_GROUP` is on the roster — the three add up to `total`. `aab` is every row of `DIRECT_GROUP` outside *Your
       * Unit*; `ab` every row outside `DIRECT_GROUP`: an AB below the head and their people, a tagged one's included, and
       * office-wide the other roots' trees and *Belum punya leader*. **An AB is never counted as an AAB.**
       */
      aab: number; ab: number;
      newHires: number;
    };
    directGroupProduction: PairedGoal & { period: 'month' | 'year' };
    /**
     * ***Active Agent · {Bulan}*** (P19.18-T1 AC-3, AC-4; ADR-0267 §2, ADR-0271 §3): `MAA_COUNT_IN_UNIT` over every row, the
     * office's current month — **from the uploaded production** (APE > 0 or a policy), `null` while the month is not
     * uploaded — and the people behind it, for the sheet the tile opens. It was `POTENTIAL_MAA_COUNT_IN_UNIT` (on pace).
     */
    activeAgent: UnitActiveAgentTile;
    /**
     * ***Recruitment · {Bulan}*** (P19.18-T1 AC-3, AC-4; ADR-0267 §3): `RECRUITS_JOINED` in the office's current month,
     * credited to somebody on the roster — the new hires who joined, each with who registered them. It was the roster's
     * recruit candidates (`recruitNominated`).
     */
    recruitment: UnitRecruitmentTile;
  };
  yourUnit: { rows: UnitRow[]; total: UnitTotal };
  units: UnitGroup[];
  /**
   * ***Belum punya leader*** (ADR-0249 §2): office-wide *Semua downline* only — the office's people with no leader in the
   * view who lead nobody in it, A to Z, and their total. `null` in every other view, and with nobody such.
   */
  unled: { rows: UnitRow[]; total: UnitTotal } | null;
  /** The view this answer is over (ADR-0249 §1): the one asked for while it is offered, else `scopes.default`. */
  scope: UnitView;
  /** The views this head is offered, in the order drawn, and the reader's default — the picker hides with one or none. */
  scopes: ViewsOffered;
  /** *Grup informal*'s line and its sheet (ADR-0249 §4); `null` in any other view. */
  informal: UnitInformal | null;
  production: { month: string; revision: number; locked: boolean; canUpdate: boolean };
  /**
   * *Chasing MDRT*'s header (P18.2-T7 AC-7, OD-152): whether the office runs an `MDRT_QUALIFICATION` campaign not
   * ended, and the tooltip composed from its requirement — or saying none is running.
   */
  mdrt: { running: boolean; tooltip: string };
  /**
   * ***Last updated*** (UI V1, UI-028; UI-054): **the office's day its latest production file was imported** — the newest
   * import standing (`committed`), of any month, on the office's calendar — or `null` while it has none. The roster's
   * *⟳ Last updated 28 Okt 26*, and the Personal Summary's date header.
   */
  lastUpload: LocalDate | null;
}

/** One person behind *Active Agent* (P19.18-T1 AC-4): who, their unit on the roster, and the month's APE and policies. */
export interface UnitActiveAgent extends UnitPerson {
  photoUrl: string | null;
  /** The roster's unit they sit in — its leader — or `null` under *Belum punya leader*. */
  unit: (UnitPerson & { isReader: boolean }) | null;
  apeMinor: number | null;
  policies: number | null;
}

/** *Active Agent*'s tile and its sheet (`activeAgentsIn`). */
export interface UnitActiveAgentTile {
  /** `YYYY-MM`, the office's current month. */
  month: string;
  /** The office holds a file for the month. */
  held: boolean;
  /** `null` while the month is not uploaded: *Belum diunggah*, never 0. */
  count: number | null;
  /** APE first, then policies, both descending. */
  people: UnitActiveAgent[];
}

/** One new hire behind *Recruitment* (P19.18-T1 AC-4): who, who registered them, and the day they joined. */
export interface UnitRecruit extends UnitPerson {
  photoUrl: string | null;
  /** *Direkrut oleh …*: who registered them (`registeredByMembershipId`). */
  recruitedBy: UnitPerson | null;
  joinDate: LocalDate;
}

/** *Recruitment*'s tile and its sheet (`recruitsJoined`). */
export interface UnitRecruitmentTile {
  month: string;
  count: number;
  /** Oldest join date first. */
  people: UnitRecruit[];
}

/**
 * ***Grup informal*'s line** (the client's message of 11 November 2026, item 7; ADR-0249 §4): *"{n} AB di bawah Anda belum
 * masuk grup"* — `ABS_NOT_IN_INFORMAL_GROUP` — and what *+ Tambah ke grup* needs.
 */
export interface UnitInformal {
  /**
   * **The head's informal group** — their AB's (ADR-0270 §1) — one or none: where *+ Tambah ke grup* puts an AB. Empty:
   * the sheet offers to make one.
   */
  groups: { groupId: string; name: string }[];
  /** `ABS_NOT_IN_INFORMAL_GROUP(H)`. */
  absNotInGroup: number;
  /** Those ABs, A to Z — only to a reader holding `member:tag_group`, whose sheet lists them; `null` to anybody else. */
  abs: UnitPerson[] | null;
  /** The reader holds `member:tag_group` (the Owner and an Admin): *+ Tambah ke grup* is drawn. The API refuses it too. */
  canTag: boolean;
}

/** Whose unit a read is, and who is in it, by the roster's scopes (UI-001's *Unit | Group*; `rosterScopes`). */
export interface UnitPeople {
  head: { membershipId: string; orgLevelCode: string; isReader: boolean };
  /**
   * The head and their direct agents who lead nobody, in the roster's order. **Never a KPM's staff admin** (ADR-0291 §4;
   * OD-600): reading their own office, the head is left out of `unit` and `group` alike.
   */
  unit: string[];
  /**
   * Everybody in the view, the head first, in the roster's order; only the head when they lead nobody. **`DIRECT_GROUP`**
   * unless a view was asked for (ADR-0249 §5: *Group* is *Grup langsung* on Activities and Home).
   */
  group: string[];
  /** Each member's parent in the view, the head left out (`placeView`): `null` under *Belum punya leader*. */
  parentOf: ReadonlyMap<string, string | null>;
  /** Hung from the head though the head is not their leader: a unit of their own (`placeView`). */
  attached: ReadonlySet<string>;
  /** `DIRECT_GROUP(H)`: the split's *Unit* and *AAB* against *AB* (ADR-0249 §3). */
  direct: ReadonlySet<string>;
  /** The view read, the views offered and *Grup informal*'s line — `direct`, and `informal: null`, without `views`. */
  scope: UnitView;
  scopes: ViewsOffered;
  informal: UnitInformal | null;
  names: ReadonlyMap<string, string>;
  /**
   * Each person's rung (`orgLevelCode`), the head's included (P19.8-T4 AC-7): a person's own ratios apply the definitions
   * of their own rung, as the Ratio page does for them (ADR-0020).
   */
  rungs: ReadonlyMap<string, string>;
  /** The head leads nobody. */
  empty: boolean;
}

/** What *Save all* answers: how many rows changed, and the month as it now stands. */
export interface ProductionUpdated {
  updated: number;
  state: MonthState;
}

/** Whose unit a read is: the head, their rung, and everybody below them. */
interface Head {
  membershipId: string;
  orgLevelCode: string;
  isReader: boolean;
  coachees: Coachee[];
  /** Everybody the reader coaches (`COACH`): all of a leader's own unit, and of one below them; not always the Owner's. */
  coachedByReader: ReadonlySet<string>;
  /** Another leader's unit read through the office's own grant (P19.3-T3 AC-3): the view writes nothing. */
  readOnly: boolean;
  /** The reader's grant on `unit_dashboard:read` is the office's own (`own-kpm`, `all`). */
  office: boolean;
}

/**
 * **A head, and the view's people on their roster** (ADR-0249): `members` are the view's but the head, each with the
 * view's depth; `placement` hangs them together.
 */
interface Roster {
  head: Head;
  members: Coachee[];
  placement: ViewPlacement;
  direct: ReadonlySet<string>;
  scope: UnitView;
  scopes: ViewsOffered;
  /** *Grup informal*'s facts, names not yet read; `null` in any other view. */
  informal: { groups: { groupId: string; name: string }[]; abs: string[]; canTag: boolean } | null;
}

/**
 * **The Unit Dashboard** (Phase 15; `functional/unit-dashboard.md`): `GET /unit/dashboard` and *Update
 * production*.
 *
 * **One roster, read once** (D-api). The unit is its head — the reader, or `for` — and everybody
 * `CoachResolver.coacheesOf` answers for them, grouped by the coaching roster's model (D-groups). **Every
 * figure comes from the function the person's own screens use** (D-figures), computed in bulk: the
 * Summary's goal figures (`goalFigures`, over `GoalService.plansOf` and `ProductionReadings.ledgersFor`),
 * coaching's status, pacing and last 1:1 (`PaceStatusReadings`, `CoachingReadings`), the month table's
 * cells (`readCell`), the leads module's counts (`LeadReadings.countsOfMany`) and the activity readings'.
 * A total is the rollup rule over its rows. **A fixed number of queries whatever the roster's size** —
 * none per person (`unit-dashboard.performance.spec.ts`).
 *
 * **Reach** (D-reach): a leader reads their own unit and any unit below them that somebody heads; the
 * Owner and the Admin any leader's unit in the office; outside it is 404, never 403. A member who leads
 * nobody is answered an empty unit.
 *
 * **The read is recorded** (D-audit): one §3.5 entry per member other than the reader whose figures it
 * carries, in one insert, the period's window as the range; it fails open.
 *
 * **Nothing here reads training or events, and of campaigns only the chases** (P18.2-T7 AC-8): *Chasing MDRT* and
 * *Campaigns they're chasing* through the campaigns module's one named reader, `CampaignChaseReadings`, in the same
 * read — two queries for any roster — and nothing else of that module, which a test says.
 */
@Injectable()
export class UnitDashboardService {
  constructor(
    private readonly coach: CoachResolver,
    private readonly names: MemberNames,
    private readonly orgLevels: OrgLevelService,
    private readonly days: TenantDay,
    private readonly sessions: CoachingReadings,
    private readonly paces: PaceStatusReadings,
    private readonly goals: GoalService,
    private readonly production: OfficialApe,
    private readonly months: ProductionMonths,
    private readonly corrections: ProductionCorrections,
    private readonly activity: ActivityReadings,
    private readonly leads: LeadReadings,
    private readonly subjectReads: SubjectReadAudit,
    /** P18.2-T7 AC-8: the campaigns module's one named reader of chases, and nothing else of it. */
    private readonly chaseReadings: CampaignChaseReadings,
    /** P18.8-T5: the head's own membership, for whether they count for production yet — coachees carry theirs. */
    private readonly memberships: MembershipRepository,
    /** UI V1 (UI-028): the office's imports, for the day of the latest standing one — *Last updated*. */
    private readonly batches: DataUploadBatchRepository,
    /*
     * ADR-0163 §4: which activity types each cascade role counts — the office's binding, the one reader. The
     * application always provides it; optional, the token named (a `X | null` parameter is emitted as `Object`),
     * and without it the default binding.
     */
    @Optional() @Inject(ActivityBindingService) private readonly bindings: ActivityBindingService | null = null,
    /*
     * P19.7-T2 AC-13 (ADR-0221 §7): `PROPOSALS_MADE` per row, through the proposals module's one named reader — a count,
     * nothing else of a proposal. Optional, the token named; without it every row reads 0.
     */
    @Optional() @Inject(ProposalReadings) private readonly proposals: ProposalReadings | null = null,
    /*
     * ADR-0249 §4 as ADR-0270 §1 amends it: the head's informal group — their AB's — for *Grup informal*, read once per
     * view. Optional, the token named; without it the head is in none, and *Grup informal* is offered only for an AB below.
     */
    @Optional() @Inject(GroupRepository) private readonly groups: GroupRepository | null = null,
  ) {}

  async read(
    ctx: RequestContext, query: { period?: UnitDashboardPeriod; for?: string; scope?: UnitView } = {},
  ): Promise<UnitDashboardView> {
    const me = requireMembership(ctx);
    const period = query.period ?? UNIT_DASHBOARD.DEFAULT_PERIOD;
    const office = await this.days.office(ctx);
    const roster = await this.rosterOf(ctx, me, query.for, query.scope, 'views');
    const { head } = roster;
    const window = windowOf(period, office.today);
    const informal = await this.informalOf(ctx, roster);
    if (roster.members.length === 0) return this.empty(ctx, office, period, window, roster, informal);
    const goalPeriod: 'month' | 'year' = period === 'year' ? 'year' : 'month';
    /*
     * **A KPM's staff admin is no row and no count of their own dashboard** (ADR-0291 §4; R2: *"never counted … in any
     * dashboard denominator"*; OD-600), as `people` leaves them out of Home's: the head of their own read is themselves, put
     * in by id past the clause that leaves every staff admin out. Their dashboard is the office without them — no head row,
     * *Your Unit* nobody (they lead nobody), *Tim Anda* the Owner's total.
     */
    const headCounted = !(head.isReader && ctx.membership?.isStaff === true);

    const ids = [...(headCounted ? [head.membershipId] : []), ...roster.members.map((c) => c.membershipId)];

    /*
     * **Chases only inside `campaign_qualification:read`'s reach** (P18.2-T7 AC-8): the reader's own row always; the
     * office's own grant every row; a hierarchy token the people the reader coaches — an Agent-rung leader's included
     * since P19.9-T6 (ADR-0234); `own` nobody else. The dashboard's reach is unchanged.
     */
    const campaignScope = scopeFor(ctx, 'campaign_qualification:read');
    const chaseReach = new Set(ids.filter((id) => id === me || campaignScope === 'own-kpm' || campaignScope === 'all'
      || ((campaignScope === 'own-downline' || campaignScope === 'own-unit') && head.coachedByReader.has(id))));
    const last7 = rollingWindow(office.today, PERIOD.ROLLING_7D_DAYS);
    const month = calendarMonth(office.today);
    const [
      statuses, paces, ledgers, counts, leadCounts, ladder, state, chases, binding, headMembership, closed, lastUpload,
      registered, potensi, week, active, recruits,
    ] = await Promise.all([
      // `COACHING_STATUS` for every row, the reader's own included (P19.18-T1 AC-8); *Last 1:1* reads the same sessions.
      this.sessions.statusOf(ctx, ids, office),
      this.paces.paceOf(ctx, ids, { today: office.today, month: office.month, onTrackRatio: office.settings.onTrackPaceThreshold }),
      this.production.ledgersFor(ctx, ids, office.month),
      this.activity.countsOverMany(ctx, ids, window),
      this.leads.countsOfMany(ctx, ids, office),
      office.companyId ? this.orgLevels.list(ctx, office.companyId) : Promise.resolve([]),
      this.months.state(ctx, office.month),
      this.chaseReadings.ofMany(ctx, [...chaseReach]),
      // The office's binding, once for every row: a role bound to `[A, B]` counts both (ADR-0163 §4).
      this.bindings ? this.bindings.resolveCascadeBinding(ctx) : Promise.resolve(defaultBinding()),
      // The head's own classification and first sale (ADR-0172 §2): a coachee's arrive on their membership.
      this.memberships.findById(ctx, head.membershipId),
      // UI-028 (O-4): each person's sales leads that reached *Paid and issued*, and when — counted in the window below.
      this.leads.closingsOfMany(ctx, ids),
      this.lastUploadDay(ctx, office),
      // P19.18-T1 AC-8: each person's leads registered in the period, by type.
      this.leads.registeredInMany(ctx, ids, window, office.timezone),
      // P19.18-T1 AC-9: the person card's *n potensi*, the office's month.
      this.leads.potensiOfManyIn(ctx, ids, office),
      // P19.18-T1 AC-9: the person card's *Aktivitas · 7 hari terakhir* — the period's own counts under *7 hari terakhir*.
      period === '7d' ? Promise.resolve(null) : this.activity.countsOverMany(ctx, ids, last7),
      // P19.18-T1 AC-3 (ADR-0267 §2): *Active Agent* from the uploaded production, the office's month.
      activeAgentsIn(officialCells(this.production), ctx, ids, office.month),
      // P19.18-T1 AC-3 (ADR-0267 §3): *Recruitment* — the new hires who joined this month, credited to the roster.
      recruitsJoined(this.memberships, ctx, month, { creditedTo: ids }),
    ]);
    const recency = statuses;
    // P19.7-T2 AC-13: each person's proposals first finished within the window — one query for the roster.
    const made = this.proposals
      ? await this.proposals.madeByMany(ctx, ids, window, office.timezone)
      : new Map<string, number>();
    /*
     * **Who counts for production on the office's today** (ADR-0172 §2, P18.8-T5 AC-2): `COUNTS_FOR_PRODUCTION`, decided
     * once per row here and read by every total below (`rollUpProduction`). A new hire before their first sale is in the
     * team and tagged, and in no production total.
     */
    const standings = new Map<string, ProductionStanding>([
      [head.membershipId, standingOf(headMembership)],
      ...roster.members.map((c): [string, ProductionStanding] => [c.membershipId, standingOf(c.membership)]),
    ]);
    // Every row's id is the head's or a coachee's, so each has its standing.
    const newHire = (id: string) => newHireBeforeFirstSale(standings.get(id)!, office.today);
    // Coaching's *Last 1:1* and its follow-up are about somebody coached: the reader's own row has none (P15-T4 AC-1).
    const latest = [...recency].filter(([id]) => id !== me).flatMap(([, r]) => (r.last ? [r.last] : []));
    const coaches = [...recency.values()].flatMap((r) => (r.last ? [r.last.coachMembershipId] : []));
    /*
     * **Lead text only to a reader who may read the person's leads** (roles §3.7; the exit review's B1): the
     * follow-up may be a lead's next action, or a typed item carried from one. The session's own rule
     * (`lead-visibility.ts`): the person themselves, whoever led that 1:1, or a leader who coaches them now —
     * else the reader's `lead:read`, read once and only when some row needs it.
     */
    const standing = (id: string) => ({
      isCoach: recency.get(id)?.last?.coachMembershipId === me,
      coachesNow: head.coachedByReader.has(id),
      isCoachee: id === me,
    });
    const leadReach = ids.every((id) => knowsTheLeads(standing(id))) ? [] : await this.coach.reach(ctx, 'lead:read');
    const leadsShown = (id: string) => knowsTheLeads(standing(id)) || leadsReached(leadReach, id);
    const correctors = [...ledgers.values()].flatMap((ledger) => [
      ledger.thisMonthCells.monthly.correctedBy, ledger.thisMonthCells.ytd.correctedBy, ledger.standing.yearToDate?.correctedBy ?? null,
    ]).filter((id): id is string => id !== null);
    const recruitIds = recruits.map((r) => r.membershipId);
    const recruiters = recruits.flatMap((r) => (r.registeredByMembershipId ? [r.registeredByMembershipId] : []));
    const [plans, followUps, people] = await Promise.all([
      // P19.33-T1 (R3, ADR-0292 §1): the member's own figure, as their Goal Setting and Summary read it, and the month's.
      this.goals.plansOf(ctx, office.today.slice(0, 4), ids, new Map(
        [...ledgers].map(([id, ledger]) => [id, ledger.standing.yearToDate]),
      ), { member: true, month: office.month }),
      this.sessions.followUpsOf(ctx, latest.map((l) => l.sessionId), office, leadsShown),
      // The rows' photos signed with their names (UI V1, UI-111); a coach or a corrector is only named. The rows' numbers
      // in the same user read (P19.9-T4 AC-1): no query more. The new hires on *Recruitment*'s sheet drawn too (AC-4).
      this.names.pictured(
        ctx,
        [...ids, ...coaches, ...correctors, ...recruitIds, ...recruiters],
        [...ids, ...recruitIds],
        { phones: true },
      ),
    ]);
    const names = new Map([...people].map(([id, p]) => [id, p.name]));

    /*
     * **Which rows open the person's coaching pages** (`coached`): the coaching person shell answers somebody
     * the reader coaches (`COACH`, `GET /coaching/coachees/:id`), and its tabs read the person's Summary on
     * `personal_summary:read` — reaching them only by a grant wider than `own` (`CoachResolver.subject`). An
     * Agent-rung leader holds `own-downline` there since P19.9-T6 (ADR-0234), so their coachees' rows open as an AB's
     * do; an Owner or an Admin opening a unit outside their own downline coaches none of it.
     */
    const opensCoaching = OPENS_A_SUBJECT.includes(scopeFor(ctx, 'personal_summary:read'));
    const labels = new Map(ladder.map((level) => [level.code, level.label]));
    const person = (id: string | null): UnitPerson | null => {
      const name = id === null ? undefined : names.get(id);
      return name === undefined ? null : { membershipId: id as string, name };
    };
    const nameOf = (id: string) => names.get(id) ?? '';
    const total7d = (id: string) => sum((period === '7d' ? counts : week ?? counts).get(id)?.values() ?? []);

    const row = (id: string, orgLevelCode: string, depth: number, leads: boolean): UnitRow => {
      const ledger = ledgers.get(id) as MonthLedger;
      const plan = plans.get(id)!;
      /*
       * **The Summary's own computation, the member's own number** (P19.33-T1; R3, UI-225, ADR-0292 §1, superseding
       * ADR-0195 §4 here): `goalFigures` over the plan as the member's own screens read it, and for the month the figure
       * they typed over the upload (`monthWithManual`) — so the row is Goal Setting's and the Summary's number. With
       * nothing typed and nothing uploaded it is Rp 0, tagged *belum diunggah* (`achievedApe.uploaded`), never blank.
       */
      const figures = goalFigures({
        goal: plan, month: office.month, ...ledger.standing, names,
      });
      const manualMonth = plan.manualMonth ?? null;
      const achievedApe = goalPeriod === 'year'
        ? plan.achievedApe
        : monthAchievedApe({ uploadedMinor: ledger.standing.thisMonth?.minor ?? null, manualMinor: manualMonth?.minor ?? null });
      const shown = goalPeriod === 'year'
        ? figures.yearly
        : monthWithManual(figures.monthly, manualMonth, { month: office.month, caseSizeMinor: figures.caseSizeMinor });
      const counted = shown.actualMinor !== null ? shown : {
        ...(shown.targetMinor === 0
          ? madeFigures(achievedApe.minor)
          : periodFigures(shown.targetMinor, achievedApe.minor, figures.caseSizeMinor)),
        source: shown.source,
      };
      const {
        targetMinor, actualMinor, attainmentPct, gapMinor, overMinor, policiesNeeded, targetMet, source,
      } = counted;
      const measured = { targetMinor, actualMinor, attainmentPct, gapMinor, overMinor, policiesNeeded, targetMet };

      const targets = period === '7d'
        ? subPeriodActivityTarget(figures.plan.monthlyCounts)
        : period === 'month' ? figures.plan.monthlyCounts : figures.plan.yearlyCounts;
      const [leadsChip, appointmentsChip, closingsChip] = activityTargets(
        targets, binding, counts.get(id) ?? new Map(),
      ).map((chip): CountAgainst => ({ logged: chip.logged, target: chip.target }));

      const recent = recency.get(id);
      // *Last 1:1* stays about somebody coached: the reader's own row has none (P15-T4 AC-1).
      const last = id === me ? null : recent?.last ?? null;
      const days = recent?.daysSinceLastCoaching ?? null;
      const pace = paces.get(id)!;
      const mine = potensi.get(id);
      return {
        membershipId: id,
        name: nameOf(id),
        photoUrl: people.get(id)?.photoUrl ?? null,
        // Nobody WhatsApps themselves, and the office's read-only view draws no button (P19.9-T4 AC-1).
        phone: id === me || head.readOnly ? null : people.get(id)?.phone ?? null,
        isReader: id === me,
        coached: id === me || (opensCoaching && head.coachedByReader.has(id)),
        rung: { code: orgLevelCode, label: labels.get(orgLevelCode) ?? orgLevelCode },
        depth,
        leads,
        goal: {
          set: figures.set,
          period: goalPeriod,
          ...measured,
          caseSizeMinor: figures.caseSizeMinor,
          source,
          achievedApe,
        },
        production: {
          monthly: productionCell(ledger.thisMonthCells.monthly, person),
          ytd: productionCell(ledger.thisMonthCells.ytd, person),
        },
        leadsCounts: leadCounts.get(id)!,
        closings: closingsIn(closed.get(id)!, window, office.timezone),
        proposalsMade: made.get(id) ?? 0,
        activity: {
          leads: leadsChip, appointments: appointmentsChip, closings: closingsChip,
          touches: cascadeActivityTouches([leadsChip, appointmentsChip, closingsChip]),
        },
        lastOneOnOne: last === null ? null : {
          days: days as number,
          date: last.date,
          overdue: oneOnOneOverdue(days as number, office.settings.coachingOverdueDays),
          coach: person(last.coachMembershipId),
        },
        coaching: {
          status: recent?.status ?? 'never',
          days,
          coach: recent?.last ? person(recent.last.coachMembershipId) : null,
        },
        periodLeads: registered.get(id) ?? { sales: 0, recruitment: 0 },
        potensi: { sales: mine?.sales.potensi ?? 0, recruitment: mine?.recruitment.potensi ?? 0 },
        activity7d: total7d(id),
        status: pace.status,
        pacingToMaa: pace.pacingToMaa,
        newHireBeforeFirstSale: newHire(id),
        followUp: followUps.get(id) ?? null,
        ...chaseCells(chases, chaseReach, id),
      };
    };

    /*
     * **The tree below the head, in the view** (ADR-0249 §2; `placeView`), each level AB → AAB → the rest, then A to Z
     * (P19.18-T1 AC-6; `classRank`) — the order `rosterScopes` gives the Activities tab and Home. A member whose leader is
     * outside the view hangs from the head as a unit of their own (`attached`: a tagged AB under an untagged one, another
     * root of the office), after the head's own units; office-wide, somebody with no leader in it who leads nobody is under
     * *Belum punya leader* (`unled`).
     */
    const below = new Map<string, Coachee[]>();
    const unledPeople: Coachee[] = [];
    for (const c of roster.members) {
      const parent = roster.placement.parentOf.get(c.membershipId) ?? null;
      if (parent === null) unledPeople.push(c);
      else below.set(parent, [...(below.get(parent) ?? []), c]);
    }
    const order = (a: Coachee, b: Coachee) => classRank(a.membership.role) - classRank(b.membership.role)
      || nameOf(a.membershipId).localeCompare(nameOf(b.membershipId)) || a.membershipId.localeCompare(b.membershipId);
    for (const level of below.values()) level.sort(order);
    unledPeople.sort(order);
    const leadsSomebody = (c: Coachee) => below.has(c.membershipId);
    const attached = (c: Coachee) => roster.placement.attached.has(c.membershipId);
    const rowOf = (c: Coachee) => row(c.membershipId, c.membership.orgLevelCode, c.depth, leadsSomebody(c));

    const group = (c: Coachee): UnitGroup => {
      const children = below.get(c.membershipId) ?? [];
      const headRow = rowOf(c);
      const members = children.filter((child) => !leadsSomebody(child)).map(rowOf);
      const units = children.filter(leadsSomebody).map(group);
      return { head: headRow, members, units, total: totalOf([headRow, ...members, ...units.flatMap(rowsOf)]) };
    };

    const direct = below.get(head.membershipId) ?? [];
    // OD-600: a staff admin's own read has no head row (`headCounted`).
    const headRow = headCounted ? row(head.membershipId, head.orgLevelCode, 0, direct.length > 0) : null;
    // ADR-0271 §2: *Your Unit* is `DIRECT_UNIT` — an AAB with no team sits in it after the head; an AB never does.
    const inYourUnit = (c: Coachee) => inOwnRows({ role: c.membership.role, attached: attached(c) }, leadsSomebody(c));
    const yourUnitRows = [...(headRow ? [headRow] : []), ...direct.filter(inYourUnit).map(rowOf)];
    const units = [
      ...direct.filter((c) => !inYourUnit(c) && !attached(c)),
      ...direct.filter(attached),
    ].map(group);
    const unledRows = unledPeople.map(rowOf);
    const everyRow = [...yourUnitRows, ...units.flatMap(rowsOf), ...unledRows];
    // The production tile over the people who count for production (ADR-0172 §2), every goal counted (R3, ADR-0292 §2).
    const rolled = productionOf(everyRow);
    // ADR-0249 §3: *AAB* is `DIRECT_GROUP` outside *Your Unit*; *AB* everybody outside `DIRECT_GROUP` — never an AAB.
    const yourUnitIds = new Set(yourUnitRows.map((r) => r.membershipId));
    const aabRows = everyRow.filter((r) => !yourUnitIds.has(r.membershipId) && roster.direct.has(r.membershipId));
    const abRows = everyRow.filter((r) => !roster.direct.has(r.membershipId));

    // *Active Agent*'s sheet names each person's unit on the roster: its leader (P19.18-T1 AC-4).
    const unitOf = new Map<string, UnitPerson & { isReader: boolean }>();
    const own = { membershipId: head.membershipId, name: nameOf(head.membershipId), isReader: head.isReader };
    for (const r of yourUnitRows) unitOf.set(r.membershipId, own);
    for (const unit of units) {
      const leader = { membershipId: unit.head.membershipId, name: unit.head.name, isReader: false };
      for (const r of rowsOf(unit)) unitOf.set(r.membershipId, leader);
    }
    const pictured = (id: string) => ({ membershipId: id, name: nameOf(id), photoUrl: people.get(id)?.photoUrl ?? null });

    const view: UnitDashboardView = {
      ...this.frame(ctx, office, period, window, roster, nameOf(head.membershipId), state, informal),
      empty: false,
      tiles: {
        // Everybody, a new hire included from their join date (ADR-0172 §1).
        team: {
          total: everyRow.length,
          direct: yourUnitRows.length,
          units: units.length,
          underUnits: everyRow.length - yourUnitRows.length - units.length,
          aab: aabRows.length,
          ab: abRows.length,
          newHires: rolled.newHires,
        },
        // **Every member's goal and own number** (P19.33-T1; R3, ADR-0292 §2): the target is the sum of the yearly goals
        // whether or not the production is uploaded; `missing` names who is not uploaded.
        directGroupProduction: { ...rolled.goal, period: goalPeriod },
        activeAgent: {
          month: active.month,
          held: active.held,
          count: active.count,
          people: active.people.map((p) => ({
            ...pictured(p.membershipId), unit: unitOf.get(p.membershipId) ?? null, apeMinor: p.apeMinor, policies: p.policies,
          })),
        },
        recruitment: {
          month: office.month,
          count: recruits.length,
          people: recruits.map((r) => ({
            ...pictured(r.membershipId), recruitedBy: person(r.registeredByMembershipId), joinDate: r.joinDate,
          })),
        },
      },
      yourUnit: { rows: yourUnitRows, total: totalOf(yourUnitRows) },
      units,
      unled: unledRows.length > 0 ? { rows: unledRows, total: totalOf(unledRows) } : null,
      mdrt: chases.mdrt,
      lastUpload,
    };

    // Last, once the answer exists: one entry per member shown other than the reader, in one insert.
    await this.subjectReads.recordMany(ctx, everyRow, 'unit_dashboard', window);
    return view;
  }

  /**
   * ***Update production*** (P15-T3; OD-137 option 2, ADR-0121): each changed cell a correction of the
   * office's figure, under the reader's name and the fixed reason, through the month table's own function
   * (`ProductionCorrections.correctApe`).
   *
   * Everything is checked before anything is written: the office's current month (400), one row per member
   * (400), each member in the reader's reach — the reader when they lead somebody, and everybody they coach;
   * for the Owner and the Admin any active member of the office — or 404; then the month's lock (409), every
   * row's resulting pair (422) and the revision (409), in `correctApe`.
   */
  async updateProduction(
    ctx: RequestContext,
    body: {
      month: string; revision: number; for?: string;
      rows: { membershipId: string; apeMonthlyMinor?: number; apeYtdMinor?: number }[];
    },
  ): Promise<ProductionUpdated> {
    const me = requireMembership(ctx);
    /*
     * **The office's read-only view writes nothing** (P19.3-T3 AC-3; UI-152's Appendix D row): a save naming another
     * leader's unit (`for`) from the Owner or an Admin — the unit KPM Analytics, the member page and the org tree open
     * read-only — is refused before anything is read, whatever its rows. Their own dashboard, and the Data upload,
     * keep the office's corrections.
     */
    if (body.for !== undefined && body.for !== me && (await this.coach.unitOf(ctx, 'unit_dashboard:update_production')).office) {
      throw new PermissionDeniedException('unit_dashboard:update_production', { readOnly: true, for: body.for });
    }
    const office = await this.days.office(ctx);
    if (body.month !== office.month) {
      throw invalid(UNIT_DASHBOARD_REFUSALS.VALIDATION_FAILED.currentMonthOnly({ month: office.month }), {
        field: 'month', month: office.month,
      });
    }
    const seen = new Set<string>();
    body.rows.forEach((row, index) => {
      if (row.apeMonthlyMinor === undefined && row.apeYtdMinor === undefined) {
        throw invalid(UNIT_DASHBOARD_REFUSALS.VALIDATION_FAILED.rowNeedsFigure, { field: `rows[${index}]` });
      }
      if (seen.has(row.membershipId)) {
        throw invalid(UNIT_DASHBOARD_REFUSALS.VALIDATION_FAILED.personOnce, {
          field: `rows[${index}].membershipId`, membershipId: row.membershipId,
        });
      }
      seen.add(row.membershipId);
    });

    // By the scope the write's grant holds (`CoachResolver.unitOf`): the office's own reaches any active member,
    // which `correctApe` checks; a hierarchy token the reader's unit; `own` alone the reader.
    const unit = await this.coach.unitOf(ctx, 'unit_dashboard:update_production');
    if (!unit.office) {
      const reach = new Set(unit.below.map((c) => c.membershipId));
      if (unit.self) reach.add(me);
      if ([...seen].some((id) => !reach.has(id))) throw new NotFoundException('Member');
    }

    return this.corrections.correctApe(ctx, {
      month: body.month,
      revision: body.revision,
      rows: body.rows,
      // AC-6 (P18.10-T5): the API's own reason, stored in the saving leader's language and shown as stored.
      reason: UNIT_DASHBOARD_MESSAGES.correctionReason,
      surface: 'unit_dashboard',
    });
  }

  /**
   * **Whose unit**, or a 404 (D-reach) — **by the scope the reader's grant actually holds**, as
   * `CoachResolver.reach` branches (`CoachResolver.unitOf`, `CoachResolver.subject`):
   *
   * - **without `for`**, the reader's own: their coachees on a hierarchy token or the office's own grant, and
   *   nobody on `own` alone — an empty unit, never a fallback to `COACH`;
   * - **with `for`**, the member the grant reaches, as every subject read resolves one: `COACH` on a hierarchy
   *   token, the office on `own-kpm`; `own` reaches nobody but the reader. Then that member must lead
   *   somebody. Naming yourself, somebody who leads nobody, somebody outside the reach, another office's member
   *   or somebody who left is not found, and they are indistinguishable.
   */
  private async headOf(ctx: RequestContext, me: string, asked: string | undefined): Promise<Head> {
    const unit = await this.coach.unitOf(ctx, 'unit_dashboard:read');
    const coachedByReader = new Set(unit.below.map((c) => c.membershipId));
    if (asked === undefined) {
      return {
        membershipId: me, orgLevelCode: ctx.membership!.orgLevelCode, isReader: true, coachees: unit.below, coachedByReader,
        readOnly: false, office: unit.office,
      };
    }
    const subject = await this.coach.subject(ctx, asked, 'unit_dashboard:read', 'Unit');
    // `for` naming the reader — or nobody — is not a unit below them.
    if (subject.self) throw new NotFoundException('Unit');
    const coachees = await this.coach.coacheesOf(ctx, asked);
    if (coachees.length === 0) throw new NotFoundException('Unit');
    // The office's own grant reading another leader's unit: as that leader sees it, read-only (P19.3-T3 AC-3).
    return {
      membershipId: asked, orgLevelCode: subject.orgLevelCode, isReader: false, coachees, coachedByReader, readOnly: unit.office,
      office: unit.office,
    };
  }

  /**
   * **The head, and the view's people** (ADR-0249; `metrics-and-definitions.md`, *The views*): the head as `headOf`
   * answers it — the same reach and the same 404s — then `DOWNLINE(H)`: the head's coachees, or **every active member of
   * the office** for the Owner or an Admin on their own dashboard (one read more). Of it the view asked for while it is
   * offered (`viewsOffered`), else the reader's default; and **without `views`** — Activities and Home, whose *Group* is
   * *Grup langsung* (§5) — `DIRECT_GROUP` and no read more. **`office`** (P19.18-T2 AC-2, T4; ADR-0271 §7): the views for
   * the Owner or an Admin on their own dashboard — the whole office, *Semua downline* unless another view is asked for —
   * and `DIRECT_GROUP` for everybody else, as without `views`.
   *
   * *Grup informal* reads **the head's informal group** once — their AB group's AB's (ADR-0270 §1; `OfficeGroups`
   * `.informalGroupOf`) — and the ABs below them carrying it, off the members already read (`memberships.groupIds` on an
   * AB; an AAB's or an agent's tag is never read, they follow their AB): **a tag reaches nobody outside `DOWNLINE(H)`**
   * (P3-T9 AC-1).
   */
  private async rosterOf(
    ctx: RequestContext, me: string, asked: string | undefined, wanted: UnitView | undefined, mode: RosterMode,
  ): Promise<Roster> {
    const head = await this.headOf(ctx, me, asked);
    const reader: ViewReader = asked !== undefined || !head.office ? 'leader'
      : ctx.membership?.isKpmOwner ? 'owner' : ctx.membership?.isKpmAdmin ? 'admin' : 'leader';
    const views = mode === 'views' || (mode === 'office' && reader !== 'leader');
    const officeWide = views && reader !== 'leader';
    const pool = officeWide ? await this.officeMembers(ctx, head.membershipId) : head.coachees;
    const members = pool.map(viewMemberOf);
    const direct = directGroup(head.membershipId, members);
    const unit = directUnit(head.membershipId, members);
    const leadsSomebody = head.coachees.some((c) => c.membership.leaderId === head.membershipId);
    // ADR-0271 §2: *Grup langsung* holds more than *Direct Unit* — the default between them, and whether both are offered.
    const groupBeyondUnit = direct.length > unit.length;

    if (!views) {
      const scopes = viewsOffered({ reader, leadsSomebody, ownsLiveGroup: false, abBelow: 0, groupBeyondUnit });
      return this.placed(head, pool, members, direct, 'direct', scopes, null, false);
    }

    const mine = this.groups
      ? (await new OfficeGroups(this.groups, this.memberships).informalGroupOf(ctx, head.membershipId)).group
      : null;
    // Only an AB carries the tag; their AB group comes with them (`informalGroup`).
    const tagged = new Set(pool
      .filter((c) => mine !== null && c.membership.role === 'ab' && (c.membership.groupIds ?? []).includes(mine.groupId))
      .map((c) => c.membershipId));
    const abBelow = members.filter((m) => m.role === 'ab').length;
    const scopes = viewsOffered({
      reader,
      leadsSomebody,
      /*
       * ADR-0270 §1: the head's AB group is in a live group — theirs, or their AB's — **and an AB below them could share
       * it**. With no AB below, *Grup informal* is *Grup langsung* again, and an option that changes nothing is hidden
       * (the client's item 7).
       */
      ownsLiveGroup: mine !== null && abBelow > 0,
      abBelow,
      groupBeyondUnit,
    });
    const scope = viewChosen(wanted, scopes);
    const ids = scope === 'unit' ? unit
      : scope === 'direct' ? direct
      : scope === 'informal' ? informalGroup(head.membershipId, members, tagged)
        : [head.membershipId, ...members.map((m) => m.membershipId)];
    const informal = scope !== 'informal' ? null : {
      groups: mine ? [mine] : [],
      abs: absNotInInformalGroup(head.membershipId, members, tagged),
      canTag: can(ctx, 'member:tag_group'),
    };
    return this.placed(head, pool, members, ids, scope, scopes, informal, scope === 'downline' && officeWide);
  }

  /** A roster from a view's ids: its members placed, each with the view's depth (`placeView`). */
  private placed(
    head: Head, pool: readonly Coachee[], members: readonly ViewMember[], ids: readonly string[], scope: UnitView,
    scopes: ViewsOffered, informal: Roster['informal'], unled: boolean,
  ): Roster {
    const placement = placeView(head.membershipId, members, ids, { unled });
    const inView = new Set(ids);
    return {
      head,
      // `placeView` gives everybody in the view but the head a depth, and the pool never holds the head.
      members: pool
        .filter((c) => inView.has(c.membershipId))
        .map((c) => ({ ...c, depth: placement.depth.get(c.membershipId)! })),
      placement,
      direct: new Set(directGroup(head.membershipId, members)),
      scope,
      scopes,
      informal,
    };
  }

  /**
   * **The office, for its Owner or an Admin on their own dashboard** (ADR-0249 §1, *Semua downline*): every active member
   * but the head, nearest the root first and then in join order — one read on `{kpmId, status, agentSeq}`.
   */
  private async officeMembers(ctx: RequestContext, headId: string): Promise<Coachee[]> {
    // ADR-0267 §1: never a test account, as the coaching roster beside it (`CoachResolver`) leaves them out.
    // The head is left out after the read: an id the store does not hold (a support fixture's) is never cast into the query.
    const everybody = await this.memberships.find(
      ctx, withoutTestAccounts({ status: 'active' }), { sort: { depth: 1, agentSeq: 1 } },
    );
    return everybody
      .filter((m) => String(m._id) !== headId)
      .map((m) => ({ membershipId: String(m._id), depth: m.ancestorIds.length + 1, membership: m }));
  }

  /**
   * ***Grup informal*'s line, named** (ADR-0249 §4): the ABs not yet tagged, A to Z, for a reader who may tag them — one
   * read of their names, only then; their number to anybody.
   */
  private async informalOf(ctx: RequestContext, roster: Roster): Promise<UnitInformal | null> {
    const facts = roster.informal;
    if (!facts) return null;
    const names = facts.canTag && facts.abs.length > 0 ? await this.names.byMembershipId(ctx, facts.abs) : new Map<string, string>();
    return {
      groups: facts.groups,
      absNotInGroup: facts.abs.length,
      abs: facts.canTag
        ? facts.abs
          .map((id) => ({ membershipId: id, name: names.get(id) ?? '' }))
          .sort((a, b) => a.name.localeCompare(b.name) || a.membershipId.localeCompare(b.membershipId))
        : null,
      canTag: facts.canTag,
    };
  }

  /** What every answer carries, rows or none. */
  private frame(
    ctx: RequestContext, office: Office, period: UnitDashboardPeriod, window: { from: LocalDate; to: LocalDate },
    roster: Roster, headName: string, state: MonthState, informal: UnitInformal | null,
  ): Pick<
    UnitDashboardView,
    'today' | 'month' | 'year' | 'period' | 'window' | 'overdueAfterDays' | 'head' | 'production' | 'readOnly' | 'scope' | 'scopes'
    | 'informal' | 'personCard'
  > {
    const { head } = roster;
    return {
      // P19.18-T1 AC-9 (ADR-0271 §6): the KPM Owner and an Admin see a person's card first; anybody else, the profile.
      personCard: stewardsWholeOffice(ctx),
      scope: roster.scope,
      scopes: roster.scopes,
      informal,
      today: office.today,
      month: office.month,
      year: office.today.slice(0, 4),
      period,
      window,
      overdueAfterDays: office.settings.coachingOverdueDays,
      head: { membershipId: head.membershipId, name: headName, isReader: head.isReader },
      readOnly: head.readOnly,
      production: {
        month: office.month,
        revision: state.revision,
        locked: state.locked,
        // The write's own grant, which a read-only support session never holds (`can`), over a unit with rows — and
        // never in the office's read-only view of another leader's unit (P19.3-T3 AC-3).
        canUpdate: roster.members.length > 0 && can(ctx, 'unit_dashboard:update_production') && !head.readOnly,
      },
    };
  }

  /**
   * **A reader who leads nobody** — an Agent, an AAB with no reports, an Owner or Admin below nobody — is
   * answered an empty unit: the read is theirs, there is simply nobody on it (D-reach). No row, so no
   * figure is read and no entry is written.
   */
  private async empty(
    ctx: RequestContext, office: Office, period: UnitDashboardPeriod, window: { from: LocalDate; to: LocalDate }, roster: Roster,
    informal: UnitInformal | null,
  ): Promise<UnitDashboardView> {
    const { head } = roster;
    const [state, names, chases, lastUpload] = await Promise.all([
      this.months.state(ctx, office.month),
      this.names.byMembershipId(ctx, [head.membershipId]),
      this.chaseReadings.ofMany(ctx, []),
      this.lastUploadDay(ctx, office),
    ]);
    const nothing = totalOf([]);
    return {
      ...this.frame(ctx, office, period, window, roster, names.get(head.membershipId) ?? '', state, informal),
      empty: true,
      tiles: {
        team: { total: 0, direct: 0, units: 0, underUnits: 0, aab: 0, ab: 0, newHires: 0 },
        directGroupProduction: { ...nothing.goal, period: period === 'year' ? 'year' : 'month' },
        // Nobody to count (MOB UI-181): *0 dari –* — no read of the month for nobody.
        activeAgent: { month: office.month, held: false, count: null, people: [] },
        recruitment: { month: office.month, count: 0, people: [] },
      },
      yourUnit: { rows: [], total: nothing },
      units: [],
      unled: null,
      mdrt: chases.mdrt,
      lastUpload,
    };
  }

  /**
   * **Whose unit, and who is in it** (UI V1, UI-001: the Activities tab's *Unit | Group*): the head the read would answer
   * — the reader, or `for`, by the same reach and the same 404s (`headOf`) — and the roster's two scopes, in its order
   * (`rosterScopes`), with everybody's name. Reads no figure and writes no entry: the caller reads and records its own.
   */
  async people(
    ctx: RequestContext, asked?: string, options: { views?: boolean; office?: boolean; scope?: UnitView } = {},
  ): Promise<UnitPeople> {
    const me = requireMembership(ctx);
    const mode: RosterMode = options.views ? 'views' : options.office ? 'office' : 'group';
    const roster = await this.rosterOf(ctx, me, asked, options.scope, mode);
    const { head } = roster;
    const ids = [head.membershipId, ...roster.members.map((c) => c.membershipId)];
    const [names, informal] = await Promise.all([this.names.byMembershipId(ctx, ids), this.informalOf(ctx, roster)]);
    const scopes = rosterScopes(
      head.membershipId,
      roster.members.map((c) => ({
        membershipId: c.membershipId,
        leaderId: roster.placement.parentOf.get(c.membershipId) ?? null,
        role: c.membership.role,
        attached: roster.placement.attached.has(c.membershipId),
      })),
      (id) => names.get(id) ?? '',
    );
    /*
     * **A KPM's staff admin is nobody's figure, on their own read too** (ADR-0291 §4; P19.32-T3 AC-3; OD-600). Every list
     * and count of members leaves them out by its clause (`NOT_A_TEST_ACCOUNT`), but the head is put in by id — so a staff
     * admin reading their own office was the one extra person in its denominators (*Active Agent 24 dari 32* where the
     * Owner reads 31). Left out of both scopes: the *Group* is the office as the Owner's is, and their *Unit* is nobody.
     */
    const counted = (id: string) => !(head.isReader && ctx.membership?.isStaff === true && id === head.membershipId);
    return {
      head: { membershipId: head.membershipId, orgLevelCode: head.orgLevelCode, isReader: head.isReader },
      unit: scopes.unit.filter(counted),
      group: scopes.group.filter(counted),
      names,
      rungs: new Map([
        [head.membershipId, head.orgLevelCode],
        ...roster.members.map((c): [string, string] => [c.membershipId, c.membership.orgLevelCode]),
      ]),
      empty: roster.members.length === 0,
      parentOf: roster.placement.parentOf,
      attached: roster.placement.attached,
      direct: roster.direct,
      scope: roster.scope,
      scopes: roster.scopes,
      informal,
    };
  }

  /**
   * ***Active Agent* over some people for a month** (ADR-0267 §2; P19.18-T4 AC-1): `activeAgentsIn` through the dashboard's
   * own official port, so Home's tile is the Unit Dashboard's number for the same people. Two reads.
   */
  async activeAgentsOf(ctx: RequestContext, membershipIds: readonly string[], month: string): Promise<ActiveAgentsReading> {
    return activeAgentsIn(officialCells(this.production), ctx, membershipIds, month);
  }

  /**
   * ***Last updated*** (UI-028): the office's day of its newest standing import, of any month, by the moment the read is
   * made — the Leader Forum scorecard's *AS OF* rule (`scorecard.service.ts`), over every month. One read on the batches'
   * `kpmId` index, the newest first.
   */
  private async lastUploadDay(ctx: RequestContext, office: Office): Promise<LocalDate | null> {
    const [latest] = await this.batches.find(
      ctx,
      { status: 'committed', committedAt: { $ne: null } },
      { sort: { committedAt: -1 }, limit: 1, projection: { committedAt: 1 } },
    );
    return latest?.committedAt ? localDayOf(latest.committedAt, office.timezone) : null;
  }
}

const sum = (values: Iterable<number>) => [...values].reduce((total, n) => total + n, 0);

/**
 * How a read takes its people (`rosterOf`): `views` the Overview's and *Potensi*'s four views; `group` the head's
 * `DIRECT_GROUP` (Activities' and Home's *Group*, ADR-0249 §5); `office` the views for the Owner or an Admin on their own
 * dashboard, `group` for anybody else (P19.18-T2, T4; ADR-0271 §7).
 */
type RosterMode = 'views' | 'group' | 'office';

/** What the views read of a member (`unit-view.ts`): the edge, the cached path and the class. */
function viewMemberOf(c: Coachee): ViewMember {
  return {
    membershipId: c.membershipId,
    leaderId: c.membership.leaderId ?? null,
    role: c.membership.role,
    ancestorIds: c.membership.ancestorIds,
  };
}

/** The grants on `personal_summary:read` that reach somebody else: the ones the coaching tabs read through. */
const OPENS_A_SUBJECT: readonly (Scope | null)[] = ['own-unit', 'own-downline', 'own-kpm', 'all'];

/** A row's two campaign cells: from the chases read, or `null` beyond the reader's reach. Chips by title, A to Z. */
function chaseCells(
  chases: ChaseReading, reach: ReadonlySet<string>, id: string,
): Pick<UnitRow, 'chasingMdrt' | 'campaigns'> {
  if (!reach.has(id)) return { chasingMdrt: null, campaigns: null };
  // The chases were read for exactly the reach, and `ofMany` answers every id it is asked about.
  const mine = chases.byMember.get(id)!;
  return {
    chasingMdrt: mine.some((c) => c.code === MDRT_CAMPAIGN_CODE),
    campaigns: mine.map((c) => ({ code: c.code, title: c.title }))
      .sort((a, b) => a.title.localeCompare(b.title) || a.code.localeCompare(b.code)),
  };
}

/** Every row of a group, in the order drawn: its head, its members, then its units'. */
function rowsOf(group: UnitGroup): UnitRow[] {
  return [group.head, ...group.members, ...group.units.flatMap(rowsOf)];
}

/**
 * A total row over some rows, by the rollup rule — its goal **paired** (ADR-0165 §1, P18.5-T15 AC-6): a member's target
 * counts only when their production is held, so a late file is named in the tooltip rather than counted as 0. **The
 * goal reads the people who count for production** (`rollUpProduction`, ADR-0172 §2): a new hire before their first
 * sale is not in it, and counted in `newHires`; ***on pace*** counts only them too and is **out of everybody** (UI-013);
 * the leads and the goal activities are everybody's.
 */
function totalOf(rows: readonly UnitRow[]): UnitTotal {
  const production = productionOf(rows);
  return {
    goal: production.goal,
    leadsCounts: rollUpLeadCounts(rows.map((r) => r.leadsCounts)),
    closings: rows.reduce((sum, r) => sum + r.closings, 0),
    proposalsMade: rows.reduce((sum, r) => sum + r.proposalsMade, 0),
    touches: rollUpCounts(rows.map((r) => r.activity.touches)),
    potentialActive: production.potentialActive,
    newHires: production.newHires,
  };
}

/**
 * **A unit's production with every member's own number** (P19.33-T1; R3, UI-225, ADR-0292 §2, superseding ADR-0165 §1's
 * pairing here): each row's actual is `ACHIEVED_APE`, never `null`, so `rollUpProduction`'s pairing holds everybody — the
 * target is **the sum of the members' goals whether or not their production is uploaded**, the actual the sum of their
 * numbers. **`missing` is now who is not uploaded** (`achievedApe.uploaded` false) — counted with their own numbers, and
 * named in the ⓘ — never a row left out. A new hire before a first sale stays out of both (ADR-0172 §2).
 */
function productionOf(rows: readonly UnitRow[]): ReturnType<typeof rollUpProduction> {
  const rolled = rollUpProduction(rows);
  const notUploaded = rows.filter((r) => !r.newHireBeforeFirstSale && !r.goal.achievedApe.uploaded).length;
  return { ...rolled, goal: { ...rolled.goal, missing: notUploaded } };
}

/** What `COUNTS_FOR_PRODUCTION` reads of a membership; nobody's new hire when there is none to read. */
function standingOf(m: { joinedAs?: ProductionStanding['joinedAs']; firstSaleDate?: string | null } | null): ProductionStanding {
  return { joinedAs: m?.joinedAs ?? null, firstSaleDate: m?.firstSaleDate ?? null };
}

/** The activity window a period counts over, in the office's calendar (D-period). */
export function windowOf(period: UnitDashboardPeriod, today: LocalDate): { from: LocalDate; to: LocalDate } {
  if (period === '7d') return rollingWindow(today, PERIOD.ROLLING_7D_DAYS);
  if (period === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  return { from: `${today.slice(0, 4)}-01-01`, to: today };
}

/** A month-table cell, with its corrector named. */
function productionCell(cell: ReadCell, person: (id: string | null) => UnitPerson | null): ProductionCell {
  return {
    valueMinor: cell.value,
    provenance: cell.provenance,
    correctedBy: person(cell.correctedBy),
    correctedAt: cell.correctedAt ? cell.correctedAt.toISOString() : null,
  };
}

function requireMembership(ctx: RequestContext): string {
  const me = ctx.membershipId;
  if (!me) throw new NoMembershipException();
  return me;
}

/** `400 VALIDATION_FAILED` with the field it names, its sentence in both languages (P18.10-T5 AC-2). */
function invalid(message: Sentence<'VALIDATION_FAILED'>, details: Record<string, unknown>): DomainException {
  return new DomainException(ErrorCode.VALIDATION_FAILED, message, HttpStatus.BAD_REQUEST, details);
}
