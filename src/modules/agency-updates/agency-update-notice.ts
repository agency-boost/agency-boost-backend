import { Injectable, Optional } from '@nestjs/common';
import { NotificationService } from '@/modules/notifications/notification.service';
import { PushNotices } from '@/modules/push/push-notices';
import { NotificationTemplate } from '@/modules/notifications/notification.types';

/** One person a post reaches: their account, and their membership in the KPM it was posted in. */
export interface AgencyUpdateRecipient {
  userId: string;
  membershipId: string;
}

/** What N4 says: the post, by its id and its title — nothing else (no author, no file). */
export interface PostedUpdate {
  kpmId: string;
  updateId: string;
  title: string;
}

/**
 * **N4, *Agency Update baru*** (P19.40-T1 AC-2; ADR-0299 §3; R9 *"Sending notifies every member (N4)"*; R12's table:
 * *whole KPM · immediately · opens the post*). **The one hook a post's sending goes through**: every recipient's in-app
 * notice now, through `NotificationService` so a muted template is respected as anywhere; **Phase 19.41 sends its web
 * push from here too** (R12), with no change to the service that posts. Sent after the post is stored, so a notice never
 * names a post that is not there.
 */
@Injectable()
export class AgencyUpdateNotice {
  constructor(
    private readonly notifications: NotificationService,
    /** P19.41-T3 (ADR-0300 §5): N4's push, from this hook and nowhere else. Absent where a spec builds this by hand. */
    @Optional() private readonly push?: PushNotices,
  ) {}

  async posted(update: PostedUpdate, recipients: readonly AgencyUpdateRecipient[]): Promise<void> {
    for (const person of recipients) {
      await this.notifications.send({
        userId: person.userId,
        kpmId: update.kpmId,
        membershipId: person.membershipId,
        templateId: NotificationTemplate.AGENCY_UPDATE_POSTED,
        payload: { updateId: update.updateId, title: update.title },
      });
    }
    // N4's push (R12: whole KPM · immediately · opens the post): written now, sent after the request answers.
    await this.push?.agencyUpdatePosted(update, recipients);
  }
}
