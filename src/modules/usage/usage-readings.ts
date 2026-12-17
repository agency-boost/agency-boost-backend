import { Injectable } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import type { LocalDate } from '@/common/time/local-day';
import { USAGE } from '@/domain/constants/usage';
import { powerUserWindow, usageOf, type UsageReading } from '@/domain/metrics/usage';
import { ActivityReadings } from '@/modules/activity/activity-readings';
import { OwnActions } from './own-actions';

/**
 * **Each person's use of AgencyBoost** — the one reading every page that says *Pakai*, *terakhir pakai* or *Power user*
 * asks: the KPM Overview, Advanced analytics, the KPM report, the platform's console and its member pages.
 *
 * - ***Pakai*** is **any action of the person's own** (R1, 2026-12-17; UI-301; `OwnActions`). It was a saved activity day
 *   alone until then.
 * - ***Power user ★*** stays **activity days**: at least 10 of the last 30 (R5), whoever saved them.
 * - **`today` is the office's** (`TenantDay`, invariant §9); `period` is a range of office days, inclusive.
 * - Every id asked about gets an entry, *Belum pernah* where nothing was ever done. Test accounts are the caller's to
 *   leave out, as every list of members is.
 */
@Injectable()
export class UsageReadings {
  constructor(
    private readonly activity: ActivityReadings,
    private readonly own: OwnActions,
  ) {}

  /** Each person's latest day with an action of their own, up to `to`. */
  lastUsedOnMany(
    ctx: RequestContext, membershipIds: readonly string[], day: { to: LocalDate; timezone: string },
  ): Promise<Map<string, LocalDate>> {
    return this.own.latestOn(ctx, membershipIds, day);
  }

  async usageOf(
    ctx: RequestContext,
    membershipIds: readonly string[],
    { today, timezone }: { today: LocalDate; timezone: string },
    period?: { from: LocalDate; to: LocalDate },
    /** Read every month before too, for *Dulu power user* (UI-304): the KPM Overview's section alone asks. */
    { powerHistory = false }: { powerHistory?: boolean } = {},
  ): Promise<Map<string, UsageReading>> {
    const ids = [...new Set(membershipIds)];
    if (ids.length === 0) return new Map();
    // A period that runs to today holds an action exactly when the latest one is in it; one that ended needs its own.
    const ended = period !== undefined && period.to < today;
    const window = powerUserWindow(today);
    const history = powerHistory ? this.activity.powerDaysOf(ctx, ids, window, USAGE.POWER_USER_MIN_DAYS) : null;
    const [last, days, past, inPeriod] = await Promise.all([
      this.own.latestOn(ctx, ids, { to: today, timezone }, history?.then((h) => h.lastEntered)),
      history ? null : this.activity.daysSavedIn(ctx, ids, window),
      history?.then((h) => h.power) ?? null,
      ended ? this.own.latestOn(ctx, ids, { to: period.to, timezone }) : Promise.resolve(null),
    ]);
    const latestInPeriod = inPeriod ?? last;
    return new Map(ids.map((id) => [id, usageOf({
      lastUsedOn: last.get(id) ?? null,
      daysLoggedLast30: days?.get(id) ?? past?.get(id)?.inWindow ?? 0,
      ...(past ? { powerUserLastMonth: past.get(id)?.lastMonth ?? null } : {}),
      usedInPeriod: period === undefined ? null : (latestInPeriod.get(id) ?? '') >= period.from,
    }, today)]));
  }
}
