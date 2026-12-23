import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { TenantScopedRepository } from '@/common/tenancy/tenant-scoped.repository';
import { DeviceSession, type DeviceSessionDocument } from './device-session.schema';
import {
  PushNotice, PushNoticeDocument, PushSetting, PushSettingDocument, PushSubscription, PushSubscriptionDocument,
} from './push.schema';

/** A device's subscriptions, behind the chokepoint (invariant §1): another KPM's row is never found. */
@Injectable()
export class PushSubscriptionRepository extends TenantScopedRepository<PushSubscriptionDocument> {
  constructor(@InjectModel(PushSubscription.name) model: Model<PushSubscriptionDocument>) {
    super(model, 'pushSubscriptions');
  }
}

/** The devices members open the app on, behind the chokepoint. */
@Injectable()
export class DeviceSessionRepository extends TenantScopedRepository<DeviceSessionDocument> {
  constructor(@InjectModel(DeviceSession.name) model: Model<DeviceSessionDocument>) {
    super(model, 'deviceSessions');
  }
}

/** *Profil › Notifikasi*'s choices, behind the chokepoint. */
@Injectable()
export class PushSettingRepository extends TenantScopedRepository<PushSettingDocument> {
  constructor(@InjectModel(PushSetting.name) model: Model<PushSettingDocument>) {
    super(model, 'pushSettings');
  }
}

/** MongoDB's duplicate-key error: the idempotency index refused a second notice. */
export const DUPLICATE_KEY = 11000;

/**
 * **The push notice ledger, behind the chokepoint**, with the two operations the base class has no word for: an insert
 * the idempotency index may refuse quietly, and the claim of the next notice due, which one run takes and no other.
 */
@Injectable()
export class PushNoticeRepository extends TenantScopedRepository<PushNoticeDocument> {
  constructor(@InjectModel(PushNotice.name) model: Model<PushNoticeDocument>) {
    super(model, 'pushNotices');
  }

  /** Write a notice, or nothing when its key is already written (idempotent); the row written, or `null`. */
  async createOnce(ctx: RequestContext, doc: Partial<PushNotice>): Promise<PushNoticeDocument | null> {
    try {
      return await this.create(ctx, doc as Partial<PushNoticeDocument>);
    } catch (err) {
      if ((err as { code?: number }).code === DUPLICATE_KEY) return null;
      throw err;
    }
  }

  /**
   * **Take the next notice due** — queued with `dueAt` passed, or claimed by a run that stopped more than `staleBefore`
   * ago — and mark it `sending`, in one write, so two runs never send the same one. Oldest due first. `ids` narrows it to
   * notices just written, for the sends made at once (N4, N5, N6, N12).
   */
  async claimNext(ctx: RequestContext, now: Date, staleBefore: Date, ids?: readonly string[]): Promise<PushNoticeDocument | null> {
    const filter = this.scope(ctx, 'claimNext', {
      ...(ids ? { _id: { $in: ids } } : {}),
      $or: [
        { status: 'queued', dueAt: { $lte: now } },
        { status: 'sending', claimedAt: { $lt: staleBefore } },
      ],
    });
    return this.model
      .findOneAndUpdate(
        filter,
        { $set: { status: 'sending', claimedAt: now, updatedBy: ctx.membershipId } },
        { new: true, sort: { dueAt: 1, _id: 1 } },
      )
      .exec();
  }
}
