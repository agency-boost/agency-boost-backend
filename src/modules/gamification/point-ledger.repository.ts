import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { FilterQuery, Model } from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { TenantScopedRepository } from '@/common/tenancy/tenant-scoped.repository';
import { PointAccount, PointAccountDocument, PointSettlement, PointSettlementDocument } from './point-account.schema';
import { PointEntry, PointEntryDocument } from './point-entry.schema';

/** A row to write if its key is not already there. */
export type NewPointEntry = Pick<
  PointEntry, 'membershipId' | 'source' | 'sourceKey' | 'points' | 'localDate' | 'year' | 'refId' | 'detail' | 'earnedAt'
>;

/** The points ledger, through the chokepoint (invariant §1; P19.35-T1). No unscoped method. */
@Injectable()
export class PointLedgerRepository extends TenantScopedRepository<PointEntryDocument> {
  constructor(@InjectModel(PointEntry.name) model: Model<PointEntryDocument>) {
    super(model, 'pointLedger');
  }

  /**
   * **Every row whose key is not yet written, written once** (ADR-0294 §2): an upsert on the unique key that sets only
   * on insert, so two settles at once, a signal and a settle, or a second run write nothing twice. Answers how many were
   * new.
   */
  async insertMissing(ctx: RequestContext, rows: readonly NewPointEntry[]): Promise<number> {
    if (rows.length === 0) return 0;
    let inserted = 0;
    for (let at = 0; at < rows.length; at += 500) {
      const chunk = rows.slice(at, at + 500);
      const result = await this.model.bulkWrite(
        chunk.map((row) => {
          const filter = this.scope(
            ctx, 'insertMissing', { membershipId: row.membershipId, sourceKey: row.sourceKey } as FilterQuery<PointEntryDocument>,
          );
          return {
            updateOne: {
              filter,
              update: {
                $setOnInsert: {
                  ...filter, ...row, voidedAt: null, createdBy: ctx.membershipId, updatedBy: ctx.membershipId,
                },
              },
              upsert: true,
            },
          };
        }) as never,
        { ordered: false },
      ).catch((err: { code?: number; result?: { upsertedCount?: number; nUpserted?: number } }) => {
        // Another settle wrote the same key in between: what it wrote is the row; count what this one did.
        if (err?.code === 11000) return { upsertedCount: err.result?.upsertedCount ?? err.result?.nUpserted ?? 0 };
        throw err;
      });
      inserted += (result as { upsertedCount?: number }).upsertedCount ?? 0;
    }
    return inserted;
  }
}

/** Each member's year: the celebration seen and the last settle (ADR-0294 §3, §4). */
@Injectable()
export class PointAccountRepository extends TenantScopedRepository<PointAccountDocument> {
  constructor(@InjectModel(PointAccount.name) model: Model<PointAccountDocument>) {
    super(model, 'pointAccounts');
  }
}

/** Each office's year: the backfill and the month's last settle (ADR-0294 §3). */
@Injectable()
export class PointSettlementRepository extends TenantScopedRepository<PointSettlementDocument> {
  constructor(@InjectModel(PointSettlement.name) model: Model<PointSettlementDocument>) {
    super(model, 'pointSettlements');
  }
}
