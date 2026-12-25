import type { ConfigService } from '@nestjs/config';
import { TUTORIALS } from '@/domain/constants/tutorials';
import type { StoragePort } from '@/modules/assets/storage.port';
import { UnconfiguredStorage } from '@/modules/assets/unconfigured-storage';
import { TutorialService } from './tutorial.service';

const make = (prefix: string) => {
  const sign = jest.fn(async (key: string, ttl: number, type?: string) => `signed:${key}:${ttl}:${type}`);
  const config = { getOrThrow: () => prefix } as unknown as ConfigService;
  return { sign, service: new TutorialService({ createSignedUrl: sign } as unknown as StoragePort, config) };
};

/** **The tutorial links** (feat-tutorial-video): one video and one poster per tutorial, under this environment's prefix. */
describe('feat-tutorial-video TutorialService.list', () => {
  it('signs each video and poster under <prefix>/app/tutorials/ for one hour, with its type', async () => {
    const { service } = make('staging');
    const { items } = await service.list();
    expect(items).toEqual(TUTORIALS.map((t) => ({
      code: t.code,
      videoUrl: `signed:staging/app/tutorials/${t.video}:3600:video/mp4`,
      posterUrl: `signed:staging/app/tutorials/${t.poster}:3600:image/jpeg`,
    })));
  });

  it('keeps the order of TUTORIALS: Coaching first', async () => {
    const { items } = await make('prod').service.list();
    expect(items.map((x) => x.code)).toEqual(['coaching', 'log-activity', 'calendar', 'leads', 'goal-setting', 'personal-summary']);
  });

  it('without a bucket, storage’s 503 STORAGE_NOT_CONFIGURED is the answer', async () => {
    const config = { getOrThrow: () => 'dev' } as unknown as ConfigService;
    const service = new TutorialService(new UnconfiguredStorage(), config);
    await expect(service.list()).rejects.toMatchObject({ code: 'STORAGE_NOT_CONFIGURED' });
  });
});
