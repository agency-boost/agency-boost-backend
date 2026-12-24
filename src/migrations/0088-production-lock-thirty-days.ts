import mongoose from 'mongoose';
import { PRODUCTION } from '@/domain/constants';

/** The number every office was given by `0020`, and the platform default until 24 December 2026. */
const OLD_GRACE_DAYS = 7;

/**
 * **A month's production stays open thirty days after it ends** (owner, 24 December 2026). The carrier's monthly
 * reports reach the office weeks after the month, so the seven days `0020` wrote into every office's own row closed
 * a month before its data could arrive. An office still on those seven gets `PRODUCTION.LOCK_GRACE_DAYS`, marked
 * `migrated0088`; an office with another number chose it and is kept.
 *
 * Nothing else moves: a month's lock is arithmetic on this number, so a month that closed under the seven days and is
 * inside thirty reads open again, and a month locked or reopened by hand keeps its override.
 *
 * **Idempotent**: a second run finds no office on seven.
 */
export async function up(db: mongoose.mongo.Db): Promise<{ updated: number }> {
  const { modifiedCount } = await db.collection('kpms').updateMany(
    { 'settings.productionLockGraceDays': OLD_GRACE_DAYS },
    { $set: { 'settings.productionLockGraceDays': PRODUCTION.LOCK_GRACE_DAYS, migrated0088: true } },
  );
  return { updated: modifiedCount };
}

/** **Back** (call it by hand): the offices this run moved get their seven days again. */
export async function down(db: mongoose.mongo.Db): Promise<{ updated: number }> {
  const { modifiedCount } = await db.collection('kpms').updateMany(
    { migrated0088: true },
    { $set: { 'settings.productionLockGraceDays': OLD_GRACE_DAYS }, $unset: { migrated0088: '' } },
  );
  return { updated: modifiedCount };
}
