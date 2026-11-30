import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Clock } from '@/common/clock/clock.port';
import { RequestContext } from '@/common/context/request-context';
import { InvalidRequestException, NoMembershipException, NotFoundException } from '@/common/errors/domain.exception';
import { addDays, localDayOf, type LocalDate } from '@/common/time/local-day';
import { AGENCY_UPDATE, ASSET_LIMITS } from '@/domain/constants';
import { AssetService } from '@/modules/assets/asset.service';
import type { SignedUpload } from '@/modules/assets/storage.port';
import { StoragePort } from '@/modules/assets/storage.port';
import { AuditService } from '@/modules/audit/audit.service';
import { COUNTED_MEMBER } from '@/modules/org/counted-members';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { can } from '@/modules/rbac/permissions';
import { Kpm, KpmDocument } from '@/modules/tenants/kpm.schema';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { AgencyUpdateNotice, type AgencyUpdateRecipient } from './agency-update-notice';
import { AgencyUpdateRepository } from './agency-update.repository';
import type { AgencyUpdateDocument } from './agency-update.schema';
import { AGENCY_UPDATES_REFUSALS as SAY } from './agency-updates.messages';

/** One post as the list draws it (R9): the title, *Baru*, and what the reader may do — **no author, role or date**. */
export interface AgencyUpdateRow {
  updateId: string;
  title: string;
  /** Posted less than `AGENCY_UPDATE.NEW_FOR_DAYS` office days ago: the orange *Baru* pill. */
  isNew: boolean;
  /** The reader's own post, while they may still post: ⋯ *Ganti judul atau PDF*. */
  canEdit: boolean;
  /** Their own post, or anybody's for the Owner and an Admin: ⋯ *Hapus*. */
  canDelete: boolean;
}

/** One post opened in the viewer: its title and its file, for *Unduh* and the share. */
export interface AgencyUpdateView extends AgencyUpdateRow {
  file: { name: string; bytes: number };
  /** The office day it was posted (`YYYY-MM-DD`): the Home card's *24 Nov 2026* — the viewer shows no date. */
  postedOn: LocalDate;
}

/** **The Home card** (R9): the single newest post, while it is new — or nobody's. */
export interface AgencyUpdateLatest {
  update: { updateId: string; title: string; postedOn: LocalDate } | null;
}

/** **Who a post goes to** (R9): *"Ke seluruh <KPM> · n orang"* — the KPM's name, never its code, and the count. */
export interface AgencyUpdateAudience {
  kpmName: string;
  recipients: number;
}

/** What *Kirim* answers: the post, and how many people N4 went to — *"Terkirim ke n orang"*. */
export interface AgencyUpdatePosted extends AgencyUpdateView {
  recipientCount: number;
}

/**
 * ***Agency Update*** (P19.40-T1; ADR-0299 §1–§3; R9; UI-259 (26 Nov); Case 13).
 *
 * - **A post is a title and exactly one PDF.** The title is trimmed, 1–120 characters (`AGENCY_UPDATE.TITLE_MAX_LENGTH`);
 *   the PDF is signed into the office's own folder and confirmed against what storage holds, **a PDF and nothing else**
 *   (`AGENCY_UPDATE.MIME_TYPES`, `415 ASSET_TYPE_NOT_ALLOWED` twice: before the signature and at confirm, ADR-0040).
 *   **Only a key of that folder** (`AGENCY_UPDATE.UPLOAD_FOLDER`): another of the office's uploads is `404`, as a key it
 *   was never signed is (the permission review of Phases 19.32–19.41, finding 8).
 * - **Always the whole KPM, never across KPMs.** Every read and write goes through the scoped repository, so another
 *   KPM's post is `404`. It reaches every active member of the KPM but its author (`recipientsOf`: never a test account;
 *   a staff admin is told, OD-582) — through **N4** (`AgencyUpdateNotice`, the hook Phase 19.41 pushes from).
 * - **Authors** (`agency_update:post`): the Owner, the Admins and the core leaders. **Own posts** only are changed (*Ganti
 *   judul atau PDF*) or deleted by their author; **the Owner and the Admins delete any** (`agency_update:delete_any`).
 *   Somebody else's post is `404` to an author who may not touch it — a `403` would say there was something to refuse.
 * - **New for seven days** (`AGENCY_UPDATE.NEW_FOR_DAYS`), in the office's days (invariant §9): *Baru* on the list, and
 *   the Home card shows **only the single newest post**, and only while it is new.
 * - **Soft delete** (invariant §6): *Hapus* writes `deletedAt`; the PDF's asset is released, never removed.
 * - Every write is audited: `agency_update.posted`, `.changed`, `.deleted`.
 */
@Injectable()
export class AgencyUpdatesService {
  constructor(
    private readonly updates: AgencyUpdateRepository,
    private readonly memberships: MembershipRepository,
    private readonly assets: AssetService,
    private readonly storage: StoragePort,
    private readonly notice: AgencyUpdateNotice,
    private readonly audit: AuditService,
    private readonly days: TenantDay,
    private readonly clock: Clock,
    @InjectModel(Kpm.name) private readonly kpms: Model<KpmDocument>,
  ) {}

  /** **`GET /agency-updates`**: the KPM's posts, newest first, at most `AGENCY_UPDATE.LIST_LIMIT`. */
  async list(ctx: RequestContext): Promise<AgencyUpdateRow[]> {
    const office = await this.officeDay(ctx);
    const rows = await this.updates.find(ctx, {}, { sort: { postedAt: -1, _id: -1 }, limit: AGENCY_UPDATE.LIST_LIMIT });
    return rows.map((row) => this.rowOf(ctx, row, office));
  }

  /** **`GET /agency-updates/latest`**: Home's card — the newest post while it is new, or `null`. */
  async latest(ctx: RequestContext): Promise<AgencyUpdateLatest> {
    const office = await this.officeDay(ctx);
    const [newest] = await this.updates.find(ctx, {}, { sort: { postedAt: -1, _id: -1 }, limit: 1 });
    if (!newest || !isNew(newest.postedAt, office)) return { update: null };
    return {
      update: { updateId: String(newest._id), title: newest.title, postedOn: localDayOf(newest.postedAt, office.timezone) },
    };
  }

  /** **`GET /agency-updates/:id`**: one post, for the viewer. Another KPM's, or a deleted one, is `404`. */
  async read(ctx: RequestContext, updateId: string): Promise<AgencyUpdateView> {
    const office = await this.officeDay(ctx);
    return this.viewOf(ctx, await this.require(ctx, updateId), office);
  }

  /** **`GET /agency-updates/:id/file`**: the PDF's bytes, through the API — the viewer draws them, *Unduh* saves them. */
  async file(ctx: RequestContext, updateId: string): Promise<{ bytes: Buffer; fileName: string }> {
    const row = await this.require(ctx, updateId);
    const bytes = await this.storage.read(row.file.storageKey, ASSET_LIMITS.MAX_BYTES);
    if (!bytes) throw new NotFoundException('Agency update');
    return { bytes, fileName: row.file.fileName };
  }

  /** **`GET /agency-updates/audience`**: *"Ke seluruh BSD City · 29 orang"* — the people a post would reach now. */
  async audience(ctx: RequestContext): Promise<AgencyUpdateAudience> {
    const kpmId = requireOffice(ctx);
    const [kpm, people] = await Promise.all([
      this.kpms.findById(kpmId, { branchName: 1 }).lean().exec(),
      this.recipientsOf(ctx),
    ]);
    return { kpmName: (kpm as { branchName?: string } | null)?.branchName ?? '', recipients: people.length };
  }

  /** **`POST /agency-updates/uploads`**: a signed upload for the post's PDF — a PDF of at most 25 MB, or refused. */
  async requestUpload(
    ctx: RequestContext, params: { filename: string; mimeType: string; bytes: number },
  ): Promise<SignedUpload> {
    return this.assets.requestUpload(ctx, { folder: AGENCY_UPDATE.UPLOAD_FOLDER, ...params }, AGENCY_UPDATE.MIME_TYPES);
  }

  /** **`POST /agency-updates`**: *Kirim* — store it, retain its PDF, send N4 to everybody else, audit it. */
  async post(ctx: RequestContext, input: { title: unknown; storageKey: string }): Promise<AgencyUpdatePosted> {
    const kpmId = requireOffice(ctx);
    const title = titleOf(input.title);
    const asset = await this.assets.confirmUpload(ctx, input.storageKey, AGENCY_UPDATE.MIME_TYPES, AGENCY_UPDATE.UPLOAD_FOLDER);
    const people = await this.recipientsOf(ctx);
    const row = await this.updates.create(ctx, {
      kpmId,
      title,
      file: {
        storageKey: asset.storageKey,
        fileName: asset.originalFilename ?? `${title}.pdf`,
        mimeType: asset.mimeType,
        bytes: asset.bytes,
      },
      postedAt: this.clock.now(),
      postedByUserId: ctx.userId,
      postedByMembershipId: ctx.membershipId ?? null,
      recipientCount: people.length,
      editedAt: null,
      deletedAt: null,
      deletedByUserId: null,
    } as Partial<AgencyUpdateDocument>);
    await this.assets.retain(ctx, asset.storageKey);
    const updateId = String(row._id);
    await this.audit.record(ctx, {
      action: 'agency_update.posted',
      targetCollection: 'agencyUpdates',
      targetId: updateId,
      after: { title, fileName: row.file.fileName, bytes: row.file.bytes, recipientCount: people.length },
    });
    await this.notice.posted({ kpmId, updateId, title }, people);
    return { ...this.viewOf(ctx, row, await this.officeDay(ctx)), recipientCount: people.length };
  }

  /**
   * **`PATCH /agency-updates/:id`**: *Ganti judul atau PDF* — **the author's own post only**, a new title, a new PDF, or
   * both. The replaced PDF is released; `postedAt` stays, so the post neither jumps to the top nor notifies again.
   */
  async change(
    ctx: RequestContext, updateId: string, input: { title?: unknown; storageKey?: string | null },
  ): Promise<AgencyUpdateView> {
    const row = await this.require(ctx, updateId);
    if (!isAuthor(ctx, row)) throw new NotFoundException('Agency update');
    const title = input.title === undefined ? row.title : titleOf(input.title);
    const replacing = typeof input.storageKey === 'string' && input.storageKey !== row.file.storageKey;
    if (title === row.title && !replacing) {
      throw new InvalidRequestException(SAY.VALIDATION_FAILED.nothingToChange, { field: 'title' });
    }
    let file = row.file;
    if (replacing) {
      const asset = await this.assets.confirmUpload(ctx, input.storageKey as string, AGENCY_UPDATE.MIME_TYPES, AGENCY_UPDATE.UPLOAD_FOLDER);
      file = {
        storageKey: asset.storageKey,
        fileName: asset.originalFilename ?? `${title}.pdf`,
        mimeType: asset.mimeType,
        bytes: asset.bytes,
      };
    }
    const changed = await this.updates.updateById(ctx, updateId, { $set: { title, file, editedAt: this.clock.now() } });
    if (!changed) throw new NotFoundException('Agency update');
    if (replacing) {
      await this.assets.retain(ctx, file.storageKey);
      await this.assets.release(ctx, row.file.storageKey);
    }
    await this.audit.record(ctx, {
      action: 'agency_update.changed',
      targetCollection: 'agencyUpdates',
      targetId: updateId,
      before: { title: row.title, fileName: row.file.fileName },
      after: { title, fileName: file.fileName },
    });
    return this.viewOf(ctx, changed, await this.officeDay(ctx));
  }

  /** **`DELETE /agency-updates/:id`**: *Hapus* — the author's own, or any for the Owner and an Admin. Soft. */
  async remove(ctx: RequestContext, updateId: string): Promise<{ updateId: string }> {
    const row = await this.require(ctx, updateId);
    if (!mayDelete(ctx, row)) throw new NotFoundException('Agency update');
    const at = this.clock.now();
    const deleted = await this.updates.updateById(ctx, updateId, { $set: { deletedAt: at, deletedByUserId: ctx.userId } });
    if (!deleted) throw new NotFoundException('Agency update');
    await this.assets.release(ctx, row.file.storageKey);
    await this.audit.record(ctx, {
      action: 'agency_update.deleted',
      targetCollection: 'agencyUpdates',
      targetId: updateId,
      before: { title: row.title, fileName: row.file.fileName, postedAt: row.postedAt.toISOString() },
      after: { deletedAt: at.toISOString() },
    });
    return { updateId };
  }

  /**
   * **Everybody a post reaches** (R9 *"always the whole KPM"*): every active member of the KPM who is not a test account —
   * a staff admin included, who reads the KPM's news although no figure counts them (ADR-0291 §4) — **but its author**,
   * who wrote it. Read through the scoped repository: never another KPM's people.
   */
  private async recipientsOf(ctx: RequestContext): Promise<AgencyUpdateRecipient[]> {
    const { staff: _staff, ...active } = COUNTED_MEMBER;
    void _staff;
    const rows = await this.memberships.find(ctx, { ...active }, { projection: { _id: 1, userId: 1 }, sort: { _id: 1 } });
    return rows
      .filter((m) => String(m.userId) !== ctx.userId)
      .map((m) => ({ userId: String(m.userId), membershipId: String(m._id) }));
  }

  private async require(ctx: RequestContext, updateId: string): Promise<AgencyUpdateDocument> {
    requireOffice(ctx);
    const row = await this.updates.findById(ctx, updateId);
    if (!row) throw new NotFoundException('Agency update');
    return row;
  }

  private async officeDay(ctx: RequestContext): Promise<{ today: LocalDate; timezone: string }> {
    requireOffice(ctx);
    const { today, timezone } = await this.days.for(ctx);
    return { today, timezone };
  }

  private rowOf(ctx: RequestContext, row: AgencyUpdateDocument, office: { today: LocalDate; timezone: string }): AgencyUpdateRow {
    return {
      updateId: String(row._id),
      title: row.title,
      isNew: isNew(row.postedAt, office),
      canEdit: isAuthor(ctx, row),
      canDelete: mayDelete(ctx, row),
    };
  }

  private viewOf(ctx: RequestContext, row: AgencyUpdateDocument, office: { today: LocalDate; timezone: string }): AgencyUpdateView {
    return {
      ...this.rowOf(ctx, row, office),
      file: { name: row.file.fileName, bytes: row.file.bytes },
      postedOn: localDayOf(row.postedAt, office.timezone),
    };
  }
}

/** The request's KPM, or `403 TENANT_NO_MEMBERSHIP` — a Super Admin outside every KPM has no posts to read. */
function requireOffice(ctx: RequestContext): string {
  if (!ctx.kpmId) throw new NoMembershipException();
  return ctx.kpmId;
}

/** A title as the post keeps it: trimmed, 1–120 characters, or `400 VALIDATION_FAILED`. */
export function titleOf(value: unknown): string {
  const title = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (title === '' || title.length > AGENCY_UPDATE.TITLE_MAX_LENGTH) {
    throw new InvalidRequestException(SAY.VALIDATION_FAILED.title, { field: 'title' });
  }
  return title;
}

/**
 * **New** (R9: *"Baru" pill when < 7 days*; the Home card *"for 7 days after posting"*): posted on one of the last
 * `NEW_FOR_DAYS` office days, today included — posted on the 24th, new through the 30th, gone on the 1st.
 */
export function isNew(postedAt: Date, office: { today: LocalDate; timezone: string }): boolean {
  return localDayOf(postedAt, office.timezone) > addDays(office.today, -AGENCY_UPDATE.NEW_FOR_DAYS);
}

/** **The author, while they may still post**: their own post, and `agency_update:post` held today. */
function isAuthor(ctx: RequestContext, row: AgencyUpdateDocument): boolean {
  return row.postedByUserId === ctx.userId && can(ctx, 'agency_update:post');
}

/** **May delete**: the author (as above), or the Owner and an Admin, anybody's (`agency_update:delete_any`). */
function mayDelete(ctx: RequestContext, row: AgencyUpdateDocument): boolean {
  return isAuthor(ctx, row) || can(ctx, 'agency_update:delete_any');
}
