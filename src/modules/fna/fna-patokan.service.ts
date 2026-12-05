import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { RequestContext } from '@/common/context/request-context';
import { InvalidRequestException, PermissionDeniedException } from '@/common/errors/domain.exception';
import {
  FNA_PATOKAN_BOUNDS, FNA_PATOKAN_DEFAULTS, FNA_PATOKAN_KEYS, type FnaPatokan,
} from '@/domain/constants/fna';
import { AuditService } from '@/modules/audit/audit.service';
import { can, type Permission } from '@/modules/rbac/permissions';
import { PlatformSettings, type PlatformSettingsDocument } from '@/modules/platform-settings/platform-settings.schema';
import { FNA_REFUSALS } from './fna.messages';

/**
 * What *Patokan Financial Needs Analysis* reads: the values in force, the defaults beside them, and each range. *Since
 * P19.44 (ADR-0304 §4):* no *anggaran premi*; the retiree's months, the *dana darurat awal* and the KPR's rate added.
 */
export interface FnaPatokanView {
  values: FnaPatokan;
  defaults: FnaPatokan;
  bounds: typeof FNA_PATOKAN_BOUNDS;
  updatedAt: string | null;
}

const KEY = 'platform' as const;

/** Pairs whose upper end may not fall below the lower: menabung 10–20%, sakit kritis 3–5×. */
const RANGES: readonly (readonly [keyof FnaPatokan, keyof FnaPatokan])[] = [
  ['savingMinPct', 'savingMaxPct'],
  ['ciCoverYears', 'ciCoverYearsMax'],
];

/**
 * **The patokan, read from one place** (P19.39-T2 AC-2; ADR-0298 §4; R8: *"50%, 30%, 10%, 12 months = Super Admin
 * settings"*, *"Inflation and return rates should be editable in Super Admin"*).
 *
 * - **`current()`** — what every calculation reads: the Super Admin's saved values over `FNA_PATOKAN_DEFAULTS`, key by
 *   key. No permission check: the Financial Needs Analysis' service reads it after checking its own caller.
 * - **`read` / `update`** — *Pengaturan platform › Patokan Financial Needs Analysis*, the Super Admin's alone
 *   (`platform_settings:*`). Each value inside its range (`FNA_PATOKAN_BOUNDS`), each range's ends in order; a refusal
 *   names its `details.field`. Every change audited as `platform_settings.fna_patokan_updated`, before and after.
 *
 * Stored on the platform's one settings document (`platformSettings.fnaPatokan`), beside the WhatsApp number.
 */
@Injectable()
export class FnaPatokanService {
  constructor(
    @InjectModel(PlatformSettings.name) private readonly settings: Model<PlatformSettingsDocument>,
    private readonly audit: AuditService,
  ) {}

  /** **The patokan in force.** */
  async current(): Promise<FnaPatokan> {
    return this.merged((await this.row())?.fnaPatokan ?? null);
  }

  /** **`GET /admin/platform/fna-patokan`**. */
  async read(ctx: RequestContext): Promise<FnaPatokanView> {
    this.require(ctx, 'platform_settings:read');
    return this.viewOf(await this.row());
  }

  /** **`PUT /admin/platform/fna-patokan`**: the keys sent replace those values; the rest keep theirs. */
  async update(ctx: RequestContext, input: Partial<Record<keyof FnaPatokan, number>>): Promise<FnaPatokanView> {
    this.require(ctx, 'platform_settings:update');
    const before = await this.row();
    const was = this.merged(before?.fnaPatokan ?? null);
    const next: FnaPatokan = { ...was };
    for (const key of FNA_PATOKAN_KEYS) {
      const value = input[key];
      if (value === undefined || value === null) continue;
      const { min, max, step } = FNA_PATOKAN_BOUNDS[key];
      const onStep = Math.abs(value / step - Math.round(value / step)) < 1e-9;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || !onStep) {
        throw new InvalidRequestException(FNA_REFUSALS.VALIDATION_FAILED.patokan, { field: key, min, max, step });
      }
      next[key] = value;
    }
    for (const [low, high] of RANGES) {
      if (next[high] < next[low]) throw new InvalidRequestException(FNA_REFUSALS.VALIDATION_FAILED.patokanOrder, { field: high });
    }
    const changed = FNA_PATOKAN_KEYS.filter((key) => next[key] !== was[key]);
    // Only what differs from R8's defaults is stored, so a default the platform later changes reaches every key not set.
    const stored = Object.fromEntries(FNA_PATOKAN_KEYS.filter((k) => next[k] !== FNA_PATOKAN_DEFAULTS[k]).map((k) => [k, next[k]]));
    const saved = await this.settings
      .findOneAndUpdate(
        { key: KEY },
        { $set: { fnaPatokan: stored, updatedByUserId: ctx.userId }, $setOnInsert: { key: KEY, deletedAt: null } },
        { new: true, upsert: true },
      )
      .exec();
    if (changed.length > 0) {
      await this.audit.record(ctx, {
        action: 'platform_settings.fna_patokan_updated',
        targetCollection: 'platformSettings',
        targetId: String(saved._id),
        before: Object.fromEntries(changed.map((k) => [k, was[k]])),
        after: Object.fromEntries(changed.map((k) => [k, next[k]])),
      });
    }
    return this.viewOf(saved);
  }

  private require(ctx: RequestContext, permission: Permission): void {
    if (!can(ctx, permission)) throw new PermissionDeniedException(permission);
  }

  private row(): Promise<PlatformSettingsDocument | null> {
    return this.settings.findOne({ key: KEY, deletedAt: null }).exec();
  }

  private merged(stored: Record<string, number> | null): FnaPatokan {
    const out: FnaPatokan = { ...FNA_PATOKAN_DEFAULTS };
    for (const key of FNA_PATOKAN_KEYS) {
      const value = stored?.[key];
      if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    }
    return out;
  }

  private viewOf(row: PlatformSettingsDocument | null): FnaPatokanView {
    const updatedAt = (row as unknown as { updatedAt?: Date } | null)?.updatedAt;
    return {
      values: this.merged(row?.fnaPatokan ?? null),
      defaults: { ...FNA_PATOKAN_DEFAULTS },
      bounds: FNA_PATOKAN_BOUNDS,
      updatedAt: row?.fnaPatokan && updatedAt ? updatedAt.toISOString() : null,
    };
  }
}
