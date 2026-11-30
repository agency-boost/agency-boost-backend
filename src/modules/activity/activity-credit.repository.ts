import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { TenantScopedRepository } from '@/common/tenancy/tenant-scoped.repository';
import { ActivityCredit, ActivityCreditDocument } from './activity-credit.schema';

/** Every Calendar credit, through the chokepoint (invariant §1; P19.34-T3). No unscoped method. */
@Injectable()
export class ActivityCreditRepository extends TenantScopedRepository<ActivityCreditDocument> {
  constructor(@InjectModel(ActivityCredit.name) model: Model<ActivityCreditDocument>) {
    super(model, 'activityCredits');
  }
}
