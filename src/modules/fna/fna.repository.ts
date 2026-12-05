import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { TenantScopedRepository } from '@/common/tenancy/tenant-scoped.repository';
import { FnaRecord, type FnaRecordDocument } from './fna.schema';

/**
 * **Every saved Financial Needs Analysis, through the chokepoint** (invariant §1; ADR-0298 §6). The tenant is injected
 * into every filter and every write, and soft-deleted rows are left out.
 *
 * **No unscoped method, and none should be added**: an analysis holds a third party's income, debts and plans, read by
 * its owner alone; no count anywhere needs a row from another office.
 */
@Injectable()
export class FnaRepository extends TenantScopedRepository<FnaRecordDocument> {
  constructor(@InjectModel(FnaRecord.name) model: Model<FnaRecordDocument>) {
    super(model, 'fnaAnalyses');
  }
}
