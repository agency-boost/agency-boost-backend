import mongoose from 'mongoose';
import type { Clock } from '@/common/clock/clock.port';
import { WHOLE_OFFICE_SEED } from './whole-office-fixture';

/**
 * **Home's new order and the welcome tour, to look at in 0417** (P19.36-T3 AC-1; ADR-0295; the 24 Nov brief R10, UI-237,
 * UI-240, Cases 1 and 2; `functional/home.md`, *Seed*).
 *
 * Most of what Home draws now is seeded already — the points, streaks and tiers (`gamification-fixture.ts`), the event
 * whose check-in is open (`check-in-fixture.ts`), *Bintang KPM*'s winners and *Naik tier*, the leaderboard — and every
 * Home variant has somebody behind it:
 *
 * | Sign in as | Home shows |
 * |---|---|
 * | `agus@kpm0417.test` (AB) | the AB's order: *Buat proposal* orange + *Tambah user*, six tiles (*Active Agent*, *Coaching 7 hari*, *New hires*), *Laporan aktivitas tim* |
 * | `hilmy@kpm0417.test` (new agent) | **Case 1**: the popup *Selamat datang di tim MAYA* · *Siapkan 5 hal, ±5 menit.* — he joined the insurer the month he joined 0417 (`new-hire-months-fixture.ts`) and his 90-Day Activation runs: the *90 hari* tile and five steps. *Nanti* shows Home's strip |
 * | `zahra@kpm0417.test` (new agent) | **mid-tour**: the guide bar on *Langkah 3 dari 5 · Lainnya › Leads*; *90 hari* |
 * | `dimas@kpm0417.test`, `indah@kpm0417.test` (new agents, an activation running) | *90 hari*; *Aktivitas 7 hari terakhir* with **a day of nothing** — Dimas's four days back, Indah's the oldest — the navy ✕ box, every column a button to that day |
 * | `arini@kpm0417.test` (senior agent: joined the insurer 13 months before the run) | *Goal tahun ini*; four steps, were she offered the tour |
 * | `siti@kpm0417.test` (new agent, her activation over) | *Goal tahun ini* too (OD-542), the chart and its dashed average |
 *
 * **Hilmy and Zahra are the two new hires of the month under Maya** (`whole-office-fixture.ts`), each with an activation.
 * The tour is offered to somebody placed under a leader by their own joining (OD-540), so this file writes Hilmy's
 * `joined` edge as his own — he joined through Maya's link — and he is offered it for 30 days after the first run
 * (OD-541). The seed's other placements are written by nobody in particular and are never offered it. A later run
 * without `--reset` keeps the join dates, and after 30 days Hilmy is not offered it; Zahra keeps her step.
 *
 * **Case 2** (an agent three years at the insurer, invited, whose tour ends after step 4) is not seeded: the demo's
 * veterans all joined 0417 months ago, and their 30 days are gone. `tour.tenancy.spec.ts` holds it.
 *
 * **Idempotent**: Hilmy's insurer month is set to his join date's month each run (the same answer), and Zahra's tour row
 * is written only when she has none — a walk that moved her on is kept.
 */
export interface HomeTourFixtureDeps {
  clock: Clock;
  kpmId: string;
}

export async function seedHomeTourFixture(deps: HomeTourFixtureDeps): Promise<{ written: number; guide: string }> {
  const { clock, kpmId } = deps;
  const now = clock.now();
  const db = mongoose.connection.db!;
  const memberOf = async (email: string) => {
    const user = await db.collection('users').findOne({ email, deletedAt: null });
    if (!user) return null;
    const member = await db.collection('memberships').findOne({ kpmId, userId: String(user._id), status: 'active', deletedAt: null });
    return member ? { user, member } : null;
  };

  let written = 0;
  const hilmy = await memberOf(WHOLE_OFFICE_SEED.hilmy.email);
  if (hilmy) {
    // Joined through Maya's link: his `joined` edge is his own (`placedByALeaderIn`), as registering on it writes it.
    const membershipId = String(hilmy.member._id);
    const edge = await db.collection('membershipHistory').updateOne(
      { kpmId, membershipId, eventType: 'joined', actorUserId: null, deletedAt: null },
      { $set: { actorUserId: String(hilmy.user._id), actorMembershipId: membershipId } },
    );
    written += edge.modifiedCount;
    if (typeof hilmy.member.joinDate === 'string') {
      const month = (hilmy.member.joinDate as string).slice(0, 7);
      const result = await db.collection('users').updateOne(
        { _id: hilmy.user._id, companyJoinMonth: { $ne: month } }, { $set: { companyJoinMonth: month } },
      );
      written += result.modifiedCount;
    }
  }

  const zahra = await memberOf(WHOLE_OFFICE_SEED.zahra.email);
  if (zahra) {
    const membershipId = String(zahra.member._id);
    const result = await db.collection('memberTours').updateOne(
      { kpmId, membershipId, deletedAt: null },
      {
        $setOnInsert: {
          kpmId, membershipId, state: 'running', step: 3, steps: ['goal', 'activity', 'leads', 'calendar', 'activation'],
          startedAt: zahra.member.joinedAt ?? null, endedAt: null, deletedAt: null,
          createdBy: membershipId, updatedBy: membershipId, createdAt: now, updatedAt: now,
        },
      },
      { upsert: true },
    );
    written += result.upsertedCount;
  }

  return {
    written,
    guide: 'Home (P19.36): hilmy@kpm0417.test — the welcome popup, five steps, the 90 hari tile (Case 1); '
      + 'zahra@kpm0417.test — mid-tour on Langkah 3 dari 5; dimas@ / indah@ — a day of nothing '
      + 'in Aktivitas 7 hari terakhir; arini@ — Goal tahun ini (a senior agent), siti@ too (her activation over); agus@ — the AB’s Home.',
  };
}
