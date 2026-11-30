import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { DomainException, NoMembershipException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { HOME, isSeniorAgent, tourStepsFor, type TourState, type TourStep } from '@/domain/constants/home';
import { ActivationProgressService, placedByALeaderIn } from '@/modules/activation/activation-progress.service';
import { MemberNames } from '@/modules/org/member-names.service';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { MembershipHistoryRepository } from '@/modules/org/org.repositories';
import type { MembershipDocument } from '@/modules/org/membership.schema';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { User, type UserDocument } from '@/modules/users/user.schema';
import { MemberTourRepository } from './member-tour.repository';
import type { MemberTourDocument } from './member-tour.schema';
import type { TourAction } from './tour.dto';
import { TOUR_REFUSALS } from './tour.messages';

/** `GET /home/tour` and `POST /home/tour` answer this (P19.36-T2 AC-1; ADR-0295 §5). */
export interface TourView {
  state: TourState;
  /** 1-based while `running`; where it stopped once `skipped`; otherwise `null`. */
  step: number | null;
  steps: TourStep[];
  /** *Selamat datang di tim {leader}* and *Selesai! {leader} bisa melihat progres Anda.*; `null` for `none`. */
  leaderName: string | null;
}

const NONE: TourView = { state: 'none', step: null, steps: [], leaderName: null };
const DAY_MS = 86_400_000;

/**
 * **The welcome tour** (P19.36-T2 AC-1; ADR-0295 §5; the 24 Nov brief R10, UI-237): a new member is asked *Selamat
 * datang di tim {leader} · Siapkan {n} hal, ±5 menit · Mulai / Nanti*, and walked through the real pages — Goal Setting,
 * Log Activity, Leads, Calendar, and the 90-Day Activation for a new agent — under a thin guide bar.
 *
 * **The state is the server's, per membership** (`memberTours`), so it survives devices and sign-outs.
 *
 * **Who is offered it** (OD-540, OD-541): a member **placed under a leader** — by an invitation's link, a leader's code,
 * an approval or a tag; active, not a KPM's staff admin — within `HOME.TOUR_OFFER_DAYS` of `joinedAt`, who has not
 * answered it. Nobody else: the members who were there before (their 30 days are long gone), a roster import (District
 * 41's accounts among them), an office's Owner (no leader), a staff admin (who holds no `tour:*` grant either). Whether their email is verified is the screen's to
 * wait for (R10: *"after email verification"*); the server's answer does not change with it.
 *
 * **The steps are fixed by *Mulai***: five for a new agent whose 90-Day Activation runs (`SENIOR_AGENT` false and an
 * activation open, OD-542), four otherwise.
 */
@Injectable()
export class TourService {
  constructor(
    private readonly tours: MemberTourRepository,
    private readonly memberships: MembershipRepository,
    // Whether they were placed under a leader (`placedByALeaderIn`): the activation's own rule, read the same way.
    private readonly history: MembershipHistoryRepository,
    private readonly names: MemberNames,
    private readonly days: TenantDay,
    private readonly clock: Clock,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    // The 90-Day Activation's own count of whether one runs (R10 step 5). Optional: without it, four steps.
    @Optional() @Inject(ActivationProgressService) private readonly activations: ActivationProgressService | null = null,
  ) {}

  async read(ctx: RequestContext): Promise<TourView> {
    const { member, row } = await this.load(ctx);
    if (row) return this.view(ctx, member, row.state, row.step, row.steps);
    if (!(await this.offeredTo(ctx, member))) return NONE;
    return this.view(ctx, member, 'offered', null, await this.stepsFor(ctx, member));
  }

  /**
   * **What the member did**: *Mulai* from the popup or Home's strip (`offered` or `later` → `running` on step 1), *Nanti*
   * (`offered` → `later`), *Lanjut ›* (the next step, or `done` after the last), *Lewati* (any open state → `skipped`).
   * Anything else is `409 TOUR_NOT_OFFERED`, nothing written.
   */
  async act(ctx: RequestContext, action: TourAction): Promise<TourView> {
    const { member, row } = await this.load(ctx);
    const state: TourState = row ? row.state : (await this.offeredTo(ctx, member)) ? 'offered' : 'none';
    const me = String(member._id);
    const now = this.clock.now();

    switch (action) {
      case 'start': {
        if (state !== 'offered' && state !== 'later') throw refused(state);
        const steps = await this.stepsFor(ctx, member);
        await this.tours.upsertOne(ctx, { membershipId: me }, {
          $set: { state: 'running', step: 1, steps, startedAt: now, endedAt: null },
        });
        return this.view(ctx, member, 'running', 1, steps);
      }
      case 'later': {
        if (state !== 'offered' && state !== 'later') throw refused(state);
        await this.tours.upsertOne(ctx, { membershipId: me }, { $set: { state: 'later', step: null } });
        return this.view(ctx, member, 'later', null, row?.steps.length ? row.steps : await this.stepsFor(ctx, member));
      }
      case 'next': {
        if (!row || row.state !== 'running') throw refused(state);
        const at = row.step ?? 1;
        const finished = at >= row.steps.length;
        // Pinned to the step read, so a double tap advances once.
        await this.tours.updateMany(ctx, { membershipId: me, state: 'running', step: at }, {
          $set: finished ? { state: 'done', endedAt: now } : { step: at + 1 },
        });
        return this.read(ctx);
      }
      case 'skip': {
        if (state !== 'offered' && state !== 'later' && state !== 'running') throw refused(state);
        await this.tours.upsertOne(ctx, { membershipId: me }, {
          $set: { state: 'skipped', endedAt: now },
          $setOnInsert: { steps: await this.stepsFor(ctx, member) },
        });
        return this.read(ctx);
      }
    }
  }

  private async load(ctx: RequestContext): Promise<{ member: MembershipDocument; row: MemberTourDocument | null }> {
    const me = ctx.membershipId;
    if (!me) throw new NoMembershipException();
    const [member, row] = await Promise.all([
      this.memberships.findById(ctx, me),
      this.tours.findOne(ctx, { membershipId: me }),
    ]);
    if (!member) throw new NoMembershipException();
    return { member, row };
  }

  /**
   * **OD-540, OD-541**: active, not a staff admin, with a leader, **placed under them** — by an invitation's link, a
   * leader's code, an approval or a tag, never a roster import or an office's creation (`placedByALeaderIn`, the
   * activation's rule) — within `HOME.TOUR_OFFER_DAYS` of being made active. A new hire or an existing agent alike
   * (ADR-0264 makes somebody years at the insurer an existing agent; Case 2 is offered the tour).
   */
  private async offeredTo(ctx: RequestContext, member: MembershipDocument): Promise<boolean> {
    if (member.status !== 'active' || member.staff === true || !member.leaderId || !member.joinedAt) return false;
    if (this.clock.now().getTime() - member.joinedAt.getTime() > HOME.TOUR_OFFER_DAYS * DAY_MS) return false;
    const joins = await this.history.find(
      ctx, { membershipId: String(member._id), eventType: 'joined' }, { sort: { validFrom: 1, _id: 1 } },
    );
    return placedByALeaderIn(joins, member.userId);
  }

  /** Five with the 90-Day Activation for a new agent whose activation runs; four otherwise (R10, OD-542). */
  private async stepsFor(ctx: RequestContext, member: MembershipDocument): Promise<TourStep[]> {
    // The account reached through the membership, never by the session's id alone (invariant §2).
    const [office, account] = await Promise.all([
      this.days.office(ctx),
      this.users.findById(member.userId).select('companyJoinMonth').lean().exec() as Promise<{ companyJoinMonth?: string | null } | null>,
    ]);
    if (isSeniorAgent(account?.companyJoinMonth ?? null, office.month) || !this.activations) return tourStepsFor(false);
    return tourStepsFor((await this.activations.runningOf(ctx)) !== null);
  }

  private async view(
    ctx: RequestContext, member: MembershipDocument, state: TourState, step: number | null, steps: readonly TourStep[],
  ): Promise<TourView> {
    const leaderId = member.leaderId;
    const leaderName = leaderId ? (await this.names.byMembershipId(ctx, [leaderId])).get(leaderId) ?? null : null;
    return { state, step, steps: [...steps], leaderName };
  }
}

function refused(state: TourState): DomainException {
  const say = TOUR_REFUSALS.TOUR_NOT_OFFERED;
  const words = state === 'none' ? say.notOffered
    : state === 'skipped' || state === 'done' ? say.ended
      : state === 'running' ? say.alreadyRunning : say.notRunning;
  return new DomainException(ErrorCode.TOUR_NOT_OFFERED, words, HttpStatus.CONFLICT, { state });
}
