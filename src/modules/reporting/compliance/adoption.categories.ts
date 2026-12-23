import { Injectable } from '@nestjs/common';
import { Clock } from '@/common/clock/clock.port';
import { rollingWindow } from '@/common/time/local-day';
import { KPM_REPORTING, PERIOD } from '@/domain/constants';
import { loggedWithin } from '@/domain/metrics/activity-logged';
import { daysFrom } from '@/domain/metrics/usage';
import { CalendarReadings } from '@/modules/calendar/calendar-readings';
import { FnaCounts } from '@/modules/fna/fna-counts';
import { ProposalReadings } from '@/modules/proposals/proposal-readings';
import { DeviceReadings, type DeviceReading } from '@/modules/push/device-readings';
import type {
  ComplianceCategory, ComplianceCategoryKey, ComplianceCategoryRead, ComplianceCell, ComplianceScope,
} from './compliance-category';

/** The five cards of 17 December 2026. */
export const ADOPTION_CATEGORIES = ['homescreen', 'notif', 'calendar', 'proposal', 'fna'] as const satisfies readonly ComplianceCategoryKey[];
export type AdoptionCategoryKey = (typeof ADOPTION_CATEGORIES)[number];

type CellOf = (membershipId: string) => ComplianceCell;

/**
 * **Home screen, Notifikasi, Calendar, Proposal, Financial Needs Analysis** (the Compliance spec of 2026-12-17): five
 * cards of one item each, over **every member of the scope**. Each reads its facts through the module that owns them, in
 * at most two reads for any number of members.
 *
 * | Card | Done |
 * |---|---|
 * | `homescreen` | opened from the Home Screen icon in the last `HOMESCREEN_DAYS` days, on any device |
 * | `notif` | at least one working push subscription, now |
 * | `calendar` | added a Calendar item themselves in the last 30 days |
 * | `proposal` | made a Proposal PDF in the last 30 days |
 * | `fna` | saved a Financial Needs Analysis in the last 30 days |
 *
 * The last three counted *once, ever* until 23 December 2026 — the spec's Q1 launch choice, "switch to 30 days later";
 * the owner switched them, so every routine card counts the same 30 days (`ROLLING_30D`, today and the 29 before).
 * Somebody whose last one is older reads `lapsed`, with its day; `count` stays their total.
 *
 * A cell's `status` says why not, or what they did; `count` and `on` its number and day. *Belum pernah login* is the
 * person's own (`GET /kpm/overview`'s `signedIn`), not a status here. No §3.5 entry: counts and days alone.
 */
@Injectable()
export class AdoptionCategories {
  constructor(
    private readonly devices: DeviceReadings,
    private readonly calendar: CalendarReadings,
    private readonly proposals: ProposalReadings,
    private readonly fna: FnaCounts,
    private readonly clock: Clock,
  ) {}

  /** The reader of one of the five cards. */
  reader(key: AdoptionCategoryKey): ComplianceCategory<null> {
    return { read: async (scope, { selected }) => this.answer(scope, selected, await this.cellsOf(key, scope)) };
  }

  private cellsOf(key: AdoptionCategoryKey, scope: ComplianceScope): Promise<CellOf> {
    switch (key) {
      case 'homescreen': return this.homescreen(scope);
      case 'notif': return this.notif(scope);
      case 'calendar': return this.calendarItems(scope);
      case 'proposal': return this.proposal(scope);
      case 'fna': return this.analysis(scope);
    }
  }

  private answer({ memberIds }: ComplianceScope, selected: boolean, cellOf: CellOf): ComplianceCategoryRead<null> {
    const cells = new Map(memberIds.map((id): [string, ComplianceCell] => [id, cellOf(id)]));
    const count = [...cells.values()].filter((c) => c.done === true).length;
    return { catalog: null, chip: { count, of: memberIds.length }, item: null, cells: selected ? cells : null };
  }

  private async homescreen(scope: ComplianceScope): Promise<CellOf> {
    const devices = await this.devices.devicesOfMany(scope.ctx, scope.memberIds);
    return (id) => {
      const own = devices.get(id) ?? [];
      const last = latest(own.map((d) => d.lastStandaloneAt));
      if (last !== null) {
        const on = this.dayOf(scope, last);
        const done = daysFrom(on, scope.today) <= KPM_REPORTING.HOMESCREEN_DAYS;
        return { status: done ? 'opened' : 'lapsed', done, on };
      }
      return { status: ios(own) ? 'ios_not_installed' : 'never', done: false, on: null };
    };
  }

  private async notif(scope: ComplianceScope): Promise<CellOf> {
    const [devices, subscriptions] = await Promise.all([
      this.devices.devicesOfMany(scope.ctx, scope.memberIds), this.devices.subscriptionsOfMany(scope.ctx, scope.memberIds),
    ]);
    return (id) => {
      const live = subscriptions.get(id)?.live ?? 0;
      if (live > 0) return { status: 'active', done: true, on: null, count: live };
      const own = devices.get(id) ?? [];
      // A phone says more than a laptop: the reason is the phone's wherever the member has one.
      const phones = own.filter((d) => d.platform === 'ios' || d.platform === 'android');
      const asked = phones.length > 0 ? phones : own;
      const no = (status: string, more: Partial<ComplianceCell> = {}): ComplianceCell => ({ status, done: false, on: null, ...more });
      if (asked.some((d) => d.permission === 'denied')) return no('blocked');
      if (asked.some((d) => d.neverAsk)) return no('never_ask');
      const later = Math.max(0, ...asked.map((d) => d.askedCount));
      if (later > 0) return no('later', { count: later });
      if (ios(asked)) return no('ios_not_installed');
      const off = subscriptions.get(id)?.turnedOffAt ?? null;
      return off === null ? no('not_asked') : no('turned_off', { on: this.dayOf(scope, off) });
    };
  }

  private async calendarItems(scope: ComplianceScope): Promise<CellOf> {
    const items = await this.calendar.addedByMany(scope.ctx, scope.memberIds);
    const recent = this.recent(scope);
    return (id) => {
      const own = items.get(id);
      if (!own) return { status: 'none', done: false, on: null };
      return recent('added', this.dayOf(scope, own.lastAt), own.added);
    };
  }

  private async proposal(scope: ComplianceScope): Promise<CellOf> {
    const made = await this.proposals.pdfsOfMany(scope.ctx, scope.memberIds);
    const recent = this.recent(scope);
    return (id) => {
      const own = made.get(id);
      if (own && own.made > 0) return recent('made', own.lastAt ? this.dayOf(scope, own.lastAt) : null, own.made);
      return { status: own && own.drafts > 0 ? 'draft' : 'none', done: false, on: null };
    };
  }

  private async analysis(scope: ComplianceScope): Promise<CellOf> {
    const counts = await this.fna.byMany(scope.ctx, scope.memberIds);
    const recent = this.recent(scope);
    return (id) => {
      const own = counts.get(id);
      if (own && own.finished > 0) return recent('finished', own.lastAt ? this.dayOf(scope, own.lastAt) : null, own.finished);
      return { status: own?.draft === 'hasil' ? 'not_saved' : own?.draft ? 'started' : 'none', done: false, on: null };
    };
  }

  /**
   * Done when the last one falls in the last 30 days; `lapsed` with its day when it is older, or when no day is known
   * (a record from before the day was kept), so a total alone never reads as recent.
   */
  private recent(scope: ComplianceScope) {
    const window = rollingWindow(scope.today, PERIOD.ROLLING_30D_DAYS);
    return (status: string, on: string | null, count: number): ComplianceCell =>
      (loggedWithin(on, window) ? { status, done: true, on: on!, count } : { status: 'lapsed', done: false, on, count });
  }

  private dayOf(scope: ComplianceScope, at: Date) {
    return this.clock.localDateFor(scope.office.timezone, at);
  }
}

/** An iPhone or iPad that has never run the installed app: it can neither open from an icon nor receive a push. */
const ios = (devices: readonly DeviceReading[]) => devices.some((d) => d.platform === 'ios' && d.lastStandaloneAt === null);

/** The latest of several times, `null` when there is none. */
function latest(times: readonly (Date | null)[]): Date | null {
  return times.reduce<Date | null>((last, at) => (at !== null && (last === null || at > last) ? at : last), null);
}
