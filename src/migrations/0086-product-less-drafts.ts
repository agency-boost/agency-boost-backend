import mongoose from 'mongoose';

/** Who the audit rows name: a job, as `RequestContext.forJob` names one. */
export const PRODUCT_LESS_DRAFTS_ACTOR = 'job:migration-0086-product-less-drafts';

/** What one run did. Printed by `run.ts`, so the deploy log is the record of it (OD-619: *"report the count"*). */
export interface ProductLessDraftsResult {
  /** Live drafts with no product, soft-deleted now. */
  deleted: number;
  /** Live drafts that hold a product: kept. */
  kept: number;
}

/** A proposal with no product: no `items`, or an empty list. */
const NO_PRODUCT = { $or: [{ items: { $exists: false } }, { items: { $size: 0 } }] };

/**
 * **Every live proposal draft with no product, soft-deleted** (P19.43-T3 AC-3; [ADR-0303](../../../docs/04-adr/0303-proposal-fills-in-like-the-financial-needs-analysis-a-lead-card-of-three-rows-one-sheet-for-both-tools-and-no-draft-without-a-product.md)
 * §4; OD-619 by its default; §4.4 and §6 (2 Dec): *"No empty drafts"*). Before 19.43, step ①'s *Lanjut* saved a draft
 * with the lead alone, and *Proposal saya*, the lead sheet and the card showed it with the client's name where a product
 * should be — MICHAEL's on staging (`/proposal/6b0f5c86c191fadef43647bc`) among them. Since 19.43 a proposal is saved
 * with its first product, so these are the last.
 *
 * - **Only a live draft with no product**: `status: 'draft'`, `deletedAt: null`, no item. A draft with a product is the
 *   agent's work and is kept; a finished proposal always holds one. **Nothing else is touched** — no lead, and no
 *   Financial Needs Analysis: MICHAEL's on staging (`/fna/analisa/6afec6fbda50805a52f36c19`) is the agent's (OD-619).
 * - **Soft** (invariant §6): `deletedAt` the run's time, `deletedBy` this job, marked `migrated0086` so `down` restores
 *   exactly these; **audited** — one `proposal.deleted` row each, `reason: product_less`, ids and counts only (ADR-0221
 *   §12: never a name).
 * - **Idempotent**: a second run finds none. On an empty database it reads nothing and creates no collection.
 */
export async function up(db: mongoose.mongo.Db, now: Date): Promise<ProductLessDraftsResult> {
  const result: ProductLessDraftsResult = { deleted: 0, kept: 0 };
  const existing = await db.listCollections({ name: 'proposals' }, { nameOnly: true }).toArray();
  if (existing.length === 0) return result;
  const proposals = db.collection('proposals');
  const audit = db.collection('auditLog');
  const live = { status: 'draft', $and: [{ $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] }] };
  result.kept = await proposals.countDocuments({ ...live, 'items.0': { $exists: true } });
  const rows = await proposals.find({ ...live, $and: [...live.$and, NO_PRODUCT] }, { projection: { kpmId: 1, leadId: 1, ownerMembershipId: 1 } })
    .sort({ _id: 1 }).toArray();
  for (const row of rows) {
    const res = await proposals.updateOne(
      { _id: row._id, status: 'draft', $and: [...live.$and, NO_PRODUCT] },
      { $set: { deletedAt: now, deletedBy: PRODUCT_LESS_DRAFTS_ACTOR, migrated0086: true } },
    );
    if (res.modifiedCount === 0) continue;
    result.deleted += 1;
    await audit.insertOne({
      kpmId: row.kpmId ?? null, actorUserId: PRODUCT_LESS_DRAFTS_ACTOR, effectiveUserId: PRODUCT_LESS_DRAFTS_ACTOR,
      actorMembershipId: null, action: 'proposal.deleted', targetCollection: 'proposals', targetId: String(row._id),
      targetMembershipId: row.ownerMembershipId ?? null, before: { items: 0 }, after: { items: 0, reason: 'product_less' },
      onBehalfOf: false, ip: null, userAgent: null, createdAt: now, updatedAt: now,
    });
  }
  return result;
}

/** **Back** (call it by hand): the drafts this run deleted are live again; one deleted by a person stays deleted. */
export async function down(db: mongoose.mongo.Db): Promise<{ proposals: number }> {
  const existing = await db.listCollections({ name: 'proposals' }, { nameOnly: true }).toArray();
  if (existing.length === 0) return { proposals: 0 };
  const res = await db.collection('proposals').updateMany(
    { migrated0086: true },
    { $set: { deletedAt: null, deletedBy: null }, $unset: { migrated0086: '' } },
  );
  return { proposals: res.modifiedCount };
}
