import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { TenantScopedRepository } from '@/common/tenancy/tenant-scoped.repository';
import { AgencyUpdate, AgencyUpdateDocument } from './agency-update.schema';

/**
 * ***Agency Update*'s posts, behind the chokepoint** (invariant §1): every filter and every write carries the reader's own
 * `kpmId`, so a KPM never reads, changes or deletes another's post — another KPM's post is simply not found (`404`).
 */
@Injectable()
export class AgencyUpdateRepository extends TenantScopedRepository<AgencyUpdateDocument> {
  constructor(@InjectModel(AgencyUpdate.name) model: Model<AgencyUpdateDocument>) {
    super(model, 'agencyUpdates');
  }
}
