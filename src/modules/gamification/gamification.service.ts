import { Injectable } from '@nestjs/common';
import { isValidObjectId, type FilterQuery } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { NoMembershipException } from '@/common/errors/domain.exception';
import { addDays, endOfMonth, type LocalDate } from '@/common/time/local-day';
import {
  GAMIFICATION_ACTIVITY, LEADERBOARD, POINT_RULES, RECOGNITIONS, STREAK, TIERS, type FlameBand, type LeaderboardPeriod,
  type PointSource, type Recognition, type StreakState, type TierCode,
} from '@/domain/constants';
import { currentStreak, flameBand, hoursLeftToday, longestRun, streakOf } from '@/domain/metrics/streak';
import { nextTierOf, tierOf, tierProgress, tierRank } from '@/domain/metrics/tiers';
import { ActivityLogRepository } from '@/modules/activity/activity-log.repository';
import type { ActivityLogDocument } from '@/modules/activity/activity-log.schema';
import { CoachingSessionRepository } from '@/modules/coaching/coaching-session.repository';
import type { CoachingSessionDocument } from '@/modules/coaching/coaching-session.schema';
import { EventRepository } from '@/modules/events/event.repository';
import type { EventDocument } from '@/modules/events/event.schema';
import { LeadRepository } from '@/modules/leads/lead.repository';
import type { LeadDocument } from '@/modules/leads/lead.schema';
import { countedMembers } from '@/modules/org/counted-members';
import { MemberNames } from '@/modules/org/member-names.service';
import { MembershipRepository } from '@/modules/org/membership.repository';
import type { MembershipDocument } from '@/modules/org/membership.schema';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { TrainingModuleRepository } from '@/modules/training/training.repository';
import type { TrainingModuleDocument } from '@/modules/training/training-module.schema';
import type { PointEntryDocument } from './point-entry.schema';
import { PointAccountRepository, PointLedgerRepository } from './point-ledger.repository';
import { PointsLedger } from './points-ledger.service';

/** A tier, as every screen names it. */
export interface TierView { code: TierCode; name: string; min: number }

/** The strip (R4), one component on Home and Pencapaian. */
export interface StreakStripView {
  state: StreakState;
  current: number;
  record: number;
  loggedToday: boolean;
  flame: FlameBand;
  /** `at_risk` only: whole hours to the office's midnight (*sisa {h} jam*). */
  hoursLeft: number | null;
}

/** `GET /gamification/me` — the Poin card, the strip, the tier cards and the celebration owed. */
export interface MyPointsView {
  year: number;
  points: number;
  tier: TierView;
  next: TierView | null;
  toNext: number | null;
  percent: number;
  tiers: (TierView & { status: 'open' | 'current' | 'locked'; toReach: number | null })[];
  streak: StreakStripView;
  /** The full-screen *TIER BARU* once (R6): the highest tier reached this year and not yet celebrated; else `null`. */
  celebration: { tier: TierView; points: number; next: TierView | null; toNext: number | null } | null;
  bands: { band: FlameBand; from: number }[];
}

/** Somebody named on a list: NAME, their rung for the AB / AAB label, their photo. */
export interface PersonView {
  membershipId: string;
  name: string;
  rungCode: string;
  leader: boolean;
  photoUrl: string | null;
}

export interface LeaderboardRow extends PersonView { rank: number; points: number; me: boolean }

const STREAK_WINDOW_DAYS = 62;

/**
 * **The closings counted in `[from, to]`** (`KPM_STAR`'s *Closing terbanyak*; R5, R8; OD-533): the `closing` rows — the
 * office's upload, dated by it — not voided; the rows `recognitions` tallies for *Closing terbanyak* over the running
 * month. A member's own count reads it (`closingsThisMonth`), pinned equal to the tally by `tanya-boost.closings.int.spec`.
 */
function closingsDatedIn(from: LocalDate, to: LocalDate) {
  return { source: 'closing' as const, voidedAt: null, localDate: { $gte: from, $lte: to } };
}

/** Competition ranks over rows sorted best first: equal points share a rank (1, 2, 2, 4). */
function ranked<T extends { points: number }>(rows: readonly T[]): (T & { rank: number })[] {
  let rank = 0;
  return rows.map((row, i) => {
    if (i === 0 || rows[i - 1].points !== row.points) rank = i + 1;
    return { ...row, rank };
  });
}

/**
 * **Gamification's reads** (P19.35-T1 to T3; ADR-0294; the 24 Nov brief R4–R8; UI-241, UI-242, UI-243): the Poin card
 * and the strip, *Riwayat*, *Cara*, the Streak sheet, the leaderboard, *Bintang KPM* and *Naik tier* — and the
 * celebration seen. The same answers Home will draw (19.36).
 *
 * **Who is counted** (ADR-0267 §1, ADR-0291 §4): every list — the leaderboard, *Tim saya*, *KPM*, *Bintang KPM*, *Naik
 * tier* — reads the office's counted members (`countedMembers`): never a test account, never a KPM's staff admin, never
 * somebody pending or gone. A member's own points are theirs whatever they are.
 */
@Injectable()
export class GamificationService {
  constructor(
    private readonly points: PointsLedger,
    private readonly ledger: PointLedgerRepository,
    private readonly accounts: PointAccountRepository,
    private readonly logs: ActivityLogRepository,
    private readonly memberships: MembershipRepository,
    private readonly names: MemberNames,
    private readonly leads: LeadRepository,
    private readonly events: EventRepository,
    private readonly modules: TrainingModuleRepository,
    private readonly sessions: CoachingSessionRepository,
    private readonly tenantDay: TenantDay,
    private readonly clock: Clock,
  ) {}

  // ---------------------------------------------------------------- the reader's own

  /** `GET /gamification/me` (UI-240, UI-241; R4, R6). */
  async me(ctx: RequestContext): Promise<MyPointsView> {
    const me = this.requireMember(ctx);
    await this.points.settleMine(ctx);
    const { today, timezone } = await this.tenantDay.for(ctx);
    const year = Number(today.slice(0, 4));
    const [points, logged, account] = await Promise.all([
      this.yearPoints(ctx, me, year, today),
      this.loggedDays(ctx, [me], undefined, today).then((m) => m.get(me) ?? new Set<LocalDate>()),
      this.accounts.findOne(ctx, { membershipId: me, year }),
    ]);
    const tier = tierOf(points);
    const next = nextTierOf(points);
    const { toNext, percent } = tierProgress(points);
    const reading = streakOf(logged, today);
    const celebrate = tierRank(tier.code) > 0 && tierRank(tier.code) > tierRank(account?.celebratedTier ?? null);
    return {
      year,
      points,
      tier: { ...tier },
      next: next ? { ...next } : null,
      toNext,
      percent,
      tiers: TIERS.map((t) => ({
        ...t,
        status: t.code === tier.code ? 'current' : tierRank(t.code) < tierRank(tier.code) ? 'open' : 'locked',
        toReach: tierRank(t.code) > tierRank(tier.code) ? t.min - points : null,
      })),
      streak: {
        ...reading,
        hoursLeft: reading.state === 'at_risk' ? hoursLeftToday(this.clock.now(), timezone) : null,
      },
      celebration: celebrate ? { tier: { ...tier }, points, next: next ? { ...next } : null, toNext } : null,
      bands: STREAK.FLAME_BANDS.map((b) => ({ ...b })),
    };
  }

  /** `POST /gamification/me/celebration` — the celebration of `tier` was shown (R6: once). Never lowers what was seen. */
  async acknowledge(ctx: RequestContext, body: { tier: string }): Promise<{ celebratedTier: TierCode | null }> {
    const me = this.requireMember(ctx);
    const { today } = await this.tenantDay.for(ctx);
    const year = Number(today.slice(0, 4));
    const tier = body.tier as TierCode;
    const account = await this.accounts.findOne(ctx, { membershipId: me, year });
    if (tierRank(tier) <= tierRank(account?.celebratedTier ?? null)) return { celebratedTier: account?.celebratedTier ?? null };
    const saved = await this.accounts.upsertOne(
      ctx, { membershipId: me, year }, { $set: { celebratedTier: tier, celebratedAt: this.clock.now() } },
    );
    return { celebratedTier: saved.celebratedTier };
  }

  /** `GET /gamification/me/history` — *Riwayat* (UI-241): points per day, newest first, with the day's total. */
  async history(ctx: RequestContext, query: { before?: string }) {
    const me = this.requireMember(ctx);
    await this.points.settleMine(ctx);
    const { today } = await this.tenantDay.for(ctx);
    const before = query.before && query.before <= addDays(today, 1) ? query.before : addDays(today, 1);
    const days = await this.ledger.aggregate(ctx, [
      { $match: { membershipId: me, voidedAt: null, localDate: { $lt: before } } },
      { $group: { _id: '$localDate', total: { $sum: '$points' } } },
      { $sort: { _id: -1 } },
      { $limit: 15 },
    ]) as { _id: string; total: number }[];
    const page = days.slice(0, 14);
    const rows = page.length === 0 ? [] : await this.ledger.find(
      ctx, { membershipId: me, voidedAt: null, localDate: { $in: page.map((d) => d._id) } } as FilterQuery<PointEntryDocument>,
      { sort: { localDate: -1, earnedAt: 1 } },
    );
    const subjects = await this.subjectsOf(ctx, rows);
    return {
      days: page.map((day) => {
        const grouped = new Map<string, { source: PointSource; detail: string | null; subject: string | null; count: number; points: number }>();
        for (const row of rows.filter((r) => r.localDate === day._id)) {
          const subject = subjects.get(`${row.source}:${row.refId ?? ''}`) ?? null;
          const key = `${row.source}|${row.detail ?? ''}|${row.refId ?? ''}`;
          const at = grouped.get(key) ?? { source: row.source, detail: row.source === 'coaching' ? row.detail : null, subject, count: 0, points: 0 };
          at.count += 1;
          at.points += row.points;
          grouped.set(key, at);
        }
        return { date: day._id, total: day.total, rows: [...grouped.values()] };
      }),
      nextBefore: days.length > 14 ? page[page.length - 1]._id : null,
    };
  }

  /** `GET /gamification/me/rules` — *Cara* (UI-241): each source, its points, and the reader's count this year. */
  async rules(ctx: RequestContext) {
    const me = this.requireMember(ctx);
    await this.points.settleMine(ctx);
    const { today } = await this.tenantDay.for(ctx);
    const year = Number(today.slice(0, 4));
    const totals = await this.ledger.aggregate(ctx, [
      { $match: { membershipId: me, voidedAt: null, year, localDate: { $lte: today } } },
      { $group: { _id: '$source', count: { $sum: 1 }, points: { $sum: '$points' } } },
    ]) as { _id: PointSource; count: number; points: number }[];
    const by = new Map(totals.map((t) => [t._id, t]));
    return {
      year,
      rules: POINT_RULES.map((rule) => ({
        source: rule.source, points: rule.points, per: rule.per,
        count: by.get(rule.source)?.count ?? 0, earned: by.get(rule.source)?.points ?? 0,
      })),
    };
  }

  /**
   * **The reader's closings this month** — *Bintang KPM*'s *Closing terbanyak* value (`KPM_STAR`), for one member (R5,
   * R8; OD-533): their `closing` rows dated in the office's running month, the 1st to today, voided rows left out. Each
   * is a policy the office's production upload — or its correction — named (`POLICY_COUNT`), dated by that upload; a
   * *Submission polis* logged is never one. What *Riwayat* lists as *Closing (dari unggahan KPM)*, and what Tanya Boost
   * answers as *closing bulan ini* (the browser walk of 19.32–19.41, finding 1). Read after the reader's ledger is settled,
   * so *Riwayat*, *Bintang KPM* and Tanya Boost never disagree.
   */
  async closingsThisMonth(ctx: RequestContext): Promise<{ month: string; count: number }> {
    const me = this.requireMember(ctx);
    await this.points.settleMine(ctx);
    const { today } = await this.tenantDay.for(ctx);
    const month = today.slice(0, 7);
    const count = await this.ledger.count(ctx, {
      membershipId: me, ...closingsDatedIn(`${month}-01`, today),
    } as FilterQuery<PointEntryDocument>);
    return { month, count };
  }

  // ---------------------------------------------------------------- the Streak sheet

  /** `GET /gamification/streak` — the sheet (R4): *Saya* with its month, *Tim saya* for a leader, *KPM*. */
  async streak(ctx: RequestContext, query: { month?: string }) {
    const me = this.requireMember(ctx);
    const { today, timezone } = await this.tenantDay.for(ctx);
    const month = query.month ?? today.slice(0, 7);
    const [mine, downline, counted] = await Promise.all([
      this.loggedDays(ctx, [me], undefined, today).then((m) => m.get(me) ?? new Set<LocalDate>()),
      this.memberships.find(ctx, countedMembers({ ancestorIds: me }), { projection: { _id: 1 } }),
      this.countedMembers(ctx),
    ]);
    const reading = streakOf(mine, today);
    const first = `${month}-01`;
    const last = endOfMonth(first);
    const days: { date: LocalDate; state: 'logged' | 'missed' | 'today' | 'future' }[] = [];
    for (let day = first; day <= last; day = addDays(day, 1)) {
      days.push({
        date: day,
        state: mine.has(day) ? 'logged' : day > today ? 'future' : day === today ? 'today' : 'missed',
      });
    }
    const leads = ctx.membership?.hierarchyRole === 'ab' || ctx.membership?.hierarchyRole === 'aab' || downline.length > 0;
    const teamIds = downline.map((m) => String(m._id));
    const kpmIds = counted.map((m) => String(m._id));
    const streaks = await this.currentStreaks(ctx, [...new Set([...teamIds, ...kpmIds])], today);
    const people = await this.peopleOf(ctx, counted, [...new Set([...teamIds, ...kpmIds])]);
    const lineOf = (id: string) => {
      const s = streaks.get(id)!;
      return { ...people.get(id)!, current: s.current, loggedToday: s.loggedToday, state: s.state, flame: s.flame };
    };
    const team = teamIds.filter((id) => people.has(id)).map(lineOf)
      .sort((a, b) => Number(a.loggedToday) - Number(b.loggedToday) || b.current - a.current || a.name.localeCompare(b.name));
    const kpm = kpmIds.map(lineOf).filter((p) => p.current > 0)
      .sort((a, b) => b.current - a.current || a.name.localeCompare(b.name))
      .slice(0, STREAK.KPM_LIST);
    return {
      me: { ...reading, hoursLeft: reading.state === 'at_risk' ? hoursLeftToday(this.clock.now(), timezone) : null },
      month,
      days,
      bands: STREAK.FLAME_BANDS.map((b) => ({ ...b })),
      team: leads ? { safeToday: team.filter((p) => p.loggedToday).length, total: team.length, people: team } : null,
      kpm,
    };
  }

  // ---------------------------------------------------------------- the office

  /** `GET /gamification/leaderboard` (R7; UI-242): the office's month or week, the reader's row always given. */
  async leaderboard(ctx: RequestContext, query: { period?: LeaderboardPeriod }) {
    if (!ctx.kpmId) throw new NoMembershipException();
    await this.points.settleOffice(ctx);
    const period = query.period ?? 'month';
    const { today, timezone } = await this.tenantDay.for(ctx);
    const from = period === 'month'
      ? `${today.slice(0, 7)}-01`
      : this.clock.localDateFor(timezone, this.clock.weekBounds(timezone).start);
    const to = period === 'month' ? endOfMonth(today) : addDays(from, 6);
    const [counted, sums] = await Promise.all([this.countedMembers(ctx), this.sumsBetween(ctx, from, today)]);
    const everyone = await this.peopleOf(ctx, counted, []);
    const rows = ranked(counted
      .map((m) => ({ id: String(m._id), points: sums.get(String(m._id)) ?? 0, name: everyone.get(String(m._id))?.name ?? '' }))
      .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name)));
    const meAt = ctx.membershipId ? rows.findIndex((r) => r.id === ctx.membershipId) : -1;
    const shown = rows.slice(0, LEADERBOARD.LIST);
    const around = meAt < 0 ? [] : rows.slice(Math.max(0, meAt - 1), meAt + 2);
    const pictured = await this.peopleOf(ctx, counted, [...shown, ...around].map((r) => r.id));
    const view = (r: (typeof rows)[number]): LeaderboardRow => ({
      ...pictured.get(r.id)!, rank: r.rank, points: r.points, me: r.id === ctx.membershipId,
    });
    return {
      period, from, to,
      rows: shown.map(view),
      me: meAt < 0 ? null : view(rows[meAt]),
      around: around.map(view),
    };
  }

  /** `GET /gamification/recognitions` — *Bintang KPM* and *Naik tier* for the running month (R8; UI-243). */
  async recognitions(ctx: RequestContext) {
    if (!ctx.kpmId) throw new NoMembershipException();
    await this.points.settleOffice(ctx);
    const { today } = await this.tenantDay.for(ctx);
    const month = today.slice(0, 7);
    const monthStart = `${month}-01`;
    const year = Number(today.slice(0, 4));
    const counted = await this.countedMembers(ctx);
    const ids = new Set(counted.map((m) => String(m._id)));
    const [bySource, monthPoints, recruitTalks, logged, yearNow, yearBefore] = await Promise.all([
      this.ledger.aggregate(ctx, [
        { $match: { voidedAt: null, localDate: { $gte: monthStart, $lte: today }, source: { $in: ['closing', 'recruit', 'coaching', 'sales_meeting'] } } },
        { $group: { _id: { m: '$membershipId', s: '$source', d: '$detail' }, n: { $sum: 1 } } },
      ]) as Promise<{ _id: { m: string; s: PointSource; d: string | null }; n: number }[]>,
      this.sumsBetween(ctx, monthStart, today),
      this.logs.aggregate(ctx, [
        { $match: { localDate: { $gte: monthStart, $lte: today } } },
        { $unwind: '$entries' },
        { $match: { 'entries.activityTypeCode': GAMIFICATION_ACTIVITY.RECRUIT_PRESENTATION_CODE } },
        { $group: { _id: '$membershipId', n: { $sum: '$entries.count' } } },
      ]) as Promise<{ _id: string; n: number }[]>,
      this.loggedDays(ctx, undefined, monthStart, today),
      this.sumsBetween(ctx, `${year}-01-01`, today),
      month.endsWith('-01') ? Promise.resolve(new Map<string, number>()) : this.sumsBetween(ctx, `${year}-01-01`, addDays(monthStart, -1)),
    ]);
    const tally = (pick: (row: { s: PointSource; d: string | null }) => boolean) => {
      const out = new Map<string, number>();
      for (const row of bySource) if (pick(row._id)) out.set(row._id.m, (out.get(row._id.m) ?? 0) + row.n);
      return out;
    };
    const values: Record<Recognition, Map<string, number>> = {
      MOST_CLOSINGS: tally((r) => r.s === 'closing'),
      MOST_PRESENTATIONS: tally((r) => r.s === 'sales_meeting'),
      MOST_RECRUITS: tally((r) => r.s === 'recruit'),
      MOST_RECRUIT_PRESENTATIONS: new Map(recruitTalks.map((r) => [r._id, r.n])),
      BEST_COACH: tally((r) => r.s === 'coaching' && r.d === 'held'),
      LONGEST_STREAK: new Map([...logged].map(([m, days]) => [m, longestRun(days, { from: monthStart, to: today })])),
    };
    const everyone = await this.peopleOf(ctx, counted, []);
    const winners = RECOGNITIONS.map((code) => {
      const best = [...values[code]]
        .filter(([m, v]) => ids.has(m) && v > 0)
        .sort(([a, va], [b, vb]) => vb - va
          || (monthPoints.get(b) ?? 0) - (monthPoints.get(a) ?? 0)
          || (everyone.get(a)?.name ?? '').localeCompare(everyone.get(b)?.name ?? ''))[0];
      return { code, value: best ? best[1] : 0, winnerId: best ? best[0] : null };
    });
    const raised = [...ids]
      .map((m) => ({ m, now: tierOf(yearNow.get(m) ?? 0), before: tierOf(yearBefore.get(m) ?? 0) }))
      .filter((r) => tierRank(r.now.code) > tierRank(r.before.code))
      .sort((a, b) => tierRank(b.now.code) - tierRank(a.now.code)
        || (everyone.get(a.m)?.name ?? '').localeCompare(everyone.get(b.m)?.name ?? ''));
    const pictured = await this.peopleOf(ctx, counted, [
      ...winners.map((w) => w.winnerId).filter((id): id is string => id !== null), ...raised.map((r) => r.m),
    ]);
    return {
      month,
      recognitions: winners.map((w) => ({
        code: w.code, value: w.value, winner: w.winnerId ? pictured.get(w.winnerId)! : null,
      })),
      naikTier: {
        total: raised.length,
        people: raised.map((r) => ({ ...pictured.get(r.m)!, tier: { ...r.now } })),
      },
    };
  }

  // ---------------------------------------------------------------- internals

  private requireMember(ctx: RequestContext): string {
    if (!ctx.membershipId || !ctx.kpmId) throw new NoMembershipException();
    return ctx.membershipId;
  }

  /** The office's counted members (`COUNTED_MEMBER`): no test account, no staff admin, nobody pending or gone. */
  private countedMembers(ctx: RequestContext): Promise<MembershipDocument[]> {
    return this.memberships.find(ctx, countedMembers({}), { projection: { userId: 1, orgLevelCode: 1, role: 1 } });
  }

  /** Each member's points dated in `[from, to]`, voided rows left out. */
  private async sumsBetween(ctx: RequestContext, from: LocalDate, to: LocalDate): Promise<Map<string, number>> {
    const rows = await this.ledger.aggregate(ctx, [
      { $match: { voidedAt: null, localDate: { $gte: from, $lte: to } } },
      { $group: { _id: '$membershipId', points: { $sum: '$points' } } },
    ]) as { _id: string; points: number }[];
    return new Map(rows.map((r) => [r._id, r.points]));
  }

  /** **`POINTS_YEAR`**: a member's points of the calendar year, to today (R6). */
  private async yearPoints(ctx: RequestContext, me: string, year: number, today: LocalDate): Promise<number> {
    const [row] = await this.ledger.aggregate(ctx, [
      { $match: { membershipId: me, voidedAt: null, year, localDate: { $lte: today } } },
      { $group: { _id: null, points: { $sum: '$points' } } },
    ]) as { points: number }[];
    return row?.points ?? 0;
  }

  /** The office days with ≥ 1 activity, per member — every member's when `members` is omitted — in `[from, to]`. */
  private async loggedDays(
    ctx: RequestContext, members: readonly string[] | undefined, from: LocalDate | undefined, to: LocalDate,
  ): Promise<Map<string, Set<LocalDate>>> {
    const rows = await this.logs.find(ctx, {
      ...(members ? { membershipId: { $in: members } } : {}),
      totalCount: { $gte: 1 },
      localDate: from ? { $gte: from, $lte: to } : { $lte: to },
    } as FilterQuery<ActivityLogDocument>, { projection: { membershipId: 1, localDate: 1 } });
    const out = new Map<string, Set<LocalDate>>();
    for (const row of rows) {
      const days = out.get(row.membershipId) ?? new Set<LocalDate>();
      days.add(row.localDate);
      out.set(row.membershipId, days);
    }
    return out;
  }

  /**
   * Each member's current streak (R4), read in widening windows: a run that reaches a window's first day is read
   * further back, so a long streak is never cut short by the window. Broken: no streak now, and a log some day before.
   */
  private async currentStreaks(ctx: RequestContext, ids: readonly string[], today: LocalDate) {
    const out = new Map<string, { current: number; loggedToday: boolean; state: StreakState; flame: FlameBand }>();
    let pending = [...ids];
    let span = STREAK_WINDOW_DAYS;
    const days = new Map<string, Set<LocalDate>>();
    while (pending.length > 0) {
      const from = addDays(today, -span + 1);
      const read = await this.loggedDays(ctx, pending, from, today);
      const next: string[] = [];
      for (const id of pending) {
        const set = read.get(id) ?? new Set<LocalDate>();
        days.set(id, set);
        const { current, loggedToday } = currentStreak(set, today);
        const reachesStart = current > 0 && set.has(from) && addDays(loggedToday ? today : addDays(today, -1), -current + 1) <= from;
        if (reachesStart && span < 366 * 8) next.push(id);
        else out.set(id, { current, loggedToday, state: loggedToday ? 'safe' : current > 0 ? 'at_risk' : 'none', flame: flameBand(current) });
      }
      pending = next;
      span *= 2;
    }
    // No streak now: broken if they logged any day before, else none.
    const zero = [...out].filter(([, s]) => s.current === 0).map(([id]) => id);
    if (zero.length > 0) {
      const ever = await this.logs.aggregate(ctx, [
        { $match: { membershipId: { $in: zero }, totalCount: { $gte: 1 }, localDate: { $lt: today } } },
        { $group: { _id: '$membershipId' } },
      ]) as { _id: string }[];
      for (const { _id } of ever) {
        const s = out.get(_id)!;
        if (!s.loggedToday) out.set(_id, { ...s, state: 'broken', flame: flameBand(0, true) });
      }
    }
    return out;
  }

  /** NAME, rung and — for `pictured` — the photo of counted members; everybody's name when `pictured` is empty. */
  private async peopleOf(
    ctx: RequestContext, counted: readonly MembershipDocument[], pictured: readonly string[],
  ): Promise<Map<string, PersonView>> {
    const byId = new Map(counted.map((m) => [String(m._id), m]));
    const ids = pictured.length > 0 ? [...new Set(pictured)].filter((id) => byId.has(id)) : [...byId.keys()];
    const people = pictured.length > 0
      ? await this.names.pictured(ctx, ids)
      : new Map([...(await this.names.people(ctx, ids))].map(([id, p]) => [id, { ...p, photoUrl: null }]));
    const out = new Map<string, PersonView>();
    for (const id of ids) {
      const m = byId.get(id)!;
      out.set(id, {
        membershipId: id,
        name: people.get(id)?.name ?? '',
        rungCode: m.orgLevelCode,
        leader: m.role === 'ab' || m.role === 'aab',
        photoUrl: people.get(id)?.photoUrl ?? null,
      });
    }
    return out;
  }

  /** *Riwayat*'s names, read now from what each row was for: never copied into the ledger. */
  private async subjectsOf(ctx: RequestContext, rows: readonly PointEntryDocument[]): Promise<Map<string, string>> {
    const refs = (source: PointSource) => [...new Set(rows.filter((r) => r.source === source && r.refId).map((r) => r.refId!))];
    const leadIds = refs('lead').filter((id) => isValidObjectId(id));
    const eventIds = refs('event_check_in').filter((id) => isValidObjectId(id));
    const moduleCodes = refs('training_module');
    const recruitIds = refs('recruit');
    const sessionRows = rows.filter((r) => r.source === 'coaching');
    const [leads, events, modules, recruits, sessions] = await Promise.all([
      leadIds.length ? this.leads.find(ctx, { _id: { $in: leadIds } } as FilterQuery<LeadDocument>, { projection: { name: 1 } }) : [],
      eventIds.length ? this.events.find(ctx, { _id: { $in: eventIds } } as FilterQuery<EventDocument>, { projection: { title: 1 } }) : [],
      moduleCodes.length ? this.modules.find(ctx, { code: { $in: moduleCodes } } as FilterQuery<TrainingModuleDocument>, { projection: { code: 1, title: 1 } }) : [],
      recruitIds.length ? this.names.byMembershipId(ctx, recruitIds) : new Map<string, string>(),
      sessionRows.length ? this.coachingCounterparts(ctx, sessionRows) : new Map<string, string>(),
    ]);
    const out = new Map<string, string>();
    for (const l of leads) out.set(`lead:${String(l._id)}`, l.name);
    for (const e of events) out.set(`event_check_in:${String(e._id)}`, e.title);
    for (const m of modules) out.set(`training_module:${m.code}`, m.title);
    for (const [id, name] of recruits) out.set(`recruit:${id}`, name);
    for (const [id, name] of sessions) out.set(`coaching:${id}`, name);
    return out;
  }

  /** The other side of each of the reader's sessions — the coachee of one they held, the coach of one they attended. */
  private async coachingCounterparts(ctx: RequestContext, rows: readonly PointEntryDocument[]): Promise<Map<string, string>> {
    const ids = [...new Set(rows.map((r) => r.refId).filter((id): id is string => Boolean(id) && isValidObjectId(id)))];
    const sessions = (await this.sessions.find(
      ctx, { _id: { $in: ids } } as FilterQuery<CoachingSessionDocument>, { projection: { coachMembershipId: 1, coacheeMembershipId: 1 } },
    )).map((s) => ({ id: String(s._id), coachMembershipId: s.coachMembershipId, coacheeMembershipId: s.coacheeMembershipId }));
    const names = await this.names.byMembershipId(ctx, sessions.map((s) => (s.coachMembershipId === ctx.membershipId ? s.coacheeMembershipId : s.coachMembershipId)));
    return new Map(sessions.map((s) => [s.id, names.get(s.coachMembershipId === ctx.membershipId ? s.coacheeMembershipId : s.coachMembershipId) ?? '']));
  }
}
