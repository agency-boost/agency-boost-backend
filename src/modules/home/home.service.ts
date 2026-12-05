import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { NoMembershipException } from '@/common/errors/domain.exception';
import { addDays, rollingWindow, type LocalDate } from '@/common/time/local-day';
import {
  averageOf, HOME, HOME_QUOTES, isSeniorAgent, quoteOfTheDay, type HomeQuotePose,
} from '@/domain/constants/home';
import type { UnitView } from '@/domain/constants';
import type { ViewsOffered } from '@/domain/metrics/unit-view';
import { coachingCoverage } from '@/domain/metrics/coaching-coverage';
import { ActivationProgressService } from '@/modules/activation/activation-progress.service';
import { NewHiresService } from '@/modules/activation/new-hires.service';
import { ActivityReadings } from '@/modules/activity/activity-readings';
import { SubjectReadAudit } from '@/modules/audit/subject-read-audit';
import type { CalendarTaskView } from '@/modules/calendar/calendar-auto-items';
import { officeClockOf } from '@/modules/calendar/calendar-time';
import { CalendarService, type CalendarTodayItem } from '@/modules/calendar/calendar.service';
import { CoachingReadings } from '@/modules/coaching/coaching-readings';
import { LeadReadings } from '@/modules/leads/lead-readings';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { SummaryService } from '@/modules/summary/summary.service';
import { OrgLevelService } from '@/modules/tenants/org-level.service';
import { TenantDay, type Office } from '@/modules/tenants/tenant-day.service';
import { UnitDashboardService, type UnitPeople } from '@/modules/unit-dashboard/unit-dashboard.service';
import { AvatarLinks } from '@/modules/users/avatar.service';
import { User, type UserDocument } from '@/modules/users/user.schema';
import { byReport, daysWithCounts, splitOf, type CountOf, type SplitFigure } from './home-figures';

/** A person a Home row names: who, and the WhatsApp number on their account (`users.phone`), `null` with none. */
export interface HomePerson {
  membershipId: string;
  name: string;
  phone: string | null;
}

/**
 * One row of ***Aksi hari ini*** (UI-100; P19.11-T1 AC-3, UX-2), **in the Calendar's own shapes**, so Home draws each
 * with the Calendar's own row: a *Tugas* as the Agenda's checklist answers it (`CalendarTaskView`, `done` included — the
 * row's checkbox ticks it at its source), a calendar entry as `GET /calendar/entries` answers it, an event the reader
 * joined as the Calendar answers it. *Changed 2026-11-10: the rows were Home's own — `coaching`, `lead` and `agenda`,
 * a start with no end — and the list filled up with the days after today.*
 */
export type HomeAction =
  | { kind: 'task'; task: CalendarTaskView }
  | CalendarTodayItem;

/** One person on ***Laporan tim*** (UI-101), in its order. */
export interface HomeTeamPerson extends HomePerson {
  /** A signed link to their photo (UI-111), never the stored key; `null` draws initials. */
  photoUrl: string | null;
  /** In the reader's *Unit* — them and their direct agents who lead nobody; everybody is in the *Group*. */
  inUnit: boolean;
  /**
   * **Their rung** (P19.9-T2 AC-2; ADR-0235): the code and the company's own label for it — the *Group* tab names it in
   * the company's short words (*AB · AAB · Agent*; *BP · SBP* where the ladder says so). From `UnitPeople.rungs`, the
   * roster already read; the label from the company's ladder, the code itself where a rung has none.
   */
  rung: { code: string; label: string };
  /** The day's saved total (`ActivityReadings.perPersonPerDay`), `null` for no saved day. */
  yesterday: number | null;
  today: number | null;
  /**
   * ***The unit they are listed under*** (P19.18-T4 AC-2; ADR-0271 §7): for the Owner or an Admin, the key of their unit in
   * `leader.office.units` — the roster's top-level unit, an AB's — and `null` for a leader's list, which is not grouped.
   */
  unitKey: string | null;
}

/** One unit line of the whole office's *Laporan aktivitas tim* (P19.18-T4 AC-2): an AB's unit, the reader's, or nobody's. */
export interface HomeTeamUnit {
  /** The unit leader's membership; `unled` for *Belum punya leader*. */
  key: string;
  /** The unit's leader, with their photo; `null` for *Belum punya leader*. */
  leader: { membershipId: string; name: string; photoUrl: string | null } | null;
  /** The reader's own unit: *Unit Anda*. */
  isReader: boolean;
  /** Its people on the list, the reader left out: *n orang*. */
  count: number;
}

/**
 * **The whole office, for its Owner or an Admin** (P19.18-T4; ADR-0271 §7; the brief's part B, gap 1): the view the team
 * parts are over — *Semua downline* unless the reader narrows it — the views offered, and the unit lines the list is
 * grouped by, in the roster's order.
 */
export interface HomeOfficeTeam {
  scope: UnitView;
  scopes: ViewsOffered;
  units: HomeTeamUnit[];
}

export interface HomeView {
  today: LocalDate;
  yesterday: LocalDate;
  /** The office's month, `YYYY-MM`: *Active Agent Oktober*. */
  month: string;
  /**
   * The office's wall clock as the read was made: `minute`, the greeting's time of day; `at`, the instant, from which the
   * page counts on to the office's midnight and reads itself again (P19.11-T1 AC-5), as the Calendar's `now` does.
   */
  now: { minute: number; at: string };
  quote: { index: number; text: string; person: string; pose: HomeQuotePose };
  /**
   * **The 20 approved quotes, in the owner's order** (P19.36-T1 AC-1; UI-244 (24 Nov): *"tap → next of the 20 approved
   * quotes fades in"*): the card turns to `quotes[(quote.index + 1) % 20]` on a tap, the list never re-declared on the
   * screen (invariant §7). Content, in the language each was said in.
   */
  quotes: { text: string; person: string }[];
  /**
   * *Aktivitas saya* and the chart: the reader's saved totals, the seven days ending today, oldest first — and
   * `average`, **`HOME_ACTIVITY_AVERAGE_7D`** (P19.36-T1 AC-3; §B.51), the chart's dashed line and its key.
   */
  activity: { today: number; yesterday: number; days: { date: LocalDate; count: number }[]; total: number; average: number };
  /** *Jadwal hari ini*: timed items today, and today's open *Tugas*. */
  schedule: { meetings: number; tasks: number };
  /**
   * *Aksi hari ini* (P19.11-T1 AC-3): **today's alone** — its *Tugas*, open and ticked, then its timed things not yet
   * ended — at most `HOME.ACTIONS_SHOWN`. An entry's `entryId` is the Calendar's own — `GET /calendar/entries/:id`, the
   * detail Home opens over itself (P19.8-T2 AC-7) — and a joined event's `eventId` opens `/events/:id`.
   */
  actions: HomeAction[];
  /**
   * ***Leads*** (P19.8-T2 AC-4; ADR-0228 §4): `OWN_OPEN_LEADS`, every open lead the reader owns, any type and any stage
   * — what `/leads` opens on (P19.9-T1 AC-5; ADR-0232, answering OD-283) — every reader's, the Agent's too.
   */
  leads: number;
  /**
   * ***New hires*** (P19.8-T2 AC-4; ADR-0228 §4 as amended by ADR-0233, OD-288; P19.9-T3 AC-6): **what `/new-hires`
   * opens on** — this calendar year's new hires in the reader's reach, the ones who left included
   * (`NewHiresService.countThisYear`), so the tile and the page agree; 0 with nobody, and 0 on 1 January. It was the
   * Unit Dashboard's *Tim Anda* count, the Group before a first sale, which the dashboard keeps. A leader's tile, and an
   * Agent's where their menu has New Hires (OD-284): which of them draws it is the screen's, by role.
   */
  newHires: number;
  /**
   * The leader's blocks — *Active Agent*, *Coaching 7 hari* and *Laporan aktivitas tim* — for **every leader by role**
   * (ADR-0189 §4, ADR-0228 §4): an AB or an AAB, an Owner or an Admin, whether or not anybody reports to them yet, at
   * zero when nobody does; and for somebody on an Agent rung who already leads people (data adds, ADR-0189 §1). `null`
   * for an Agent who leads nobody.
   */
  leader: HomeLeader | null;
  /**
   * **The agent's fourth tile** (P19.36-T1 AC-2; UI-240 (24 Nov)): *90 hari* — the reader's own 90-Day Activation while
   * it runs, for a new agent — or *Goal tahun ini* — the Personal Summary's *Tahunan* attainment — for a senior agent
   * (`SENIOR_AGENT`) and for anybody with no activation running (OD-542). `null` for a leader, whose tiles are the AB's.
   */
  agentTile: HomeAgentTile | null;
}

/** *90 hari* or *Goal tahun ini* (P19.36-T1 AC-2): which, and its number. */
export interface HomeAgentTile {
  kind: 'activation' | 'goal';
  /** `activation`: the checklist's items done; 0 for `goal`. */
  done: number;
  /** `activation`: the checklist's items in all; 0 for `goal`. */
  total: number;
  /** `goal`: the *Tahunan* attainment, whole percent, as `/summary` shows it; `null` with no goal to measure (*–*). */
  percent: number | null;
  /** `SENIOR_AGENT`: joined the insurer 12 whole months or more before the office's month. */
  senior: boolean;
}

/**
 * The leader's part of Home (UI-100, UI-101; ADR-0228 §4, §6). *Changed 2026-11-07 (P19.8-T2, ADR-0228 §2): `members`
 * and `recruitmentPipeline` left with *Tim saya*, which alone read them; `newHires` is every reader's now (`HomeView`).*
 */
export interface HomeLeader {
  /**
   * ***Active Agent*** (P19.18-T4 AC-1; ADR-0267 §2): `MAA_COUNT_IN_UNIT` from the uploaded production for the office's
   * month, out of everybody in the scope — the Unit Dashboard's number. `held` false while the month is not uploaded: the
   * count is then 0 and the tile reads *–*. It was `POTENTIAL_MAA_COUNT_IN_UNIT` (on pace).
   */
  activeAgent: SplitFigure & { held: boolean };
  coached7d: SplitFigure;
  team: HomeTeamPerson[];
  /** The whole office for the Owner or an Admin (P19.18-T4); `null` for every other leader, whose list is *Unit | Group*. */
  office: HomeOfficeTeam | null;
}

/**
 * **Home** (UI V1, 2026-10-30, Phase 18.11 T11; UI-100, UI-101; ADR-0180 §10; `functional/home.md`): `GET /home`, one
 * read for every block of the page every field member lands on. **It is about the reader** — their activity, their
 * schedule, their leads — and, for somebody who leads, two tiles and the team's report list.
 *
 * **Every figure is the function another screen already uses**, so Home never disagrees with it:
 *
 * - **Aktivitas saya and the chart**: `ActivityReadings.perPersonPerDay`, the day's saved total — the number Activity
 *   Management saves and shows — for the seven office days ending today (`ROLLING_7D`).
 * - **Active Agent <Bulan>**: the Unit Dashboard's tile exactly — its reach and its *Unit* / *Group* (`people`), each
 *   person's `PACING_TO_MAA` (`PaceStatusReadings.paceOf`, the office's month) and new-hire standing, through
 *   `activeAgentSplit`: out of manpower, the head and the new hires included (UI-013).
 * - **Coaching 7 hari**: `COACHING_COVERAGE` over `COACHED_7D` (§A.3; `coachingCoverage`), over the same two scopes and
 *   the same manpower — the head included, as the analytics' unit rows count theirs; coached by anyone.
 * - **Laporan aktivitas tim** (*Laporan tim* until ADR-0228 §6): the same per-person-per-day count as the Group Tree's
 *   *Hari ini* (O-5), yesterday and today, for everybody in the reader's Group but the reader, in UI-101's order
 *   (`byReport`), with each one's photo (signed, UI-111), WhatsApp number and rung, in the company's words (P19.9-T2).
 * - **Leads** (P19.9-T1 AC-5; ADR-0232): `OWN_OPEN_LEADS` — `LeadReadings.ownOpenOf`, one count of the reader's own
 *   open leads, any type and any stage: what `/leads` opens on (*Saya*, *Semua*). **New hires** (P19.9-T3 AC-6;
 *   OD-288): `/new-hires`' own count of this calendar year (`NewHiresService.countThisYear`); 0 with nobody.
 * - **Jadwal hari ini and Aksi hari ini**: Calendar's own count of the reader's today (`CalendarService.today`, UI-104
 *   point 7) — timed things (entries not declined, a trip left out, and the events they joined) and open *Tugas* (the
 *   action items of their newest 1:1 due today and their own open leads whose next action is today, a ticked one not
 *   counted), in the Agenda checklist's order. *Aksi hari ini* takes three, **today's alone** (P19.11-T1 AC-3, UX-2): the
 *   *Tugas*, a ticked one kept in its place, then today's timed things not yet ended. Nothing of another day.
 * - **The quote and the pose**: `quoteOfTheDay`, by the office's day.
 *
 * **Reach**: the reader's own data on `personal_summary:read`; the leader's blocks by `unit_dashboard:read`'s reach
 * (`UnitDashboardService.people`, which answers somebody who leads nobody an empty unit). **Recorded** (roles §3.5): one
 * entry per person on *Laporan tim*, surface `home`, over yesterday and today, in one insert, last; it fails open.
 * A fixed number of queries whatever the team's size.
 */
@Injectable()
export class HomeService {
  constructor(
    private readonly days: TenantDay,
    private readonly unit: UnitDashboardService,
    private readonly coaching: CoachingReadings,
    private readonly activity: ActivityReadings,
    private readonly memberships: MembershipRepository,
    // P19.11-T1 AC-3: no lead repository — *Aksi hari ini*'s task rows are the Calendar's own, which carry all they need.
    private readonly leadCounts: LeadReadings,
    private readonly calendar: CalendarService,
    private readonly subjectReads: SubjectReadAudit,
    private readonly avatars: AvatarLinks,
    private readonly clock: Clock,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    // P19.9-T2 AC-2: the company's ladder, so the *Group* tab names each person's rung in the company's own words.
    private readonly orgLevels: OrgLevelService,
    // P19.9-T3 AC-6 (OD-288): *New hires* is `/new-hires`' own count of this calendar year.
    private readonly newHires: NewHiresService,
    /*
     * P19.36-T1 AC-2 (UI-240 (24 Nov)): the agent's fourth tile — the activation's own count and the Summary's own
     * *Tahunan* percent, never a third reading of either. Optional, the tokens named: a harness that wires Home without
     * them answers *Goal tahun ini* at *–*.
     */
    @Optional() @Inject(ActivationProgressService) private readonly activations: ActivationProgressService | null = null,
    @Optional() @Inject(SummaryService) private readonly summaries: SummaryService | null = null,
  ) {}

  async read(ctx: RequestContext, query: { scope?: UnitView } = {}): Promise<HomeView> {
    const me = ctx.membershipId;
    if (!me) throw new NoMembershipException();
    const office = await this.days.office(ctx);
    const yesterday = addDays(office.today, -1);
    const chartDays = daysOf(rollingWindow(office.today, HOME.CHART_DAYS));
    const now = this.clock.now();

    const [mine, people, schedule, own, newHires] = await Promise.all([
      this.activity.perPersonPerDay(ctx, [me], chartDays),
      /*
       * P19.18-T4 (ADR-0271 §7; the brief's part B, gap 1): the KPM Owner and an Admin read **the whole office** — *Semua
       * downline*, or the view they narrow it to — where they read their own direct group, which stops at every AB below
       * them, and so read nobody. Every other leader reads their *Grup langsung*, as before.
       */
      this.unit.people(ctx, undefined, { office: true, scope: query.scope }),
      this.scheduleOf(ctx),
      // *Leads* (P19.9-T1 AC-5): every open lead the reader owns, as `/leads` opens on them — one count.
      this.leadCounts.ownOpenOf(ctx, me),
      // *New hires* (P19.9-T3 AC-6): this calendar year's, as `/new-hires` opens on them — one count.
      this.newHires.countThisYear(ctx),
    ]);
    const days = daysWithCounts(chartDays, mine.get(me));
    // By role, never by the data (ADR-0189 §4): a leader who leads nobody yet gets the block at zero, not `null`.
    /*
     * The Owner or an Admin keeps the block — and the view picker in it — over a view that holds nobody but them (P19.18-T4:
     * *Direct Unit* narrowed to themselves), so they can widen it again.
     */
    const officeView = isOfficeReader(ctx) && people.head.isReader && people.scopes.offered.length > 1;
    const group = !people.empty || officeView ? await this.leaderOf(ctx, me, office, people, yesterday) : null;
    const leader = group?.leader ?? (leadsByRole(ctx) ? zeroLeader() : null);
    // P19.36-T1 AC-2: an agent's fourth tile — never a leader's, whose six are the AB's.
    const agentTile = leader === null ? await this.agentTileOf(ctx, office.month) : null;

    const view: HomeView = {
      today: office.today,
      yesterday,
      month: office.month,
      now: { minute: officeClockOf(office.timezone, now).minute, at: now.toISOString() },
      quote: quoteOfTheDay(office.today),
      quotes: HOME_QUOTES.map(({ text, person }) => ({ text, person })),
      activity: {
        today: days[days.length - 1].count,
        yesterday: days[days.length - 2]?.count ?? 0,
        days,
        total: days.reduce((sum, d) => sum + d.count, 0),
        average: averageOf(days.map((d) => d.count)),
      },
      schedule: { meetings: schedule.meetings, tasks: schedule.tasks },
      actions: schedule.actions,
      leads: own,
      newHires,
      leader,
      agentTile,
    };

    // Last, once the answer exists: the team list discloses each person's yesterday and today.
    if (leader) await this.subjectReads.recordMany(ctx, leader.team, 'home', { from: yesterday, to: office.today });
    return view;
  }

  /**
   * **The leader's blocks** (UI-100, UI-101): *Active Agent* and *Coaching 7 hari* over the Unit Dashboard's two scopes,
   * and the team's report list.
   */
  private async leaderOf(
    ctx: RequestContext, me: string, office: Office, people: UnitPeople, yesterday: LocalDate,
  ): Promise<{ leader: HomeLeader }> {
    const unitIds = people.unit;
    const inUnit = new Set(unitIds);
    const aabIds = people.group.filter((id) => !inUnit.has(id));
    const team = people.group.filter((id) => id !== me);
    // P19.18-T4: the whole office, for its Owner or an Admin on their own Home — `people` read it in the views for them alone.
    const officeWide = isOfficeReader(ctx) && people.head.isReader;

    const [active, sessions, perDay, named, ladder] = await Promise.all([
      // P19.18-T4 AC-1 (ADR-0267 §2): *Active Agent* from the uploaded production, the Unit Dashboard's own reading.
      this.unit.activeAgentsOf(ctx, people.group, office.month),
      this.coaching.countedSince(ctx, people.group, addDays(office.today, -HOME.COACHED_WINDOW_DAYS)),
      this.activity.perPersonPerDay(ctx, team, [yesterday, office.today]),
      this.peopleOf(ctx, team, { photos: true }),
      office.companyId ? this.orgLevels.list(ctx, office.companyId) : Promise.resolve([]),
    ]);
    const labels = new Map(ladder.map((level) => [level.code, level.label]));

    // *Active Agent*: the people active this month, split by the two scopes — out of everybody in each (manpower).
    const activeIds = new Set(active.people.map((p) => p.membershipId));
    const activeIn = (scope: readonly string[]): CountOf => ({ count: scope.filter((id) => activeIds.has(id)).length, of: scope.length });

    // *Coaching 7 hari*: `COACHING_COVERAGE` at `COACHED_7D`, each scope whole — its head included — coached by anyone.
    const between = (from: string, to: string) => this.clock.daysBetween(office.timezone, from, to);
    const coached = (scope: readonly string[]): CountOf => {
      const window = coachingCoverage({ scope, leaderMembershipId: null, sessions, today: office.today, daysBetween: between })
        .find((w) => w.windowDays === HOME.COACHED_WINDOW_DAYS)!;
      return { count: window.coached, of: window.members };
    };

    // P19.18-T4 AC-2: the whole office's list is grouped by unit, in the roster's order; a leader's by who reported.
    const units = officeWide ? unitsOf(people, me) : null;
    const rows = team.map((id) => {
      const person = named.get(id);
      const counts = perDay.get(id);
      return {
        membershipId: id,
        name: person?.name ?? people.names.get(id) ?? '',
        phone: person?.phone ?? null,
        photoUrl: person?.photoUrl ?? null,
        inUnit: inUnit.has(id),
        rung: rungOf(people.rungs.get(id) ?? '', labels),
        yesterday: counts?.get(yesterday) ?? null,
        today: counts?.get(office.today) ?? null,
        unitKey: units?.keyOf.get(id) ?? null,
      };
    });
    const list = units ? rows : byReport(rows);

    return {
      leader: {
        activeAgent: { ...splitOf(activeIn(unitIds), activeIn(aabIds)), held: active.held },
        coached7d: splitOf(coached(unitIds), coached(aabIds)),
        team: list,
        office: units === null ? null : {
          scope: people.scope,
          scopes: people.scopes,
          units: units.lines.map((line) => {
            const leader = line.key === UNLED ? null : line.key;
            return {
              key: line.key,
              leader: leader === null ? null : {
                membershipId: leader,
                name: named.get(leader)?.name ?? people.names.get(leader) ?? '',
                photoUrl: named.get(leader)?.photoUrl ?? null,
              },
              isReader: leader === me,
              count: line.count,
            };
          }).filter((line) => line.count > 0),
        },
      },
    };
  }

  /**
   * **The agent's fourth tile** (P19.36-T1 AC-2; UI-240 (24 Nov); OD-542): a new agent with an activation running reads
   * *90 hari* — its done / total, `GET /activation/me`'s own count; everybody else *Goal tahun ini* — `/summary`'s
   * *Tahunan* attainment, `null` (the tile's *–*) with no goal saved or nothing to measure yet. Senior by
   * `users.companyJoinMonth` (`SENIOR_AGENT`), read through the reader's membership.
   */
  private async agentTileOf(ctx: RequestContext, officeMonth: string): Promise<HomeAgentTile> {
    // The account reached through the reader's membership, never by the session's id alone (invariant §2).
    const [member] = await this.memberships.find(ctx, { _id: ctx.membershipId }, { projection: { userId: 1 }, limit: 1 });
    const account = member ? await this.users.findById(member.userId).select('companyJoinMonth').lean().exec() as
      { companyJoinMonth?: string | null } | null : null;
    const senior = isSeniorAgent(account?.companyJoinMonth ?? null, officeMonth);
    const running = senior || !this.activations ? null : await this.activations.runningOf(ctx);
    if (running) return { kind: 'activation', done: running.done, total: running.total, percent: null, senior };
    let percent: number | null = null;
    if (this.summaries) {
      const summary = await this.summaries.read(ctx);
      percent = summary.goal.set ? summary.yearly.attainmentPct : null;
    }
    return { kind: 'goal', done: 0, total: 0, percent, senior };
  }

  /**
   * **Today's schedule and the top of the list** (UI-100 *Jadwal hari ini*, *Aksi hari ini*; UI-104 point 7; P19.11-T1
   * AC-3, UX-2): Calendar's own read of the reader's today (`CalendarService.today`), so a tick in Calendar shows on Home
   * at once. **Today's alone**, the office's day (invariant §9): its *Tugas* first — open and ticked, in the Agenda
   * checklist's order — then its timed things not yet ended, soonest first, at most `HOME.ACTIONS_SHOWN`. Nothing of
   * another day: *Changed 2026-11-10 — a list short of three filled up with the days after (UX-2: 10 and 11 Nov on the
   * 9th).*
   */
  private async scheduleOf(ctx: RequestContext) {
    const today = await this.calendar.today(ctx);
    const actions: HomeAction[] = [
      ...today.taskItems.map((task): HomeAction => ({ kind: 'task', task })),
      ...today.upcoming,
    ].slice(0, HOME.ACTIONS_SHOWN);
    return { meetings: today.meetings, tasks: today.tasks, actions };
  }

  /**
   * **People by membership, with their account's name, phone and — asked for — photo**: the memberships read through
   * the tenant repository first, so a user is reached only through a membership this office holds (invariant §2); the
   * photo signed (UI-111). One read of each collection, whatever the list's length.
   */
  private async peopleOf(
    ctx: RequestContext, ids: readonly string[], { photos = false }: { photos?: boolean } = {},
  ): Promise<Map<string, HomePerson & { photoUrl: string | null }>> {
    const out = new Map<string, HomePerson & { photoUrl: string | null }>();
    if (ids.length === 0) return out;
    const members = await this.memberships.find(ctx, { _id: { $in: [...new Set(ids)] } }, { projection: { userId: 1 } });
    const userIds = [...new Set(members.map((m) => String(m.userId)))];
    const users = userIds.length === 0 ? [] : await this.users
      .find({ _id: { $in: userIds } })
      .select(photos ? 'fullName phone avatarUrl' : 'fullName phone')
      .lean()
      .exec() as unknown as { _id: unknown; fullName?: string; phone?: string | null; avatarUrl?: string | null }[];
    const byUser = new Map(users.map((u) => [String(u._id), u]));
    const links = photos ? await this.avatars.linksFor(users.map((u) => u.avatarUrl)) : new Map<string, string>();
    for (const member of members) {
      const user = byUser.get(String(member.userId));
      if (!user?.fullName) continue;
      out.set(String(member._id), {
        membershipId: String(member._id),
        name: user.fullName,
        phone: user.phone ?? null,
        photoUrl: user.avatarUrl ? links.get(user.avatarUrl) ?? null : null,
      });
    }
    return out;
  }
}

/** *Belum punya leader*'s key among the unit lines. */
const UNLED = 'unled';

/** The Owner's or an Admin's own reading (`UnitDashboardService.people` in `office` mode reads the views for them alone). */
function isOfficeReader(ctx: RequestContext): boolean {
  return Boolean(ctx.membership?.isKpmOwner || ctx.membership?.isKpmAdmin);
}

/**
 * **Each person's unit line, in the roster's order** (P19.18-T4 AC-2; ADR-0271 §7): the top-level unit they sit in — the
 * reader's own (*Direct Unit*), an AB's (or anybody hung from the head), or *Belum punya leader* — walked up `parentOf`
 * to the head. The lines in the order their first person appears (`people.group`, the roster's).
 */
function unitsOf(people: UnitPeople, me: string): { keyOf: Map<string, string>; lines: { key: string; count: number }[] } {
  const head = people.head.membershipId;
  const own = new Set(people.unit);
  const keyOf = new Map<string, string>();
  const topOf = (id: string): string => {
    let at = id;
    for (let hops = 0; hops < 64; hops += 1) {
      const parent = people.parentOf.get(at);
      if (parent === undefined || parent === null) return parent === null ? UNLED : at;
      if (parent === head) return at;
      at = parent;
    }
    return at;
  };
  const lines: { key: string; count: number }[] = [];
  const counts = new Map<string, number>();
  for (const id of people.group) {
    const key = id === head || own.has(id) ? head : topOf(id);
    keyOf.set(id, key);
    if (!counts.has(key)) lines.push({ key, count: 0 });
    if (id !== me) counts.set(key, (counts.get(key) ?? 0) + 1);
    else if (!counts.has(key)) counts.set(key, 0);
  }
  return { keyOf, lines: lines.map((line) => ({ key: line.key, count: counts.get(line.key) ?? 0 })) };
}

/** A rung as a row names it (P19.9-T2 AC-2): its code and the company's label, the code where the ladder has none. */
const rungOf = (code: string, labels: ReadonlyMap<string, string>) => ({ code, label: labels.get(code) ?? code });

/**
 * **A leader by role** (ADR-0189 §1, §4; OD-247's default): on a leader rung — an AB or an AAB by class (ADR-0156 §3),
 * whatever the company calls it — or running the office as its Owner or an Admin. Never by a count.
 */
export function leadsByRole(ctx: RequestContext): boolean {
  const membership = ctx.membership;
  if (!membership || membership.status !== 'active') return false;
  return membership.hierarchyRole === 'ab' || membership.hierarchyRole === 'aab'
    || membership.isKpmOwner || membership.isKpmAdmin;
}

/**
 * **A leader with nobody yet** (ADR-0189 §4; ADR-0228 §4): the same block at zero — *0 dari –* on both tiles, an empty
 * *Laporan aktivitas tim* — so Home shows they have team tools from the first day. No tile reads anybody, and nobody is
 * on the report, so nothing is recorded as read.
 */
function zeroLeader(): HomeLeader {
  const nobody: CountOf = { count: 0, of: 0 };
  return { activeAgent: { ...splitOf(nobody, nobody), held: false }, coached7d: splitOf(nobody, nobody), team: [], office: null };
}

/** Every office day of a window, oldest first. */
function daysOf(window: { from: LocalDate; to: LocalDate }): LocalDate[] {
  const out: LocalDate[] = [];
  for (let day = window.from; day <= window.to; day = addDays(day, 1)) out.push(day);
  return out;
}
