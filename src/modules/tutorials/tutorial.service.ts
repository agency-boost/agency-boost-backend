import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  TUTORIAL_FOLDER, TUTORIAL_LINK_TTL_SECONDS, TUTORIALS, type TutorialCode,
} from '@/domain/constants/tutorials';
import { StoragePort } from '@/modules/assets/storage.port';

export interface TutorialLink {
  code: TutorialCode;
  videoUrl: string;
  posterUrl: string;
}

export interface TutorialList {
  items: TutorialLink[];
}

/**
 * **Links to the tutorial videos** (feat-tutorial-video). The files are the app's, not an office's, so there is no
 * asset row and no tenancy to check: the list is the same for every member. Without a bucket (a developer's API) the
 * storage port refuses `503 STORAGE_NOT_CONFIGURED`, as every other file link does.
 */
@Injectable()
export class TutorialService {
  constructor(
    private readonly storage: StoragePort,
    private readonly config: ConfigService,
  ) {}

  async list(): Promise<TutorialList> {
    const prefix = this.config.getOrThrow<string>('STORAGE_KEY_PREFIX');
    const key = (file: string) => `${prefix}/${TUTORIAL_FOLDER}/${file}`;
    const items = await Promise.all(TUTORIALS.map(async (t) => {
      const [videoUrl, posterUrl] = await Promise.all([
        this.storage.createSignedUrl(key(t.video), TUTORIAL_LINK_TTL_SECONDS, 'video/mp4'),
        this.storage.createSignedUrl(key(t.poster), TUTORIAL_LINK_TTL_SECONDS, 'image/jpeg'),
      ]);
      return { code: t.code, videoUrl, posterUrl };
    }));
    return { items };
  }
}
