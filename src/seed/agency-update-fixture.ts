import mongoose from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { AGENCY_UPDATE } from '@/domain/constants';
import { Asset, AssetSchema } from '@/modules/assets/asset.schema';
import { storageRefusal } from '@/modules/assets/gcs.adapter';
import { StoragePort } from '@/modules/assets/storage.port';
import { AgencyUpdate, AgencyUpdateSchema } from '@/modules/agency-updates/agency-update.schema';
import { seedObjectId } from './coaching-fixture';
import { demonstrationPdf } from './recruitment-fixture';

const RECOMPILE = { overwriteModels: true } as const;

/**
 * **The two posts the demo shows** (P19.40-T4 AC-1; ADR-0299; R9; the stop motion's section A): one recent, by a core
 * leader — Home's card for 0417 and *Baru* on the list (Case 13) — and one older, by the Owner, on the list only.
 */
export const AGENCY_UPDATE_SEED = [
  { slot: 'recent', title: 'Kontes Q4 · Trip Bali', fileName: 'Kontes-Q4-Trip-Bali.pdf', daysAgo: 2, by: 'agus' },
  { slot: 'older', title: 'Jadwal kantor libur Natal', fileName: 'Jadwal-libur-Natal.pdf', daysAgo: 12, by: 'owner' },
] as const;

export interface AgencyUpdateFixture {
  /** The posts' ids, by slot. */
  posts: Record<(typeof AGENCY_UPDATE_SEED)[number]['slot'], string>;
  files: 'stored' | 'skipped: storage is not configured' | `skipped: storage refused (${string})`;
  guide: string;
}

/**
 * **Agency Update's demo** (P19.40-T4 AC-1): KPM 0417's two posts, written as the service writes them — each with its one
 * PDF, a demonstration page this file writes (`demonstrationPdf`), stored through the real storage adapter in the office's
 * own `agency-updates` folder where storage is configured. **Where it is not, the posts are written all the same**, so
 * Home's card and the list can be walked; opening one then says storage is not configured, which is the truth.
 *
 * **No N4 is written**: a post seeded is not a post sent, and the members' inboxes are pinned by earlier walks
 * (`coaching-seed.spec.ts`). Posting one in the app sends N4 to everybody else.
 *
 * Idempotent: fixed `_id`s, and a post already there is left as it is.
 */
export async function seedAgencyUpdateFixture(deps: {
  clock: Clock;
  storage?: StoragePort | null;
  kpmId: string;
  people: { agus: { membershipId: string; userId: string }; owner: { membershipId: string; userId: string } };
}): Promise<AgencyUpdateFixture> {
  const Updates = mongoose.model(AgencyUpdate.name, AgencyUpdateSchema, undefined, RECOMPILE);
  const Assets = mongoose.model(Asset.name, AssetSchema, undefined, RECOMPILE);
  const now = deps.clock.now();
  const posts = {} as AgencyUpdateFixture['posts'];
  let files: AgencyUpdateFixture['files'] = deps.storage ? 'stored' : 'skipped: storage is not configured';

  for (const seed of AGENCY_UPDATE_SEED) {
    const _id = seedObjectId('agency-update', deps.kpmId, seed.slot);
    posts[seed.slot] = _id;
    if (await Updates.exists({ _id })) continue;
    const author = deps.people[seed.by];
    const postedAt = new Date(now.getTime() - seed.daysAgo * 24 * 60 * 60 * 1000);
    const body = demonstrationPdf([
      'AgencyBoost - Agency Update (demonstrasi)', seed.title, seed.fileName,
      'PDF satu halaman yang ditulis seed demo, agar pengumuman ini bisa dibuka.', 'Ini bukan pengumuman sungguhan.',
    ]);
    let storageKey = `demo/${deps.kpmId}/${AGENCY_UPDATE.UPLOAD_FOLDER}/${seed.slot}`;
    let bytes = body.length;
    if (deps.storage && files === 'stored') {
      try {
        const stored = await deps.storage.putObject({
          owner: { kind: 'kpm', kpmId: deps.kpmId }, folder: AGENCY_UPDATE.UPLOAD_FOLDER, name: `${seed.slot}-demonstration`,
          mimeType: 'application/pdf', body,
        });
        storageKey = stored.storageKey;
        bytes = stored.bytes;
        if (!(await Assets.exists({ storageKey }))) {
          await Assets.create({
            kpmId: deps.kpmId, companyId: null, storageKey, mimeType: 'application/pdf', bytes, originalFilename: seed.fileName,
            uploadedByMembershipId: author.membershipId, refCount: 1, uploadState: 'confirmed', deletedAt: null,
            createdAt: postedAt, updatedAt: postedAt,
          });
        }
      } catch (err) {
        files = `skipped: storage refused (${storageRefusal(err).message})`;
      }
    }
    await Updates.create({
      _id, kpmId: deps.kpmId, title: seed.title,
      file: { storageKey, fileName: seed.fileName, mimeType: 'application/pdf', bytes },
      postedAt, postedByUserId: author.userId, postedByMembershipId: author.membershipId,
      recipientCount: 0, editedAt: null, deletedAt: null, deletedByUserId: null, createdAt: postedAt, updatedAt: postedAt,
    });
  }

  const guide = `
    Agency Update (P19.40, 0417)  "${AGENCY_UPDATE_SEED[0].title}" by Agus (core leader), ${AGENCY_UPDATE_SEED[0].daysAgo} days ago — Home's
                                 card under the quote for every member, "Baru" on Lainnya › Program › Agency Update;
                                 "${AGENCY_UPDATE_SEED[1].title}" by the Owner, ${AGENCY_UPDATE_SEED[1].daysAgo} days ago — the list only.
                                 agus@ sees ⋯ on his own; owner@ and admin@ may delete either; rina@ (agent) has no +.
                                 PDFs: ${files}. Survey card: indah@kpm0417.test (0417's open NPS, 1 of 6 answered).
                                 Tanya Boost: the head right of every page's title — rina@ "Siapa di tim yang belum
                                 lapor?" is declined; agus@ gets his team.
                                 (from src/seed/agency-update-fixture.ts)
`;
  return { posts, files, guide };
}
