import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { TenantScopedRepository } from '@/common/tenancy/tenant-scoped.repository';
import { FnaDraft, type FnaDraftDocument } from './fna-draft.schema';

/**
 * **Every Financial Needs Analysis draft, through the chokepoint** (invariant §1; R1, 14 Dec). The tenant in every filter.
 * A draft is **erased** (`erase`), never soft-deleted: it is a third party's finances kept only until the report is saved.
 */
@Injectable()
export class FnaDraftRepository extends TenantScopedRepository<FnaDraftDocument> {
  constructor(@InjectModel(FnaDraft.name) model: Model<FnaDraftDocument>) {
    super(model, 'fnaDrafts');
  }

  /** Erase one lead's draft, if any. */
  async erase(ctx: RequestContext, leadId: string): Promise<void> {
    await this.model.deleteOne(this.scope(ctx, 'erase', { leadId })).exec();
  }
}
