import { Injectable } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import { GamificationService } from '@/modules/gamification/gamification.service';
import { BoostPoints, type MyPoints } from './boost-facts';

/**
 * **Points, the streak and the closings for Boost, from Phase 19.35's own reads** (`GamificationService.me` and
 * `closingsThisMonth`, ADR-0294): the same numbers *Pencapaian* and Home's Poin card show. The one place Tanya Boost knows gamification exists — a change to its read is a
 * change here alone.
 */
@Injectable()
export class GamificationBoostPoints extends BoostPoints {
  constructor(private readonly gamification: GamificationService) {
    super();
  }

  async of(ctx: RequestContext): Promise<MyPoints | null> {
    const me = await this.gamification.me(ctx);
    return {
      points: me.points,
      tier: me.tier.name,
      next: me.next?.name ?? null,
      toNext: me.toNext,
      streak: me.streak.current,
      record: me.streak.record,
      loggedToday: me.streak.loggedToday,
    };
  }

  /** **The asker's closings this month** — the count *Pencapaian* and *Bintang KPM* read (R5, R8; OD-533). */
  async closingsThisMonth(ctx: RequestContext): Promise<number> {
    return (await this.gamification.closingsThisMonth(ctx)).count;
  }
}
