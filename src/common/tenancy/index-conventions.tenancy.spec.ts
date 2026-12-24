import { Schema } from 'mongoose';
import { AuditLogSchema } from '@/modules/audit/audit-log.schema';
import { AnnouncementSchema } from '@/modules/announcements/announcement.schema';
import { AgencyUpdateFileSchema, AgencyUpdateSchema } from '@/modules/agency-updates/agency-update.schema';
import { DeviceSessionSchema } from '@/modules/push/device-session.schema';
import { PushNoticeSchema, PushSettingSchema, PushSubscriptionSchema } from '@/modules/push/push.schema';
import { PlatformSettingsSchema } from '@/modules/platform-settings/platform-settings.schema';
import { AssetSchema } from '@/modules/assets/asset.schema';
import {
  NotificationSchema,
  NotificationPreferencesSchema,
} from '@/modules/notifications/notification.schema';
import { AuthTokenSchema } from '@/modules/auth/auth-token.schema';
import { AccountLinkSchema } from '@/modules/auth/account-link.schema';
import { ProductDataGrantSchema } from '@/modules/product-data/product-data-grant.schema';
import { RateRowSchema, RateTableSchema } from '@/modules/product-data/rate-table.schema';
import { IntakeItemSchema, UploadIntakeSchema } from '@/modules/product-data/upload-intake.schema';
import { IllustrationSchema } from '@/modules/product-data/illustration.schema';
import { PremiumReportSchema } from '@/modules/product-data/premium-report.schema';
import { CompanySchema } from '@/modules/tenants/company.schema';
import { CompanyOrgLevelSchema } from '@/modules/tenants/company-org-level.schema';
import { KpmOwnerSchema, KpmSchema } from '@/modules/tenants/kpm.schema';
import { KpmRequestSchema } from '@/modules/tenants/kpm-request.schema';
import { UserSchema } from '@/modules/users/user.schema';
import { GroupSchema } from '@/modules/org/group.schema';
import { JoinRequestSchema } from '@/modules/org/join-request.schema';
import { LeaderLimitRequestSchema } from '@/modules/org/leader-limit-request.schema';
import { MemberInviteSchema } from '@/modules/org/member-invite.schema';
import { UserInvitationSchema } from '@/modules/org/user-invitation.schema';
import { StaffInvitationSchema } from '@/modules/org/staff-invitation.schema';
import { TransferRequestSchema } from '@/modules/org/transfer-request.schema';
import { RosterImportRecordSchema } from '@/modules/tenants/roster-import-record.schema';
import { MembershipHistorySchema } from '@/modules/org/membership-history.schema';
import { MembershipSchema } from '@/modules/org/membership.schema';
import { unclassified } from '@/common/schema/registered-schemas';
import {
  ActivityCategorySchema,
} from '@/modules/config/activity-category.schema';
import { ActivityTypeSchema } from '@/modules/config/activity-type.schema';
import { LeadStatusSchema } from '@/modules/config/lead-status.schema';
import { RatioDefinitionSchema } from '@/modules/config/ratio-definition.schema';
import { ConfigSnapshotSchema } from '@/modules/config/config-snapshot.schema';
import { ActivityBindingSchema } from '@/modules/config/activity-binding.schema';
import {
  ImpersonationSessionSchema,
} from '@/modules/auth/impersonation-session.schema';
import { CompanyTemplateSchema } from '@/modules/config/company-template.schema';
import { NamedTemplateSchema } from '@/modules/config/named-template.schema';
import {
  TrainingCategorySchema,
} from '@/modules/training/training-category.schema';
import { TrainingSkillSchema } from '@/modules/training/training-skill.schema';
import {
  TrainingContentFileSchema, TrainingContentHistoryEntrySchema, TrainingContentLinkSchema, TrainingContentSchema,
  TrainingModuleSchema,
} from '@/modules/training/training-module.schema';
import {
  ActivationAspectSchema, ActivationItemSchema, ActivationTemplateSchema,
} from '@/modules/activation/activation-template.schema';
import {
  AttackPlanSchema, CommissionYearSchema, ObjectionSchema, ProductSchema,
} from '@/modules/products/product.schema';
import {
  KpmProductConfigSchema, ProductDocumentRefSchema,
} from '@/modules/products/kpm-product-config.schema';
import {
  EventAudienceSchema, EventSchema, EventTypeSchema,
} from '@/modules/events/event.schema';
import { EventRsvpSchema } from '@/modules/events/event-rsvp.schema';
import { EventFeedbackSchema } from '@/modules/events/event-feedback.schema';
import {
  ActivityLogCorrectionSchema, ActivityLogEntrySchema, ActivityLogSchema,
} from '@/modules/activity/activity-log.schema';
import { ActivityCreditSchema } from '@/modules/activity/activity-credit.schema';
import { PointEntrySchema } from '@/modules/gamification/point-entry.schema';
import { LeaderboardResultSchema } from '@/modules/gamification/leaderboard-result.schema';
import { PointAccountSchema, PointSettlementSchema } from '@/modules/gamification/point-account.schema';
import { OfficeGameSchema } from '@/modules/gamification/office-game.schema';
import { MemberTourSchema } from '@/modules/home/member-tour.schema';
import {
  LeadClientAnswersSchema, LeadCommitmentSchema, LeadContactSchema, LeadNextActionDoneSchema, LeadNoteSchema, LeadSchema,
  LeadTransitionSchema,
} from '@/modules/leads/lead.schema';
import {
  GoalCascadeMappingSchema, GoalMonthApeSchema, GoalRevisionSchema, GoalSchema, GoalSnapshotSchema,
} from '@/modules/goals/goal.schema';
import { PolicySchema } from '@/modules/production/policy.schema';
import { ProductionMonthSchema } from '@/modules/production/production-month.schema';
import { DataUploadBatchSchema } from '@/modules/production/data-upload-batch.schema';
import { DataUploadRowSchema } from '@/modules/production/data-upload-row.schema';
import { UnregisteredAgentDataSchema } from '@/modules/production/unregistered-agent-data.schema';
import {
  MetricValueSchema, MonthlyAgentDataSchema,
} from '@/modules/production/monthly-agent-data.schema';
import {
  CampaignSchema, CriteriaGroupSchema, QualificationRuleSchema, RequirementSchema,
} from '@/modules/campaigns/campaign.schema';
import { CampaignChaseSchema } from '@/modules/campaigns/campaign-chase.schema';
import { CampaignStandingSchema } from '@/modules/campaigns/campaign-standing.schema';
import {
  CapabilityCatalogSchema, CapabilityEntrySchema, CapabilityGridRowSchema,
  CapabilityStageRowSchema,
} from '@/modules/capability/capability.schema';
import {
  CoachingActionItemDoneSchema, CoachingActionItemSchema, CoachingLastWeekItemSchema, CoachingLastWeekSchema, CoachingLeadActionSchema,
  CoachingSessionCorrectionSchema, CoachingSessionSchema, CoachingSnapshotSchema, CoachingTipSchema,
} from '@/modules/coaching/coaching-session.schema';
import { CoachingProfileRevisionSchema, CoachingProfileSchema } from '@/modules/coaching/coaching-profile.schema';
import { LeaderNoteRevisionSchema, LeaderNoteSchema } from '@/modules/coaching/leader-note.schema';
import { CalendarAttendeeSchema, CalendarEventSchema } from '@/modules/calendar/calendar-event.schema';
import {
  ActivationAddedItemSchema, ActivationItemStateSchema, ActivationNoteSchema, ActivationProgressSchema,
} from '@/modules/activation/activation-progress.schema';
import { RecruitmentPlaybookSchema } from '@/modules/recruitment/recruitment-playbook.schema';
import { PitchConfirmationSchema, RecruitmentPitchSlotSchema } from '@/modules/recruitment/recruitment-pitch.schema';
import { KpmRecruitTargetSchema } from '@/modules/reporting/kpm-recruit-target.schema';
import { KpmSetupMarkSchema } from '@/modules/reporting/kpm-setup-mark.schema';
import {
  LeaderMeetingActionItemSchema, LeaderMeetingAgendaItemSchema, LeaderMeetingSchema,
} from '@/modules/leader-meetings/leader-meeting.schema';
import { LeaderMeetingShareLinkSchema } from '@/modules/leader-meetings/leader-meeting-share-link.schema';
import { TrainingProgressSchema } from '@/modules/training/training-progress.schema';
import { SurveyRunSchema } from '@/modules/surveys/survey-run.schema';
import { SurveyParticipationSchema } from '@/modules/surveys/survey-participation.schema';
import { SurveyResponseSchema } from '@/modules/surveys/survey-response.schema';
import { AnalyticsTargetSchema } from '@/modules/reporting/advanced-analytics/analytics-target.schema';
import { QuantRunSchema } from '@/modules/reporting/advanced-analytics/quant-run.schema';
import { AbGroupTargetSchema } from '@/modules/reporting/ab-group-targets/ab-group-target.schema';
import { ProposalSchema } from '@/modules/proposals/proposal.schema';
import { FnaRecordSchema } from '@/modules/fna/fna.schema';
import { FnaDraftSchema } from '@/modules/fna/fna-draft.schema';
import { KpmBrandingSchema } from '@/modules/branding/kpm-branding.schema';

/**
 * An index on a tenant-scoped collection that does not lead with `kpmId` invites a
 * query plan that scans across tenants. MongoDB has no row-level-security backstop
 * (ADR-0002), so index shape is part of the isolation guarantee, not just performance.
 *
 * This asserts the convention over every registered schema, so a new collection cannot
 * quietly opt out.
 */

/** Schemas whose documents belong to exactly one tenant. */
const TENANT_SCOPED: ReadonlyArray<[string, Schema]> = [
  ['assets', AssetSchema],
  ['notifications', NotificationSchema],
  ['memberships', MembershipSchema],
  ['membershipHistory', MembershipHistorySchema],
  ['joinRequests', JoinRequestSchema],
  // ADR-0157: tenant-scoped, unlike `kpmRequests` — the office exists and the subject is its member.
  ['leaderLimitRequests', LeaderLimitRequestSchema],
  // P18.8-T3 (ADR-0170): a leader's invites — opened by `(kpmId, tokenHash)` — and the requests to move a member.
  ['memberInvites', MemberInviteSchema],
  ['transferRequests', TransferRequestSchema],
  // P19.28-T1 (ADR-0286 §2): *Tambah user*'s invitations — opened by `(kpmId, tokenHash)`.
  ['userInvitations', UserInvitationSchema],
  // P19.32-T3 (ADR-0291 §4): a KPM's staff admins, invited by email — opened by `(kpmId, tokenHash)`.
  ['staffInvitations', StaffInvitationSchema],
  // P19.20-T5 (ADR-0273 §6): *Riwayat unggah*, one record per member file saved.
  ['rosterImports', RosterImportRecordSchema],
  ['groups', GroupSchema],
  ['activityCategories', ActivityCategorySchema],
  ['activityTypes', ActivityTypeSchema],
  ['leadStatuses', LeadStatusSchema],
  ['ratioDefinitions', RatioDefinitionSchema],
  ['configSnapshots', ConfigSnapshotSchema],
  // ADR-0163: an office's activity binding, one row per office, `kpmId`-led.
  ['activityBindings', ActivityBindingSchema],
  ['trainingCategories', TrainingCategorySchema],
  ['trainingSkills', TrainingSkillSchema],
  ['trainingModules', TrainingModuleSchema],
  ['activationTemplates', ActivationTemplateSchema],
  ['kpmProductConfigs', KpmProductConfigSchema],
  ['eventTypes', EventTypeSchema],
  ['events', EventSchema],
  // P18.2-T5, T6: one row per (event, membership) each — the RSVP, the claim and the confirmation; the answer.
  ['eventRsvps', EventRsvpSchema],
  ['eventFeedback', EventFeedbackSchema],
  ['activityLogs', ActivityLogSchema],
  // P19.34-T3 (ADR-0293 §6): one receipt per Calendar item and person counted in Log Activity.
  ['activityCredits', ActivityCreditSchema],
  // P19.35 (ADR-0294 §1–§4): the points ledger, a member's year, an office's year.
  ['pointLedger', PointEntrySchema],
  ['pointAccounts', PointAccountSchema],
  ['pointSettlements', PointSettlementSchema],
  // The office game (24 Dec 2026): a member's year of *Kantor Agency Saya*.
  ['officeGames', OfficeGameSchema],
  ['leaderboardResults', LeaderboardResultSchema],
  // P19.36-T2 (ADR-0295 §5): the welcome tour, one per membership.
  ['memberTours', MemberTourSchema],
  ['leads', LeadSchema],
  ['goals', GoalSchema],
  ['policies', PolicySchema],
  ['monthlyAgentData', MonthlyAgentDataSchema],
  ['productionMonths', ProductionMonthSchema],
  ['dataUploadBatches', DataUploadBatchSchema],
  ['dataUploadRows', DataUploadRowSchema],
  ['unregisteredAgentData', UnregisteredAgentDataSchema],
  ['campaigns', CampaignSchema],
  // P18.2-T7, T8: a member's chase, one per campaign; a final standing, one per campaign, window and member.
  ['campaignChases', CampaignChaseSchema],
  ['campaignStandings', CampaignStandingSchema],
  ['capabilityCatalogs', CapabilityCatalogSchema],
  ['coachingSessions', CoachingSessionSchema],
  ['coachingProfiles', CoachingProfileSchema],
  ['leaderNotes', LeaderNoteSchema],
  // P12-T2: one per entry; the organiser's range and an attendee's, both `kpmId`-led.
  ['calendarEvents', CalendarEventSchema],
  // P13-T1 AC-8: one per hire; the open one unique per membership, and the reads, both `kpmId`-led.
  ['activationProgress', ActivationProgressSchema],
  // P17-T4 AC-1: an office's four pitch documents, unique per (office, slot), `kpmId`-led.
  ['kpmRecruitmentPitchDocuments', RecruitmentPitchSlotSchema],
  // P19.40-T1 (ADR-0299 §1): a KPM's Agency Update posts, `kpmId`-led.
  ['agencyUpdates', AgencyUpdateSchema],
  // P19.41 (ADR-0300 §3, §5): a device's push subscription, a member's switches, the push notice ledger — `kpmId`-led.
  ['pushSubscriptions', PushSubscriptionSchema],
  ['deviceSessions', DeviceSessionSchema],
  ['pushSettings', PushSettingSchema],
  ['pushNotices', PushNoticeSchema],
  // Phase 18 (D-recruit): an office's recruitment target per month, unique per (office, month), `kpmId`-led.
  ['kpmRecruitTargets', KpmRecruitTargetSchema],
  // P19.3-T2 (UI-149): an office's setup marks, unique per (office, mark), `kpmId`-led.
  ['kpmSetupMarks', KpmSetupMarkSchema],
  // Phase 18.1 (D-forum-model, D-share): an office's leader meetings — the list by date, one number per live meeting —
  // and the links that share one, opened by `(kpmId, tokenHash)`. Every index `kpmId`-led.
  ['leaderMeetings', LeaderMeetingSchema],
  ['leaderMeetingShareLinks', LeaderMeetingShareLinkSchema],
  // P18.2-T1 AC-2: one member's progress on one module, unique per (office, member, module), every index `kpmId`-led.
  ['trainingProgress', TrainingProgressSchema],
  // P19.5-T4 (ADR-0216): a KPM's survey runs, its invitations and its sent forms, every index `kpmId`-led.
  ['surveyRuns', SurveyRunSchema],
  ['surveyParticipation', SurveyParticipationSchema],
  ['surveyResponses', SurveyResponseSchema],
  // P19.5-T3 (ADR-0215 §6, §7): the KPM's targets and its Quant runs, every index `kpmId`-led.
  ['analyticsTargets', AnalyticsTargetSchema],
  ['quantRuns', QuantRunSchema],
  // P19.17-T4 (ADR-0270 §4): an AB group's monthly targets, every index `kpmId`-led.
  ['abGroupTargets', AbGroupTargetSchema],
  // P19.7-T2 (ADR-0221 §1): an agent's proposals, items inside; every index `kpmId`-led; deleted by `deletedAt`.
  ['proposals', ProposalSchema],
  // P19.39 (ADR-0298 §6): a Financial Needs Analysis saved on a lead, one live per lead; every index `kpmId`-led.
  ['fnaAnalyses', FnaRecordSchema],
  // R1 (14 Dec): its draft, one per lead, erased on save and by the TTL index (`CROSS_TENANT_INDEXES` below).
  ['fnaDrafts', FnaDraftSchema],
  // P19.6-T1 (ADR-0218 §1, §12): a KPM's own branding, one live row; `kpmId`-led; *Kembalikan ke default* soft-deletes it.
  ['kpmBranding', KpmBrandingSchema],
  // P19.37-T3 (ADR-0296 §8; the permission review of Phases 19.32–19.41, finding 1): an agent's *Premi tidak sesuai?*,
  // written in their KPM through `PremiumReportRepository`; read for the company by name (`CROSS_TENANT_INDEXES` below).
  ['premiumReports', PremiumReportSchema],
];

/**
 * Schemas that are deliberately not tenant-scoped, each with the reason. Anything not
 * listed here and not above is a schema nobody classified — which is itself a finding.
 */
const EXEMPT: ReadonlyArray<[string, Schema, string]> = [
  [
    'activationAspect (subdocument)',
    ActivationAspectSchema,
    'a subdocument of activationTemplates: no collection, no _id of its own, and its kpmId is the document it sits in',
  ],
  [
    'activationItem (subdocument)',
    ActivationItemSchema,
    'a subdocument of an activation aspect, for the same reason',
  ],
  ['auditLog', AuditLogSchema, 'kpmId is nullable: platform actions belong to no tenant'],
  // P19.27 (ADR-0285): one owner of a KPM, kept on the KPM row itself.
  ['kpmOwner (subdocument)', KpmOwnerSchema, 'a subdocument of kpms: no collection, no _id of its own — the tenant record itself'],
  // P19.23-T6 (ADR-0279): the platform console's own records — no KPM owns them.
  ['platformSettings', PlatformSettingsSchema, 'the platform\'s one settings document, written by the Super Admin alone'],
  ['announcements', AnnouncementSchema, 'an announcement may reach every KPM: a platform record of a Super Admin\'s send'],
  [
    'notificationPreferences',
    NotificationPreferencesSchema,
    'keyed by global userId: a person carries preferences across offices',
  ],
  [
    'users',
    UserSchema,
    'identity is global: one person, one account, one login across every office they join',
  ],
  ['companies', CompanySchema, 'a company owns KPMs; it sits above the tenant, not inside one'],
  [
    'impersonationSessions',
    ImpersonationSessionSchema,
    'a platform record of a platform action: `kpmId` is nullable because a target may be '
      + 'in no office, and Super Admin reads across every tenant. An Owner\'s read is '
      + 'narrowed in the service, which refuses another office as a 404',
  ],
  [
    'companyTemplates',
    CompanyTemplateSchema,
    'company-partitioned, not tenant-scoped (ADR-0018): the preset every office of one company '
      + 'is seeded from, written only by Super Admin and read before the office exists',
  ],
  [
    'templates',
    NamedTemplateSchema,
    'company-partitioned, not tenant-scoped (ADR-0115 §3): a company\'s named templates, each a '
      + 'name over the seven kinds in companyTemplates, written only by Super Admin and read before '
      + 'the office made from one exists',
  ],
  ['kpms', KpmSchema, 'the tenant record itself — it cannot be scoped to itself'],
  [
    'kpmRequests',
    KpmRequestSchema,
    'a request for a tenant that does not exist: there is nothing to scope it to until it ' +
      'is approved, and then `createdKpmId` names what it became',
  ],
  [
    'companyOrgLevels',
    CompanyOrgLevelSchema,
    'a company owns its role ladder, not any office (ADR-0012): an office cannot invent ' +
      'a rung, so scoping the ladder to one would say the opposite of what it is',
  ],
  [
    'products',
    ProductSchema,
    'company-partitioned, not tenant-scoped (ADR-0033): a product belongs to the insurer, is '
      + 'written only by Super Admin, and is read **live** by every office of that company — which '
      + 'is what makes a withdrawal reach all of them at once. Scoping it to one office would be '
      + 'the opposite of what it is',
  ],
  [
    'trainingContent (subdocument)',
    TrainingContentSchema,
    'a subdocument of trainingModules: no collection and no _id of its own',
  ],
  [
    'trainingContentFile (subdocument)',
    TrainingContentFileSchema,
    'a subdocument of a module\'s content, for the same reason',
  ],
  [
    'trainingContentLink (subdocument)',
    TrainingContentLinkSchema,
    'a subdocument of a module\'s content, for the same reason',
  ],
  [
    'trainingContentHistoryEntry (subdocument)',
    TrainingContentHistoryEntrySchema,
    'a subdocument of trainingModules (P19.4-T1): no collection and no _id of its own',
  ],
  [
    'capabilityEntry (subdocument)',
    CapabilityEntrySchema,
    'a subdocument of capabilityCatalogs: no collection and no _id of its own',
  ],
  [
    'capabilityStageRow (subdocument)',
    CapabilityStageRowSchema,
    'a subdocument of capabilityCatalogs, for the same reason',
  ],
  [
    'capabilityGridRow (subdocument)',
    CapabilityGridRowSchema,
    'a subdocument of capabilityCatalogs, for the same reason',
  ],
  [
    'requirement (subdocument)',
    RequirementSchema,
    'a subdocument of campaigns and qualificationRules: no collection and no _id of its own',
  ],
  [
    'criteriaGroup (subdocument)',
    CriteriaGroupSchema,
    'a subdocument of qualificationRules, for the same reason',
  ],
  [
    'qualificationRules',
    QualificationRuleSchema,
    'company-partitioned, not tenant-scoped (ADR-0035): MOC and the production club tiers are the '
      + 'insurer\'s carrier rules, seeded per company and editable by no office role at all — '
      + 'scoping them to one office would say the opposite of what they are',
  ],
  [
    'eventAudience (subdocument)',
    EventAudienceSchema,
    'a subdocument of events: no collection and no _id of its own',
  ],
  [
    'activityLogEntry (subdocument)',
    ActivityLogEntrySchema,
    'one code\'s count inside an activity log: no collection and no _id of its own',
  ],
  [
    'leadContact (subdocument)',
    LeadContactSchema,
    'a phone and an email inside a lead: no collection and no _id of its own',
  ],
  [
    'leadNextActionDone (subdocument)',
    LeadNextActionDoneSchema,
    'the latest ticked next action inside a lead: no collection and no _id of its own',
  ],
  [
    'leadClientAnswers (subdocument)',
    LeadClientAnswersSchema,
    'the client\'s answers inside a lead: no collection and no _id of its own',
  ],
  [
    'leadNote (subdocument)',
    LeadNoteSchema,
    'one Riwayat line inside a lead: no collection and no _id of its own',
  ],
  [
    'leadTransition (subdocument)',
    LeadTransitionSchema,
    'one move along a ladder inside a lead: no collection and no _id of its own',
  ],
  [
    'leadCommitment (subdocument)',
    LeadCommitmentSchema,
    'one month a lead was promised for, inside the lead: no collection and no _id of its own',
  ],
  [
    'goalSnapshot (subdocument)',
    GoalSnapshotSchema,
    'what a goal\'s inputs produced when they were agreed, inside the goal: no collection and no '
      + '_id of its own',
  ],
  [
    'goalCascadeMapping (subdocument)',
    GoalCascadeMappingSchema,
    'the three activity codes a goal is measured against, inside the goal: no collection and no '
      + '_id of its own',
  ],
  [
    'metricValue (subdocument)',
    MetricValueSchema,
    'one figure and its provenance, inside a month row: twelve of them per row, no collection and '
      + 'no _id of their own',
  ],
  [
    'goalRevision (subdocument)',
    GoalRevisionSchema,
    'a plan the goal replaced, inside the goal: no collection and no _id of its own',
  ],
  [
    'goalMonthApe (subdocument)',
    GoalMonthApeSchema,
    'one month\'s APE the member typed over the upload (P19.11-T4), a value of the goal\'s `apeByMonth` map: no collection '
      + 'and no _id of its own',
  ],
  [
    'activityLogCorrection (subdocument)',
    ActivityLogCorrectionSchema,
    'a prior state of an activity log, held inside the day it belongs to',
  ],
  [
    'productDocumentRef (subdocument)',
    ProductDocumentRefSchema,
    'a subdocument of products and kpmProductConfigs: no collection and no _id of its own',
  ],
  [
    'attackPlan (subdocument)',
    AttackPlanSchema,
    'a subdocument of products: no collection and no _id of its own',
  ],
  [
    'commissionYear (subdocument)',
    CommissionYearSchema,
    'a subdocument of products, for the same reason',
  ],
  [
    'objection (subdocument)',
    ObjectionSchema,
    'one objection card inside a product\'s attack plan (P19.4-T4, ADR-0209 §9): no collection and no _id of its own',
  ],
  [
    'authTokens',
    AuthTokenSchema,
    'issued against a global identity before any office is chosen: refresh, email ' +
      'verification and password reset all predate membership',
  ],
  [
    'rateTables',
    RateTableSchema,
    'company-partitioned, not tenant-scoped (ADR-0258, as `products` per ADR-0033): a product\'s premium table '
      + 'versions belong to the insurer, every office of the company calculates with the same one, live. Read by '
      + '`companyId` and the product on the Proposal tab, and by product id — a product of the office\'s own shelf — '
      + 'for the agent\'s card (`PremiumCalculator`)',
  ],
  [
    'rateRows',
    RateRowSchema,
    'the rows of one premium table version (ADR-0258 §1), read only through their version\'s id, which is '
      + 'company-partitioned: no office owns a price, so no `kpmId`',
  ],
  [
    'uploadIntakes',
    UploadIntakeSchema,
    'company-partitioned, not tenant-scoped (ADR-0259, as `products` per ADR-0033): *Unggah file*\'s uploads of an '
      + 'insurer\'s product data, `companyId` the insurer or `null` for the Super Admin\'s *Perusahaan* upload. Read '
      + 'by company through `ProductDataAccess`, never by an office',
  ],
  [
    'intakeItems',
    IntakeItemSchema,
    'the cards of one upload (ADR-0259 §4), read through their intake\'s id, which is company-partitioned: no office '
      + 'owns an insurer\'s product data, so no `kpmId`',
  ],
  [
    'illustrations',
    IllustrationSchema,
    'company-partitioned, not tenant-scoped (ADR-0259 §8, as `products` per ADR-0033): a product\'s official '
      + 'illustration and the PDF detail it publishes belong to the insurer; read by `companyId` and the product',
  ],
  [
    'productDataGrants',
    ProductDataGrantSchema,
    '*Kelola data produk* (ADR-0260 §1): a grant to one person, keyed by the global userId, to manage insurer '
      + 'companies\' proposal data — a company\'s, which no office owns. Read by the person\'s own userId on each of '
      + 'their requests (`ContextResolver`) and by the Super Admin; no office reads it',
  ],
  [
    'accountLinks',
    AccountLinkSchema,
    'two logins of one person, linked (ADR-0199 §3): logins are global (invariant 2), and a link may join a Super '
      + 'Admin\'s login, which belongs to no office, to an office\'s — there is no tenant to scope it to',
  ],
  // P11-T5: the parts of a coaching session. Each lives inside the session it belongs to.
  [
    'coachingLastWeek (subdocument)',
    CoachingLastWeekSchema,
    'which finalized session a draft carried last week from, inside the session: no collection and no _id of its own',
  ],
  [
    'coachingLastWeekItem (subdocument)',
    CoachingLastWeekItemSchema,
    'a copy of one of last week\'s items, ticked inside the session reviewing it: no collection and no _id of its own',
  ],
  [
    'coachingActionItemDone (subdocument)',
    CoachingActionItemDoneSchema,
    'a coachee\'s tick on one action item, inside the session: no collection and no _id of its own',
  ],
  [
    'coachingActionItem (subdocument)',
    CoachingActionItemSchema,
    'one of the session\'s other action items, inside the session: no collection and no _id of its own',
  ],
  [
    'coachingTip (subdocument)',
    CoachingTipSchema,
    'one coaching tip, inside the session: no collection and no _id of its own',
  ],
  [
    'coachingLeadAction (subdocument)',
    CoachingLeadActionSchema,
    'one lead-derived action taken at finalize, inside the session: no collection and no _id of its own',
  ],
  [
    'coachingSessionCorrection (subdocument)',
    CoachingSessionCorrectionSchema,
    'a finalized state a reopen replaced, held whole inside the session it belongs to',
  ],
  [
    'coachingSnapshot (subdocument)',
    CoachingSnapshotSchema,
    'what the 1:1 was held over, frozen inside the session at its first finalize',
  ],
  // P11-T9: what a save replaced, inside the profile or the note it belongs to.
  [
    'coachingProfileRevision (subdocument)',
    CoachingProfileRevisionSchema,
    'a tick set a profile save replaced, held inside the profile: no collection and no _id of its own',
  ],
  [
    'leaderNoteRevision (subdocument)',
    LeaderNoteRevisionSchema,
    'a text a note save replaced, held inside the note: no collection and no _id of its own',
  ],
  [
    'calendarAttendee (subdocument)',
    CalendarAttendeeSchema,
    'one member on a calendar entry, inside the entry: no collection and no _id of its own',
  ],
  [
    'activationItemState (subdocument)',
    ActivationItemStateSchema,
    'one item of a hire\'s activation, keyed by its code inside the activation: no collection and no _id of its own',
  ],
  [
    'activationNote (subdocument)',
    ActivationNoteSchema,
    'the leader\'s coaching note inside a hire\'s activation: no collection and no _id of its own',
  ],
  [
    'activationAddedItem (subdocument)',
    ActivationAddedItemSchema,
    'an item the office added after the hire started (P19.33-T3), inside the activation: no collection and no _id of its own',
  ],
  [
    'recruitmentPlaybooks',
    RecruitmentPlaybookSchema,
    'company-partitioned, not tenant-scoped (OD-88, ADR-0125): a company\'s recruitment playbook, written '
      + 'only by the Super Admin and read **live** by every office of the company, as a product is (ADR-0033). '
      + 'Read through the named company-filtered `RecruitmentPlaybookService.ofCompany`, never an office\'s '
      + 'scoped repository',
  ],
  [
    'pitchConfirmation (subdocument)',
    PitchConfirmationSchema,
    'one tick of a pitch slot\'s checklist, inside the slot it confirms: no collection and no _id of its own',
  ],
  [
    'agencyUpdate.file (subdocument)',
    AgencyUpdateFileSchema,
    'an Agency Update\'s one PDF (P19.40-T1), inside the post: no collection and no _id of its own',
  ],
  [
    'leaderMeetingAgendaItem (subdocument)',
    LeaderMeetingAgendaItemSchema,
    'one line of a forum\'s agenda checklist, inside the forum: no collection, and an item id of its own, not an _id',
  ],
  [
    'leaderMeetingActionItem (subdocument)',
    LeaderMeetingActionItemSchema,
    'one row of a meeting\'s action items tracker, inside the meeting: no collection, and a row id, not an _id',
  ],
];

/**
 * Indexes that deliberately do not lead with `kpmId`, each with its justification.
 *
 * The rule is not "every index leads with kpmId" — some queries are legitimately
 * per-user across tenants. The rule is that such an index is *declared* here, so it is
 * a decision somebody made rather than an oversight.
 */
const CROSS_TENANT_INDEXES: Record<string, string> = {
  'fnaDrafts:expiresAt':
    'the TTL index: Mongo itself erases a draft 30 days after its last change, whichever KPM it is in. A TTL index holds '
    + 'one field, and no read uses it.',
  'assets:companyId,createdAt':
    "the company's shared training material (ADR-0032). A company asset carries no `kpmId` at " +
    'all — it belongs to the insurer and every office of that company reads the same row by ' +
    'reference — so an index leading with one would never match it. The read is the named ' +
    'unscoped `findCompanyAsset`, filtered by company, never the scoped repository.',
  'memberships:leaderCode':
    'the leader code a joiner types before they belong anywhere. There is no tenant to ' +
    'scope the lookup to — it is the code that names the office — so it is unique ' +
    'globally and indexed that way. `inviteCodes` carried the same index for the same ' +
    'reason until P3.2-T1 retired it.',
  'notifications:userId,readAt,createdAt':
    "the recipient's own inbox. kpmId is nullable here because email verification and " +
    'password reset are sent before a user has joined any KPM, so the inbox query is ' +
    'per-user by design and reads only that user’s own rows.',
  'premiumReports:companyId,deletedAt,status,createdAt':
    '*Laporan agen* (ADR-0296 §8; P19.37-T3): an insurer\'s reports about its premium tables, from every KPM of the '
    + 'company, read by the Super Admin and the holders of *Kelola data produk* for it — who sit in one KPM and answer '
    + 'for all. Served only to `PremiumReportRepository`\'s named `…ForCompanyAcrossTenants` reads, which name the '
    + 'company and refuse every other reader; the agent\'s own write is scoped, under the `kpmId`-led index.',
  'notifications:userId,deletedAt,createdAt,_id':
    "one page of the recipient's own inbox (P12.1-T4), newest first with the id breaking a tie, and " +
    'its total. Per-user and cross-office for the reason the index above gives: the inbox is read by ' +
    'the reader’s own userId, and kpmId is nullable on the notices a newcomer needs first.',
};

/**
 * The exported const name for a schema instance, so the classification lists can be
 * compared against what the source tree exports without repeating the names by hand.
 */
const SCHEMA_EXPORT_NAMES = new Map<Schema, string>([
  [ActivityCategorySchema, 'ActivityCategorySchema'],
  [ActivityTypeSchema, 'ActivityTypeSchema'],
  [LeadStatusSchema, 'LeadStatusSchema'],
  [RatioDefinitionSchema, 'RatioDefinitionSchema'],
  [ConfigSnapshotSchema, 'ConfigSnapshotSchema'],
  [ActivityBindingSchema, 'ActivityBindingSchema'],
  [TrainingCategorySchema, 'TrainingCategorySchema'],
  [TrainingSkillSchema, 'TrainingSkillSchema'],
  [TrainingModuleSchema, 'TrainingModuleSchema'],
  [TrainingContentSchema, 'TrainingContentSchema'],
  [TrainingContentFileSchema, 'TrainingContentFileSchema'],
  [TrainingContentLinkSchema, 'TrainingContentLinkSchema'],
  [TrainingContentHistoryEntrySchema, 'TrainingContentHistoryEntrySchema'],
  [ActivationTemplateSchema, 'ActivationTemplateSchema'],
  [ActivationAspectSchema, 'ActivationAspectSchema'],
  [ActivationItemSchema, 'ActivationItemSchema'],
  [ProductSchema, 'ProductSchema'],
  [ObjectionSchema, 'ObjectionSchema'],
  [KpmProductConfigSchema, 'KpmProductConfigSchema'],
  [EventTypeSchema, 'EventTypeSchema'],
  [EventSchema, 'EventSchema'],
  [EventAudienceSchema, 'EventAudienceSchema'],
  [EventRsvpSchema, 'EventRsvpSchema'],
  [EventFeedbackSchema, 'EventFeedbackSchema'],
  [ActivityLogSchema, 'ActivityLogSchema'],
  [ActivityCreditSchema, 'ActivityCreditSchema'],
  [PointEntrySchema, 'PointEntrySchema'],
  [PointAccountSchema, 'PointAccountSchema'],
  [PointSettlementSchema, 'PointSettlementSchema'],
  [OfficeGameSchema, 'OfficeGameSchema'],
  [LeaderboardResultSchema, 'LeaderboardResultSchema'],
  [MemberTourSchema, 'MemberTourSchema'],
  [LeadSchema, 'LeadSchema'],
  [LeadContactSchema, 'LeadContactSchema'],
  [LeadTransitionSchema, 'LeadTransitionSchema'],
  [LeadNextActionDoneSchema, 'LeadNextActionDoneSchema'],
  [LeadClientAnswersSchema, 'LeadClientAnswersSchema'],
  [LeadNoteSchema, 'LeadNoteSchema'],
  [LeadCommitmentSchema, 'LeadCommitmentSchema'],
  [GoalSchema, 'GoalSchema'],
  [GoalSnapshotSchema, 'GoalSnapshotSchema'],
  [GoalCascadeMappingSchema, 'GoalCascadeMappingSchema'],
  [PolicySchema, 'PolicySchema'],
  [MonthlyAgentDataSchema, 'MonthlyAgentDataSchema'],
  [ProductionMonthSchema, 'ProductionMonthSchema'],
  [DataUploadBatchSchema, 'DataUploadBatchSchema'],
  [DataUploadRowSchema, 'DataUploadRowSchema'],
  [UnregisteredAgentDataSchema, 'UnregisteredAgentDataSchema'],
  [MetricValueSchema, 'MetricValueSchema'],
  [GoalRevisionSchema, 'GoalRevisionSchema'],
  [GoalMonthApeSchema, 'GoalMonthApeSchema'],
  [ActivityLogEntrySchema, 'ActivityLogEntrySchema'],
  [ActivityLogCorrectionSchema, 'ActivityLogCorrectionSchema'],
  [CampaignSchema, 'CampaignSchema'],
  [CampaignChaseSchema, 'CampaignChaseSchema'],
  [CampaignStandingSchema, 'CampaignStandingSchema'],
  [QualificationRuleSchema, 'QualificationRuleSchema'],
  [RequirementSchema, 'RequirementSchema'],
  [CriteriaGroupSchema, 'CriteriaGroupSchema'],
  [CapabilityCatalogSchema, 'CapabilityCatalogSchema'],
  [CapabilityEntrySchema, 'CapabilityEntrySchema'],
  [CapabilityStageRowSchema, 'CapabilityStageRowSchema'],
  [CapabilityGridRowSchema, 'CapabilityGridRowSchema'],
  [ProductDocumentRefSchema, 'ProductDocumentRefSchema'],
  [AttackPlanSchema, 'AttackPlanSchema'],
  [CommissionYearSchema, 'CommissionYearSchema'],
  [ImpersonationSessionSchema, 'ImpersonationSessionSchema'],
  [CompanyTemplateSchema, 'CompanyTemplateSchema'],
  [NamedTemplateSchema, 'NamedTemplateSchema'],
  [AssetSchema, 'AssetSchema'],
  [NotificationSchema, 'NotificationSchema'],
  [NotificationPreferencesSchema, 'NotificationPreferencesSchema'],
  [AuditLogSchema, 'AuditLogSchema'],
  [PlatformSettingsSchema, 'PlatformSettingsSchema'],
  [AnnouncementSchema, 'AnnouncementSchema'],
  [AgencyUpdateSchema, 'AgencyUpdateSchema'],
  [AgencyUpdateFileSchema, 'AgencyUpdateFileSchema'],
  [DeviceSessionSchema, 'DeviceSessionSchema'],
  [PushSubscriptionSchema, 'PushSubscriptionSchema'],
  [PushSettingSchema, 'PushSettingSchema'],
  [PushNoticeSchema, 'PushNoticeSchema'],
  [AuthTokenSchema, 'AuthTokenSchema'],
  [AccountLinkSchema, 'AccountLinkSchema'],
  [ProductDataGrantSchema, 'ProductDataGrantSchema'],
  [RateTableSchema, 'RateTableSchema'],
  [RateRowSchema, 'RateRowSchema'],
  [UploadIntakeSchema, 'UploadIntakeSchema'],
  [IntakeItemSchema, 'IntakeItemSchema'],
  [IllustrationSchema, 'IllustrationSchema'],
  [PremiumReportSchema, 'PremiumReportSchema'],
  [CompanySchema, 'CompanySchema'],
  [CompanyOrgLevelSchema, 'CompanyOrgLevelSchema'],
  [KpmSchema, 'KpmSchema'],
  [KpmOwnerSchema, 'KpmOwnerSchema'],
  [UserSchema, 'UserSchema'],
  [GroupSchema, 'GroupSchema'],
  [JoinRequestSchema, 'JoinRequestSchema'],
  [LeaderLimitRequestSchema, 'LeaderLimitRequestSchema'],
  [MemberInviteSchema, 'MemberInviteSchema'],
  [UserInvitationSchema, 'UserInvitationSchema'],
  [StaffInvitationSchema, 'StaffInvitationSchema'],
  [TransferRequestSchema, 'TransferRequestSchema'],
  [RosterImportRecordSchema, 'RosterImportRecordSchema'],
  [MembershipHistorySchema, 'MembershipHistorySchema'],
  [MembershipSchema, 'MembershipSchema'],
  [KpmRequestSchema, 'KpmRequestSchema'],
  [CoachingSessionSchema, 'CoachingSessionSchema'],
  [CoachingLastWeekSchema, 'CoachingLastWeekSchema'],
  [CoachingLastWeekItemSchema, 'CoachingLastWeekItemSchema'],
  [CoachingActionItemSchema, 'CoachingActionItemSchema'],
  [CoachingActionItemDoneSchema, 'CoachingActionItemDoneSchema'],
  [CoachingTipSchema, 'CoachingTipSchema'],
  [CoachingLeadActionSchema, 'CoachingLeadActionSchema'],
  [CoachingSessionCorrectionSchema, 'CoachingSessionCorrectionSchema'],
  [CoachingSnapshotSchema, 'CoachingSnapshotSchema'],
  [CoachingProfileSchema, 'CoachingProfileSchema'],
  [CoachingProfileRevisionSchema, 'CoachingProfileRevisionSchema'],
  [LeaderNoteSchema, 'LeaderNoteSchema'],
  [LeaderNoteRevisionSchema, 'LeaderNoteRevisionSchema'],
  [CalendarEventSchema, 'CalendarEventSchema'],
  [CalendarAttendeeSchema, 'CalendarAttendeeSchema'],
  [ActivationProgressSchema, 'ActivationProgressSchema'],
  [ActivationItemStateSchema, 'ActivationItemStateSchema'],
  [ActivationNoteSchema, 'ActivationNoteSchema'],
  [ActivationAddedItemSchema, 'ActivationAddedItemSchema'],
  [RecruitmentPlaybookSchema, 'RecruitmentPlaybookSchema'],
  [RecruitmentPitchSlotSchema, 'RecruitmentPitchSlotSchema'],
  [KpmRecruitTargetSchema, 'KpmRecruitTargetSchema'],
  [KpmSetupMarkSchema, 'KpmSetupMarkSchema'],
  [PitchConfirmationSchema, 'PitchConfirmationSchema'],
  [LeaderMeetingSchema, 'LeaderMeetingSchema'],
  [LeaderMeetingAgendaItemSchema, 'LeaderMeetingAgendaItemSchema'],
  [LeaderMeetingActionItemSchema, 'LeaderMeetingActionItemSchema'],
  [LeaderMeetingShareLinkSchema, 'LeaderMeetingShareLinkSchema'],
  [SurveyRunSchema, 'SurveyRunSchema'],
  [SurveyParticipationSchema, 'SurveyParticipationSchema'],
  [SurveyResponseSchema, 'SurveyResponseSchema'],
  [AnalyticsTargetSchema, 'AnalyticsTargetSchema'],
  [QuantRunSchema, 'QuantRunSchema'],
  [AbGroupTargetSchema, 'AbGroupTargetSchema'],
  [ProposalSchema, 'ProposalSchema'],
  [FnaRecordSchema, 'FnaRecordSchema'],
  [FnaDraftSchema, 'FnaDraftSchema'],
  [KpmBrandingSchema, 'KpmBrandingSchema'],
  [TrainingProgressSchema, 'TrainingProgressSchema'],
]);

function schemaExportName(schema: Schema): string {
  const name = SCHEMA_EXPORT_NAMES.get(schema);
  if (!name) throw new Error('Schema missing from SCHEMA_EXPORT_NAMES — add it.');
  return name;
}

function compoundIndexes(schema: Schema): Record<string, number | string>[] {
  return schema
    .indexes()
    .map(([fields]) => fields as Record<string, number | string>)
    .filter((fields) => Object.keys(fields).length > 1);
}

describe('index conventions', () => {
  describe.each(TENANT_SCOPED)('%s', (_name: string, schema: Schema) => {
    it('declares kpmId on the schema', () => {
      expect(schema.path('kpmId')).toBeDefined();
    });

    it('serves the tenant filter with at least one kpmId-leading compound index', () => {
      const tenantLed = compoundIndexes(schema).filter(
        (fields) => Object.keys(fields)[0] === 'kpmId',
      );
      expect(tenantLed.length).toBeGreaterThan(0);
    });

    it('declares any index that does not lead with kpmId, with a reason', () => {
      const undeclared = compoundIndexes(schema)
        .filter((fields) => Object.keys(fields)[0] !== 'kpmId')
        .map((fields) => `${_name}:${Object.keys(fields).join(',')}`)
        .filter((key) => !CROSS_TENANT_INDEXES[key]);

      // A new index that scans across tenants must be justified in CROSS_TENANT_INDEXES,
      // not silently added.
      expect(undeclared).toEqual([]);
    });
  });

  describe.each(EXEMPT)('%s (exempt)', (_name, schema, reason) => {
    it(`is exempt for a stated reason: ${reason}`, () => {
      expect(reason.length).toBeGreaterThan(10);
      expect(schema).toBeDefined();
    });
  });

  it('classifies every schema as scoped or exempt, so none is overlooked', () => {
    // This compared `TENANT_SCOPED.length + EXEMPT.length` to a literal until 2026-09-06,
    // which is a tautology: both sides came from the lists, so it could only fail if
    // somebody edited a list and forgot the number. Phase 3 added five collections and it
    // stayed green through all of them. The names now come from the source tree, so a new
    // `*.schema.ts` fails here until it is classified.
    const missing = unclassified([
      ...TENANT_SCOPED.map(([, schema]) => schemaExportName(schema)),
      ...EXEMPT.map(([, schema]) => schemaExportName(schema)),
    ]);
    expect(missing).toEqual([]);
  });
});
