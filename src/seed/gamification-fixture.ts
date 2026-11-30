import mongoose from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { addDays } from '@/common/time/local-day';
import { DEFAULT_TENANT_TIMEZONE } from '@/domain/constants';

/**
 * **Points, streaks and tiers to look at in 0417** (P19.35-T4 AC-1; ADR-0294; the 24 Nov brief R4–R8, Cases 6, 7, 10).
 *
 * **The ledger is not seeded.** Points are what the sources say (ADR-0294 §2): the office's first read of the year
 * settles every source the seed wrote — the leaderboard and *Bintang KPM* the first time anybody opens them, each
 * member's Pencapaian the first time they do. What this adds is **activity days**, so the tiers above Silver exist:
 *
 * | Who | What is added | What it shows |
 * |---|---|---|
 * | Wilson (the Owner) | from the day after he joined to 30 days ago, each day he had none: one contact, six presentations | **Platinum** |
 * | Dewi (AAB) | the same span, each day she had none: one contact, two presentations | **Gold** |
 *
 * **Never the last 30 days**, which every other fixture's windows and counts read (*Laporan aktivitas tim*, usage,
 * the week's and the month's activity), nor a day the member already has: nothing another fixture says about a day
 * changes. With what the rest of the seed holds, 0417 shows every state the brief draws: most of the office Silver and
 * the newest agents Bronze; streaks logged today, not yet logged today (Case 6) and broken (Case 7); a podium; a winner
 * for every *Bintang KPM*; and a *Naik tier* list for the month.
 *
 * **Idempotent**: an upsert on `(kpmId, membershipId, localDate)` that writes only on insert.
 */
export interface GamificationFixtureDeps {
  clock: Clock;
  kpmId: string;
  cast: { owner: string; dewi: string };
}

/** The Owner's day: one contact made, six presentations given. */
const OWNER_DAY: Record<string, number> = { LEADS_CONTACTED: 1, SELL_PRESENTATION: 6 };
/** Dewi's day: one contact made, two presentations given. */
const DEWI_DAY: Record<string, number> = { LEADS_CONTACTED: 1, SELL_PRESENTATION: 2 };

export async function seedGamificationFixture(deps: GamificationFixtureDeps): Promise<{ written: number; guide: string }> {
  const { clock, kpmId, cast } = deps;
  const db = mongoose.connection.db!;
  const logs = db.collection('activityLogs');
  const now = clock.now();
  const today = clock.localDateFor(DEFAULT_TENANT_TIMEZONE, now);
  const until = addDays(today, -30);

  // The vocabulary the office's days are written in: the ids and codes of a day already there.
  const sample = await logs.findOne({ kpmId, deletedAt: null, 'entries.activityTypeCode': 'SELL_PRESENTATION' });
  const vocabulary = ((sample?.entries ?? []) as { activityTypeId: string; activityTypeCode: string }[])
    .map(({ activityTypeId, activityTypeCode }) => ({ activityTypeId, activityTypeCode }));
  if (vocabulary.length === 0) return { written: 0, guide: 'Gamification: no activity vocabulary in 0417, nothing added.' };

  let written = 0;
  const fill = async (membershipId: string, counts: Record<string, number>) => {
    const member = await db.collection('memberships').findOne({ _id: new mongoose.Types.ObjectId(membershipId) });
    // From the day after they joined: a member's first activity is never on, or before, the day they joined.
    const joined = typeof member?.joinDate === 'string' ? addDays(member.joinDate, 1) : addDays(until, 1);
    const entries = vocabulary.map((e) => ({ ...e, count: counts[e.activityTypeCode] ?? 0 }));
    const totalCount = entries.reduce((sum, e) => sum + e.count, 0);
    for (let localDate = joined; localDate <= until; localDate = addDays(localDate, 1)) {
      const key = { kpmId, membershipId, localDate, deletedAt: null };
      const result = await logs.updateOne(key, {
        $setOnInsert: {
          ...key, entries, totalCount, source: 'self', enteredByMembershipId: membershipId, version: 1, frozenAt: null,
          corrections: [], createdBy: membershipId, updatedBy: membershipId, createdAt: now, updatedAt: now,
        },
      }, { upsert: true });
      if (result.upsertedCount > 0) written += 1;
    }
  };
  await fill(cast.owner, OWNER_DAY);
  await fill(cast.dewi, DEWI_DAY);

  return {
    written,
    guide: 'Gamification (0417): Wilson Platinum, Dewi Gold, most of the office Silver. Points are settled from the '
      + 'sources on the first open of Pencapaian or the Leaderboard.',
  };
}
