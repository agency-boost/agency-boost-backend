/**
 * **The tutorial videos** (feat-tutorial-video, the owner's go-ahead of 23 Dec 2026; the prototype "kartu Home + Panduan"
 * of 17 Dec). One short silent clip per feature, ≤ 1 minute, 720p H.264 with its poster, kept in the bucket under
 * `<env>/app/tutorials/` — the app's own files, shared by every office, so under no office's folder. The file names
 * carry a version: a new cut is a new name, so a browser never plays a stale copy from its cache.
 *
 * Titles, lines and who sees which video are the screens' (`frontend/src/lib/tutorials.ts`); the server only knows
 * which files exist and signs links to them. The first two are drafts without sound, to be replaced (the owner, 23 Dec).
 */
export const TUTORIALS = [
  { code: 'coaching', video: 'coaching-v4.mp4', poster: 'coaching-v4.jpg' },
  { code: 'log-activity', video: 'log-activity-v1.mp4', poster: 'log-activity-v1.jpg' },
  { code: 'calendar', video: 'calendar-v1.mp4', poster: 'calendar-v1.jpg' },
  { code: 'leads', video: 'leads-v1.mp4', poster: 'leads-v1.jpg' },
  { code: 'goal-setting', video: 'goal-setting-v1.mp4', poster: 'goal-setting-v1.jpg' },
  { code: 'personal-summary', video: 'personal-summary-v1.mp4', poster: 'personal-summary-v1.jpg' },
] as const;

export type TutorialCode = (typeof TUTORIALS)[number]['code'];

/** The folder under the environment's prefix. */
export const TUTORIAL_FOLDER = 'app/tutorials';

/** How long a link plays: an hour, so a player opened from a list read a while ago still starts. */
export const TUTORIAL_LINK_TTL_SECONDS = 60 * 60;
