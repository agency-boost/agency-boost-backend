import { Logger } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import type { LocalDate } from '@/common/time/local-day';
import type { PointSource } from '@/domain/constants';

/**
 * **What changed, for points** (P19.35-T1 AC-1; ADR-0294 §3): whose records, which sources, and — where the writer knows
 * it — the office days touched. Without days the members' year to today is settled for those sources.
 */
export interface PointsChange {
  membershipIds: readonly string[];
  sources: readonly PointSource[];
  from?: LocalDate;
  to?: LocalDate;
}

/**
 * **A write that earns or withdraws points has happened** (ADR-0294 §3). `ActivityService.saveDay` and `correctDay`,
 * `ActivityCredits`, `LeadService.create` and its removal, `CoachingSessionService.finalize` and `logOneOnOne`,
 * `TrainingProgressService.setStatus`, the production file's commit, revert and correction, and a membership made
 * active call it once, at their end. The points ledger settles those members' sources from what is now stored —
 * **synchronously, with no event bus and no scheduler**, as `ActivationEvents` does; a port rather than an import, so
 * none of them depends on gamification. A check-in reaches the ledger through `EventCheckInHooks` instead.
 */
export abstract class PointsEvents {
  abstract changed(ctx: RequestContext, change: PointsChange): Promise<void>;
}

const logger = new Logger('PointsEvents');

/**
 * **It fails open**: the write it follows has happened and still answers. A failure is logged; the member's next read
 * of their points settles their year again, and the office's leaderboard settles its month, so a missed call costs a
 * moment, never a point.
 */
export async function signalPoints(
  events: PointsEvents | null | undefined,
  ctx: RequestContext,
  change: PointsChange,
): Promise<void> {
  const membershipIds = [...new Set(change.membershipIds.filter(Boolean))];
  if (!events || membershipIds.length === 0 || ctx.impersonationReadOnly) return;
  try {
    await events.changed(ctx, { ...change, membershipIds });
  } catch (err) {
    logger.error({ err, membershipIds, sources: change.sources }, 'failed to settle points; the next read heals it');
  }
}
