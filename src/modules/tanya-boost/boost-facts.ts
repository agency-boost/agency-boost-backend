import { Inject, Injectable, Optional } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import { NoMembershipException } from '@/common/errors/domain.exception';
import { calendarMonth, daysBetween, type LocalDate } from '@/common/time/local-day';
import { ActivityReadings } from '@/modules/activity/activity-readings';
import { SubjectReadAudit } from '@/modules/audit/subject-read-audit';
import { mondayOf } from '@/modules/calendar/calendar-time';
import { leadsByRole } from '@/modules/home/home.service';
import { LeadReadings } from '@/modules/leads/lead-readings';
import type { PackageSummary } from '@/modules/product-data/package-table';
import { PremiumQuoteService, type PremiumQuoteView } from '@/modules/product-data/premium-quote.service';
import type { QuoteRequest } from '@/modules/product-data/premium-quote';
import { RateTableService } from '@/modules/product-data/rate-table.service';
import { ProductOffer } from '@/modules/products/product-offer';
import { SummaryService } from '@/modules/summary/summary.service';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { OfferedTraining } from '@/modules/training/offered-training';
import { UnitDashboardService } from '@/modules/unit-dashboard/unit-dashboard.service';

/**
 * **What Boost may read, as tools** (P19.40-T3 AC-2; ADR-0299 §5): every fact an answer states comes from one of these,
 * and each is **the reading another screen already shows** — the catalogue's `ProductOffer` (*Aktif*, 19.37), the premium
 * calculation's `quoteFor` (19.37), the offered training tree, Home's activity count, the Summary's figures, the Unit
 * Dashboard's people — so Boost never disagrees with a page. The intent answerer calls them today; **a language model
 * behind the same port would call the same tools**, so the reach below is the reach either has.
 *
 * **Role-scoped by construction** (R10 *"same data access as the user's role"*): `mine` reads the asker alone; `team`
 * answers `null` to anybody who does not lead by role (`leadsByRole`, Home's rule) — **an Agent is never given team data**
 * (Case 14) — and reads a leader's *Grup langsung*, the Owner's and an Admin's whole KPM, as Home's team report does. A
 * team read discloses each person's day, so it is recorded (roles §3.5, surface `tanya_boost`), as Home's is.
 */

/** One offered product, as Boost names it. */
export interface BoostProduct {
  productId: string;
  code: string;
  name: string;
  syariahName: string | null;
  category: string;
  entryAge: { min: number; max: number } | null;
}

/** The premium table in force for a product today, as Boost cites it: *Tabel premi PRUCinta · 1 Apr 2026*. */
export interface BoostTable {
  effectiveFrom: LocalDate;
  format: string;
  summary: PackageSummary | null;
}

/** The asker's own numbers (R10 *"my numbers (activity, closing, leads, goals)"*). */
export interface MyNumbers {
  today: LocalDate;
  activity: { today: number; week: number; month: number };
  /**
   * **This month's closings — the app's one *closing***: policies the office's production upload named, dated by the
   * upload (R5, R8; OD-533) — `KPM_STAR`'s *Closing terbanyak* value for the asker, what *Pencapaian* lists as *Closing
   * (dari unggahan KPM)*. `null` where Phase 19.35 is not there. And the month's closing target (`POLICY_COUNT_TARGET`,
   * the Summary's), `null` without a goal.
   */
  closing: { uploaded: number | null; target: number | null };
  /** This month's *Submission polis* logged — the Summary's chip, a **submission**, never a closing — and its target. */
  submission: { logged: number; target: number | null };
  /** This month's achieved APE (R3's one number) and its target; `null` target without a goal. */
  apeMonth: { minor: number; targetMinor: number | null };
  /** The year's achieved APE and the annual target. */
  apeYear: { minor: number; targetMinor: number | null };
  leads: number;
  goalSet: boolean;
}

/** The asker's points and streak (Phase 19.35), where gamification is there. */
export interface MyPoints {
  points: number;
  tier: string;
  next: string | null;
  toNext: number | null;
  streak: number;
  record: number;
  loggedToday: boolean;
}

/** **A leader's team today**: who is in it and who has saved today's activity. */
export interface TeamToday {
  today: LocalDate;
  /** Everybody in the leader's reach but the leader, in the roster's order. */
  people: { membershipId: string; name: string; today: number | null }[];
}

/**
 * **Points, the streak and the closings, from Phase 19.35** — a port, so Boost reads them where gamification is there and
 * says so where it is not; nothing here knows how they are counted.
 */
export abstract class BoostPoints {
  abstract of(ctx: RequestContext): Promise<MyPoints | null>;
  /** The asker's closings this month (`GamificationService.closingsThisMonth`): the upload's policies, by its day. */
  abstract closingsThisMonth(ctx: RequestContext): Promise<number>;
}

@Injectable()
export class BoostFacts {
  constructor(
    private readonly days: TenantDay,
    private readonly offers: ProductOffer,
    private readonly quotes: PremiumQuoteService,
    private readonly rateTables: RateTableService,
    private readonly training: OfferedTraining,
    private readonly activity: ActivityReadings,
    private readonly leads: LeadReadings,
    private readonly summary: SummaryService,
    private readonly unit: UnitDashboardService,
    private readonly subjectReads: SubjectReadAudit,
    @Optional() @Inject(BoostPoints) private readonly points: BoostPoints | null = null,
  ) {}

  /** The asker's office day and company; `403 TENANT_NO_MEMBERSHIP` outside a KPM. */
  async office(ctx: RequestContext): Promise<{ today: LocalDate; companyId: string | null }> {
    if (!ctx.kpmId || !ctx.membershipId) throw new NoMembershipException();
    const office = await this.days.office(ctx);
    return { today: office.today, companyId: office.companyId };
  }

  /** **The catalogue Boost may name** (R10; Case 12): the company's products that are *Aktif*, a base, not withdrawn. */
  async products(companyId: string): Promise<BoostProduct[]> {
    const rows = await this.offers.offeredProducts(companyId);
    return rows.map((p) => ({
      productId: String(p._id),
      code: p.code,
      name: p.name,
      syariahName: p.syariahName ?? null,
      category: p.category,
      entryAge: p.entryAge ?? null,
    }));
  }

  /** **The premium table in force today** for one product (ADR-0296), or `null` with none. */
  async table(productId: string, day: LocalDate): Promise<BoostTable | null> {
    const version = await this.rateTables.inForce(productId, day);
    if (!version) return null;
    return {
      effectiveFrom: version.effectiveFrom,
      format: version.format,
      summary: version.format === 'package' ? (version.packageSummary as unknown as PackageSummary) : null,
    };
  }

  /** **A premium**, through the one calculation (`PremiumQuoteService.quoteFor`): the version in force on the day. */
  async quote(companyId: string, productId: string, req: QuoteRequest, day: LocalDate): Promise<PremiumQuoteView> {
    return this.quotes.quoteFor(companyId, productId, req, { day });
  }

  /** **The training modules the asker is offered** (the published tree), by title. */
  async modules(ctx: RequestContext): Promise<{ title: string; code: string; categoryCode: string }[]> {
    const tree = await this.training.tree(ctx);
    return tree.flatMap((category) => category.skills.flatMap((skill) => skill.modules.map((m) => ({
      title: m.title, code: m.code, categoryCode: category.code,
    }))));
  }

  /**
   * **The asker's own numbers** — and nobody else's: activity as Home and Log Activity count it (the day's saved total),
   * today, this week (Monday on) and this month; **the closings Phase 19.35 counts** (the office's upload, by its day —
   * never the *Submission polis* logged, which is the submission's figure); the Summary's month (submissions logged,
   * achieved APE and their targets) and year; the open leads `/leads` opens on.
   */
  async mine(ctx: RequestContext): Promise<MyNumbers> {
    const me = ctx.membershipId;
    if (!ctx.kpmId || !me) throw new NoMembershipException();
    const [activity, summary, leads, uploaded] = await Promise.all([
      this.myActivity(ctx),
      this.summary.read(ctx),
      this.leads.ownOpenOf(ctx, me),
      this.points ? this.points.closingsThisMonth(ctx) : Promise.resolve(null),
    ]);
    // The Summary's third chip: *Submission polis* logged, against the month's policies to close (`POLICY_COUNT_TARGET`).
    const submissions = summary.activity.monthly.targets.find((t) => t.key === 'closings');
    const target = submissions?.target ?? null;
    return {
      today: activity.today,
      activity: activity.counts,
      closing: { uploaded, target },
      submission: { logged: submissions?.logged ?? 0, target },
      apeMonth: { minor: summary.monthly.achievedApe.minor, targetMinor: summary.monthly.targetMinor },
      apeYear: { minor: summary.yearly.achievedApe.minor, targetMinor: summary.yearly.targetMinor },
      leads,
      goalSet: summary.goal.set,
    };
  }

  /**
   * **The asker's activity alone** — today, this week (Monday on) and this month — the day's saved total, as Home and
   * Log Activity count it. One read; what Case 14's refusal offers in place of the team's.
   */
  async myActivity(ctx: RequestContext): Promise<{ today: LocalDate; counts: MyNumbers['activity'] }> {
    const me = ctx.membershipId;
    if (!ctx.kpmId || !me) throw new NoMembershipException();
    const { today } = await this.days.for(ctx);
    const month = calendarMonth(today);
    const week = mondayOf(today);
    const perDay = await this.activity.perPersonPerDay(ctx, [me], daysBetween(month.from < week ? month.from : week, today));
    const days = perDay.get(me) ?? new Map<LocalDate, number>();
    const sum = (from: LocalDate) => [...days].reduce((n, [day, count]) => (day >= from && day <= today ? n + count : n), 0);
    return { today, counts: { today: days.get(today) ?? 0, week: sum(week), month: sum(month.from) } };
  }

  /** **The asker's points and streak**, where Phase 19.35 is there; `null` otherwise. */
  async myPoints(ctx: RequestContext): Promise<MyPoints | null> {
    return this.points ? this.points.of(ctx) : null;
  }

  /**
   * **A leader's team today** (R10 *"a leader gets their downline"*): `null` for anybody who does not lead by role — the
   * one check every team answer passes. The Owner and an Admin read the whole KPM, a leader their *Grup langsung*, as
   * Home's *Laporan aktivitas tim* does; the read is recorded per person shown (§3.5).
   */
  async team(ctx: RequestContext): Promise<TeamToday | null> {
    if (!leadsByRole(ctx)) return null;
    const me = ctx.membershipId as string;
    const { today } = await this.days.for(ctx);
    const people = await this.unit.people(ctx, undefined, { office: true });
    const ids = people.group.filter((id) => id !== me);
    const perDay = await this.activity.perPersonPerDay(ctx, ids, [today]);
    const team = ids.map((id) => ({
      membershipId: id,
      name: people.names.get(id) ?? '',
      today: perDay.get(id)?.get(today) ?? null,
    }));
    await this.subjectReads.recordMany(ctx, team, 'tanya_boost', { from: today, to: today });
    return { today, people: team };
  }
}
