import { Injectable } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import { FnaDraftRepository } from './fna-draft.repository';
import { FnaRepository } from './fna.repository';

/** One agent's analyses: those saved, the latest time, and how far a draft got. */
export interface FnaCount {
  finished: number;
  lastAt: Date | null;
  /** `hasil`: a draft reached the result and was not saved; `pertanyaan`: it stopped in the questions; `null`: no draft. */
  draft: 'pertanyaan' | 'hasil' | null;
}

/**
 * **Who finished a Financial Needs Analysis**, for its card on the KPM Overview (2026-12-17). *Finished* is **saved**: a
 * draft is erased after a while, so one that only reached the result could not be counted for good. Counts and times,
 * never an answer or a result: a client's finances are their agent's alone.
 */
@Injectable()
export class FnaCounts {
  constructor(private readonly records: FnaRepository, private readonly drafts: FnaDraftRepository) {}

  async byMany(ctx: RequestContext, ownerMembershipIds: readonly string[]): Promise<Map<string, FnaCount>> {
    const out = new Map<string, FnaCount>();
    if (ownerMembershipIds.length === 0) return out;
    const owned = { $match: { ownerMembershipId: { $in: [...ownerMembershipIds] } } };
    const [saved, started] = await Promise.all([
      this.records.aggregate(ctx, [owned, { $group: { _id: '$ownerMembershipId', n: { $sum: 1 }, lastAt: { $max: '$savedAt' } } }]),
      this.drafts.aggregate(ctx, [owned, { $group: { _id: '$ownerMembershipId', steps: { $addToSet: '$step' } } }]),
    ]);
    for (const r of saved) out.set(String(r._id), { finished: r.n as number, lastAt: r.lastAt as Date, draft: null });
    for (const r of started) {
      const draft = (r.steps as string[]).includes('hasil') ? 'hasil' as const : 'pertanyaan' as const;
      out.set(String(r._id), { ...(out.get(String(r._id)) ?? { finished: 0, lastAt: null }), draft });
    }
    return out;
  }
}
