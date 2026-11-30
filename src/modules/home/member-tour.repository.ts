import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { TenantScopedRepository } from '@/common/tenancy/tenant-scoped.repository';
import { MemberTour, MemberTourDocument } from './member-tour.schema';

/** The welcome tours, through the chokepoint (invariant §1; P19.36-T2). No unscoped method: nobody reads across KPMs. */
@Injectable()
export class MemberTourRepository extends TenantScopedRepository<MemberTourDocument> {
  constructor(@InjectModel(MemberTour.name) model: Model<MemberTourDocument>) {
    super(model, 'memberTours');
  }
}
