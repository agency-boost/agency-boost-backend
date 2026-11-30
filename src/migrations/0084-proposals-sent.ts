import mongoose from 'mongoose';

/** What one run did. Printed by `run.ts`, so the deploy log is the record of it. */
export interface ProposalsSentResult {
  /** Finished proposals written *Terkirim*, from their last *Simpan PDF*. */
  sent: number;
  /** Proposals that had `sentAt` already: a second run, or one sent since. */
  current: number;
}

/**
 * **Every proposal finished before *Kirim* existed, *Terkirim*** (P19.38-T3 AC-1; [ADR-0297](../../../docs/04-adr/0297-proposal-and-simulasi-premi-three-steps-one-product-card-proposal-saya-and-kirim.md)
 * §7; OD-563). *Proposal saya* has two tabs, *Draf* and *Terkirim* (R4), and no *Selesai*: a proposal saved as a PDF
 * before 2026-11-30 was the client's PDF, shared from the phone's share sheet (P19.14-T3), so it reads as sent — `sentAt`
 * its `doneAt`, `firstSentAt` its `firstDoneAt`. A draft is left as it is (`sentAt: null`).
 *
 * Only `status: done` with no `sentAt` is written, marked `migrated0084` so `down` takes back only what it wrote.
 * **Idempotent**; on an empty database it reads nothing and creates no collection. Nothing else is touched — no lead.
 */
export async function up(db: mongoose.mongo.Db): Promise<ProposalsSentResult> {
  const result: ProposalsSentResult = { sent: 0, current: 0 };
  const existing = await db.listCollections({ name: 'proposals' }, { nameOnly: true }).toArray();
  if (existing.length === 0) return result;
  const proposals = db.collection('proposals');
  result.current = await proposals.countDocuments({ status: 'done', sentAt: { $ne: null, $exists: true } });
  const rows = await proposals.find(
    { status: 'done', $or: [{ sentAt: { $exists: false } }, { sentAt: null }] },
    { projection: { doneAt: 1, firstDoneAt: 1 } },
  ).sort({ _id: 1 }).toArray();
  for (const row of rows) {
    const doneAt = (row.doneAt as Date | null) ?? null;
    if (!doneAt) continue;
    const res = await proposals.updateOne(
      { _id: row._id, $or: [{ sentAt: { $exists: false } }, { sentAt: null }] },
      { $set: { sentAt: doneAt, firstSentAt: (row.firstDoneAt as Date | null) ?? doneAt, migrated0084: true } },
    );
    result.sent += res.modifiedCount;
  }
  return result;
}

/** **Back** (call it by hand): what this run wrote is removed; a proposal sent with *Kirim* since keeps its own. */
export async function down(db: mongoose.mongo.Db): Promise<{ proposals: number }> {
  const existing = await db.listCollections({ name: 'proposals' }, { nameOnly: true }).toArray();
  if (existing.length === 0) return { proposals: 0 };
  const res = await db.collection('proposals').updateMany(
    { migrated0084: true },
    { $set: { sentAt: null, firstSentAt: null }, $unset: { migrated0084: '' } },
  );
  return { proposals: res.modifiedCount };
}
