import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { TenantScopedRepository } from '@/common/tenancy/tenant-scoped.repository';
import { OfficeGame, OfficeGameDocument } from './office-game.schema';

/** The office game's years, through the chokepoint (invariant §1). No unscoped method: nobody reads across KPMs. */
@Injectable()
export class OfficeGameRepository extends TenantScopedRepository<OfficeGameDocument> {
  constructor(@InjectModel(OfficeGame.name) model: Model<OfficeGameDocument>) {
    super(model, 'officeGames');
  }
}
