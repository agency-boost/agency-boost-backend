import type mongoose from 'mongoose';
import { up as membershipOrgLevel } from './0001-membership-org-level';
import { up as userCompanyAgentCode } from './0002-user-company-agent-code';
import { up as membershipLeaderCode } from './0003-membership-leader-code';
import { up as membershipOrgLevelCode } from './0004-membership-org-level-code';
import { up as ratioOriginAndApplicability } from './0005-ratio-origin-and-applicability';
import { up as companyTemplates } from './0006-company-templates';
import { up as categoryAppliesTo } from './0007-category-applies-to';
import { up as ratioDisplayUnit } from './0008-ratio-display-unit';
import { up as ratioStandardFormula } from './0009-ratio-standard-formula';
import { up as kpmSeedRecordPerKind } from './0010-kpm-seed-record-per-kind';
import { up as seedTrainingTaxonomy } from './0011-seed-training-taxonomy';
import { up as seedActivationChecklist } from './0012-seed-activation-checklist';
import { up as seedProductCatalog } from './0013-seed-product-catalog';
import { up as assetUploadState } from './0014-asset-upload-state';
import { up as activityBackdateGrace } from './0015-kpm-activity-backdate-grace';
import { up as leadStatusLateStage } from './0016-lead-status-late-stage';
import { up as companyUsesPlatformDefaults } from './0017-company-uses-platform-defaults';
import { up as leadCommitments } from './0018-lead-commitments';
import { up as goalMonthsLeftOverride } from './0019-goal-months-left-override';
import { up as productionLockGrace } from './0020-kpm-production-lock-grace';
import { up as activityCategorySummaryGroup } from './0021-activity-category-summary-group';
import { up as activationBackfill } from './0022-activation-backfill';
import { up as namedTemplates } from './0023-named-templates';
import { up as attackPlanReply } from './0024-attack-plan-reply';
import { up as recruitmentPlaybook } from './0025-recruitment-playbook';
import { up as mocPersistency } from './0026-moc-persistency';
import { up as campaignKinds } from './0027-campaign-kinds';
import { up as trainingSalesSubtitle } from './0029-training-sales-subtitle';
import { up as orgLevelLeaderTier } from './0030-org-level-leader-tier';
import { up as leadPosition } from './0031-lead-position';
import { up as cascadeItemWords } from './0032-cascade-item-words';
import { up as ratioBenchmarksIv } from './0033-ratio-benchmarks-iv';
import { up as activityBindings } from './0034-activity-bindings';
import { up as blankPreferredName } from './0035-blank-preferred-name';
import { up as companyKind } from './0036-company-kind';
import { up as templateCompany } from './0037-template-company';
import { up as firstStatusWording } from './0038-first-status-wording';
import { up as productNamePlaceholder } from './0039-product-name-placeholder';
import { up as membershipJoinDate } from './0040-membership-join-date';
import { up as membershipFirstSale } from './0042-membership-first-sale';
import { up as leaderMeetingTargetRates } from './0043-leader-meeting-target-rates';
import { up as trainingCategoryDescriptions } from './0045-training-category-descriptions';
import { up as defaultTemplateInIndonesian } from './0046-default-template-in-indonesian';
import { up as leavingDecidesNo3M } from './0047-leaving-decides-no-3m';
import { up as defaultTemplateMotivation } from './0048-default-template-motivation';
import { up as calendarAllDay } from './0049-calendar-all-day';
import { up as kpmCodeUniqueAmongLive } from './0050-kpm-code-unique-among-live';
import { up as mocApeKey } from './0051-moc-ape-key';
import { up as kpmSetupRunningOffices } from './0052-kpm-setup-running-offices';
import { up as productKindAndCurrency } from './0053-product-kind-and-currency';
import { up as productObjectionCards } from './0054-product-objection-cards';
import { up as viewAsOnly } from './0055-view-as-only';
import { up as playbookIntoTemplate } from './0056-playbook-into-template';
import { up as advancedAnalyticsV1 } from './0057-advanced-analytics-v1';
import { up as uploadValuesByKode } from './0058-upload-values-by-kode';
import { up as trainingTitleSplit } from './0059-training-title-split';
import { up as activityShortLabels } from './0060-activity-short-labels';
import { up as groupLeaderIsAMember } from './0061-group-leader-is-a-member';
import { up as subgroupTargetsByYear } from './0062-subgroup-targets-by-year';
import { up as proposalItemsCarryCaraBayar } from './0063-proposal-items-carry-cara-bayar';
import { up as newHireByCompanyYear } from './0064-new-hire-by-company-year';
import { up as testAccounts } from './0065-test-accounts';
import { up as membershipRegisteredBy } from './0066-membership-registered-by';
import { up as successRatesWithoutFollowUps } from './0067-success-rates-without-follow-ups';
import { up as informalGroupsOnAbs } from './0068-informal-groups-on-abs';
import { up as abGroupTargetsByMonth } from './0069-ab-group-targets-by-month';
import { up as forumOneAgendaAndCarriedItems } from './0076-forum-one-agenda-and-carried-items';
import { up as kpmOwnersList } from './0077-kpm-owners-list';
import { up as activationFollowsEdits } from './0079-activation-follows-edits';
import { up as calendarAnswersAndCreditBaseline } from './0080-calendar-answers-and-credit-baseline';
import { up as productAktif } from './0083-product-aktif';
import { up as proposalsSent } from './0084-proposals-sent';
import { up as premiumTables20261202 } from './0085-premium-tables-2026-12-02';
import { up as productLessDrafts } from './0086-product-less-drafts';
import { up as fnaP0 } from './0087-fna-p0';
import { up as productionLockThirtyDays } from './0088-production-lock-thirty-days';

/*
 * The list on its own (P18.4-T3), so a spec can run every migration against an empty database without
 * importing `run.ts`, which connects and runs as soon as it is loaded.
 */
/**
 * Every migration, in order. Forward-only and idempotent, so running this twice is a
 * no-op rather than a second application.
 */
export const MIGRATIONS: ReadonlyArray<[string, (db: mongoose.mongo.Db, now: Date) => Promise<unknown>]> = [
  ['0001-membership-org-level', membershipOrgLevel],
  ['0002-user-company-agent-code', userCompanyAgentCode],
  ['0003-membership-leader-code', membershipLeaderCode],
  ['0004-membership-org-level-code', membershipOrgLevelCode],
  ['0005-ratio-origin-and-applicability', ratioOriginAndApplicability],
  ['0006-company-templates', companyTemplates],
  ['0007-category-applies-to', categoryAppliesTo],
  ['0008-ratio-display-unit', ratioDisplayUnit],
  ['0009-ratio-standard-formula', ratioStandardFormula],
  ['0010-kpm-seed-record-per-kind', kpmSeedRecordPerKind],
  ['0011-seed-training-taxonomy', seedTrainingTaxonomy],
  ['0012-seed-activation-checklist', seedActivationChecklist],
  ['0013-seed-product-catalog', seedProductCatalog],
  ['0014-asset-upload-state', assetUploadState],
  ['0015-kpm-activity-backdate-grace', activityBackdateGrace],
  ['0016-lead-status-late-stage', leadStatusLateStage],
  ['0017-company-uses-platform-defaults', companyUsesPlatformDefaults],
  ['0018-lead-commitments', leadCommitments],
  ['0019-goal-months-left-override', goalMonthsLeftOverride],
  ['0020-kpm-production-lock-grace', productionLockGrace],
  ['0021-activity-category-summary-group', activityCategorySummaryGroup],
  ['0022-activation-backfill', activationBackfill],
  ['0023-named-templates', namedTemplates],
  ['0024-attack-plan-reply', attackPlanReply],
  ['0025-recruitment-playbook', recruitmentPlaybook],
  ['0026-moc-persistency', mocPersistency],
  ['0027-campaign-kinds', campaignKinds],
  // There is no 0028: Phase 18.2's contract held it for events, which needed none. 0029 is training's (OD-150).
  ['0029-training-sales-subtitle', trainingSalesSubtitle],
  // P18.5-T1: every rung's leader tier, AB senior and AAB associate, so nobody's class moves (ADR-0156 §1).
  ['0030-org-level-leader-tier', orgLevelLeaderTier],
  // P18.5-T7: every lead's place in its owner's list, newest registration first (ADR-0161 §1).
  ['0031-lead-position', leadPosition],
  // P18.5-T8, T9 (ADR-0160): items 3, 7 and 8 in the client's words; the benchmarks and Set appointment to meeting.
  ['0032-cascade-item-words', cascadeItemWords],
  ['0033-ratio-benchmarks-iv', ratioBenchmarksIv],
  // P18.6-T2 (ADR-0163): every office and template binds today's three codes, one per cascade role.
  ['0034-activity-bindings', activityBindings],
  // P18.5-T15 (UI-005): an empty or blank preferred name is stored as none, so the full name shows.
  ['0035-blank-preferred-name', blankPreferredName],
  // P18.6-T3 (ADR-0164): every company an insurer, then the Template company, its Default template and its company data.
  ['0036-company-kind', companyKind],
  ['0037-template-company', templateCompany],
  // P18.7-T9 (UI-027, ADR-0167 §10): the recruitment pipeline's first status in the sales pipeline's words.
  ['0038-first-status-wording', firstStatusWording],
  // P18.7-T6 (UI-023): the demo seed's *PRUMapan (nama kami)* given back to the company's name.
  ['0039-product-name-placeholder', productNamePlaceholder],
  // P18.8-T2 (ADR-0169 §6): every membership's join date, and new hire or existing agent, from its activation.
  ['0040-membership-join-date', membershipJoinDate],
  // P18.8-T4 (ADR-0171 §1): every membership's first sale, from its leads and the production file. No 0041: T3, which
  // held the number, needed no migration — the list runs in order and keeps no ledger, so the gap changes nothing.
  ['0042-membership-first-sale', membershipFirstSale],
  // P18.9-T1 (ADR-0175 §4, UI-008): the forum's typed targets as rates per unit — "{n} ({r} @ unit)" the rate r, TBD none.
  ['0043-leader-meeting-target-rates', leaderMeetingTargetRates],
  // P18.9-T4 (ADR-0176 §9, UI-031): a real line for each default training category, where the seeded words are still held.
  // No 0044: it was held for P18.9-T1's frozen scorecards, which are read tolerantly and need none (AC-19).
  ['0045-training-category-descriptions', trainingCategoryDescriptions],
  // P18.10-T7 (OD-238, ADR-0179 §5): the Template company's Default template in Bahasa Indonesia, where it still holds
  // the seeded English — never an office's own words, nor any copy made from the template before.
  ['0046-default-template-in-indonesian', defaultTemplateInIndonesian],
  // P18.11-T3 (UI V1, UI-023; the owner's D-24): a 3M result a leaving kept, inside the 90 days, given back to the sale
  // and the join date — a leaving decides nothing and there is no *Keluar*.
  ['0047-leaving-decides-no-3m', leavingDecidesNo3M],
  // P18.11-T10 (UI V1, UI-063): the owner's seventh training category, *Motivation*, in the Template company's Default
  // template, after *Team Management* — never an office's own taxonomy, nor any copy made from the template before.
  ['0048-default-template-motivation', defaultTemplateMotivation],
  // P18.11-T15 (UI V1, UI-104 point 8): every calendar entry says whether it is all-day — an old trip yes, the rest no —
  // now that a trip may have times.
  ['0049-calendar-all-day', calendarAllDay],
  // P19-T3 (ADR-0191 §3, §5): a KPM code unique among an insurer's live offices, so a deleted office gives its code back.
  ['0050-kpm-code-unique-among-live', kpmCodeUniqueAmongLive],
  // P19.3-T1 (ADR-0201 §1, D5): APE is APE — the MOC rules' and their templates' `NET_APE` renamed `MOC_APE`, in place.
  ['0051-moc-ape-key', mocApeKey],
  // P19.3-T2 (UI-149, Overview R2): an office already running when the setup card arrived — a member besides its Owner
  // and an upload — has its four settings pages marked, so it is not asked to set up what it already uses.
  ['0052-kpm-setup-running-offices', kpmSetupRunningOffices],
  // P19.4-T4 (ADR-0209 §1, §8): every product a base, attached to nothing, sold in IDR — what it always was.
  ['0053-product-kind-and-currency', productKindAndCurrency],
  // P19.4-T4 (ADR-0209 §9, B1-1): every objection pair — a product's and an office's override — as cards, the merged
  // `1. "…" → …` text split; the original in the audit log.
  ['0054-product-objection-cards', productObjectionCards],
  // P19.4-T2 (ADR-0206 §5, UI-151): view-as only looks — every session still open that was started as a setup session
  // or elevated to write is ended at the deploy, `endReason: 'view_as_only'`, with its `impersonation.ended` entry.
  ['0055-view-as-only', viewAsOnly],
  // P19.4-T5 (ADR-0210 §5, B1-11): each company's recruitment playbook into its default template — and each template a
  // KPM was made from — as a published version continuing the record's, the record marked `migratedTo`.
  ['0056-playbook-into-template', playbookIntoTemplate],
  // P19.5-T1 (ADR-0214 §9): every template's *Advanced analytics* version 1, equal to today's seven upload columns, its
  // agent-code pattern the first every registered code matches; Prudential's §3 seed as a draft.
  ['0057-advanced-analytics-v1', advancedAnalyticsV1],
  // P19.5-T2 (ADR-0214 §9): each month row's cells by kode — `values`, `ytdValues` — stamped `templateVersion: 1` and
  // its KPM's template; the batches' rows re-keyed by kode, the batches given `analyticsConfig` v1. No figure changes.
  ['0058-upload-values-by-kode', uploadValuesByKode],
  // P19.6-T4 (ADR-0220 §3, UI-161): every *"Name: description"* skill and module split once at its first colon — the
  // templates' newest published version as a new one, drafts in place, each KPM's rows a new version with its agents'
  // copy published again; an unchanged KPM's `seededFrom` moved with its template. A row keyed `description` is done.
  ['0059-training-title-split', trainingTitleSplit],
  // P19.8-T4 (ADR-0229 §5, MOB UI-180): each office's activity types of the twelve seeded codes given their *Nama
  // singkat* by code where they hold none — the working copy and the newest snapshot, no version moved, an office's own
  // kept. Templates are not written: a type without the key gives the seed's words by code (`shortLabelOf`).
  ['0060-activity-short-labels', activityShortLabels],
  // P19.13-T3 (ADR-0253 §2): a group's owner is its ★ group leader, a leader who is a member of it — an active leader
  // owner tagged into the group, anybody else cleared; a leader owning several keeps the first by name. Audited.
  ['0061-group-leader-is-a-member', groupLeaderIsAMember],
  // P19.13-T3 (ADR-0253 §4): sub-group targets per leader per year — each row given the current year on its office's
  // clock; the one-per-leader-and-year index built, the one-per-head index dropped.
  ['0062-subgroup-targets-by-year', subgroupTargetsByYear],
  // P19.14-T1, T2 (ADR-0254 §1, ADR-0255 §1, §2): each proposal's `channel` and `payFrequency` moved onto its items, a
  // Syariah proposal's items syariah under the name they showed; the client given `ageSetOn` and empty `details`; the
  // removed values kept as `migrated0063` for `down`. No lead is touched.
  ['0063-proposal-items-carry-cara-bayar', proposalItemsCarryCaraBayar],
  // P19.16-T2 (ADR-0264): a new hire who joined the company in an earlier year than the office is an existing agent —
  // downward only, the value kept as `migrated0064` for `down`; no company month, no change.
  ['0064-new-hire-by-company-year', newHireByCompanyYear],
  // P19.17-T1 (ADR-0267 §1; OD-370): every account written before the flag decided once by its name — *FMT …* and *TES
  // IMPOR …* test accounts, the rest not — and each flagged account's memberships given its flag.
  ['0065-test-accounts', testAccounts],
  // P19.17-T1 (ADR-0267 §3): who registered each person written before the field — the invitation's sender, else the
  // leader they were placed under, else nobody.
  ['0066-membership-registered-by', membershipRegisteredBy],
  // P19.17-T1 (ADR-0267 §6; part D): the success rates count no follow-up — every office, newest snapshot and template
  // still on the standard formula moved, its standard with it; an Owner's own formula kept.
  ['0067-success-rates-without-follow-ups', successRatesWithoutFollowUps],
  // P19.17-T4 (ADR-0270 §1, §2): only an AB carries a group, one live group or none; an AAB's and an agent's tags removed;
  // a group's ★ its one Group Leader while an active AB in it, anybody else dropped. Kept as `migrated0068`; audited.
  ['0068-informal-groups-on-abs', informalGroupsOnAbs],
  // P19.17-T4 (ADR-0270 §4; OD-387): an active AB's yearly sub-group targets carried into the months of the year — Active
  // Agent as it was, Rekrut spread to add up; a saved month kept; an AAB's dropped; the yearly rows left in place.
  ['0069-ab-group-targets-by-month', abGroupTargetsByMonth],
  // P19.22-T8 (ADR-0276): the forum's three agenda sections one checklist, its rows the new action items — text, state
  // mapped, a typed PIC matched to one member or none (OD-418), each its own lineage; the old minutes kept; audited.
  ['0076-forum-one-agenda-and-carried-items', forumOneAgendaAndCarriedItems],
  // P19.27-T1 (ADR-0285 §1): every KPM's `ownerUserId` a one-owner `owners` list, `since` the owner's join date there;
  // a KPM with none an empty list; the old index dropped. `down` keeps each KPM's first owner.
  ['0077-kpm-owners-list', kpmOwnersList],
  // P19.33-T3 (ADR-0292 §4; UI-226): each open activation inside its office's window moved to the newest published version,
  // its ticks kept by code, the items it adds listed as added (*Baru*); `migrated0079` keeps the version it left for `down`.
  ['0079-activation-follows-edits', activationFollowsEdits],
  // P19.34-T1, T3 (ADR-0293 §1, §6): every placed member answers, `pending` until they do; and each 1:1 and client meeting
  // that had ended is recorded as counted (a baseline credit), so the Calendar's count adds nothing from before it.
  ['0080-calendar-answers-and-credit-baseline', calendarAnswersAndCreditBaseline],
  // P19.37-T1 AC-2 (ADR-0296 §2; OD-492): each product's *Aktif* from today's agent view — off where withdrawn, closed,
  // released to no KPM, sold by no KPM, or named by OD-492; on otherwise. `down` removes only what it wrote.
  ['0083-product-aktif', productAktif],
  // P19.38-T3 AC-1 (ADR-0297 §7; OD-563): every proposal finished before *Kirim* reads *Terkirim* — `sentAt` its `doneAt`;
  // a draft untouched. `down` removes only what it wrote.
  ['0084-proposals-sent', proposalsSent],
  // P19.42-T2 AC-3 (ADR-0302 §4; ADR-0301 §6): the seven Prudential tables of 2 December wherever Prudential's product has
  // none — production — through the upload's own importer with the tabel-premi README's answers; found by code, then
  // name; a product missing or holding a table skipped and reported, never overwritten. `down` turns them off, kept.
  ['0085-premium-tables-2026-12-02', premiumTables20261202],
  // P19.43-T3 AC-3 (ADR-0303 §4; OD-619): every live proposal draft with no product — step ①'s *Lanjut* made them before
  // 19.43 — soft-deleted and audited, the count reported; a draft with a product kept; no lead or analysis touched. `down`
  // restores only what it deleted.
  ['0086-product-less-drafts', productLessDrafts],
  // P19.44 (ADR-0304 §4, §6): the 10% premium budget and the self-employed's upper end leave the stored patokan; every
  // saved Financial Needs Analysis rewritten in P0's answers (Pekerjaan, tanggungan, the cicilan rows) — its age and its
  // stored result kept. `down` puts back what it took.
  ['0087-fna-p0', fnaP0],
  // Owner, 24 Dec 2026: a month's production stays open thirty days after it ends, not seven — every office still on
  // the old seven moved, marked `migrated0088`; an office with any other number kept. `down` puts back the seven.
  ['0088-production-lock-thirty-days', productionLockThirtyDays],
];
