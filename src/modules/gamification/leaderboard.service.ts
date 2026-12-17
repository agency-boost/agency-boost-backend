import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { FilterQuery, Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { NoMembershipException, NotFoundException, PermissionDeniedException } from '@/common/errors/domain.exception';
import { addDays, type LocalDate } from '@/common/time/local-day';
import { LEADERBOARD, POINT_SOURCES, POINT_RULES, type LeaderboardPeriod, type PointSource } from '@/domain/constants';
import {
  finalDayOf, periodOf, periodStatus, rankStandings, type PeriodSpan, type PeriodStatus,
} from '@/domain/metrics/leaderboard-period';
import { tierOf } from '@/domain/metrics/tiers';
import { withoutTestAccounts } from '@/modules/org/counted-members';
import { MembershipRepository } from '@/modules/org/membership.repository';
import type { MembershipDocument } from '@/modules/org/membership.schema';
import { can } from '@/modules/rbac/permissions';
import { Kpm } from '@/modules/tenants/kpm.schema';
import { ownerUserIdsOf } from '@/modules/tenants/kpm-owners';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { GamificationService, type PersonView, type StarView } from './gamification.service';
import type { ResultRow, ResultStar } from './leaderboard-result.schema';
import { LeaderboardResultRepository, PointLedgerRepository, PointSettlementRepository } from './point-ledger.repository';
import { PointsLedger } from './points-ledger.service';

export interface PeriodQuery { period?: LeaderboardPeriod; on?: LocalDate }

/** A period as every answer names it. */
export interface PeriodView {
  period: LeaderboardPeriod;
  from: LocalDate;
  to: LocalDate;
  /** `empty`: it ended before this KPM's points began. */
  status: PeriodStatus | 'empty';
  finalOn: LocalDate;
}

export interface LeaderboardRowView extends PersonView {
  rank: number;
  points: number;
  closings: number;
  recruits: number;
  tie: ResultRow['tie'];
  /** `false` for somebody who has left: still in the periods they earned in, drawn grey. */
  active: boolean;
  /** Their year's tier; on a year only. */
  tier: string | null;
  me: boolean;
}

interface Board {
  span: PeriodView;
  rows: ResultRow[];
  stars: ResultStar[] | null;
  members: Map<string, MembershipDocument>;
}

/** The rights a reader has on somebody's breakdown and the files. */
const EXPORT = 'gamification:export' as const;

/**
 * **The leaderboard, past and present** (R7; UI-300 to UI-304, 2026-12-17): any week, month or year of the KPM since its
 * points began, at most `LEADERBOARD.HISTORY_MONTHS` back.
 *
 * - *Berjalan* and *Sementara* are the ledger, summed now. **_Final_ is a stored result** (`leaderboardResults`), the
 *   ranking as it stood at 00.05 on the final day.
 * - **No job writes it** (ADR-0281: the API runs none). The first read after that moment does, from the ledger **as of**
 *   that moment: a row written later, or withdrawn later, is told by its own times and changes nothing. So it is the same
 *   result whether the first read comes a minute or a month after, and a day nobody opened is never missed.
 * - **Who is ranked**: everybody with points, left or not — never the KPM's Owner, an Admin, its staff or a test account.
 */
@Injectable()
export class LeaderboardService {
  constructor(
    private readonly points: PointsLedger,
    private readonly ledger: PointLedgerRepository,
    private readonly results: LeaderboardResultRepository,
    private readonly settlements: PointSettlementRepository,
    private readonly memberships: MembershipRepository,
    private readonly gamification: GamificationService,
    @InjectModel(Kpm.name) private readonly kpms: Model<Kpm>,
    private readonly tenantDay: TenantDay,
    private readonly clock: Clock,
  ) {}

  /** `GET /gamification/leaderboard`. */
  async leaderboard(ctx: RequestContext, query: PeriodQuery) {
    const { today } = await this.tenantDay.for(ctx);
    const startedOn = await this.startedOn(ctx);
    const board = await this.boardOf(ctx, query, startedOn);
    const { span, rows, members } = board;
    const meAt = ctx.membershipId ? rows.findIndex((r) => r.membershipId === ctx.membershipId) : -1;
    const shown = rows.slice(0, LEADERBOARD.LIST);
    const around = meAt < 0 ? [] : rows.slice(Math.max(0, meAt - 1), meAt + 2);
    const view = await this.viewer(ctx, span, members, [...shown, ...around]);
    const before = periodOf(span.period, addDays(span.from, -1));
    const oldest = periodOf(span.period, monthsBack(today, LEADERBOARD.HISTORY_MONTHS));
    const after = addDays(span.to, 1);
    return {
      ...span,
      today,
      startedOn,
      previous: span.status !== 'empty' && before.from >= oldest.from ? before.from : null,
      next: after <= today ? after : null,
      /** Whose breakdown the reader may open, and whether the files are theirs to take. */
      breakdown: can(ctx, EXPORT) ? 'all' as const : 'own' as const,
      canExport: can(ctx, EXPORT),
      rows: shown.map(view),
      me: meAt < 0 ? null : view(rows[meAt]),
      around: around.map(view),
    };
  }

  /** `GET /gamification/leaderboard/breakdown` (UI-302): one person's points by action; their own unless the reader may all. */
  async breakdown(ctx: RequestContext, query: PeriodQuery & { membershipId: string }) {
    if (query.membershipId !== ctx.membershipId && !can(ctx, EXPORT)) throw new PermissionDeniedException(EXPORT);
    const { span, rows, members } = await this.boardOf(ctx, query, await this.startedOn(ctx));
    const row = rows.find((r) => r.membershipId === query.membershipId);
    if (!row) throw new NotFoundException('Member');
    const view = await this.viewer(ctx, span, members, [row]);
    return { ...span, person: view(row), lines: linesOf(row) };
  }

  /** *Bintang KPM* of a month (UI-304): frozen with it; the running month's own route adds *Naik tier*. */
  async stars(ctx: RequestContext, month: string) {
    const board = await this.boardOf(ctx, { period: 'month', on: `${month}-01` }, await this.startedOn(ctx));
    return { ...board.span, month, recognitions: await this.starViews(ctx, board) };
  }

  /**
   * `GET /gamification/leaderboard/champions` (UI-303): last month's first three for the Overview — `final` from the final
   * day to the `CHAMPIONS_UNTIL_DAY`th, `provisional` before it, `null` otherwise or when nobody earned a point.
   */
  async champions(ctx: RequestContext) {
    const { today } = await this.tenantDay.for(ctx);
    if (Number(today.slice(8)) > LEADERBOARD.CHAMPIONS_UNTIL_DAY) return { champions: null };
    const startedOn = await this.startedOn(ctx);
    const { span, rows, members } = await this.boardOf(ctx, { period: 'month', on: addDays(`${today.slice(0, 7)}-01`, -1) }, startedOn);
    if (span.status === 'empty' || rows.length === 0) return { champions: null };
    const top = rows.slice(0, LEADERBOARD.PODIUM);
    return { champions: { ...span, rows: top.map(await this.viewer(ctx, span, members, top)) } };
  }

  /** Everything a file prints (UI-303): every place, every line, and the month's stars when asked for. */
  async sheet(ctx: RequestContext, query: PeriodQuery & { stars: boolean }) {
    if (!can(ctx, EXPORT)) throw new PermissionDeniedException(EXPORT);
    const board = await this.boardOf(ctx, query, await this.startedOn(ctx));
    if (board.span.status === 'empty' || board.rows.length === 0) throw new NotFoundException('Leaderboard');
    const view = await this.viewer(ctx, board.span, board.members, board.rows);
    const kpm = await this.kpms.findOne({ _id: ctx.kpmId, deletedAt: null }).select('code branchName').lean().exec();
    return {
      span: board.span,
      kpmName: kpm ? [`KPM ${kpm.code}`, kpm.branchName].filter(Boolean).join(' · ') : 'KPM',
      rows: board.rows.map((r) => ({ ...view(r), lines: linesOf(r) })),
      stars: query.stars && board.span.period === 'month' ? await this.starViews(ctx, board) : null,
    };
  }

  // ---------------------------------------------------------------- internals

  /** The first office day this KPM's points count from on a leaderboard (Q4): the launch, or its own first point if later. */
  private async startedOn(ctx: RequestContext): Promise<LocalDate | null> {
    if (!ctx.kpmId) throw new NoMembershipException();
    await this.points.settleOffice(ctx);
    const [first] = await this.ledger.find(
      ctx, { voidedAt: null } as never, { sort: { localDate: 1 }, limit: 1, projection: { localDate: 1 } },
    );
    if (!first) return null;
    return first.localDate > LEADERBOARD.STARTED_ON ? first.localDate : LEADERBOARD.STARTED_ON;
  }

  private async boardOf(ctx: RequestContext, query: PeriodQuery, startedOn: LocalDate | null): Promise<Board> {
    const { today, timezone } = await this.tenantDay.for(ctx);
    const period = query.period ?? 'month';
    const asked = query.on && query.on < today ? query.on : today;
    const oldest = monthsBack(today, LEADERBOARD.HISTORY_MONTHS);
    const span = periodOf(period, asked < oldest ? oldest : asked);
    const finalOn = finalDayOf(span);
    const finalAt = new Date(this.clock.startOfLocalDay(timezone, finalOn).getTime() + LEADERBOARD.FINAL_MINUTE * 60_000);
    const status = periodStatus(span, today, this.clock.now(), finalAt);
    const members = await this.members(ctx);
    // A period still running is never *empty*: its points are on their way.
    if (status !== 'running' && (startedOn === null || span.to < startedOn)) {
      return { span: { ...span, status: 'empty', finalOn }, rows: [], stars: null, members };
    }
    const view: PeriodView = { ...span, status, finalOn };
    if (status !== 'final') return { span: view, rows: await this.standings(ctx, span, members, null), stars: null, members };
    const result = await this.finalOf(ctx, span, finalAt, members);
    return { span: view, rows: result.rows, stars: result.stars, members };
  }

  /** The stored result, written now if this is the first read since it was final. A read-only support session writes nothing. */
  private async finalOf(ctx: RequestContext, span: PeriodSpan, finalAt: Date, members: Map<string, MembershipDocument>) {
    const key = { period: span.period, from: span.from };
    const stored = await this.results.findOne(ctx, key);
    if (stored) return { rows: stored.rows, stars: stored.stars };
    // An office whose points were first read after the final moment has no row older than it: its ledger is taken whole.
    const settled = await this.settlements.findOne(ctx, { year: Number(span.to.slice(0, 4)) });
    const asOf = settled?.backfilledAt && settled.backfilledAt < finalAt ? finalAt : null;
    const rows = await this.standings(ctx, span, members, asOf);
    const stars = span.period !== 'month' ? [] : (await this.gamification.starsBetween(ctx, span.from, span.to))
      .map((s) => ({ code: s.code, value: s.value, membershipId: s.winner?.membershipId ?? null }));
    if (ctx.impersonationReadOnly) return { rows, stars };
    const saved = await this.results.writeOnce(ctx, key, { to: span.to, finalAt, rows, stars });
    return { rows: saved.rows, stars: saved.stars };
  }

  /** The ranking from the ledger — now, or as it stood at `asOf`. */
  private async standings(
    ctx: RequestContext, span: PeriodSpan, members: Map<string, MembershipDocument>, asOf: Date | null,
  ): Promise<ResultRow[]> {
    const groups = await this.ledger.aggregate(ctx, [
      {
        $match: {
          localDate: { $gte: span.from, $lte: span.to },
          ...(asOf ? { earnedAt: { $lt: asOf }, $or: [{ voidedAt: null }, { voidedAt: { $gte: asOf } }] } : { voidedAt: null }),
        },
      },
      {
        $group: {
          _id: { m: '$membershipId', s: '$source' }, count: { $sum: 1 }, points: { $sum: '$points' },
          last: { $max: { day: '$localDate', at: '$earnedAt' } },
        },
      },
    ]) as { _id: { m: string; s: PointSource }; count: number; points: number; last: { day: string; at: Date } }[];
    const unranked = await this.unranked(ctx, members);
    const people = new Map<string, { membershipId: string; points: number; closings: number; recruits: number; reachedOn: string; reachedAt: number; sources: ResultRow['sources'] }>();
    for (const g of groups) {
      if (!members.has(g._id.m) || unranked.has(g._id.m)) continue;
      const p = people.get(g._id.m)
        ?? { membershipId: g._id.m, points: 0, closings: 0, recruits: 0, reachedOn: '', reachedAt: 0, sources: [] };
      p.points += g.points;
      if (g._id.s === 'closing') p.closings = g.count;
      if (g._id.s === 'recruit') p.recruits = g.count;
      const at = g.last.at.getTime();
      if (g.last.day > p.reachedOn || (g.last.day === p.reachedOn && at > p.reachedAt)) { p.reachedOn = g.last.day; p.reachedAt = at; }
      p.sources.push({ source: g._id.s, count: g.count, points: g.points });
      people.set(g._id.m, p);
    }
    return rankStandings([...people.values()].filter((p) => p.points > 0)).map((p) => ({
      membershipId: p.membershipId, rank: p.rank, points: p.points, closings: p.closings, recruits: p.recruits, tie: p.tie,
      sources: p.sources,
    }));
  }

  /** Everybody who is or was a member: no test account, no staff. */
  private async members(ctx: RequestContext): Promise<Map<string, MembershipDocument>> {
    const rows = await this.memberships.find(
      ctx, withoutTestAccounts({ status: { $in: ['active', 'removed'] } }) as FilterQuery<MembershipDocument>,
      { projection: { userId: 1, orgLevelCode: 1, role: 1, status: 1, adminAccess: 1 } },
    );
    return new Map(rows.map((m) => [String(m._id), m]));
  }

  /** The KPM's owners and admins (Q2), when they are not ranked. */
  private async unranked(ctx: RequestContext, members: Map<string, MembershipDocument>): Promise<Set<string>> {
    if (LEADERBOARD.STAFF_RANKED) return new Set();
    const kpm = await this.kpms.findOne({ _id: ctx.kpmId, deletedAt: null }).select('owners').lean().exec();
    const owners = new Set(ownerUserIdsOf(kpm));
    return new Set([...members].filter(([, m]) => owners.has(m.userId) || m.adminAccess?.isKpmAdmin === true).map(([id]) => id));
  }

  private async viewer(
    ctx: RequestContext, span: PeriodView, members: Map<string, MembershipDocument>, rows: readonly ResultRow[],
  ): Promise<(row: ResultRow) => LeaderboardRowView> {
    const people = await this.gamification.named(ctx, [...members.values()], rows.map((r) => r.membershipId));
    return (r) => ({
      ...(people.get(r.membershipId) ?? { membershipId: r.membershipId, name: '', rungCode: '', leader: false, photoUrl: null }),
      rank: r.rank, points: r.points, closings: r.closings, recruits: r.recruits, tie: r.tie,
      active: members.get(r.membershipId)?.status === 'active',
      tier: span.period === 'year' ? tierOf(r.points).name : null,
      me: r.membershipId === ctx.membershipId,
    });
  }

  private async starViews(ctx: RequestContext, board: Board): Promise<StarView[]> {
    if (board.span.status === 'empty') return [];
    if (!board.stars) return this.gamification.starsBetween(ctx, board.span.from, board.span.to);
    const ids = board.stars.map((s) => s.membershipId).filter((id): id is string => id !== null);
    const people = await this.gamification.named(ctx, [...board.members.values()], ids);
    return board.stars.map((s) => ({ code: s.code, value: s.value, winner: s.membershipId ? people.get(s.membershipId) ?? null : null }));
  }
}

/** Each action with points, in *Cara*'s order, adding up to the total. */
function linesOf(row: ResultRow) {
  return POINT_SOURCES.flatMap((source) => {
    const at = row.sources.find((s) => s.source === source);
    return at ? [{ source, count: at.count, each: POINT_RULES.find((r) => r.source === source)!.points, points: at.points }] : [];
  });
}

/** The first day of the month `months` before `day`'s. */
function monthsBack(day: LocalDate, months: number): LocalDate {
  const at = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 - months;
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}-01`;
}
