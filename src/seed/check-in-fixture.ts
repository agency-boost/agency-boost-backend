import mongoose from 'mongoose';
import type { Clock } from '@/common/clock/clock.port';
import { addDays } from '@/common/time/local-day';
import { ACTIVITY_FROM_CALENDAR, DEFAULT_TENANT_TIMEZONE } from '@/domain/constants';
import { seedObjectId } from './coaching-fixture';

/**
 * **Calendar answers, QR check-in and activity from Calendar** (P19.34-T4 AC-1; ADR-0293; the 24 Nov brief R9, R11,
 * UI-231, UI-235, UI-239, Cases 8 and 9) in office 0417.
 *
 * **The event** — *Kickoff Desember 2026*, a *Pelatihan* for every agent, **begun 90 minutes before the seed runs** and
 * lasting eight hours, so its check-in is open at once and stays open until after the *Rapat leader* ends:
 *
 * - *Changed 2026-11-30 (the walk of Phases 19.32–19.41, finding 4):* it started **10 minutes after the run**. The *Rapat
 *   leader* `configure()` writes runs from an hour before the run to six hours after (`events-fixture.ts`, which pins it
 *   *running*), so both were open at once, and Home's card — **the soonest open event by its start** (`GET
 *   /events/check-in/open`; OD-604) — gave the Owner's *Tampilkan QR* to the *Rapat leader*. Starting before the huddle,
 *   the Kickoff is the Owner's card, Rina's and Agus's for as long as either is open; the huddle keeps its own times.
 *
 * | Who | Answer | Check-in | Where they are on *Daftar hadir* |
 * |---|---|---|---|
 * | Sari | *Hadir* | QR, 30 minutes before the seed's now | Check-in |
 * | Indah | none | QR, 2 minutes after Sari — Case 8, *walked in without RSVP* | Check-in |
 * | Dewi | *Hadir* | by hand, by the Owner, 2 minutes after Indah — *oleh admin* | Check-in |
 * | Agus | *Hadir* | — | Tidak datang |
 * | Budi | *Tolak* — *Ada janji nasabah* | — | Tidak ikut |
 * | Rina | none | — | Tidak ikut — and **her Home shows the card with *Scan QR*** |
 *
 * The Owner's Home shows the card with *Tampilkan QR*. Each check-in added one to *Menghadiri meeting atau training…*
 * today, with its receipt, so Log Activity says *· dari Calendar*. **Agus is the one who stays away**: the reporting
 * fixture's Agus has never used the app (`kpm-overview.md`), and a check-in would credit him activity today. *Amended
 * 2026-11-30*: until then the two were the other way round (Agus by QR, Sari away).
 *
 * **Rina's calendar** (UI-231, UI-235): yesterday a *1:1 coaching* Sari held with her, answered *Hadir*, and her own
 * *Pertemuan nasabah* with Ibu Sella — both counted (*dari Calendar*) the first time Rina or Sari opens Home or Log
 * Activity; tomorrow a 1:1 Sari **placed** on her calendar, not yet answered (hatched), and Agus's *Unit meeting*, which
 * she answered *Tolak* (faded and struck).
 *
 * **Written once, until `--reset`**: each `_id` is derived (`seedObjectId`); a later run keeps the times it was written
 * for — re-seed with `--reset` to have the event open again.
 */

const DAY_MS = 86_400_000;
const MINUTE = 60_000;

export interface CheckInFixtureDeps {
  clock: Clock;
  kpmId: string;
  cast: { owner: string; agus: string; sari: string; rina: string; budi: string; dewi: string; indah: string };
}

const idOf = (kpmId: string, ...parts: string[]) => new mongoose.Types.ObjectId(seedObjectId('check-in-fixture', kpmId, ...parts));

/** An office wall-clock time on a date, as an instant (Jakarta, UTC+7: the office's zone, ADR-0016). */
const at = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`);

export async function seedCheckInFixture(deps: CheckInFixtureDeps): Promise<{ written: number; guide: string }> {
  const { clock, kpmId, cast } = deps;
  const db = mongoose.connection.db!;
  const now = clock.now();
  const today = clock.localDateFor(DEFAULT_TENANT_TIMEZONE, now);
  const yesterday = addDays(today, -1);
  const tomorrow = addDays(today, 1);
  let written = 0;

  // ---------------------------------------------------------------- the event and its answers
  const eventId = idOf(kpmId, 'event', 'kickoff');
  if (!(await db.collection('events').findOne({ _id: eventId }))) {
    // Before the *Rapat leader*'s start (an hour before the run), so it is the soonest open event (OD-604).
    const startsAt = new Date(now.getTime() - 90 * MINUTE);
    await db.collection('events').insertOne({
      _id: eventId, kpmId, code: 'KICKOFF_DESEMBER', typeCode: 'TRAINING', title: 'Kickoff Desember 2026',
      blurb: 'Target dan strategi bulan Desember.', description: 'Kickoff bulanan: target Desember, kampanye, dan pengakuan.',
      startsAt, endsAt: new Date(startsAt.getTime() + 8 * 60 * MINUTE),
      location: 'Kantor KPM, Ruang serbaguna', locationUrl: null,
      audience: { issuer: 'kpm', scope: 'all_agents', inviteeMembershipIds: [] },
      version: 1, status: 'active', archivedAt: null, deletedAt: null,
      createdBy: cast.owner, updatedBy: cast.owner, createdAt: now, updatedAt: now,
    });
    written += 1;
    const row = (membershipId: string, over: Record<string, unknown>) => ({
      _id: idOf(kpmId, 'rsvp', membershipId), kpmId, eventId: String(eventId), membershipId,
      rsvpStatus: null, rsvpAt: null, cancelledAt: null, declineReason: null, claimedAt: null,
      confirmedAttended: null, confirmedByMembershipId: null, confirmedAt: null,
      checkedInAt: null, checkInMethod: null, checkedInByMembershipId: null,
      deletedAt: null, createdBy: membershipId, updatedBy: membershipId, createdAt: now, updatedAt: now, ...over,
    });
    const answered = new Date(now.getTime() - DAY_MS);
    const checked = (minutes: number, method: 'qr' | 'manual', by: string) => ({
      checkedInAt: new Date(now.getTime() + minutes * MINUTE), checkInMethod: method, checkedInByMembershipId: by,
      confirmedAttended: true, confirmedAt: new Date(now.getTime() + minutes * MINUTE),
      confirmedByMembershipId: method === 'manual' ? by : null,
    });
    const rows = [
      row(cast.sari, { rsvpStatus: 'going', rsvpAt: answered, ...checked(-30, 'qr', cast.sari) }),
      row(cast.indah, { ...checked(-28, 'qr', cast.indah) }),
      row(cast.dewi, { rsvpStatus: 'going', rsvpAt: answered, ...checked(-26, 'manual', cast.owner) }),
      row(cast.agus, { rsvpStatus: 'going', rsvpAt: answered }),
      row(cast.budi, { rsvpStatus: 'cancelled', cancelledAt: answered, declineReason: 'Ada janji nasabah' }),
    ];
    await db.collection('eventRsvps').insertMany(rows);
    written += rows.length;
    // Each check-in counted once in its member's Log Activity today, with its receipt (ADR-0293 §6).
    for (const membershipId of [cast.sari, cast.indah, cast.dewi]) {
      written += await creditToday(kpmId, membershipId, today, String(eventId), now);
    }
  }

  // ---------------------------------------------------------------- Rina's calendar
  const entry = (key: string, over: Record<string, unknown>) => ({
    _id: idOf(kpmId, 'entry', key), kpmId, notes: '', startsOn: null, endsOn: null, allDay: false, version: 1,
    deletedAt: null, createdAt: now, updatedAt: now, ...over,
  });
  const attendee = (membershipId: string, answer: string, placed = false) => ({
    membershipId, placed, answer, answeredAt: answer === 'pending' ? null : now, addedAt: now,
  });
  const entries = [
    entry('coaching-yesterday', {
      organiserMembershipId: cast.sari, type: 'coaching', title: '1:1 dengan Rina',
      startsAt: at(yesterday, '16:00'), endsAt: at(yesterday, '17:00'), attendees: [attendee(cast.rina, 'accepted')],
      createdBy: cast.sari, updatedBy: cast.sari,
    }),
    entry('client-yesterday', {
      organiserMembershipId: cast.rina, type: 'client', title: 'Presentasi · Ibu Sella', notes: 'Kopi Kenangan, Jl. Sudirman',
      startsAt: at(yesterday, '14:00'), endsAt: at(yesterday, '15:30'), attendees: [], createdBy: cast.rina, updatedBy: cast.rina,
    }),
    entry('block-tomorrow', {
      organiserMembershipId: cast.sari, type: 'coaching', title: '1:1 dengan Sari',
      startsAt: at(tomorrow, '16:00'), endsAt: at(tomorrow, '17:00'), attendees: [attendee(cast.rina, 'pending', true)],
      createdBy: cast.sari, updatedBy: cast.sari,
    }),
    entry('declined-tomorrow', {
      organiserMembershipId: cast.agus, type: 'meeting', title: 'Unit meeting',
      startsAt: at(tomorrow, '17:30'), endsAt: at(tomorrow, '18:00'),
      attendees: [attendee(cast.rina, 'declined'), attendee(cast.sari, 'accepted')], createdBy: cast.agus, updatedBy: cast.agus,
    }),
  ];
  for (const row of entries) {
    if (await db.collection('calendarEvents').findOne({ _id: row._id })) continue;
    await db.collection('calendarEvents').insertOne(row);
    written += 1;
  }

  return {
    written,
    guide: [
      'Check-in (P19.34): *Kickoff Desember 2026* is open now in 0417 (it began 90 minutes ago, before the Rapat leader,',
      '  so it is the soonest open event) — the Owner’s Home shows *Tampilkan QR* for it,',
      '  rina@kpm0417.test’s Home *Scan QR*; *Daftar hadir*: Sari and Indah (QR), Dewi (by hand) · Agus · Budi (Tolak).',
      '  Rina’s Calendar: yesterday’s 1:1 with Sari and Presentasi · Ibu Sella count *dari Calendar* on first open;',
      '  tomorrow a placed 1:1 to answer (hatched) and a Unit meeting she declined (faded, struck).',
    ].join('\n'),
  };
}

/** One more *Menghadiri meeting atau training…* today, with its receipt — as `ActivityCredits.creditCheckIn` writes it. */
async function creditToday(kpmId: string, membershipId: string, today: string, eventId: string, now: Date): Promise<number> {
  const db = mongoose.connection.db!;
  const code = ACTIVITY_FROM_CALENDAR.EVENT_CODE;
  const type = await db.collection('activityTypes').findOne({ kpmId, code, deletedAt: null });
  if (!type) return 0;
  await db.collection('activityCredits').updateOne(
    { kpmId, membershipId, source: 'event_check_in', sourceId: eventId, deletedAt: null },
    {
      $setOnInsert: {
        localDate: today, activityTypeCode: code, baseline: false, creditedAt: now,
        createdBy: membershipId, updatedBy: membershipId, createdAt: now, updatedAt: now,
      },
    },
    { upsert: true },
  );
  const logs = db.collection('activityLogs');
  const day = await logs.findOne({ kpmId, membershipId, localDate: today, deletedAt: null });
  if (!day) {
    await logs.insertOne({
      kpmId, membershipId, localDate: today,
      entries: [{ activityTypeId: String(type._id), activityTypeCode: code, count: 1 }],
      totalCount: 1, source: 'self', enteredByMembershipId: membershipId, version: 1, frozenAt: null, corrections: [],
      deletedAt: null, createdBy: membershipId, updatedBy: membershipId, createdAt: now, updatedAt: now,
    });
  } else if ((day.entries as { activityTypeCode: string }[]).some((e) => e.activityTypeCode === code)) {
    await logs.updateOne(
      { _id: day._id, 'entries.activityTypeCode': code },
      { $inc: { 'entries.$.count': 1, totalCount: 1, version: 1 } },
    );
  } else {
    await logs.updateOne(
      { _id: day._id },
      { $push: { entries: { activityTypeId: String(type._id), activityTypeCode: code, count: 1 } } as never, $inc: { totalCount: 1, version: 1 } },
    );
  }
  return 2;
}
