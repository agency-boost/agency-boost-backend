import mongoose from 'mongoose';

/** What one run did. Printed by `run.ts`, so the deploy log is the record of it. */
export interface ProductAktifResult {
  /** Products written *Aktif* on: an agent of some KPM sees them today. */
  on: number;
  /** Products written *Aktif* off, by the reason the first rule below gives. */
  off: number;
  /** Products that had the switch already: a second run, or a row written since. */
  current: number;
}

/**
 * **OD-492's default: the products the owner named as no longer sold** (26 Nov open question 2) — off whatever today's
 * view says; by code, never by name (invariant §4).
 */
export const OD_492_OFF = ['PRUSMART_PLAN', 'PRULINK_GENERASI_BARU_PGB', 'PRULINK_SYARIAH_GENERASI_BARU_PSGB'] as const;

type Row = {
  _id: mongoose.Types.ObjectId;
  code?: string;
  kind?: string;
  lifecycle?: string;
  deletedAt?: Date | null;
  activeByDefault?: boolean;
  releasedTo?: string[] | null;
  firstPublishedAt?: Date | null;
};

/**
 * **Each product's *Aktif* from today's agent view** (P19.37-T1 AC-2; [ADR-0296](../../../docs/04-adr/0296-one-product-page-the-package-premium-tables-aktif-and-the-premium-calculation.md)
 * §2; OD-492; UI-252: *"admin count of active products = agent count"*). Every base product without the switch, of every
 * company, is written once:
 *
 * - **off** — withdrawn or deleted; *Ditutup* (closed to new business); a draft released to no KPM; sold by no KPM (off by
 *   default, and no office switched it on); or one of OD-492's three (`OD_492_OFF`);
 * - **on** — everything else: what agents see today.
 *
 * A rider is left alone (it is never offered on its own). Marked `migrated0083` so `down` takes back only what it wrote.
 * **Idempotent**: a product with the switch already is `current`. On an empty database it reads nothing and creates no
 * collection. Nothing else is touched.
 */
export async function up(db: mongoose.mongo.Db, now: Date): Promise<ProductAktifResult> {
  const result: ProductAktifResult = { on: 0, off: 0, current: 0 };
  const existing = await db.listCollections({ name: 'products' }, { nameOnly: true }).toArray();
  if (existing.length === 0) return result;
  const products = db.collection('products');
  const rows = await products.find({ kind: { $ne: 'rider' } }, {
    projection: { code: 1, kind: 1, lifecycle: 1, deletedAt: 1, activeByDefault: 1, releasedTo: 1, firstPublishedAt: 1, offered: 1 },
  }).sort({ _id: 1 }).toArray() as (Row & { offered?: boolean })[];

  // The products some office switched on itself: on its shelf though the company's default is off.
  const switchedOn = new Set(
    (await db.collection('kpmProductConfigs').find({ active: true, deletedAt: null }, { projection: { productId: 1 } }).toArray())
      .map((c) => String((c as { productId?: unknown }).productId)),
  );

  for (const row of rows) {
    if (typeof row.offered === 'boolean') {
      result.current += 1;
      continue;
    }
    const neverReleased = Array.isArray(row.releasedTo) && row.releasedTo.length === 0 && !row.firstPublishedAt;
    const soldByNone = row.activeByDefault === false && !switchedOn.has(String(row._id));
    const off = row.lifecycle === 'withdrawn' || !!row.deletedAt || row.lifecycle === 'closed_to_new_business'
      || neverReleased || soldByNone || (OD_492_OFF as readonly string[]).includes(row.code ?? '');
    await products.updateOne(
      { _id: row._id, offered: { $exists: false } },
      { $set: { offered: !off, offeredChangedAt: now, offeredChangedBy: null, migrated0083: true } },
    );
    if (off) result.off += 1;
    else result.on += 1;
  }
  return result;
}

/** **Back** (call it by hand): the switch this run wrote is removed; one a person set since is kept. */
export async function down(db: mongoose.mongo.Db): Promise<{ products: number }> {
  const existing = await db.listCollections({ name: 'products' }, { nameOnly: true }).toArray();
  if (existing.length === 0) return { products: 0 };
  const res = await db.collection('products').updateMany(
    { migrated0083: true, offeredChangedBy: null },
    { $unset: { offered: '', offeredChangedAt: '', offeredChangedBy: '', migrated0083: '' } },
  );
  return { products: res.modifiedCount };
}
