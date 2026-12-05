import mongoose from 'mongoose';
import type { Clock } from '@/common/clock/clock.port';
import { up as activationFollowsEdits } from '@/migrations/0079-activation-follows-edits';
import { seedObjectId } from './coaching-fixture';

const TZ = 'Asia/Jakarta';

/**
 * **Phase 19.33's states, seeded** (P19.33-T6 AC-1; ADR-0292; the 24 November brief's R3, UI-226, UI-227): every new
 * state the phase draws, reviewable in a browser on KPM 0417.
 *
 * - **One achieved number** (R3) — the cast the reporting fixture already gives, read now by all three screens:
 *   **Raka** has no upload and typed Rp 120 Jt (*Angka Anda*, *belum diunggah* on Satria's Unit Dashboard); **Pandu**
 *   typed over his uploaded figure after the latest file (*Diubah oleh Anda* on Goal Setting, his number on the
 *   dashboard); **Rina** is uploaded (*Diunggah*). A member with a goal and nothing uploaded or typed reads *Rp 0 / {goal}*
 *   with *belum diunggah* on Agus's dashboard.
 * - **The checklist follows the admin** (UI-226): 0417's newest published checklist gains ***Grow 1, 2, 3, 4*** under
 *   *Pengenalan* as a new version, published yesterday, and every hire inside their 90 days is moved to it (migration
 *   `0079`'s rule) — Rina's checklist shows it with *Baru*, her ticks kept.
 * - **An upcoming campaign** (UI-227): ***Pruprosper*** — next month, whole, open to everybody (*Semua*), no requirement
 *   (a customer cashback), a generated code — chased by Rina, whose Personal Summary reads *Mulai 1 …*.
 *
 * Idempotent: fixed `_id`s and guarded writes; a re-run changes nothing.
 */
export async function seedOneNumberFixture(deps: {
  clock: Clock;
  kpmId: string;
  cast: { rina: string };
}): Promise<{ written: number; guide: string }> {
  const db = mongoose.connection.db!;
  const { clock, kpmId, cast } = deps;
  const now = clock.now();
  const today = clock.localDateFor(TZ, now);
  let written = 0;

  // ---- The checklist the admin edited: a new version with *Grow 1, 2, 3, 4*, published yesterday.
  const templates = db.collection('activationTemplates');
  const newest = await templates.findOne({ kpmId, status: 'published', deletedAt: null }, { sort: { version: -1 } });
  const hasGrow = (t: typeof newest) => (t?.aspects as { items: { code: string }[] }[] | undefined)
    ?.some((a) => a.items.some((i) => i.code === 'GROW_1234')) ?? false;
  if (newest && !hasGrow(newest)) {
    const draft = await templates.findOne({ kpmId, status: 'draft', deletedAt: null });
    if (!draft) {
      const aspects = (newest.aspects as { code: string; items: { displayOrder: number }[] }[]).map((aspect, i) => (i === 0 ? {
        ...aspect,
        items: [...aspect.items, {
          code: 'GROW_1234', label: 'Grow 1, 2, 3, 4', autoLink: null,
          displayOrder: Math.max(0, ...aspect.items.map((item) => item.displayOrder)) + 1,
        }],
      } : aspect));
      const publishedAt = new Date(now.getTime() - 86_400_000);
      await templates.insertOne({
        _id: new mongoose.Types.ObjectId(seedObjectId('one-number-fixture', 'template', kpmId, String(newest.version + 1))),
        kpmId, version: newest.version + 1, status: 'published', publishedAt, aspects, origin: null,
        deletedAt: null, createdBy: null, updatedBy: null, createdAt: publishedAt, updatedAt: publishedAt,
      });
      written += 1;
    }
  }
  // …and its agents' copy, in place, as the training fixtures keep theirs: the page's *Terbitkan* publishes the checklist
  // and then the setting (`publishConfig(['activation_checklist'])`), so no publish bar is left speaking of it.
  const grown = await templates.findOne({ kpmId, status: 'published', deletedAt: null }, { sort: { version: -1 } });
  const [snapshot] = await db.collection('configSnapshots').find({ kpmId, deletedAt: null }).sort({ version: -1 }).limit(1).toArray();
  type ItemView = { code: string; label: string; displayOrder: number; autoLink: string | null; link: unknown };
  type AspectView = { code: string; displayOrder: number; items: ItemView[] };
  const shown = snapshot?.payload?.activationChecklist as { id: string; version: number; aspects: AspectView[] } | null | undefined;
  if (grown && hasGrow(grown) && shown && shown.version < grown.version) {
    const stored = grown.aspects as { code: string; items: { code: string; label: string; displayOrder: number }[] }[];
    const aspects = shown.aspects.map((aspect) => {
      const items = stored.find((a) => a.code === aspect.code)?.items ?? [];
      const added = items.filter((i) => !aspect.items.some((v) => v.code === i.code))
        .map((i) => ({ code: i.code, label: i.label, displayOrder: i.displayOrder, autoLink: null, link: null }));
      return { ...aspect, items: [...aspect.items, ...added] };
    });
    await db.collection('configSnapshots').updateOne({ _id: snapshot._id }, {
      $set: {
        'payload.activationChecklist': {
          ...shown, id: String(grown._id), version: grown.version,
          publishedAt: (grown.publishedAt as Date).toISOString(), aspects,
        },
      },
    });
  }
  // Every hire inside the window moves to the newest version, *Grow* listed as added — the publish's own rule (0079).
  const moved = await activationFollowsEdits(db, now);
  written += moved.moved;

  // ---- Pruprosper: next month, whole, everybody, no requirement — chased by Rina.
  const [y, m] = today.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const startsAt = new Date(clock.startOfLocalDay(TZ, `${next}-01`).getTime());
  const [ny, nm] = next.split('-').map(Number);
  const last = `${next}-${String(new Date(Date.UTC(ny, nm, 0)).getUTCDate()).padStart(2, '0')}`;
  const endsAt = new Date(clock.endOfLocalDay(TZ, last).getTime() - 1);
  if (!(await db.collection('campaigns').findOne({ kpmId, code: 'PRUPROSPER', deletedAt: null }))) {
    await db.collection('campaigns').insertOne({
      _id: new mongoose.Types.ObjectId(seedObjectId('one-number-fixture', 'campaign', kpmId, 'PRUPROSPER')),
      kpmId, code: 'PRUPROSPER', title: 'Pruprosper', description: 'Cashback 25% untuk nasabah yang menutup polis bulan ini.',
      startsAt, endsAt, requirements: [], reward: 'Customer 25% cashback', kind: 'seasonal', subtype: null,
      window: 'campaign_dates', appliesToOrgLevelCodes: [], poster: { emoji: '🎯', color: 'navy', imageKey: null },
      blurb: 'Cashback nasabah 25%', status: 'active', archivedAt: null, version: 1, deletedAt: null,
      createdBy: null, updatedBy: null, createdAt: now, updatedAt: now,
    });
    written += 1;
  }
  if (!(await db.collection('campaignChases').findOne({ kpmId, membershipId: cast.rina, campaignCode: 'PRUPROSPER', deletedAt: null }))) {
    await db.collection('campaignChases').insertOne({
      _id: new mongoose.Types.ObjectId(seedObjectId('one-number-fixture', 'chase', kpmId, cast.rina, 'PRUPROSPER')),
      kpmId, membershipId: cast.rina, campaignCode: 'PRUPROSPER', chasing: true, chasedAt: now, unchasedAt: null,
      closedBy: null, deletedAt: null, createdAt: now, updatedAt: now,
    });
    written += 1;
  }

  const guide = `
PHASE 19.33 — one achieved number and the small fixes (KPM 0417)
  /goals, /summary (opens on Tahunan), /unit/dashboard — one number for each person (R3):
    raka@…   no upload, typed Rp 120 Jt: "Angka Anda"; Satria's dashboard row "belum diunggah"
    pandu@…  typed over his upload after the latest file: "Diubah oleh Anda" + "Pakai otomatis"; his number on the dashboard
    rina@…   uploaded: "Diunggah". agus@… → /unit/dashboard: a member with nothing uploaded reads "Rp 0 / {goal}" + "belum diunggah"
    The group's target is every member's yearly goal (the ⓘ says "Target = goal tahunan n orang").
  /kpm/settings/activation-checklist — items read "Manual" or "Otomatis · …"; the note says changes reach every new hire.
    rina@kpm0417.test → /activation: "Grow 1, 2, 3, 4" with "Baru", her ticks kept (${moved.moved} moved now).
  /kpm/settings/campaigns › Tambah campaign — no Kode, Bulan mulai / selesai, Semua, Gambar, Yang harus dicapai optional.
    Pruprosper (${next}): no requirement, open to everybody; rina's /summary chasing row reads "Mulai 1 …".
  /kpm/overview Activation card and /new-hires "Teraktivasi" — one count.
  /surveys/{id} on a phone — Kembali / Lanjut under the question. /events — cards one height.
  /recruitment/pitch-materials — all six equal. /people/members › a member — the email on its own row.
`;
  return { written, guide };
}
