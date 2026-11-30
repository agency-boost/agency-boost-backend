import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { DEFAULT_TENANT_TIMEZONE } from '@/domain/constants';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { Kpm } from '@/modules/tenants/kpm.schema';
import { ownerUserIdsOf } from '@/modules/tenants/kpm-owners';
import { JOIN_REQUEST_INBOX } from '@/modules/notifications/inbox-copy';
import { PushDelivery, type PushItem } from './push-delivery';
import { officeDay } from './push-time';
import { PUSH_WORDS } from './push-words';

/** The office queue *Menunggu* opens on, for the Owner and the Admins (`/people/members`, tab *Menunggu*). */
export const OFFICE_JOIN_QUEUE = '/people/members?tab=pending';

/**
 * **The office a notice is in** — its zone and its owners — read from `kpms`, the platform's register of offices, by id
 * (as `TenantDay` and `PremiumNoticesService` read it): never a tenant's rows.
 */
@Injectable()
export class PushOffices {
  constructor(@InjectModel(Kpm.name) private readonly kpms: Model<Kpm>) {}

  async of(kpmId: string): Promise<{ timezone: string; ownerUserIds: string[] }> {
    const kpm = await this.kpms.findOne({ _id: kpmId, deletedAt: null }).select('timezone owners').lean().exec();
    return {
      timezone: (kpm as { timezone?: string } | null)?.timezone ?? DEFAULT_TENANT_TIMEZONE,
      ownerUserIds: ownerUserIdsOf(kpm as never),
    };
  }
}

/**
 * **The notices sent at once** (P19.41-T3 AC-1; ADR-0300 §5; R12 *"immediately"*): N4 *Agency Update baru*, N5 *Permintaan
 * bergabung masuk*, N6 *Permintaan disetujui / ditolak* and N12 *Survei baru untuk diisi*'s first send. Each is called by
 * the one place its event happens — `AgencyUpdateNotice`, `OnboardingService`, `ApprovalsService`, `SurveyOpening` —
 * after the in-app notice it already sends.
 *
 * - **Written in the request, sent after it**: the notices are written (one insert each, idempotent), the request
 *   answers, and the pushes go out without being awaited — a KPM-wide Agency Update is hundreds of requests to the push
 *   services, and no member waits for them. A notice not sent by the time the API stops is sent by the next run of the
 *   scheduler, which sends whatever is due.
 * - **Never fails its caller**: an error is logged and swallowed. Push is a second channel; the bell has the notice.
 * - **Push off — no VAPID keys — does nothing at all** (OD-499).
 */
@Injectable()
export class PushNotices {
  private readonly logger = new Logger(PushNotices.name);
  private readonly inFlight = new Set<Promise<unknown>>();

  constructor(
    private readonly delivery: PushDelivery,
    private readonly offices: PushOffices,
    private readonly members: MembershipRepository,
    private readonly clock: Clock,
  ) {}

  /** N4 — every member the post reaches, opening the post (R12: *whole KPM · immediately · post*). */
  async agencyUpdatePosted(
    update: { kpmId: string; updateId: string; title: string },
    recipients: ReadonlyArray<{ userId: string; membershipId: string }>,
  ): Promise<void> {
    await this.send(update.kpmId, (day) => recipients.map((r) => ({
      kind: 'N4',
      membershipId: r.membershipId,
      userId: r.userId,
      ref: update.updateId,
      day,
      url: `/agency-update/${update.updateId}`,
      words: PUSH_WORDS.agencyUpdate({ title: update.title }),
    })));
  }

  /**
   * N5 — **the leader asked, the Owners and the Admins** (R12: *leader, owner, admin · immediately · approvals*): the leader
   * opens their own requests (`/new-hires?review=requests`), the Owner and an Admin the office's queue. Nobody is told
   * twice, and the person asking is never told.
   */
  async joinRequestReceived(kpmId: string, request: { askerMembershipId: string; leaderMembershipId: string | null }): Promise<void> {
    await this.send(kpmId, async (day, owners) => {
      const ctx = RequestContext.forJob(kpmId, 'push');
      const [leader, stewards] = await Promise.all([
        request.leaderMembershipId ? this.members.findById(ctx, request.leaderMembershipId) : Promise.resolve(null),
        this.members.find(ctx, {
          status: 'active',
          $or: [{ 'adminAccess.isKpmAdmin': true }, { userId: { $in: owners } }],
        }),
      ]);
      const to = new Map<string, PushItem>();
      const item = (m: { _id: unknown; userId: string }, url: string): PushItem => ({
        kind: 'N5', membershipId: String(m._id), userId: m.userId, ref: request.askerMembershipId, day, url,
        words: PUSH_WORDS.joinRequest(),
      });
      if (leader && leader.status === 'active') to.set(String(leader._id), item(leader, JOIN_REQUEST_INBOX));
      for (const m of stewards) to.set(String(m._id), item(m, OFFICE_JOIN_QUEUE));
      to.delete(request.askerMembershipId);
      return [...to.values()];
    });
  }

  /** N6 — the person who asked, approved or declined, opening Home (R12: *requester · immediately · Home*). */
  async joinRequestDecided(kpmId: string, decision: { membershipId: string; userId: string; approved: boolean }): Promise<void> {
    await this.send(kpmId, (day) => [{
      kind: 'N6',
      membershipId: decision.membershipId,
      userId: decision.userId,
      ref: decision.approved ? 'approved' : 'declined',
      day,
      url: '/home',
      words: PUSH_WORDS.joinDecided({ approved: decision.approved }),
    }]);
  }

  /** N12's first send — each person asked to fill a survey as it opens, opening the survey itself (R12). */
  async surveyOpened(
    kpmId: string,
    run: { runId: string; closesOn: string },
    people: ReadonlyArray<{ membershipId: string; userId: string }>,
  ): Promise<void> {
    await this.send(kpmId, (day) => people.map((p) => ({
      kind: 'N12',
      membershipId: p.membershipId,
      userId: p.userId,
      ref: run.runId,
      day,
      url: `/surveys/${run.runId}`,
      words: PUSH_WORDS.survey({ closesOn: run.closesOn }),
    })));
  }

  /** Wait for every push still in flight: a shutdown, and the specs. */
  async drain(): Promise<void> {
    await Promise.allSettled([...this.inFlight]);
  }

  private async send(kpmId: string, build: (day: string, owners: string[]) => PushItem[] | Promise<PushItem[]>): Promise<void> {
    if (!this.delivery.enabled) return;
    try {
      const ctx = RequestContext.forJob(kpmId, 'push');
      const office = await this.offices.of(kpmId);
      const items = await build(officeDay(this.clock.now(), office.timezone), office.ownerUserIds);
      const ids = await this.delivery.queue(ctx, office.timezone, items);
      if (ids.length === 0) return;
      const sending: Promise<unknown> = this.delivery.deliverDue(ctx, office.timezone, ids)
        .catch((err: unknown) => this.logger.error(`push to ${ids.length} member(s) failed: ${String(err)}`))
        .finally(() => this.inFlight.delete(sending));
      this.inFlight.add(sending);
    } catch (err) {
      this.logger.error(`push notices for ${kpmId} were not written: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
