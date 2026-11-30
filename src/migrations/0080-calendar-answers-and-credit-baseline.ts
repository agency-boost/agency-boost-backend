import mongoose from 'mongoose';

/** What one run did. Printed by `run.ts`, so the deploy log is the record of it. */
export interface CalendarAnswersAndCreditBaselineResult {
  /** Entries whose placed member was given `pending`. */
  placedAnswered: number;
  /** Baseline credits written: an ended entry and a person it would have counted for. */
  baselined: number;
}

/** The entry types the Calendar's count reads (`ACTIVITY_FROM_CALENDAR.ENTRY_TYPES`), as they stood when this was written. */
const COUNTED_TYPES = ['coaching', 'client'];

type Entry = {
  _id: mongoose.Types.ObjectId;
  kpmId: string;
  organiserMembershipId: string;
  attendees?: { membershipId: string; answer?: string | null }[];
};

/**
 * **Calendar answers for placed members, and nothing counted twice** (P19.34-T1, T3;
 * [ADR-0293](../../../docs/04-adr/0293-calendar-answers-qr-check-in-and-activity-from-calendar.md) §1, §6):
 *
 * 1. **Every placed member answers** (ADR-0293 §1, amending ADR-0098): an attendee with `placed: true` and no answer is
 *    given `pending` — *Belum menjawab*, hatched on their calendar — in every entry, a deleted one included.
 * 2. **A baseline for the Calendar's count**: for each *1:1 coaching* and *Pertemuan nasabah* entry, not deleted, that
 *    had **ended by this run**, a credit row `baseline: true` — no day, no row, nothing added — for its organiser and for
 *    each attendee who had answered *Hadir* (`accepted`). The count reads a receipt as *already counted*, so what
 *    happened before the count existed — and may already be in somebody's own log — is never added again.
 *
 * **Idempotent**: an answer already given is kept; a credit is an upsert on its unique key, so a second run writes
 * nothing. On an empty database it reads nothing and creates no collection.
 */
export async function up(db: mongoose.mongo.Db, now: Date): Promise<CalendarAnswersAndCreditBaselineResult> {
  const result: CalendarAnswersAndCreditBaselineResult = { placedAnswered: 0, baselined: 0 };
  const existing = await db.listCollections({ name: 'calendarEvents' }, { nameOnly: true }).toArray();
  if (existing.length === 0) return result;
  const entries = db.collection('calendarEvents');

  const placed = await entries.updateMany(
    { attendees: { $elemMatch: { placed: true, answer: null } } },
    { $set: { 'attendees.$[p].answer': 'pending' } },
    { arrayFilters: [{ 'p.placed': true, 'p.answer': null }] },
  );
  result.placedAnswered = placed.modifiedCount;

  const ended = await entries.find(
    { type: { $in: COUNTED_TYPES }, deletedAt: null, endsAt: { $lte: now } },
    { projection: { kpmId: 1, organiserMembershipId: 1, attendees: 1 } },
  ).toArray() as unknown as Entry[];
  const credits = db.collection('activityCredits');
  for (const entry of ended) {
    const people = [
      entry.organiserMembershipId,
      ...(entry.attendees ?? []).filter((a) => a.answer === 'accepted').map((a) => a.membershipId),
    ];
    for (const membershipId of new Set(people)) {
      const key = { kpmId: entry.kpmId, membershipId, source: 'calendar_entry', sourceId: String(entry._id), deletedAt: null };
      const written = await credits.updateOne(key, {
        $setOnInsert: {
          ...key, localDate: null, activityTypeCode: null, baseline: true, creditedAt: now,
          createdBy: null, updatedBy: null, createdAt: now, updatedAt: now,
        },
      }, { upsert: true });
      if (written.upsertedCount > 0) result.baselined += 1;
    }
  }
  return result;
}
