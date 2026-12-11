import mongoose from 'mongoose';
import { PushSetting, PushSettingSchema } from '@/modules/push/push.schema';
import type { PushSwitch } from '@/domain/constants';

const RECOMPILE = { overwriteModels: true } as const;

/**
 * ***Profil › Notifikasi*'s demo states** (P19.41-T4 AC-1; ADR-0300; R12, the stop motion's sections B and C): Rina has
 * *Kontes & streak* turned off, so the page shows one switch off among the others; Agus, a leader, has quiet hours off,
 * so his reminders may arrive at any hour. Everybody else has every switch on and quiet hours on — the default, which
 * needs no row.
 *
 * **No subscription is seeded** (R12: a subscription is a real browser's): the ask sheet, the install card and the
 * blocked card follow the browser the reviewer opens the app in, and push itself needs the deployment's VAPID keys
 * (OD-499) — without them the page says notifications are not switched on here, and the switches still save.
 *
 * **Nothing is seeded for the two popups when the app opens** (P19.45-T4 AC-1; ADR-0305): whether *Instal aplikasi di
 * HP* and then *Nyalakan notifikasi?* open is the device's and the browser's — the browser's install offer, its
 * permission, what this device remembers, and the browser session (19.41's Cases 15 to 22). A reviewer sees them again
 * in a new private window, or after clearing the site's storage. Push itself needs the environment's `api-vapid-<env>`.
 *
 * Idempotent: a member's row already there is left as it is.
 */
export const PUSH_SETTINGS_SEED: ReadonlyArray<{ who: 'rina' | 'agus'; off: PushSwitch[]; quietHours: boolean }> = [
  { who: 'rina', off: ['contest'], quietHours: true },
  { who: 'agus', off: [], quietHours: false },
];

export async function seedPushSettingsFixture(deps: {
  kpmId: string;
  people: Record<'rina' | 'agus', { membershipId: string }>;
}): Promise<{ written: number; guide: string }> {
  const Settings = mongoose.model(PushSetting.name, PushSettingSchema, undefined, RECOMPILE);
  let written = 0;
  for (const seed of PUSH_SETTINGS_SEED) {
    const membershipId = deps.people[seed.who].membershipId;
    const result = await Settings.updateOne(
      { kpmId: deps.kpmId, membershipId },
      { $setOnInsert: { kpmId: deps.kpmId, membershipId, off: seed.off, quietHours: seed.quietHours, deletedAt: null } },
      { upsert: true },
    ).exec();
    written += result.upsertedCount;
  }
  return {
    written,
    guide: 'Profil › Notifikasi (P19.41): Rina (rina@kpm0417.test) has Kontes & streak off; Agus has quiet hours off. '
      + 'The install sheet and the ask open by themselves on the first Home of a visit, by the browser you open (a new '
      + 'private window shows them again); push needs api-vapid-<env> (the runbook, Push notifications).',
  };
}
