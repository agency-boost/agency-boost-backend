import { DateTime } from 'luxon';
import { Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { addDays } from '@/common/time/local-day';
import { DEFAULT_TENANT_TIMEZONE, PUSH_RULES, PUSH_TIMES } from '@/domain/constants';
import { lastLocalDay, campaignPhase } from '@/domain/metrics/campaign-window';
import { currentStreak } from '@/domain/metrics/streak';
import { directGroup, type ViewMember } from '@/domain/metrics/unit-view';
import { ActivityLogRepository } from '@/modules/activity/activity-log.repository';
import { CalendarEventRepository } from '@/modules/calendar/calendar-event.repository';
import { isEligible } from '@/modules/campaigns/campaign-evaluation';
import { CampaignRepository } from '@/modules/campaigns/campaign.repository';
import { EventRepository, EventRsvpRepository } from '@/modules/events/event.repository';
import { LeadRepository } from '@/modules/leads/lead.repository';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { MonthlyAgentDataRepository } from '@/modules/production/monthly-agent-data.repository';
import { inForceOn, type VersionFacts } from '@/modules/product-data/rate-table-status';
import type { RateTable } from '@/modules/product-data/rate-table.schema';
import { OFFERED_FILTER } from '@/modules/products/product-offer';
import type { Product } from '@/modules/products/product.schema';
import { SurveyParticipationRepository, SurveyRunRepository } from '@/modules/surveys/survey.repositories';
import type { Kpm } from '@/modules/tenants/kpm.schema';
import { ownerUserIdsOf } from '@/modules/tenants/kpm-owners';
import { PushDelivery, type DeliveryReport, type PushItem } from './push-delivery';
import { atOfficeTime, isDue, officeDay, officeDayOfMonth } from './push-time';
import { PUSH_WORDS } from './push-words';

/** What the scheduler reads: each KPM's rows through its repositories, and the platform's registers by model. */
export interface SchedulerReads {
  /** The register of offices (global): which are active, their zone, company, owners and start. */
  kpms: Model<Kpm>;
  members: MembershipRepository;
  calendar: CalendarEventRepository;
  leads: LeadRepository;
  events: EventRepository;
  rsvps: EventRsvpRepository;
  activity: ActivityLogRepository;
  campaigns: CampaignRepository;
  monthly: MonthlyAgentDataRepository;
  surveyRuns: SurveyRunRepository;
  surveyPeople: SurveyParticipationRepository;
  /** A company's premium tables (company-partitioned, no `kpmId`: ADR-0258). */
  rateTables: Model<RateTable>;
  /** A company's products (company-partitioned). */
  products: Model<Product>;
}

/** One office's run. */
export interface OfficeReport extends DeliveryReport {
  kpmId: string;
  queued: number;
}

/** One run of the scheduler. */
export interface TickReport {
  push: 'on' | 'off';
  offices: OfficeReport[];
  errors: string[];
}

/** A member as the scheduler reads them. */
interface Member {
  _id: unknown;
  userId: string;
  role: string;
  orgLevelCode: string;
  leaderId: string | null;
  ancestorIds: string[];
  directCounts?: { total?: number };
  adminAccess?: { isKpmAdmin?: boolean };
  staff?: boolean;
}

const idOf = (m: { _id: unknown }) => String(m._id);
/** The streak looks back at most this far (a year and a day): a longer one still reads as at least a year. */
const STREAK_LOOKBACK_DAYS = 366;

/** Whole days from one office day to another. */
function daysFrom(from: string, to: string): number {
  return Math.round(DateTime.fromISO(to, { zone: 'utc' }).diff(DateTime.fromISO(from, { zone: 'utc' }), 'days').days);
}

/**
 * **The scheduled push notices** (P19.41-T3 AC-1; ADR-0300 §5, §7; R12's table). `agencyboost-notify.timer` runs it every
 * five minutes on the VM (`deploy/bin/notify.sh` → `node dist/cli/push-notices.js`), in each environment's API image.
 * Each run, for every active KPM, on the KPM's own clock (invariant §9):
 *
 * | | When | To | Opens |
 * |---|---|---|---|
 * | N1 | 07.30, if anything is due today | every field member | Home |
 * | N2 | 20.00, if nothing logged today | every field member | Activity › Log |
 * | N3 | 30 minutes before | each person on the entry, or going to the event | the entry, or the event |
 * | N7 | 20.30, if anyone in the team has not logged | each leader | Unit Dashboard › Aktivitas |
 * | N8 | 08.00 on the day of a coaching entry | its leader and its agent | coaching |
 * | N9 | 10.00, 7/5/3/1 days before a seasonal contest ends and on its last day | each eligible member | the contest |
 * | N10 | 09.00 on the 5th, if last month is not uploaded | the Owners and the Admins | Data upload |
 * | N11 | 08.00 on the day a premium table comes into force | every field member of the company's KPMs | Simulasi premi |
 * | N12 | 09.00, three days before a survey's last day, if not sent | each person asked who has not sent it | the survey |
 *
 * A scheduled notice is written on a run in the hour after its time (`PUSH_RULES.CATCH_UP_MINUTES`) and once — its key is
 * the notification, the person, the thing and the day — and every run then sends whatever is due, queued notices from
 * quiet hours at 07.00 included. N4, N5, N6 and N12's first send are written at once, by `PushNotices`.
 */
export class PushScheduler {
  constructor(
    private readonly reads: SchedulerReads,
    private readonly delivery: PushDelivery,
    private readonly clock: Clock,
  ) {}

  async tick(): Promise<TickReport> {
    if (!this.delivery.enabled) return { push: 'off', offices: [], errors: [] };
    const kpms = await this.reads.kpms
      .find({ status: 'active', deletedAt: null })
      .select('timezone companyId owners createdAt')
      .lean()
      .exec();
    const report: TickReport = { push: 'on', offices: [], errors: [] };
    for (const kpm of kpms) {
      try {
        report.offices.push(await this.office(kpm as unknown as Kpm & { _id: unknown; createdAt?: Date }));
      } catch (err) {
        report.errors.push(`${String((kpm as { _id: unknown })._id)}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return report;
  }

  /** One KPM's run: write what is due now, then send whatever is due. */
  async office(kpm: Kpm & { _id: unknown; createdAt?: Date }): Promise<OfficeReport> {
    const kpmId = String(kpm._id);
    const ctx = RequestContext.forJob(kpmId, 'push');
    const timezone = kpm.timezone || DEFAULT_TENANT_TIMEZONE;
    const now = this.clock.now();
    const today = officeDay(now, timezone);
    const members = (await this.reads.members.find(ctx, { status: 'active' }, { lean: true })) as unknown as Member[];
    const byId = new Map(members.map((m) => [idOf(m), m]));
    // Field members: everybody but a KPM's staff admins, who are office staff and not agents (ADR-0291 §4).
    const field = members.filter((m) => m.staff !== true);
    const due = (at: string) => isDue(now, timezone, at);

    const items: PushItem[] = [];
    if (due(PUSH_TIMES.MORNING)) items.push(...await this.morning(ctx, timezone, today, field));
    if (due(PUSH_TIMES.EVENING)) items.push(...await this.evening(ctx, today, field));
    items.push(...await this.schedule(ctx, timezone, now, byId));
    if (due(PUSH_TIMES.TEAM)) items.push(...await this.team(ctx, today, members));
    if (due(PUSH_TIMES.COACHING)) items.push(...await this.coaching(ctx, timezone, today, byId));
    if (due(PUSH_TIMES.CONTEST)) items.push(...await this.contest(ctx, timezone, now, today, field));
    if (officeDayOfMonth(now, timezone) === PUSH_RULES.DATA_UPLOAD_DAY && due(PUSH_TIMES.DATA_UPLOAD)) {
      items.push(...await this.dataUpload(ctx, timezone, today, kpm, members));
    }
    if (due(PUSH_TIMES.PREMIUM_TABLE)) items.push(...await this.premiumTables(today, kpm, field));
    if (due(PUSH_TIMES.SURVEY_REMINDER)) items.push(...await this.surveyReminders(ctx, today, byId));

    const queued = (await this.delivery.queue(ctx, timezone, items)).length;
    const sent = await this.delivery.deliverDue(ctx, timezone);
    return { kpmId, queued, ...sent };
  }

  /** N1 — today's entries and events (*jadwal*) and follow-ups due (*aksi*); only for somebody with any. */
  private async morning(ctx: RequestContext, timezone: string, today: string, field: Member[]): Promise<PushItem[]> {
    const start = atOfficeTime(today, '00:00', timezone);
    const end = atOfficeTime(addDays(today, 1), '00:00', timezone);
    const ids = new Set(field.map(idOf));
    const schedule = new Map<string, { count: number; first: Date | null }>();
    const add = (membershipId: string, at: Date) => {
      if (!ids.has(membershipId)) return;
      const now = schedule.get(membershipId) ?? { count: 0, first: null };
      now.count += 1;
      if (!now.first || at < now.first) now.first = at;
      schedule.set(membershipId, now);
    };
    const [entries, events, leads] = await Promise.all([
      this.reads.calendar.find(ctx, { startsAt: { $gte: start, $lt: end }, type: { $ne: 'travel' } }, { lean: true }),
      this.reads.events.find(ctx, { status: 'active', startsAt: { $gte: start, $lt: end } }, { lean: true }),
      this.reads.leads.find(ctx, { nextActionDate: today, outcome: null }, { lean: true }),
    ]);
    for (const entry of entries) {
      for (const person of this.peopleOn(entry)) add(person, entry.startsAt);
    }
    if (events.length > 0) {
      const going = await this.reads.rsvps.find(
        ctx, { eventId: { $in: events.map((e) => String(e._id)) }, rsvpStatus: 'going' }, { lean: true },
      );
      const startOf = new Map(events.map((e) => [String(e._id), e.startsAt]));
      for (const rsvp of going) add(rsvp.membershipId, startOf.get(rsvp.eventId) ?? start);
    }
    const actions = new Map<string, number>();
    for (const lead of leads) {
      const owner = (lead as { ownerMembershipId?: string }).ownerMembershipId;
      if (owner && ids.has(owner)) actions.set(owner, (actions.get(owner) ?? 0) + 1);
    }
    return field.flatMap((m) => {
      const id = idOf(m);
      const mine = schedule.get(id);
      const todo = actions.get(id) ?? 0;
      if (!mine && todo === 0) return [];
      return [{
        kind: 'N1' as const, membershipId: id, userId: m.userId, day: today, url: '/home',
        words: PUSH_WORDS.morning({ schedule: mine?.count ?? 0, actions: todo, firstAt: mine?.first ?? null, timezone }),
      }];
    });
  }

  /** N2 — nobody who has logged today (a row, even a zero one, is a report); the streak they would keep, when they have one. */
  private async evening(ctx: RequestContext, today: string, field: Member[]): Promise<PushItem[]> {
    const reported = await this.reportedOn(ctx, today);
    const quiet = field.filter((m) => !reported.has(idOf(m)));
    if (quiet.length === 0) return [];
    // The streak, as `STREAK_CURRENT` counts it (§B.50): days with at least one activity, through yesterday.
    const logged = await this.reads.activity.aggregate(ctx, [
      {
        $match: {
          membershipId: { $in: quiet.map(idOf) },
          localDate: { $gte: addDays(today, -STREAK_LOOKBACK_DAYS), $lte: today },
          totalCount: { $gte: 1 },
        },
      },
      { $group: { _id: '$membershipId', days: { $addToSet: '$localDate' } } },
    ]);
    const daysOf = new Map(logged.map((row) => [String(row._id), new Set<string>(row.days as string[])]));
    return quiet.map((m) => ({
      kind: 'N2' as const, membershipId: idOf(m), userId: m.userId, day: today, url: '/activity/log',
      words: PUSH_WORDS.evening({ streak: currentStreak(daysOf.get(idOf(m)) ?? new Set(), today).current }),
    }));
  }

  /** N3 — whatever starts in the next thirty minutes: an entry's people (not who declined), an event's who are going. */
  private async schedule(ctx: RequestContext, timezone: string, now: Date, byId: Map<string, Member>): Promise<PushItem[]> {
    const until = new Date(now.getTime() + PUSH_RULES.SCHEDULE_LEAD_MINUTES * 60_000);
    const [entries, events] = await Promise.all([
      this.reads.calendar.find(ctx, { startsAt: { $gt: now, $lte: until }, type: { $ne: 'travel' } }, { lean: true }),
      this.reads.events.find(ctx, { status: 'active', startsAt: { $gt: now, $lte: until } }, { lean: true }),
    ]);
    const items: PushItem[] = [];
    const remind = (membershipId: string, ref: string, startsAt: Date, url: string, eventTitle: string | null) => {
      const member = byId.get(membershipId);
      if (!member) return;
      items.push({
        kind: 'N3', membershipId, userId: member.userId, ref, day: officeDay(startsAt, timezone), url, expiresAt: startsAt,
        words: PUSH_WORDS.schedule({ startsAt, timezone, eventTitle }),
      });
    };
    for (const entry of entries) {
      const day = officeDay(entry.startsAt, timezone);
      for (const person of this.peopleOn(entry)) {
        remind(person, `entry:${String(entry._id)}@${entry.startsAt.toISOString()}`, entry.startsAt,
          `/calendar?entry=${String(entry._id)}&date=${day}`, null);
      }
    }
    if (events.length > 0) {
      const going = await this.reads.rsvps.find(
        ctx, { eventId: { $in: events.map((e) => String(e._id)) }, rsvpStatus: 'going' }, { lean: true },
      );
      const eventById = new Map(events.map((e) => [String(e._id), e]));
      for (const rsvp of going) {
        const event = eventById.get(rsvp.eventId);
        if (!event) continue;
        remind(rsvp.membershipId, `event:${rsvp.eventId}@${event.startsAt.toISOString()}`, event.startsAt,
          `/events/${rsvp.eventId}`, event.title);
      }
    }
    return items;
  }

  /** N7 — each leader whose group (`DIRECT_GROUP`, as Home's *Laporan aktivitas tim* reads it) has anyone not reported. */
  private async team(ctx: RequestContext, today: string, members: Member[]): Promise<PushItem[]> {
    const leaders = members.filter((m) => (m.directCounts?.total ?? 0) > 0);
    if (leaders.length === 0) return [];
    const reported = await this.reportedOn(ctx, today);
    const view: ViewMember[] = members.map((m) => ({
      membershipId: idOf(m), leaderId: m.leaderId ?? null, role: m.role, ancestorIds: m.ancestorIds ?? [], active: true,
    }));
    const staff = new Set(members.filter((m) => m.staff === true).map(idOf));
    return leaders.flatMap((leader) => {
      const id = idOf(leader);
      const missing = directGroup(id, view).filter((m) => m !== id && !staff.has(m) && !reported.has(m)).length;
      return missing === 0 ? [] : [{
        kind: 'N7' as const, membershipId: id, userId: leader.userId, day: today, url: '/unit/dashboard?tab=activities',
        words: PUSH_WORDS.team({ missing }),
      }];
    });
  }

  /** N8 — the coaching entries of today: the leader who organised it and each agent on it (not who declined). */
  private async coaching(ctx: RequestContext, timezone: string, today: string, byId: Map<string, Member>): Promise<PushItem[]> {
    const entries = await this.reads.calendar.find(ctx, {
      type: 'coaching',
      startsAt: { $gte: atOfficeTime(today, '00:00', timezone), $lt: atOfficeTime(addDays(today, 1), '00:00', timezone) },
    }, { lean: true });
    const items: PushItem[] = [];
    for (const entry of entries) {
      const coachees = this.peopleOn(entry).filter((p) => p !== entry.organiserMembershipId);
      for (const person of this.peopleOn(entry)) {
        const member = byId.get(person);
        if (!member) continue;
        const leading = person === entry.organiserMembershipId;
        items.push({
          kind: 'N8', membershipId: person, userId: member.userId, ref: String(entry._id), day: today,
          url: leading ? (coachees.length === 1 ? `/coaching/${coachees[0]}/session` : '/coaching') : '/coaching/me',
          words: PUSH_WORDS.coaching({ startsAt: entry.startsAt, timezone }),
        });
      }
    }
    return items;
  }

  /** N9 — a running seasonal contest on its countdown days, to each member whose rung it applies to. */
  private async contest(ctx: RequestContext, timezone: string, now: Date, today: string, field: Member[]): Promise<PushItem[]> {
    const campaigns = await this.reads.campaigns.find(
      ctx, { status: 'active', kind: 'seasonal', endsAt: { $ne: null }, startsAt: { $lte: now } }, { lean: true },
    );
    const items: PushItem[] = [];
    for (const campaign of campaigns) {
      if (!campaign.endsAt || campaignPhase(campaign.startsAt, campaign.endsAt, now) !== 'running') continue;
      const daysLeft = daysFrom(today, lastLocalDay(campaign.endsAt, timezone));
      if (!PUSH_RULES.CONTEST_DAYS_LEFT.includes(daysLeft)) continue;
      const appliesTo = (campaign as { appliesToOrgLevelCodes?: string[] }).appliesToOrgLevelCodes ?? [];
      for (const m of field) {
        if (!isEligible(appliesTo, m.orgLevelCode)) continue;
        items.push({
          kind: 'N9', membershipId: idOf(m), userId: m.userId, ref: campaign.code, day: today,
          url: `/campaigns/${encodeURIComponent(campaign.code)}`,
          words: PUSH_WORDS.contest({ title: campaign.title, daysLeft }),
        });
      }
    }
    return items;
  }

  /**
   * N10 — on the 5th, **last month not held** (`officeMonths`' rule: a row with APE, or a year to date, for the month),
   * to the Owners and the Admins; never for a month before the KPM began.
   */
  private async dataUpload(
    ctx: RequestContext, timezone: string, today: string, kpm: Kpm & { createdAt?: Date }, members: Member[],
  ): Promise<PushItem[]> {
    const lastEnded = DateTime.fromISO(`${today.slice(0, 7)}-01`, { zone: 'utc' }).minus({ months: 1 }).toFormat('yyyy-MM');
    const firstMonth = kpm.createdAt ? officeDay(kpm.createdAt, timezone).slice(0, 7) : lastEnded;
    if (lastEnded < firstMonth) return [];
    const held = await this.reads.monthly.exists(ctx, {
      month: lastEnded,
      $or: [{ 'values.APE.value': { $ne: null } }, { 'ytdValues.APE.value': { $ne: null } }],
    });
    if (held) return [];
    const owners = new Set(ownerUserIdsOf(kpm as never));
    return members
      .filter((m) => owners.has(m.userId) || m.adminAccess?.isKpmAdmin === true)
      .map((m) => ({
        kind: 'N10' as const, membershipId: idOf(m), userId: m.userId, ref: lastEnded, day: today,
        url: `/kpm/data-upload?month=${lastEnded}`, words: PUSH_WORDS.dataUpload({ month: lastEnded }),
      }));
  }

  /** N11 — a premium table of the KPM's company that comes into force today, for an offered product. */
  private async premiumTables(today: string, kpm: Kpm, field: Member[]): Promise<PushItem[]> {
    if (!kpm.companyId || field.length === 0) return [];
    const starting = await this.reads.rateTables
      .find({ companyId: kpm.companyId, effectiveFrom: today, activatedAt: { $ne: null }, turnedOffAt: null, deletedAt: null })
      .lean()
      .exec();
    const items: PushItem[] = [];
    for (const table of starting) {
      const siblings = await this.reads.rateTables
        .find({ companyId: kpm.companyId, productId: table.productId, deletedAt: null }).lean().exec();
      const inForce = inForceOn(siblings as unknown as Array<VersionFacts & { _id: unknown }>, today);
      if (String(inForce?._id) !== String(table._id)) continue;
      const product = await this.reads.products.findOne({ _id: table.productId, ...OFFERED_FILTER }).select('name').lean().exec();
      if (!product) continue;
      for (const m of field) {
        items.push({
          kind: 'N11', membershipId: idOf(m), userId: m.userId, ref: String(table._id), day: today, url: '/simulasi',
          words: PUSH_WORDS.premiumTable({ product: product.name, from: today }),
        });
      }
    }
    return items;
  }

  /** N12's reminder — three days before an open survey's last day, to each person asked who has not sent it. */
  private async surveyReminders(ctx: RequestContext, today: string, byId: Map<string, Member>): Promise<PushItem[]> {
    const closesOn = addDays(today, PUSH_RULES.SURVEY_REMINDER_DAYS_BEFORE);
    const runs = await this.reads.surveyRuns.find(ctx, { closesOn, openedAt: { $ne: null } }, { lean: true });
    if (runs.length === 0) return [];
    const waiting = await this.reads.surveyPeople.find(
      ctx, { runId: { $in: runs.map((r) => String(r._id)) }, submittedAt: null }, { lean: true },
    );
    return waiting.flatMap((p) => {
      const member = byId.get(p.membershipId);
      return member ? [{
        kind: 'N12' as const, membershipId: p.membershipId, userId: member.userId, ref: `${p.runId}:reminder`, day: today,
        url: `/surveys/${p.runId}`, words: PUSH_WORDS.surveyReminder({ closesOn }),
      }] : [];
    });
  }

  /** Who reported on a day: a row of theirs exists (ADR-0042 — an all-zero row is a report). */
  private async reportedOn(ctx: RequestContext, day: string): Promise<Set<string>> {
    const rows = await this.reads.activity.find(ctx, { localDate: day }, { lean: true, projection: { membershipId: 1 } });
    return new Set(rows.map((r) => r.membershipId));
  }

  /** An entry's people: its organiser and every attendee who has not declined. */
  private peopleOn(entry: { organiserMembershipId?: string | null; attendees?: unknown }): string[] {
    const attendees = (entry.attendees ?? []) as ReadonlyArray<{ membershipId: string; answer?: string | null }>;
    return [...new Set([
      ...(entry.organiserMembershipId ? [entry.organiserMembershipId] : []),
      ...attendees.filter((a) => a.answer !== 'declined').map((a) => a.membershipId),
    ])];
  }
}
