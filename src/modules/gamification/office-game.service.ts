import { HttpStatus, Injectable } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import { DomainException, NoMembershipException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import type { LocalDate } from '@/common/time/local-day';
import { ActivityReadings } from '@/modules/activity/activity-readings';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { OFFICE_GAME_REFUSALS } from './office-game.messages';
import { OfficeGameRepository } from './office-game.repository';
import type { OfficeGameDocument } from './office-game.schema';
import {
  LAST_STAGE, NEW_OFFICE, OFFICE_DECOS, OFFICE_GAME, OFFICE_STAGES, build, buy, coinsOf, conditionOf, idleDays,
  settleUpkeep, start, type OfficeCondition, type OfficeDeco, type OfficeRefusal, type OfficeState,
} from './office-game.rules';
import { PointLedgerRepository } from './point-ledger.repository';
import { PointsLedger } from './points-ledger.service';

/** `GET /gamification/office` and every tap answer this. */
export interface OfficeGameView {
  year: number;
  /** The intro was taken this year (*Ambil +10 coin & main*). */
  started: boolean;
  coins: number;
  /** This year's points: what the coins come from, never lowered by the game. */
  points: number;
  stage: number;
  best: number;
  built: number;
  /** Coins to build the next stage; `null` once the *Kantor Pusat* stands. */
  cost: number | null;
  step: number;
  condition: OfficeCondition;
  idleDays: number;
  /** Days without a log left before the next drop, from *Perlu perbaikan* on; else `null`. */
  daysToDrop: number | null;
  /** The last drop, until a log comes after it. */
  dropped: { from: number; on: string } | null;
  owned: OfficeDeco[];
  stages: { code: string; name: string; cost: number }[];
  decos: { code: OfficeDeco; name: string; price: number; min: number }[];
  starter: number;
  returnBonus: number;
}

/** A tap's answer: the office after it, and what happened. */
export interface OfficeTapView extends OfficeGameView {
  used: number;
  leveledUp: boolean;
}

/**
 * ***Kantor Agency Saya*** — the office game (owner 18–24 Dec 2026; prototype v3): the reader's own office, one per
 * membership and year. Every point is also a Boost Coin; coins build the office and buy its decorations; an office not
 * looked after loses coins and, after 30 days, a stage (`office-game.rules.ts` decides every number).
 *
 * **The upkeep is charged when the office is read**, from the activity logs, once per day (`chargedThrough`); a
 * read-only support session reads it without writing. Every write is pinned to the `rev` read, so two taps at once
 * never spend twice.
 */
@Injectable()
export class OfficeGameService {
  constructor(
    private readonly offices: OfficeGameRepository,
    private readonly ledger: PointLedgerRepository,
    private readonly points: PointsLedger,
    private readonly activity: ActivityReadings,
    private readonly tenantDay: TenantDay,
  ) {}

  async read(ctx: RequestContext): Promise<OfficeGameView> {
    const { view } = await this.load(ctx);
    return view;
  }

  /** The intro's *Ambil +10 coin & main*: starts this year's office with the opening gift. */
  async start(ctx: RequestContext): Promise<OfficeTapView> {
    const at = await this.load(ctx);
    const next = start(at.state, at.today);
    if (typeof next === 'string') throw refused(next);
    return { ...(await this.save(ctx, at, next)), used: 0, leveledUp: false };
  }

  /** *Bangun*: up to five coins toward the next stage. */
  async build(ctx: RequestContext): Promise<OfficeTapView> {
    const at = await this.load(ctx);
    const done = build(at.points, at.state, at.view.idleDays);
    if (typeof done === 'string') throw refused(done);
    return { ...(await this.save(ctx, at, done.state)), used: done.used, leveledUp: done.leveledUp };
  }

  /** *Beli*: one decoration. */
  async buy(ctx: RequestContext, deco: OfficeDeco): Promise<OfficeTapView> {
    const at = await this.load(ctx);
    const done = buy(at.points, at.state, at.view.idleDays, deco);
    if (typeof done === 'string') throw refused(done);
    return { ...(await this.save(ctx, at, done)), used: 0, leveledUp: false };
  }

  // ----------------------------------------------------------------------------------------------------------------

  private async load(ctx: RequestContext) {
    const me = ctx.membershipId;
    if (!me || !ctx.kpmId) throw new NoMembershipException();
    const [, { today }] = await Promise.all([this.points.settleMine(ctx), this.tenantDay.for(ctx)]);
    const year = Number(today.slice(0, 4));
    const [points, row] = await Promise.all([
      this.ledger.yearPoints(ctx, me, year, today),
      this.offices.findOne(ctx, { membershipId: me, year }),
    ]);
    const stored = row ? stateOf(row) : NEW_OFFICE;
    const logged = stored.startedOn ? await this.loggedSince(ctx, me, stored.startedOn) : [];
    let state = settleUpkeep(points, stored, logged, today);
    let rev = row?.rev ?? 0;
    if (row && changed(stored, state) && !ctx.impersonationReadOnly) {
      const saved = await this.offices.updateMany(ctx, { membershipId: me, year, rev }, { $set: { ...fieldsOf(state), rev: rev + 1 } });
      if (saved === 1) rev += 1;
      else {
        // Another read charged the same days in between: what it wrote is the office.
        const fresh = await this.offices.findOne(ctx, { membershipId: me, year });
        if (fresh) { state = stateOf(fresh); rev = fresh.rev; }
      }
    }
    const lastLog = logged.length ? logged[logged.length - 1] : null;
    const idle = idleDays(state, lastLog, today);
    return { me, year, today, points, state, rev, exists: row !== null, view: viewOf(year, points, state, idle) };
  }

  private async save(
    ctx: RequestContext, at: { me: string; year: number; points: number; rev: number; exists: boolean; view: OfficeGameView },
    next: OfficeState,
  ): Promise<OfficeGameView> {
    const fields = { ...fieldsOf(next), rev: at.rev + 1 };
    if (!at.exists) {
      await this.offices.upsertOne(ctx, { membershipId: at.me, year: at.year }, { $set: fields }).catch((err: { code?: number }) => {
        if (err?.code === 11000) throw refused('busy');
        throw err;
      });
    } else {
      const saved = await this.offices.updateMany(ctx, { membershipId: at.me, year: at.year, rev: at.rev }, { $set: fields });
      if (saved !== 1) throw refused('busy');
    }
    return viewOf(at.year, at.points, next, at.view.idleDays);
  }

  /** The office days logged above zero from `from` on, oldest first (`ActivityReadings`, ADR-0042). */
  private async loggedSince(ctx: RequestContext, me: string, from: LocalDate): Promise<LocalDate[]> {
    const days = await this.activity.activeDaysOfMany(ctx, [me], from);
    return (days.get(me) ?? []).map((d) => d.date);
  }
}

function stateOf(row: OfficeGameDocument): OfficeState {
  return {
    stage: row.stage, best: row.best, built: row.built, spent: row.spent, lost: row.lost, bonus: row.bonus,
    owned: [...row.owned], startedOn: row.startedOn, chargedThrough: row.chargedThrough, bonusFor: row.bonusFor,
    dropped: row.droppedFrom !== null && row.droppedOn ? { from: row.droppedFrom, on: row.droppedOn } : null,
  };
}

function fieldsOf(s: OfficeState) {
  const { dropped, ...rest } = s;
  return { ...rest, droppedFrom: dropped?.from ?? null, droppedOn: dropped?.on ?? null };
}

function changed(a: OfficeState, b: OfficeState): boolean {
  return JSON.stringify(fieldsOf(a)) !== JSON.stringify(fieldsOf(b));
}

function viewOf(year: number, points: number, s: OfficeState, idle: number): OfficeGameView {
  const condition = conditionOf(idle);
  return {
    year,
    started: s.startedOn !== null,
    coins: coinsOf(points, s),
    points,
    stage: s.stage,
    best: s.best,
    built: s.built,
    cost: s.stage >= LAST_STAGE ? null : OFFICE_STAGES[s.stage + 1].cost,
    step: OFFICE_GAME.STEP,
    condition,
    idleDays: idle,
    daysToDrop: condition === 'broken' && s.stage > 0 ? OFFICE_GAME.DROP_EVERY - (idle % OFFICE_GAME.DROP_EVERY) : null,
    dropped: s.dropped,
    owned: [...s.owned],
    stages: OFFICE_STAGES.map((st) => ({ ...st })),
    decos: OFFICE_DECOS.map((d) => ({ ...d })),
    starter: OFFICE_GAME.STARTER,
    returnBonus: OFFICE_GAME.RETURN_BONUS,
  };
}

function refused(reason: OfficeRefusal | 'busy'): DomainException {
  return new DomainException(
    ErrorCode.OFFICE_GAME_REFUSED, OFFICE_GAME_REFUSALS.OFFICE_GAME_REFUSED[reason], HttpStatus.CONFLICT, { reason },
  );
}
