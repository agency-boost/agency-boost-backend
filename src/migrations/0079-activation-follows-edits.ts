import { DateTime } from 'luxon';
import mongoose from 'mongoose';
import { ACTIVATION } from '@/domain/constants';
import { activationEndsOn, followsAdminEdits, itemsAddedOnRepin } from '@/modules/activation/activation-rules';

/** What one run did. Printed by `run.ts`, so the deploy log is the record of it. */
export interface ActivationFollowsEditsResult {
  /** Open activations inside their window moved to their office's newest published version. */
  moved: number;
  /** Items listed as added (*Baru*) across them. */
  added: number;
  /** Open activations on an older version left where they were: past the window, or expired. */
  kept: number;
}

type Item = { code: string };
type Template = { _id: mongoose.Types.ObjectId; kpmId: string; version: number; publishedAt?: Date | null; aspects?: { items?: Item[] }[] };
type Progress = {
  _id: mongoose.Types.ObjectId; kpmId: string; templateVersion: number; startDate: string;
  addedItems?: { code: string; addedAt: Date }[]; templateId: string;
};

const codesOf = (t: Template | undefined): string[] => (t?.aspects ?? []).flatMap((a) => (a.items ?? []).map((i) => i.code));

/**
 * **The hires already inside their 90 days get the admin's edits** (P19.33-T3; UI-226 of 24 November 2026; ADR-0292 §4).
 * From this phase a publish re-pins the open activations inside the window (`ActivationService.followEdits`); this does it
 * once for every publish made before it — Felicia, day 16, still on the list the office replaced.
 *
 * For every office, every open activation (not graduated, not deleted) pinned to a version older than the office's newest
 * published one, **inside the window** (`followsAdminEdits`: open, its day at most `settings.activationWindowDays`, else
 * `ACTIVATION.WINDOW_DAYS`, in the office's timezone, `Asia/Jakarta` without one):
 *
 * - `templateId` and `templateVersion` become the newest version's; **the ticks stay** (by code, invariant §4);
 * - each item the newest version holds that the pinned one did not is pushed onto `addedItems`, `addedAt` the newest
 *   version's `publishedAt` (else this run's `now`) — the *Baru* tag;
 * - `migrated0079` keeps the version it left and the codes it added, for `down`.
 *
 * An activation past its window or expired is `kept`. **Idempotent**: a moved row is on the newest version and is not
 * read again. On an empty database it reads nothing and creates no collection.
 */
export async function up(db: mongoose.mongo.Db, now: Date): Promise<ActivationFollowsEditsResult> {
  const result: ActivationFollowsEditsResult = { moved: 0, added: 0, kept: 0 };
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
  if (!names.includes('activationTemplates') || !names.includes('activationProgress')) return result;

  const templates = await db.collection('activationTemplates')
    .find({ status: 'published', deletedAt: null }, { projection: { kpmId: 1, version: 1, publishedAt: 1, aspects: 1 } })
    .toArray() as unknown as Template[];
  const byOffice = new Map<string, Map<number, Template>>();
  for (const t of templates) {
    if (!byOffice.has(t.kpmId)) byOffice.set(t.kpmId, new Map());
    byOffice.get(t.kpmId)!.set(t.version, t);
  }

  const progress = db.collection('activationProgress');
  for (const [kpmId, versions] of byOffice) {
    const newest = versions.get(Math.max(...versions.keys()))!;
    const kpm = await db.collection('kpms').findOne(
      { _id: mongoose.isValidObjectId(kpmId) ? new mongoose.Types.ObjectId(kpmId) : (kpmId as never) },
      { projection: { timezone: 1, settings: 1 } },
    ) as { timezone?: string; settings?: { activationWindowDays?: number } } | null;
    const timezone = kpm?.timezone ?? 'Asia/Jakarta';
    const windowDays = kpm?.settings?.activationWindowDays ?? ACTIVATION.WINDOW_DAYS;
    const today = DateTime.fromJSDate(now, { zone: timezone }).toFormat('yyyy-MM-dd');
    const open = await progress.find({
      kpmId, graduatedAt: null, deletedAt: null, templateVersion: { $lt: newest.version },
    }).toArray() as unknown as Progress[];

    for (const doc of open) {
      const days = DateTime.fromFormat(today, 'yyyy-MM-dd', { zone: timezone })
        .diff(DateTime.fromFormat(doc.startDate, 'yyyy-MM-dd', { zone: timezone }), 'days').days;
      const day = Math.max(ACTIVATION.DAY_INDEX_BASE, Math.round(days) + ACTIVATION.DAY_INDEX_BASE);
      const state = today >= activationEndsOn(timezone, doc.startDate) ? 'expired' : 'open';
      if (!followsAdminEdits({ state, day, windowDays })) {
        result.kept += 1;
        continue;
      }
      const added = itemsAddedOnRepin(
        codesOf(versions.get(doc.templateVersion)), codesOf(newest), (doc.addedItems ?? []).map((a) => a.code),
      );
      const addedAt = newest.publishedAt ?? now;
      await progress.updateOne({ _id: doc._id }, {
        $set: {
          templateId: String(newest._id), templateVersion: newest.version,
          migrated0079: { templateId: doc.templateId, templateVersion: doc.templateVersion, added },
        },
        $push: { addedItems: { $each: added.map((code) => ({ code, addedAt })) } },
        $inc: { version: 1 },
      } as never);
      result.moved += 1;
      result.added += added.length;
    }
  }
  return result;
}

/**
 * **Back to the versions they were on** (call it by hand): each row `up` moved returns to the version in `migrated0079`,
 * the codes it added leave `addedItems`, and the marker goes. A tick made since on an added item stays in `items` —
 * sparse by code, read by no version that lacks it — so nothing anybody did is erased.
 */
export async function down(db: mongoose.mongo.Db): Promise<{ restored: number }> {
  const names = (await db.listCollections({ name: 'activationProgress' }, { nameOnly: true }).toArray());
  if (names.length === 0) return { restored: 0 };
  const progress = db.collection('activationProgress');
  const moved = await progress.find({ migrated0079: { $exists: true } }).toArray() as unknown as
    (Progress & { migrated0079: { templateId: string; templateVersion: number; added: string[] } })[];
  for (const doc of moved) {
    await progress.updateOne({ _id: doc._id }, {
      $set: { templateId: doc.migrated0079.templateId, templateVersion: doc.migrated0079.templateVersion },
      $pull: { addedItems: { code: { $in: doc.migrated0079.added } } },
      $unset: { migrated0079: '' },
    } as never);
  }
  return { restored: moved.length };
}
