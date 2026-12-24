import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';

import { validateEnv } from '@/config/env.validation';
import { GracefulShutdown } from '@/graceful-shutdown';
import { Clock, SystemClock } from '@/common/clock/clock.port';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { LoggingModule } from '@/common/logging/logging.module';
import { AuthGuard } from '@/common/auth/auth.guard';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { ViewOnlySessionGuard } from '@/common/auth/view-only-session.guard';

import { HealthController } from '@/modules/health/health.controller';
import { AuditLog, AuditLogSchema } from '@/modules/audit/audit-log.schema';
import { AuditReadService } from '@/modules/audit/audit-read.service';
import { LeadController } from '@/modules/leads/lead.controller';
import { LeadRepository } from '@/modules/leads/lead.repository';
import { LeadService } from '@/modules/leads/lead.service';
import { LeadReadings } from '@/modules/leads/lead-readings';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { Lead, LeadSchema } from '@/modules/leads/lead.schema';
import { Goal, GoalSchema } from '@/modules/goals/goal.schema';
import { GoalRepository } from '@/modules/goals/goal.repository';
import { GoalService } from '@/modules/goals/goal.service';
import { GoalController } from '@/modules/goals/goal.controller';
import { Policy, PolicySchema } from '@/modules/production/policy.schema';
import { MonthlyAgentData, MonthlyAgentDataSchema } from '@/modules/production/monthly-agent-data.schema';
import { PolicyRepository } from '@/modules/production/policy.repository';
import { MonthlyAgentDataRepository } from '@/modules/production/monthly-agent-data.repository';
import { ProductionMonth, ProductionMonthSchema } from '@/modules/production/production-month.schema';
import { ProductionMonthRepository } from '@/modules/production/production-month.repository';
import { DataUploadBatch, DataUploadBatchSchema } from '@/modules/production/data-upload-batch.schema';
import { DataUploadBatchRepository } from '@/modules/production/data-upload-batch.repository';
import { DataUploadRow, DataUploadRowSchema } from '@/modules/production/data-upload-row.schema';
import { DataUploadRowRepository } from '@/modules/production/data-upload-row.repository';
import { UnregisteredAgentData, UnregisteredAgentDataSchema } from '@/modules/production/unregistered-agent-data.schema';
import { UnregisteredAgentDataRepository } from '@/modules/production/unregistered-agent-data.repository';
import { UploadCompleteness } from '@/modules/production/upload-completeness';
import { HeldProductionRows } from '@/modules/production/held-production-rows.service';
import { HeldRowsPort } from '@/modules/org/held-rows.port';
import { ProductionMonths } from '@/modules/production/production-months.service';
import { ProductionImportService } from '@/modules/production/production-import.service';
import { ProductionCorrections } from '@/modules/production/production-correction.service';
import { ProductionReadings } from '@/modules/production/production-readings';
import { OfficialApe } from '@/modules/production/official-ape';
import { ActivityReadings } from '@/modules/activity/activity-readings';
import { OwnActions } from '@/modules/usage/own-actions';
import { UsageReadings } from '@/modules/usage/usage-readings';
import { SummaryController } from '@/modules/summary/summary.controller';
import { SummaryService } from '@/modules/summary/summary.service';
import { MemberPerformanceController } from '@/modules/summary/member-performance.controller';
import { MemberPerformanceService } from '@/modules/summary/member-performance.service';
import { ProductionService } from '@/modules/production/production.service';
import { ProductionController } from '@/modules/production/production.controller';
import { AuditService } from '@/modules/audit/audit.service';
import { SubjectReadAudit } from '@/modules/audit/subject-read-audit';
import {
  Notification, NotificationPreferences, NotificationPreferencesSchema, NotificationSchema,
} from '@/modules/notifications/notification.schema';
import {
  NOTIFICATION_ADAPTERS, NotificationService, TemplateRenderer,
} from '@/modules/notifications/notification.service';
import { NotificationController } from '@/modules/notifications/notification.controller';
import { NotificationRepository } from '@/modules/notifications/notification.repository';
import { EmailTemplateRenderer } from '@/modules/notifications/email-renderer';
import { RecipientAddressBook, SmtpChannelAdapter } from '@/modules/notifications/smtp.adapter';
import { UserAddressBook } from '@/modules/notifications/user-address-book';
import { RecipientLanguages, UserLanguages } from '@/modules/notifications/recipient-languages';
import { InAppChannelAdapter, LogEmailAdapter } from '@/modules/notifications/local-adapters';
import { resolveMailProvider } from '@/modules/notifications/mail-provider';
import { ResendEmailAdapter } from '@/modules/notifications/resend.adapter';
import { emailAdapterFor } from '@/modules/notifications/email-channel';
import {
  ActivityCategory, ActivityCategorySchema,
} from '@/modules/config/activity-category.schema';
import { ActivityType, ActivityTypeSchema } from '@/modules/config/activity-type.schema';
import { LeadStatus, LeadStatusSchema } from '@/modules/config/lead-status.schema';
import {
  RatioDefinition, RatioDefinitionSchema,
} from '@/modules/config/ratio-definition.schema';
import {
  ConfigSnapshot, ConfigSnapshotSchema,
} from '@/modules/config/config-snapshot.schema';
import { ActivityBinding, ActivityBindingSchema } from '@/modules/config/activity-binding.schema';
import { ActivityBindingRepository } from '@/modules/config/activity.repository';
import { ActivityBindingService } from '@/modules/config/activity-binding.service';
import {
  ActivityBindingAdminController, ActivityBindingReadController,
} from '@/modules/config/activity-binding.controller';
import {
  CompanyTemplate, CompanyTemplateSchema,
} from '@/modules/config/company-template.schema';
import {
  ActivityCategoryRepository, ActivityTypeRepository, ConfigSnapshotRepository,
  LeadStatusRepository, RatioDefinitionRepository,
} from '@/modules/config/activity.repository';
import { LeadStatusService } from '@/modules/config/lead-status.service';
import { RatioService } from '@/modules/config/ratio.service';
import { ConfigChangeService } from '@/modules/config/changes.service';
import { ActivityConfigService } from '@/modules/config/activity.service';
import { ProvisioningService } from '@/modules/config/provisioning.service';
import {
  TenantConfigController, TenantConfigReadController,
} from '@/modules/config/config.controller';
import { TenantConfigService } from '@/modules/config/tenant-config.service';
// P19.21-T2 (ADR-0274 §6): the Pengaturan hub's one read.
import { SettingsOverviewController } from '@/modules/config/settings-overview.controller';
import { SettingsOverviewService } from '@/modules/config/settings-overview.service';
import { TemplateService } from '@/modules/config/template.service';
import { NamedTemplate, NamedTemplateSchema } from '@/modules/config/named-template.schema';
import { NamedTemplateService } from '@/modules/config/named-template.service';
import { NamedTemplateController } from '@/modules/config/named-template.controller';
import { CompanyPublicationController } from '@/modules/config/company-publication.controller';
import { CompanyPublicationService } from '@/modules/config/company-publication.service';
import { CompanySetupController } from '@/modules/tenants/company-setup.controller';
import { CompanySetupService } from '@/modules/tenants/company-setup.service';
import { AnalyticsTemplateController } from '@/modules/config/analytics-template.controller';
import { AnalyticsTemplateService } from '@/modules/config/analytics-template.service';
import { AnalyticsConfigReader } from '@/modules/config/analytics-config.reader';
import { OpenSurveyRuns } from '@/modules/config/open-survey-runs.port';
// P19.5-T4 (ADR-0216): the surveys — runs, invitations, the form, the reminder, the results and the coaching tab.
import { SurveyRun, SurveyRunSchema } from '@/modules/surveys/survey-run.schema';
import { SurveyParticipation, SurveyParticipationSchema } from '@/modules/surveys/survey-participation.schema';
import { SurveyResponse, SurveyResponseSchema } from '@/modules/surveys/survey-response.schema';
import {
  SurveyParticipationRepository, SurveyResponseRepository, SurveyRunRepository,
} from '@/modules/surveys/survey.repositories';
import { SurveyOffice } from '@/modules/surveys/survey-office';
import { SurveyOpening } from '@/modules/surveys/survey-opening';
import { SurveysService } from '@/modules/surveys/surveys.service';
import { SurveyRunsService } from '@/modules/surveys/survey-runs.service';
import { CoachingSurveyService } from '@/modules/surveys/coaching-survey.service';
import { SurveyPeopleService } from '@/modules/surveys/survey-people.service';
import { SurveyOpenRuns } from '@/modules/surveys/survey-open-runs';
import { SurveysController } from '@/modules/surveys/surveys.controller';
import { SurveyRunsController } from '@/modules/surveys/survey-runs.controller';
import { CoachingSurveyController } from '@/modules/surveys/coaching-survey.controller';
// P19.5-T3 (ADR-0215): the KPM's *Advanced analytics* page — its sections, the Quant runs, the targets, the Super Admin's tab.
import {
  AdminAdvancedAnalyticsController, AdvancedAnalyticsController,
} from '@/modules/reporting/advanced-analytics/advanced-analytics.controller';
import { AdvancedAnalyticsService } from '@/modules/reporting/advanced-analytics/advanced-analytics.service';
import { AdminAdvancedAnalytics } from '@/modules/reporting/advanced-analytics/admin-advanced-analytics.service';
import { QuantRuns } from '@/modules/reporting/advanced-analytics/quant-runs.service';
import {
  AnalyticsTargetRepository, QuantRunRepository,
} from '@/modules/reporting/advanced-analytics/advanced-analytics.repositories';
import { AnalyticsTarget, AnalyticsTargetSchema } from '@/modules/reporting/advanced-analytics/analytics-target.schema';
import { QuantRun, QuantRunSchema } from '@/modules/reporting/advanced-analytics/quant-run.schema';
import { AbGroupTarget, AbGroupTargetSchema } from '@/modules/reporting/ab-group-targets/ab-group-target.schema';
import { AbGroupTargetRepository } from '@/modules/reporting/ab-group-targets/ab-group-target.repository';
import { AbGroupTargetsController } from '@/modules/reporting/ab-group-targets/ab-group-targets.controller';
import { AbGroupTargetsService } from '@/modules/reporting/ab-group-targets/ab-group-targets.service';
import { ProductionWrites } from '@/modules/production/production-writes.port';
// P19.7-T2 (ADR-0221): the simple proposal — the record, its routes, and what the leads and the Unit Dashboard read of it.
import { Proposal, ProposalSchema } from '@/modules/proposals/proposal.schema';
import { ProposalRepository } from '@/modules/proposals/proposal.repository';
import { ProposalReadings } from '@/modules/proposals/proposal-readings';
import { ProposalService } from '@/modules/proposals/proposal.service';
import { ProposalController, ProposalLinkController } from '@/modules/proposals/proposal.controller';
import { ProposalBranding } from '@/modules/proposals/proposal-branding';
// P19.6-T1 (ADR-0218): a KPM's branding — *Tampilan KPM*, the template's default, the public sign-in read and files.
import { KpmBranding, KpmBrandingSchema } from '@/modules/branding/kpm-branding.schema';
import { KpmBrandingRepository } from '@/modules/branding/kpm-branding.repository';
import { BrandingReader } from '@/modules/branding/branding-reader';
import { BrandingService } from '@/modules/branding/branding.service';
import { SystemNames } from '@/modules/branding/system-name.port';
import { BrandingSystemNames } from '@/modules/branding/system-names';
import {
  BrandingSettingsController, PublicBrandingController, TemplateBrandingController,
} from '@/modules/branding/branding.controller';
import { ProposalPdfBuilder } from '@/modules/proposals/proposal-pdf.builder';
import { ProposalPdfService } from '@/modules/proposals/proposal-pdf.service';
import { OfficeTemplateController } from '@/modules/config/office-template.controller';
import { OfficeSettingsSource } from '@/modules/config/office-settings.source';
import { TemplateCopyService } from '@/modules/config/template-copy.service';
import { TemplateMaterialService } from '@/modules/config/template-material.service';
import { TemplatePushService } from '@/modules/config/template-push.service';
// P19.6-T4 (ADR-0220 §4): *Sinkron dari template*.
import { TemplateSyncController } from '@/modules/config/template-sync.controller';
import { TemplateSyncService } from '@/modules/config/template-sync.service';
import {
  TrainingCategory, TrainingCategorySchema,
} from '@/modules/training/training-category.schema';
import { TrainingSkill, TrainingSkillSchema } from '@/modules/training/training-skill.schema';
import { TrainingModule, TrainingModuleSchema } from '@/modules/training/training-module.schema';
import {
  TrainingCategoryRepository, TrainingModuleRepository, TrainingSkillRepository,
} from '@/modules/training/training.repository';
import { TrainingService } from '@/modules/training/training.service';
import { TrainingController } from '@/modules/training/training.controller';
import { TrainingProgress, TrainingProgressSchema } from '@/modules/training/training-progress.schema';
import { TrainingProgressRepository } from '@/modules/training/training-progress.repository';
import { OfferedTraining } from '@/modules/training/offered-training';
import { TrainingProgressReadings } from '@/modules/training/training-progress-readings';
import { TrainingModuleFacts } from '@/modules/training/training-module-facts';
import { TrainingProgressService } from '@/modules/training/training-progress.service';
import { TrainingProgressController } from '@/modules/training/training-progress.controller';
import {
  ActivationTemplate, ActivationTemplateSchema,
} from '@/modules/activation/activation-template.schema';
import { ActivationTemplateRepository } from '@/modules/activation/activation.repository';
import { ActivationService } from '@/modules/activation/activation.service';
import { ActivationController } from '@/modules/activation/activation.controller';
import {
  ActivationProgress, ActivationProgressSchema,
} from '@/modules/activation/activation-progress.schema';
import { ActivationProgressRepository } from '@/modules/activation/activation-progress.repository';
import { ActivationLinkEngine } from '@/modules/activation/activation-links';
import { ActivationProgressService } from '@/modules/activation/activation-progress.service';
import { NewHiresService } from '@/modules/activation/new-hires.service';
import { ActivationProgressController } from '@/modules/activation/activation-progress.controller';
import { NewHiresController } from '@/modules/activation/new-hires.controller';
import { BillingController } from '@/modules/billing/billing.controller';
import { BillingService } from '@/modules/billing/billing.service';
import { KpmBillingController } from '@/modules/billing/kpm-billing.controller';
// P19.23-T6 (ADR-0279): the console's *Platform* — *Tim Super Admin*, *Pengaturan platform*, *Pengumuman*.
import { PlatformTeamController } from '@/modules/platform-team/platform-team.controller';
import { PlatformTeamService } from '@/modules/platform-team/platform-team.service';
import { PlatformSettingsController } from '@/modules/platform-settings/platform-settings.controller';
import { PlatformSettingsService } from '@/modules/platform-settings/platform-settings.service';
import { PlatformSettings, PlatformSettingsSchema } from '@/modules/platform-settings/platform-settings.schema';
import { AnnouncementsController } from '@/modules/announcements/announcements.controller';
import { AnnouncementsService } from '@/modules/announcements/announcements.service';
import { Announcement, AnnouncementSchema } from '@/modules/announcements/announcement.schema';
// P19.40 (ADR-0299): *Agency Update* — a KPM's posts and N4 — and *Tanya Boost*, answered without a model.
import { AgencyUpdate, AgencyUpdateSchema } from '@/modules/agency-updates/agency-update.schema';
import { AgencyUpdateRepository } from '@/modules/agency-updates/agency-update.repository';
import { AgencyUpdateNotice } from '@/modules/agency-updates/agency-update-notice';
import { AgencyUpdatesController } from '@/modules/agency-updates/agency-updates.controller';
import { AgencyUpdatesService } from '@/modules/agency-updates/agency-updates.service';
import { BoostAnswerer } from '@/modules/tanya-boost/boost-answerer.port';
import { BoostFacts, BoostPoints } from '@/modules/tanya-boost/boost-facts';
import { GamificationBoostPoints } from '@/modules/tanya-boost/boost-points';
import { IntentBoostAnswerer } from '@/modules/tanya-boost/intent-answerer';
import { TanyaBoostController } from '@/modules/tanya-boost/tanya-boost.controller';
import { TanyaBoostService } from '@/modules/tanya-boost/tanya-boost.service';
// P19.41 (ADR-0300): web push — subscriptions, *Profil › Notifikasi*, N1–N12, quiet hours and the daily cap.
import { DeviceReadings } from '@/modules/push/device-readings';
import { DeviceSession, DeviceSessionSchema } from '@/modules/push/device-session.schema';
import { CalendarReadings } from '@/modules/calendar/calendar-readings';
import { FnaCounts } from '@/modules/fna/fna-counts';
import { PushController } from '@/modules/push/push.controller';
import { PushDelivery, PushLanguages } from '@/modules/push/push-delivery';
import { PushNotices, PushOffices } from '@/modules/push/push-notices';
import {
  DeviceSessionRepository, PushNoticeRepository, PushSettingRepository, PushSubscriptionRepository,
} from '@/modules/push/push.repositories';
import {
  PushNotice, PushNoticeSchema, PushSetting, PushSettingSchema, PushSubscription, PushSubscriptionSchema,
} from '@/modules/push/push.schema';
import { PushService } from '@/modules/push/push.service';
import { FetchPushTransport, vapidKeysFrom, WebPushSender } from '@/modules/push/web-push/web-push.sender';
import { ActivationEvents } from '@/modules/activation/activation-events.port';
import { ActivationItemRecords } from '@/modules/activation/activation-records.service';
import { FirstSaleService } from '@/modules/activation/first-sale.service';
import { Activation3MService } from '@/modules/activation/activation-3m.service';
import { SalesEvents } from '@/modules/activation/sales-events.port';
import { ActivationNav } from '@/modules/activation/activation-nav.port';
import { ActivationStarter } from '@/modules/org/activation-starter.port';
import { Product, ProductSchema } from '@/modules/products/product.schema';
import { ProductService } from '@/modules/products/product.service';
import { ProductController } from '@/modules/products/product.controller';
import { ProductDraftController } from '@/modules/products/product-draft.controller';
import { ProductDraftService } from '@/modules/products/product-draft.service';
import {
  KpmProductConfig, KpmProductConfigSchema,
} from '@/modules/products/kpm-product-config.schema';
import { KpmProductConfigRepository } from '@/modules/products/kpm-product.repository';
import { KpmProductService } from '@/modules/products/kpm-product.service';
import { KpmProductController } from '@/modules/products/kpm-product.controller';
import { ProductCatalogService } from '@/modules/products/product-catalog.service';
import {
  AttackPlanController, ProductCatalogController,
} from '@/modules/products/product-catalog.controller';
import { Event, EventSchema, EventType, EventTypeSchema } from '@/modules/events/event.schema';
import {
  EventFeedbackRepository, EventRepository, EventRsvpRepository, EventTypeRepository,
} from '@/modules/events/event.repository';
import { EventService } from '@/modules/events/event.service';
import { EventController } from '@/modules/events/event.controller';
// P18.2-T5, T6: members' RSVPs, claims, confirmations and answers, and the readings over them.
import { EventRsvp, EventRsvpSchema } from '@/modules/events/event-rsvp.schema';
import { EventFeedback, EventFeedbackSchema } from '@/modules/events/event-feedback.schema';
import { EventAudienceReader } from '@/modules/events/event-audience';
import { EventReadings } from '@/modules/events/event-readings';
import { EventGuestService } from '@/modules/events/event-guest.service';
import { EventRollCallService } from '@/modules/events/event-roll-call.service';
import { EventGuestController } from '@/modules/events/event-guest.controller';
// P19.34-T2 (ADR-0293): QR check-in — the code, the scan, *Check-in manual*, the Home card and the hook points listen on.
import { EventCheckInController, EventCheckInSettingsController } from '@/modules/events/event-check-in.controller';
import { EventCheckInService } from '@/modules/events/event-check-in.service';
import { EventCheckInHooks } from '@/modules/events/event-check-in.port';
// P19.34-T3 (ADR-0293 §6): activity counted from Calendar, once per item and person.
import { ActivityCredit, ActivityCreditSchema } from '@/modules/activity/activity-credit.schema';
import { ActivityCreditRepository } from '@/modules/activity/activity-credit.repository';
import { ActivityCredits } from '@/modules/activity/activity-credits';
// P19.35 (ADR-0294): the points ledger, the streak, tiers, the leaderboard and Bintang KPM.
import { GamificationController } from '@/modules/gamification/gamification.controller';
import { GamificationService } from '@/modules/gamification/gamification.service';
import { LeaderboardResult, LeaderboardResultSchema } from '@/modules/gamification/leaderboard-result.schema';
import { LeaderboardService } from '@/modules/gamification/leaderboard.service';
import { PointEntry, PointEntrySchema } from '@/modules/gamification/point-entry.schema';
import {
  PointAccount, PointAccountSchema, PointSettlement, PointSettlementSchema,
} from '@/modules/gamification/point-account.schema';
import {
  LeaderboardResultRepository, PointAccountRepository, PointLedgerRepository, PointSettlementRepository,
} from '@/modules/gamification/point-ledger.repository';
import { PointsLedger } from '@/modules/gamification/points-ledger.service';
// The office game *Kantor Agency Saya* (owner, 24 Dec 2026): Boost Coin build the reader's office.
import { OfficeGameController } from '@/modules/gamification/office-game.controller';
import { OfficeGameRepository } from '@/modules/gamification/office-game.repository';
import { OfficeGame, OfficeGameSchema } from '@/modules/gamification/office-game.schema';
import { OfficeGameService } from '@/modules/gamification/office-game.service';
import { PointsEvents } from '@/modules/gamification/points-events.port';
import { EventAnalyticsController } from '@/modules/events/event-analytics.controller';
import { EventAnalytics } from '@/modules/events/event-analytics.service';
import { ActivityLog, ActivityLogSchema } from '@/modules/activity/activity-log.schema';
import { ActivityLogRepository } from '@/modules/activity/activity-log.repository';
import { ActivityService } from '@/modules/activity/activity.service';
import { ActivityController } from '@/modules/activity/activity.controller';
import {
  Campaign, CampaignSchema, QualificationRule, QualificationRuleSchema,
} from '@/modules/campaigns/campaign.schema';
import { CampaignRepository } from '@/modules/campaigns/campaign.repository';
import { CampaignService } from '@/modules/campaigns/campaign.service';
import { CampaignController } from '@/modules/campaigns/campaign.controller';
import { MetricRegistryController } from '@/modules/campaigns/metric-registry.controller';
import { CampaignChase, CampaignChaseSchema } from '@/modules/campaigns/campaign-chase.schema';
import { CampaignStanding, CampaignStandingSchema } from '@/modules/campaigns/campaign-standing.schema';
import { CampaignChaseRepository } from '@/modules/campaigns/campaign-chase.repository';
import { CampaignStandingRepository } from '@/modules/campaigns/campaign-standing.repository';
import { CampaignChaseReadings } from '@/modules/campaigns/campaign-chase-readings';
import { CampaignEvaluation } from '@/modules/campaigns/campaign-evaluation';
import { CampaignAgentService } from '@/modules/campaigns/campaign-agent.service';
import { CampaignAgentController } from '@/modules/campaigns/campaign-agent.controller';
import { CampaignStandingsReader } from '@/modules/campaigns/campaign-standings-reader';
import { CampaignStandingOverrides } from '@/modules/campaigns/campaign-standing-overrides';
import { CampaignChaseDeparture } from '@/modules/campaigns/campaign-departure';
import {
  CapabilityCatalog, CapabilityCatalogSchema,
} from '@/modules/capability/capability.schema';
import { CapabilityCatalogRepository } from '@/modules/capability/capability.repository';
import { CapabilityService } from '@/modules/capability/capability.service';
import { CapabilityController } from '@/modules/capability/capability.controller';
import { OfficeCounter } from '@/modules/config/office-counter.port';
import { CampaignKindsApplier } from '@/modules/config/campaign-kinds.port';
import { KpmOfficeCounter } from '@/modules/config/office-counter';
import { Asset, AssetSchema } from '@/modules/assets/asset.schema';
import { AssetRepository } from '@/modules/assets/asset.repository';
import { AssetService } from '@/modules/assets/asset.service';
import { STORAGE_PROVIDER } from '@/modules/assets/storage.provider';
import { User, UserSchema } from '@/modules/users/user.schema';
import { AuthToken, AuthTokenSchema } from '@/modules/auth/auth-token.schema';
import {
  ImpersonationSession, ImpersonationSessionSchema,
} from '@/modules/auth/impersonation-session.schema';
import { AuthService } from '@/modules/auth/auth.service';
import { AuthController } from '@/modules/auth/auth.controller';
import { AccountLink, AccountLinkSchema } from '@/modules/auth/account-link.schema';
import { ProfileController } from '@/modules/users/profile.controller';
import { ProfileService } from '@/modules/users/profile.service';
import { AvatarLinks, AvatarService } from '@/modules/users/avatar.service';
import { PasswordService } from '@/modules/auth/password.service';
import { RateLimiter } from '@/modules/auth/rate-limiter';
import { ContextResolver } from '@/modules/auth/context-resolver';
// P19.15-T1, T4 AC-1 (ADR-0258): premium tables by version, the engine, the Proposal tab.
import { RateRow, RateRowSchema, RateTable, RateTableSchema } from '@/modules/product-data/rate-table.schema';
import { RateTableService } from '@/modules/product-data/rate-table.service';
import { PremiumCalculator } from '@/modules/product-data/premium-calculator.service';
import { ProductRulesService } from '@/modules/product-data/product-rules.service';
import { ProductDataService } from '@/modules/product-data/product-data.service';
import { ProductDataAccess } from '@/modules/product-data/product-data-access.service';
import { ProductDataController } from '@/modules/product-data/product-data.controller';
// P19.37 (ADR-0296): the product page — the package's premium tables, *Aktif*, *Ilustrasi & manfaat*, *Laporan agen* —
// and the premium calculation the sales tools call.
import { ProductPageController } from '@/modules/product-data/product-page.controller';
import { PremiumController } from '@/modules/product-data/premium.controller';
import { PremiumImportService } from '@/modules/product-data/premium-import.service';
import { PremiumQuoteService } from '@/modules/product-data/premium-quote.service';
import { PremiumReport, PremiumReportSchema } from '@/modules/product-data/premium-report.schema';
import { PremiumReportRepository } from '@/modules/product-data/premium-report.repository';
import { PremiumReportService } from '@/modules/product-data/premium-report.service';
import { ProductPageService } from '@/modules/product-data/product-page.service';
import { ProductOffer } from '@/modules/products/product-offer';
import { IllustrationSummaries } from '@/modules/product-data/illustration-summaries.port';
// P19.15-T2, T3 (ADR-0259): *Unggah file* read by Claude, *Yang kami pahami*, and the *Ilustrasi* tab.
import { UploadIntake, UploadIntakeSchema, IntakeItem, IntakeItemSchema } from '@/modules/product-data/upload-intake.schema';
import { Illustration, IllustrationSchema } from '@/modules/product-data/illustration.schema';
import { IntakeController } from '@/modules/product-data/intake.controller';
import { IllustrationController } from '@/modules/product-data/illustration.controller';
import { IntakeService } from '@/modules/product-data/intake.service';
import { IntakeReading } from '@/modules/product-data/intake-reading';
import { IntakeCatalogue } from '@/modules/product-data/intake-catalogue';
import { IntakeTargets } from '@/modules/product-data/intake-targets';
import { RateTableIntakeTargets } from '@/modules/product-data/intake-targets.service';
import { IllustrationService } from '@/modules/product-data/illustration.service';
import { PublishedIllustrations } from '@/modules/product-data/published-illustrations';
import { PRODUCT_DATA_READER_PROVIDER } from '@/modules/product-data/ai/reader.provider';
import { ProductDataGrant, ProductDataGrantSchema } from '@/modules/product-data/product-data-grant.schema';
import {
  ProductDataCompaniesController, ProductDataGrantController,
} from '@/modules/product-data/product-data-grant.controller';
import { ProductDataGrantService } from '@/modules/product-data/product-data-grant.service';
import { ProductDataCompaniesService } from '@/modules/product-data/product-data-companies.service';
import { ImpersonationService } from '@/modules/auth/impersonation.service';
import { Hs256TokenSigner, TokenSigner } from '@/modules/auth/token-signer';
import { Company, CompanySchema } from '@/modules/tenants/company.schema';
import { Kpm, KpmSchema } from '@/modules/tenants/kpm.schema';
import { TenantService } from '@/modules/tenants/tenant.service';
import { OwnerInvitations } from '@/modules/tenants/owner-invitations';
import { OwnerClaims } from '@/modules/tenants/owner-claims.service';
import { KpmOwnersController } from '@/modules/tenants/kpm-owners.controller';
import { KpmOwnersService } from '@/modules/tenants/kpm-owners.service';
// P19.28 (ADR-0286): *Tambah user* and *Masukkan* — the shared sheet's invitation, the placement and the link.
import { AddUserController, PlacementController, UserInviteLinkController } from '@/modules/tenants/add-user.controller';
import { AddUserService } from '@/modules/tenants/add-user.service';
import { AnggotaWaiting } from '@/modules/reporting/platform/anggota-waiting';
import { AnggotaWaitingController } from '@/modules/reporting/platform/anggota-waiting.controller';
import { UserInvitationRepository } from '@/modules/org/user-invitation.repository';
import { UserInvitation, UserInvitationSchema } from '@/modules/org/user-invitation.schema';
// P19.32-T3 (ADR-0291 §4): a KPM's office staff as its admins — the email invitation and its link.
import { StaffInvitation, StaffInvitationSchema } from '@/modules/org/staff-invitation.schema';
import { StaffInvitationRepository } from '@/modules/org/staff-invitation.repository';
import { StaffAdminsService } from '@/modules/org/staff-admins.service';
import { StaffInvitationsController, StaffInviteLinkController } from '@/modules/org/staff-admins.controller';
import { OwnerInvitesController, OwnerWhatsAppInvitationController } from '@/modules/tenants/owner-invites.controller';
import { KpmRequest, KpmRequestSchema } from '@/modules/tenants/kpm-request.schema';
import { KpmRequestService } from '@/modules/tenants/kpm-request.service';
import { OrgLevelService } from '@/modules/tenants/org-level.service';
import { OrgLevelReferences } from '@/modules/tenants/org-level-references';
import { OrgLevelReferenceSearch } from '@/modules/tenants/org-level-references.port';
import {
  CompanyOrgLevel, CompanyOrgLevelSchema,
} from '@/modules/tenants/company-org-level.schema';
import { AdminController } from '@/modules/tenants/admin.controller';
import { CompanyController } from '@/modules/tenants/company.controller';
import { RosterImportService } from '@/modules/tenants/roster-import.service';
import { Membership, MembershipSchema } from '@/modules/org/membership.schema';
import {
  MembershipHistory, MembershipHistorySchema,
} from '@/modules/org/membership-history.schema';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { ProfileLineReader } from '@/modules/org/profile-line';
import {
  GroupRepository, JoinRequestRepository, LeaderLimitRequestRepository, MemberInviteRepository, MembershipHistoryRepository,
  TransferRequestRepository,
} from '@/modules/org/org.repositories';
import { MemberInvite, MemberInviteSchema } from '@/modules/org/member-invite.schema';
import { TransferRequest, TransferRequestSchema } from '@/modules/org/transfer-request.schema';
import {
  InviteLinkController, NewHireAgentsController, TransferRequestsController,
} from '@/modules/org/invites.controller';
import { InvitesService } from '@/modules/org/invites.service';
import { TransfersService } from '@/modules/org/transfers.service';
import { HierarchyService } from '@/modules/org/hierarchy.service';
import { DirectoryService } from '@/modules/org/directory.service';
import { OrgController } from '@/modules/org/org.controller';
import { MemberJoinedAsController } from '@/modules/org/member-joined-as.controller';
import { MemberJoinedAsService } from '@/modules/org/member-joined-as.service';
import { MemberPhoneController } from '@/modules/org/member-phone.controller';
import { LeaderChangeController } from '@/modules/org/leader-change.controller';
import { LeaderChangeService } from '@/modules/org/leader-change.service';
import { MemberPhoneService } from '@/modules/org/member-phone.service';
import { MemberPersonalController } from '@/modules/org/member-personal.controller';
import { MemberPersonalService } from '@/modules/org/member-personal.service';
import { PeopleController } from '@/modules/org/people.controller';
import { PeopleService } from '@/modules/org/people.service';
import {
  RosterImportRecord, RosterImportRecordRepository, RosterImportRecordSchema,
} from '@/modules/tenants/roster-import-record.schema';
import { JoinRequest, JoinRequestSchema } from '@/modules/org/join-request.schema';
import { LeaderLimitRequest, LeaderLimitRequestSchema } from '@/modules/org/leader-limit-request.schema';
import { LeaderLimitRequestAdminController } from '@/modules/org/leader-limit-request.controller';
import { LeaderLimitRequestService } from '@/modules/org/leader-limit-request.service';
import { OnboardingService } from '@/modules/org/onboarding.service';
import { OnboardingController } from '@/modules/org/onboarding.controller';
import { LeaderCodeService } from '@/modules/org/leader-code.service';
import { MemberNames } from '@/modules/org/member-names.service';
import { ApprovalsService } from '@/modules/org/approvals.service';
import { Group, GroupSchema } from '@/modules/org/group.schema';
import { AdminDelegationService } from '@/modules/org/admin-delegation.service';
import { GroupService } from '@/modules/org/group.service';
import { OrgTreeService } from '@/modules/org/org-tree.service';
import { CoachResolver } from '@/modules/org/coach-resolver';
import { CoachingSession, CoachingSessionSchema } from '@/modules/coaching/coaching-session.schema';
import { CoachingSessionRepository } from '@/modules/coaching/coaching-session.repository';
import { CoachingReadings } from '@/modules/coaching/coaching-readings';
import { PaceStatusReadings } from '@/modules/coaching/pace-status';
import { CoachingRosterService } from '@/modules/coaching/coaching-roster.service';
import { CoacheeService } from '@/modules/coaching/coachee.service';
import { CoachingSessionService } from '@/modules/coaching/coaching-session.service';
import { CoachingSessionGate } from '@/modules/coaching/coaching-session.gate';
import { CoachingSnapshotBuilder } from '@/modules/coaching/coaching-snapshot';
import { CoachingController } from '@/modules/coaching/coaching.controller';
import { CoachingProfile, CoachingProfileSchema } from '@/modules/coaching/coaching-profile.schema';
import { LeaderNote, LeaderNoteSchema } from '@/modules/coaching/leader-note.schema';
import { CoachingProfileRepository } from '@/modules/coaching/coaching-profile.repository';
import { LeaderNoteRepository } from '@/modules/coaching/leader-note.repository';
import { CoachingProfileService } from '@/modules/coaching/coaching-profile.service';
import { LeaderNoteService } from '@/modules/coaching/leader-note.service';
import { CoachingProfileController } from '@/modules/coaching/coaching-profile.controller';
import { CoachingRecordService } from '@/modules/coaching/coaching-record.service';
import { CoachingRecordController } from '@/modules/coaching/coaching-record.controller';
import { RemovalService } from '@/modules/org/removal.service';
// P19.30-T1 (ADR-0288): *Unduh akun & password (PDF)*.
import { TemporaryPasswordsController } from '@/modules/org/temporary-passwords.controller';
import { TemporaryPasswordsService } from '@/modules/org/temporary-passwords.service';
// P19.31-T1 (ADR-0289): *Hapus akun*.
import { AccountRetirementController } from '@/modules/users/account-retirement.controller';
import { AccountRetirementService } from '@/modules/users/account-retirement.service';
import { MemberDeparture, MemberDepartures } from '@/modules/org/member-departure.port';
import { CalendarEvent, CalendarEventSchema } from '@/modules/calendar/calendar-event.schema';
import { CalendarEventRepository } from '@/modules/calendar/calendar-event.repository';
import { CalendarNotices } from '@/modules/calendar/calendar-notices';
import { CalendarService } from '@/modules/calendar/calendar.service';
import { CalendarPeopleService } from '@/modules/calendar/calendar-people.service';
import { CalendarLeave } from '@/modules/calendar/calendar-leave';
import { CalendarController } from '@/modules/calendar/calendar.controller';
import { CalendarAutoItems } from '@/modules/calendar/calendar-auto-items';
import { CoachingActionDone } from '@/modules/coaching/coaching-action-done.service';
import { CoachingActionDoneController } from '@/modules/coaching/coaching-action-done.controller';
import { RoleChangeService } from '@/modules/org/role-change.service';
import { ActivityRatioReadings } from '@/modules/activity/activity-ratio-readings';
import { UnitActivitiesController } from '@/modules/unit-dashboard/unit-activities.controller';
import { UnitActivitiesService } from '@/modules/unit-dashboard/unit-activities.service';
import { UnitPotensiController } from '@/modules/unit-dashboard/unit-potensi.controller';
import { UnitPotensiService } from '@/modules/unit-dashboard/unit-potensi.service';
import { RecruitLeadLinks } from '@/modules/leads/recruit-lead-links';
import { UnitDashboardController } from '@/modules/unit-dashboard/unit-dashboard.controller';
import { UnitDashboardService } from '@/modules/unit-dashboard/unit-dashboard.service';
import { HomeController } from '@/modules/home/home.controller';
import { HomeService } from '@/modules/home/home.service';
// P19.36-T2 (ADR-0295 §5): the welcome tour, kept per membership.
import { MemberTour, MemberTourSchema } from '@/modules/home/member-tour.schema';
import { MemberTourRepository } from '@/modules/home/member-tour.repository';
import { TourController } from '@/modules/home/tour.controller';
import { TourService } from '@/modules/home/tour.service';
import { TutorialController } from '@/modules/tutorials/tutorial.controller';
import { TutorialService } from '@/modules/tutorials/tutorial.service';
import {
  RecruitmentController, RecruitmentPitchController,
} from '@/modules/recruitment/recruitment.controller';
import {
  RecruitmentPlaybook, RecruitmentPlaybookSchema,
} from '@/modules/recruitment/recruitment-playbook.schema';
import { RecruitmentPitchSlot, RecruitmentPitchSlotSchema } from '@/modules/recruitment/recruitment-pitch.schema';
import { RecruitmentPitchRepository } from '@/modules/recruitment/recruitment-pitch.repository';
import { RecruitmentPlaybookService } from '@/modules/recruitment/recruitment-playbook.service';
import { RecruitmentPlanService } from '@/modules/recruitment/recruitment-plan.service';
import { RecruitmentPitchService } from '@/modules/recruitment/recruitment-pitch.service';
import { KpmOverviewController } from '@/modules/reporting/reporting.controller';
import { KpmRecruitTarget, KpmRecruitTargetSchema } from '@/modules/reporting/kpm-recruit-target.schema';
import { OfficeGroups } from '@/modules/reporting/office-groups';
import { OfficePeople } from '@/modules/reporting/office-people';
import { KpmOverviewService } from '@/modules/reporting/kpm-overview.service';
import { KpmSetupMark, KpmSetupMarkSchema } from '@/modules/reporting/kpm-setup-mark.schema';
import { KpmSetupMarkRepository } from '@/modules/reporting/kpm-setup-mark.repository';
import { KpmSetup } from '@/modules/reporting/kpm-setup.service';
import { KpmSetupController } from '@/modules/reporting/kpm-setup.controller';
import { SetupStepSavedInterceptor } from '@/modules/reporting/setup-step-saved.interceptor';
import { PlatformReadsController } from '@/modules/reporting/platform/platform-reads.controller';
import { PlatformReads } from '@/modules/reporting/platform/platform-reads.service';
import { PlatformPeopleController } from '@/modules/reporting/platform/platform-people.controller';
import { TestAccounts } from '@/modules/reporting/platform/test-accounts.service';
// P19.23-T1, T2 (ADR-0277): the console's Dashboard and a KPM page's people.
import { PlatformConsoleController } from '@/modules/reporting/platform/platform-console.controller';
import { PlatformConsole } from '@/modules/reporting/platform/platform-console.service';
import { DirectoryColumns } from '@/modules/reporting/directory-columns';
import { ComplianceController } from '@/modules/reporting/compliance/compliance.controller';
import { ComplianceService } from '@/modules/reporting/compliance/compliance.service';
import { TrainingComplianceCategory } from '@/modules/reporting/compliance/training.category';
import { GoalsComplianceCategory } from '@/modules/reporting/compliance/goals.category';
import { ActivityComplianceCategory } from '@/modules/reporting/compliance/activity.category';
import { ActivationComplianceCategory } from '@/modules/reporting/compliance/activation.category';
import { EventsComplianceCategory } from '@/modules/reporting/compliance/events.category';
import { CampaignsComplianceCategory } from '@/modules/reporting/compliance/campaigns.category';
import { AdoptionCategories } from '@/modules/reporting/compliance/adoption.categories';
import { LeadsComplianceCategory } from '@/modules/reporting/compliance/leads.category';
import { ActivationReadings } from '@/modules/activation/activation-readings';
import { CarrierRules } from '@/modules/campaigns/carrier-rules';
import { LeaderMeeting, LeaderMeetingSchema } from '@/modules/leader-meetings/leader-meeting.schema';
import {
  LeaderMeetingShareLink, LeaderMeetingShareLinkSchema,
} from '@/modules/leader-meetings/leader-meeting-share-link.schema';
import { LeaderMeetingRepository } from '@/modules/leader-meetings/leader-meeting.repository';
import { LeaderMeetingShareLinkRepository } from '@/modules/leader-meetings/leader-meeting-share-link.repository';
import { LeaderMeetingPeople } from '@/modules/leader-meetings/leader-meeting-people';
import { LeaderMeetingsService } from '@/modules/leader-meetings/leader-meetings.service';
import { LeaderMeetingMinutes } from '@/modules/leader-meetings/leader-meeting-minutes.service';
import { LeaderMeetingSharing } from '@/modules/leader-meetings/leader-meeting-sharing.service';
import { LeaderMeetingsController } from '@/modules/leader-meetings/leader-meetings.controller';
import { LEADER_SCORECARD_PROVIDERS } from '@/modules/leader-meetings/scorecard/scorecard.module';
// P19.24 (ADR-0280): *Laporan KPM* — the PDF, *Kirim ke owner*'s link, and the link opened.
import { AdminKpmReportController, KpmReportLinkController } from '@/modules/kpm-report/kpm-report.controller';
import { KpmReportBuilder } from '@/modules/kpm-report/kpm-report.builder';
import { KpmReportReadings } from '@/modules/kpm-report/kpm-report.readings';
import { KpmReportService } from '@/modules/kpm-report/kpm-report.service';
// P19.39 (ADR-0298): the Financial Needs Analysis — the formulas' service, the patokan, the premium estimates, the record
// saved on a lead, the lead card's reading and the three-page PDF.
import { FnaController, FnaPatokanController } from '@/modules/fna/fna.controller';
import { FnaService } from '@/modules/fna/fna.service';
import { FnaPatokanService } from '@/modules/fna/fna-patokan.service';
import { FnaRatesService } from '@/modules/fna/fna-rates.service';
import { FnaRepository } from '@/modules/fna/fna.repository';
import { FnaDraftRepository } from '@/modules/fna/fna-draft.repository';
import { FnaDraft, FnaDraftSchema } from '@/modules/fna/fna-draft.schema';
import { FnaReadings } from '@/modules/fna/fna-readings';
import { FnaPdfBuilder } from '@/modules/fna/fna-pdf.builder';
import { FnaRecord, FnaRecordSchema } from '@/modules/fna/fna.schema';

@Module({
  imports: [
    LoggingModule,
    // Under Jest (which sets NODE_ENV=test) no `.env` is read: a suite is configured by what it sets
    // (test/boot-env.ts), so it runs on a laptop as it runs on CI, where there is no `.env` to read.
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv, ignoreEnvFile: process.env.NODE_ENV === 'test' }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri: config.getOrThrow<string>('MONGODB_URI'),
        dbName: config.getOrThrow<string>('MONGODB_DB_NAME'),
        // Stated rather than left to Mongoose's default, because two guarantees rest on
        // it: `kpmId` leads every scoped index, and the partial unique index on
        // (kpmId, userId) is what stops one person holding two live memberships. An
        // index that was never built enforces nothing, and the failure is silent.
        //
        // It stays on in production at this size — the collections are small and the
        // cost is a boot-time no-op once built. Revisit when a collection is large
        // enough that a build would block, and move to a migration step then.
        autoIndex: true,
      }),
    }),
    MongooseModule.forFeature([
      { name: AuditLog.name, schema: AuditLogSchema },
      { name: Notification.name, schema: NotificationSchema },
      { name: NotificationPreferences.name, schema: NotificationPreferencesSchema },
      { name: Asset.name, schema: AssetSchema },
      { name: User.name, schema: UserSchema },
      { name: AuthToken.name, schema: AuthTokenSchema },
      // UI-169 item 5 (ADR-0199): two logins of one person, linked — global, as logins are.
      // Retired (ADR-0269): kept, read only by impersonation's linked-login refusal, written by nothing.
      { name: AccountLink.name, schema: AccountLinkSchema },
      { name: ImpersonationSession.name, schema: ImpersonationSessionSchema },
      { name: Company.name, schema: CompanySchema },
      { name: Kpm.name, schema: KpmSchema },
      { name: KpmRequest.name, schema: KpmRequestSchema },
      { name: CompanyOrgLevel.name, schema: CompanyOrgLevelSchema },
      { name: Membership.name, schema: MembershipSchema },
      { name: Lead.name, schema: LeadSchema },
      { name: Policy.name, schema: PolicySchema },
      { name: MonthlyAgentData.name, schema: MonthlyAgentDataSchema },
      { name: ProductionMonth.name, schema: ProductionMonthSchema },
      { name: DataUploadBatch.name, schema: DataUploadBatchSchema },
      { name: DataUploadRow.name, schema: DataUploadRowSchema },
      // P19.5-T2 (ADR-0214 §8): *Belum terdaftar* rows, held apart until their code registers.
      { name: UnregisteredAgentData.name, schema: UnregisteredAgentDataSchema },
      { name: Goal.name, schema: GoalSchema },
      { name: MembershipHistory.name, schema: MembershipHistorySchema },
      { name: JoinRequest.name, schema: JoinRequestSchema },
      // ADR-0157: a leader past the office's limit, waiting for AgencyBoost.
      { name: LeaderLimitRequest.name, schema: LeaderLimitRequestSchema },
      // P18.8-T3 (ADR-0170): a leader's invites, and the requests to move a member to another leader.
      { name: MemberInvite.name, schema: MemberInviteSchema },
      { name: TransferRequest.name, schema: TransferRequestSchema },
      // P19.28-T1 (ADR-0286 §2): *Tambah user*'s invitations — the placement, until the person accepts.
      { name: UserInvitation.name, schema: UserInvitationSchema },
      // P19.32-T3 (ADR-0291 §4): a staff admin's invitation, until they make their account.
      { name: StaffInvitation.name, schema: StaffInvitationSchema },
      // P19.20-T5 (ADR-0273 §6): *Riwayat unggah*, one record per member file saved.
      { name: RosterImportRecord.name, schema: RosterImportRecordSchema },
      { name: Group.name, schema: GroupSchema },
      { name: ActivityCategory.name, schema: ActivityCategorySchema },
      { name: ActivityType.name, schema: ActivityTypeSchema },
      { name: LeadStatus.name, schema: LeadStatusSchema },
      { name: RatioDefinition.name, schema: RatioDefinitionSchema },
      { name: ConfigSnapshot.name, schema: ConfigSnapshotSchema },
      // ADR-0163: which activity types each cascade role counts, one row per office.
      { name: ActivityBinding.name, schema: ActivityBindingSchema },
      { name: CompanyTemplate.name, schema: CompanyTemplateSchema },
      // ADR-0115: a company's named templates, each a name over seven kinds of companyTemplates.
      { name: NamedTemplate.name, schema: NamedTemplateSchema },
      { name: TrainingCategory.name, schema: TrainingCategorySchema },
      { name: TrainingSkill.name, schema: TrainingSkillSchema },
      { name: TrainingModule.name, schema: TrainingModuleSchema },
      // P18.2-T1: one member's progress on one training module.
      { name: TrainingProgress.name, schema: TrainingProgressSchema },
      { name: ActivationTemplate.name, schema: ActivationTemplateSchema },
      // P19.36-T2 (ADR-0295 §5): the welcome tour, one per membership.
      { name: MemberTour.name, schema: MemberTourSchema },
      { name: Product.name, schema: ProductSchema },
      { name: KpmProductConfig.name, schema: KpmProductConfigSchema },
      { name: EventType.name, schema: EventTypeSchema },
      { name: Event.name, schema: EventSchema },
      { name: EventRsvp.name, schema: EventRsvpSchema },
      { name: EventFeedback.name, schema: EventFeedbackSchema },
      { name: ActivityLog.name, schema: ActivityLogSchema },
      { name: ActivityCredit.name, schema: ActivityCreditSchema },
      // P19.35 (ADR-0294 §1–§4): one row per unit of points; a member's year; an office's year.
      { name: PointEntry.name, schema: PointEntrySchema },
      { name: PointAccount.name, schema: PointAccountSchema },
      { name: PointSettlement.name, schema: PointSettlementSchema },
      { name: LeaderboardResult.name, schema: LeaderboardResultSchema },
      { name: OfficeGame.name, schema: OfficeGameSchema },
      { name: Campaign.name, schema: CampaignSchema },
      { name: QualificationRule.name, schema: QualificationRuleSchema },
      // Phase 18.2: a member's chase of a campaign, and a final standing once its window is final.
      { name: CampaignChase.name, schema: CampaignChaseSchema },
      { name: CampaignStanding.name, schema: CampaignStandingSchema },
      { name: CapabilityCatalog.name, schema: CapabilityCatalogSchema },
      // P11-T5: a 1:1 between a coach and a coachee.
      { name: CoachingSession.name, schema: CoachingSessionSchema },
      // P11-T9: one coachee's capability ticks, and a leader's private note about them.
      { name: CoachingProfile.name, schema: CoachingProfileSchema },
      { name: LeaderNote.name, schema: LeaderNoteSchema },
      // Phase 12: one calendar entry, however many people are on it.
      { name: CalendarEvent.name, schema: CalendarEventSchema },
      // Phase 13: one hire's 90-day activation.
      { name: ActivationProgress.name, schema: ActivationProgressSchema },
      // Phase 17: a company's recruitment playbook, and an office's four pitch documents.
      { name: RecruitmentPlaybook.name, schema: RecruitmentPlaybookSchema },
      { name: RecruitmentPitchSlot.name, schema: RecruitmentPitchSlotSchema },
      // Phase 18: an office's recruitment target, month by month.
      { name: KpmRecruitTarget.name, schema: KpmRecruitTargetSchema },
      // P19.3-T2 (UI-149): the KPM setup card's marks — a page reviewed or saved, and the card's completion.
      { name: KpmSetupMark.name, schema: KpmSetupMarkSchema },
      // Phase 18.1: the office's leader meetings, and the links that share one read-only.
      { name: LeaderMeeting.name, schema: LeaderMeetingSchema },
      { name: LeaderMeetingShareLink.name, schema: LeaderMeetingShareLinkSchema },
      // P19.5-T4 (ADR-0216): survey runs, who was invited, and the sent forms — an anonymous one with no person on it.
      { name: SurveyRun.name, schema: SurveyRunSchema },
      { name: SurveyParticipation.name, schema: SurveyParticipationSchema },
      { name: SurveyResponse.name, schema: SurveyResponseSchema },
      // P19.5-T3 (ADR-0215 §6, §7): the KPM's MAPA and sub-group targets, and its frozen Quant runs.
      { name: AnalyticsTarget.name, schema: AnalyticsTargetSchema },
      { name: QuantRun.name, schema: QuantRunSchema },
      // P19.17-T4 (ADR-0270 §4): the monthly Active Agent and Rekrut targets per AB group.
      { name: AbGroupTarget.name, schema: AbGroupTargetSchema },
      // P19.7-T2: the proposals, one document each, items inside.
      { name: Proposal.name, schema: ProposalSchema },
      { name: KpmBranding.name, schema: KpmBrandingSchema },
      // P19.15-T4 (ADR-0260): *Kelola data produk*, one live grant per person, for the insurers ticked.
      { name: ProductDataGrant.name, schema: ProductDataGrantSchema },
      // P19.23-T6 (ADR-0279): the platform's one settings document, and the announcements sent.
      { name: PlatformSettings.name, schema: PlatformSettingsSchema },
      { name: Announcement.name, schema: AnnouncementSchema },
      { name: AgencyUpdate.name, schema: AgencyUpdateSchema },
      // P19.41 (ADR-0300 §3, §5): a device's push subscription, a member's switches, and the push notice ledger.
      { name: PushSubscription.name, schema: PushSubscriptionSchema },
      { name: DeviceSession.name, schema: DeviceSessionSchema },
      { name: PushSetting.name, schema: PushSettingSchema },
      { name: PushNotice.name, schema: PushNoticeSchema },
      // P19.15-T1 (ADR-0258): a product's premium table versions and their rows, company data like `products`.
      { name: RateTable.name, schema: RateTableSchema },
      { name: RateRow.name, schema: RateRowSchema },
      // P19.37 (ADR-0296 §8): *Laporan agen*.
      { name: PremiumReport.name, schema: PremiumReportSchema },
      // P19.15-T2, T3 (ADR-0259): *Unggah file*'s uploads and cards, and the illustrations — company data like `products`.
      { name: UploadIntake.name, schema: UploadIntakeSchema },
      { name: IntakeItem.name, schema: IntakeItemSchema },
      { name: Illustration.name, schema: IllustrationSchema },
      // P19.39 (ADR-0298 §6): a Financial Needs Analysis saved on a lead.
      { name: FnaRecord.name, schema: FnaRecordSchema },
      { name: FnaDraft.name, schema: FnaDraftSchema },
    ]),
  ],
  controllers: [
    SummaryController,
    // ADR-0205 §1: a member's four tiles, `GET /members/:membershipId/performance`.
    MemberPerformanceController,
    LeadController,
    GoalController,
    ProductionController,
    HealthController,
    AuthController,
    // UI V1 (UI-111): *Profil saya*'s photo and read-only facts, under `/auth/me`.
    ProfileController,
    AdminController,
    // P19.23-T2 AC-3 (OD-420): the KPM Owner's invitation by WhatsApp, and the claim link they open.
    OwnerWhatsAppInvitationController,
    OwnerInvitesController,
    // P19.27 (ADR-0285): a KPM's owners, added and removed from inside it.
    KpmOwnersController,
    // P19.28 (ADR-0286): *Tambah user*, *Masukkan* and the invitation link.
    AddUserController,
    PlacementController,
    UserInviteLinkController,
    // P19.32-T3 (ADR-0291 §4): *Tambah admin* › *Undang via email*, and the staff admin's link.
    StaffInvitationsController,
    StaffInviteLinkController,
    AnggotaWaitingController,
    // P13.2-T6: a company's named templates (ADR-0115).
    NamedTemplateController,
    // P19.23-T4 (ADR-0278): *Terbitkan ke KPM*, and *Perusahaan baru* from the Default template or a copy.
    CompanyPublicationController,
    CompanySetupController,
    // P19.5-T1 (ADR-0214 §1): the *Advanced analytics* editor's code check and open runs.
    AnalyticsTemplateController,
    // P13.2-T7: *Save as template*, an office's published settings into a company's template.
    OfficeTemplateController,
    CompanyController,
    OrgController,
    // UI V1 (2026-10-30; UI-081, D-22): a leader saves an agent's WhatsApp number.
    MemberPhoneController,
    MemberJoinedAsController,
    // ADR-0247: changing who somebody reports to — the picker, a move, a leader's request, withdrawing one.
    LeaderChangeController,
    // ADR-0248 §3: the Owner and the Admins fill a member's blank personal data.
    MemberPersonalController,
    // P19.20 (ADR-0273): People's Riwayat, KPM admins' tiles, Pilih leader, Riwayat unggah.
    PeopleController,
    // ADR-0157: the Super Admin's queue of leaders past an office's limit.
    LeaderLimitRequestAdminController,
    OnboardingController,
    // P18.8-T3: an invite's link, and the office's transfer requests (ADR-0170 §3, §4).
    InviteLinkController,
    TransferRequestsController,
    NotificationController,
    TenantConfigController,
    SettingsOverviewController,
    TenantConfigReadController,
    // ADR-0163: an office's activity binding — the Super Admin's per office, the Owner's and Admin's read.
    ActivityBindingAdminController,
    ActivityBindingReadController,
    TrainingController,
    // P19.6-T4: *Sinkron dari template* (ADR-0220 §4), under the training settings' prefix.
    TemplateSyncController,
    // P18.2-T1, T4: the learner's training, and the coach's read of it.
    TrainingProgressController,
    ActivationController,
    ProductController,
    // P19.23-T4 (ADR-0278 §4): a product's draft, and a new product no KPM has yet.
    ProductDraftController,
    KpmProductController,
    // Phase 14: the field reads of the office's shelf — the Product Catalog and the Sales Attack Plan.
    ProductCatalogController,
    AttackPlanController,
    EventController,
    EventGuestController,
    EventCheckInController,
    EventCheckInSettingsController,
    // P19.35 (ADR-0294): Pencapaian, Leaderboard, the Streak sheet, Bintang KPM and the celebration.
    GamificationController,
    OfficeGameController,
    // P19.25-T1, T2 (ADR-0281): Advanced analytics › Event — Kehadiran and Feedback.
    EventAnalyticsController,
    ActivityController,
    CampaignController,
    MetricRegistryController,
    // Phase 18.2: the agent's campaigns — the list, one campaign with its progress, the chase, whose chases.
    CampaignAgentController,
    CapabilityController,
    CoachingController,
    CoachingProfileController,
    // P11-T10: the print of a finalized session, and the reader's own coaching.
    CoachingRecordController,
    // UI V1 (UI-104): a coachee's tick on an action item, from Calendar.
    CoachingActionDoneController,
    // Phase 12: the calendar.
    CalendarController,
    // Phase 13: the hire's own activation, and a leader's new hires.
    ActivationProgressController,
    /*
     * P18.8-T3: *+ Add agent*, its invites and its transfers, under `/new-hires` — **before** `NewHiresController`, whose
     * `GET /new-hires/:membershipId` would otherwise read `invites` and `transfers` as an id (`app.module.int.spec.ts`).
     */
    NewHireAgentsController,
    NewHiresController,
    // P13.2-T2: the quote tool's price read; it stores nothing (ADR-0111).
    BillingController,
    // P19.4-T3 (ADR-0211): the list of KPMs with their plans, and a KPM's quote sent to its Owner.
    KpmBillingController,
    PlatformTeamController,
    PlatformSettingsController,
    AnnouncementsController,
    AgencyUpdatesController,
    TanyaBoostController,
    PushController,
    // Phase 15: a leader's unit, and *Update production*.
    UnitDashboardController,
    // UI V1 (Phase 18.11 T4, UI-001): the Unit Dashboard's Activities tab.
    UnitActivitiesController,
    // P19.1-T6 (UI-155): the Unit Dashboard's Potensi tab and a person's sheet.
    UnitPotensiController,
    // UI V1, Phase 18.11 T11 (UI-100, UI-101): Home's one read.
    HomeController,
    // P19.36-T2 (ADR-0295 §5): the welcome tour, `GET` / `POST /home/tour`.
    TourController,
    TutorialController,
    // Phase 17: the agents' Recruitment and the office's pitch settings. The playbook is a template section since
    // P19.4-T5 (ADR-0210), written through the template's kind routes.
    RecruitmentController,
    RecruitmentPitchController,
    // Phase 18: the Owner's reporting — the KPM Overview, KPM analytics, and the platform's adoption.
    KpmOverviewController,
    KpmSetupController,
    // P19.4-T3 (ADR-0207): the Super Admin's reads across KPMs.
    PlatformReadsController,
    // P19.23-T3 (ADR-0277): *Anggota*'s detail and its *Akun tes* switch.
    PlatformPeopleController,
    PlatformConsoleController,
    // Phase 18.3: the Owner's compliance tree, the analytics' third tab.
    ComplianceController,
    // Phase 18.1: the Strategic Leader Forum — the meetings, their minutes, and their shared links.
    LeaderMeetingsController,
    // P19.5-T4: a member's surveys, the KPM's runs and results, and the coaching *Survei* tab.
    SurveysController,
    SurveyRunsController,
    CoachingSurveyController,
    // P19.5-T3: the KPM's *Advanced analytics* page, and the Super Admin's tab on it.
    AdvancedAnalyticsController,
    AdminAdvancedAnalyticsController,
    // P19.17-T4 (ADR-0270 §4): the monthly targets per AB group.
    AbGroupTargetsController,
    // P19.7-T2: the simple proposal.
    ProposalController,
    // P19.38-T3 (ADR-0297 §7): the PDF a *Kirim* link opens, public.
    ProposalLinkController,
    BrandingSettingsController,
    TemplateBrandingController,
    PublicBrandingController,
    // P19.15-T4 (ADR-0260): *Kelola data produk* — the Super Admin's grants and *Perubahan oleh pengelola*, and the
    // companies *Data produk* opens.
    ProductDataGrantController,
    ProductDataCompaniesController,
    // P19.15-T1, T4 AC-1 (ADR-0258): the Proposal tab — overview, Isian, Tabel premi, Uji coba.
    ProductDataController,
    ProductPageController,
    PremiumController,
    // P19.15-T2, T3 (ADR-0259): *Unggah file* and the *Ilustrasi* tab.
    IntakeController,
    IllustrationController,
    // P19.24 (ADR-0280): *Laporan KPM*.
    // P19.39 (ADR-0298): the Financial Needs Analysis and its patokan.
    FnaController,
    FnaPatokanController,
    AdminKpmReportController,
    TemporaryPasswordsController,
    AccountRetirementController,
    KpmReportLinkController,
  ],
  providers: [
    { provide: Clock, useClass: SystemClock },
    {
      provide: TokenSigner,
      inject: [ConfigService, Clock],
      useFactory: (config: ConfigService, clock: Clock) =>
        new Hs256TokenSigner(config.getOrThrow<string>('JWT_ACCESS_SECRET'), clock),
    },
    { provide: TemplateRenderer, useClass: EmailTemplateRenderer },
    { provide: RecipientAddressBook, useClass: UserAddressBook },
    // P18.10-T5 AC-5: whose language an email is written in — the recipient's `users.locale`.
    { provide: RecipientLanguages, useClass: UserLanguages },
    // P19.21-T4 (ADR-0274): a KPM's *Nama sistem*, for the emails its members read.
    { provide: SystemNames, useClass: BrandingSystemNames },
    InAppChannelAdapter,
    LogEmailAdapter,
    SmtpChannelAdapter,
    ResendEmailAdapter,
    /*
     * How mail actually leaves (P4-T14, ADR-0019).
     *
     * In-app always, because its delivery *is* the row the service writes — without an
     * adapter every in-app send recorded `failed: 'no adapter'` beside a row that had
     * been delivered.
     *
     * Email over SMTP, through the provider `MAIL_PROVIDER` names (P18.11-T18, ADR-0182), or into the
     * log for a developer with no mail catcher. `log`, by either key, is refused in production by
     * `env.validation.ts`, so this factory cannot quietly choose the wrong one there: the process
     * will not have started. An env file with `MAIL_TRANSPORT` alone still chooses as it did.
     * P19.12-T1 (ADR-0244): or through Resend's HTTP API, `MAIL_PROVIDER=resend` (`emailAdapterFor`).
     */
    {
      provide: NOTIFICATION_ADAPTERS,
      inject: [ConfigService, InAppChannelAdapter, LogEmailAdapter, SmtpChannelAdapter, ResendEmailAdapter],
      useFactory: (
        config: ConfigService,
        inApp: InAppChannelAdapter,
        log: LogEmailAdapter,
        smtp: SmtpChannelAdapter,
        resend: ResendEmailAdapter,
      ) => [
        inApp,
        emailAdapterFor(resolveMailProvider(config).provider, { log, smtp, resend }),
      ],
    },
    { provide: APP_FILTER, useClass: DomainExceptionFilter },
    // Order matters: authenticate and resolve the context, refuse a support session's writes (P19.4-T2, ADR-0206 §4),
    // then check the permission.
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: ViewOnlySessionGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    // P19.3-T2: a save of one of the setup card's four settings pages ticks its step (`@SavesSetupStep`).
    { provide: APP_INTERCEPTOR, useClass: SetupStepSavedInterceptor },
    ActivityCategoryRepository,
    ActivityTypeRepository,
    ActivityConfigService,
    // ADR-0163: the activity binding, and `resolveCascadeBinding`, the one reader every cascade count goes through.
    ActivityBindingRepository,
    ActivityBindingService,
    LeadStatusRepository,
    LeadStatusService,
    RatioDefinitionRepository,
    RatioService,
    ConfigChangeService,
    TrainingCategoryRepository,
    TrainingSkillRepository,
    TrainingModuleRepository,
    TrainingService,
    /*
     * P18.2-T1, T2: each member's progress, what the published snapshot offers, the one read every reader of
     * progress goes through (the activation engine's training kind among them), and the learner's routes.
     */
    TrainingProgressRepository,
    OfferedTraining,
    TrainingProgressReadings,
    // P19.25-T4 AC-2 (ADR-0282 §2): each module's *"n dari 30 selesai"* on Pengaturan › Training.
    TrainingModuleFacts,
    TrainingProgressService,
    ActivationTemplateRepository,
    ActivationService,
    ProductService,
    KpmProductConfigRepository,
    KpmProductService,
    ProductCatalogService,
    EventTypeRepository,
    EventRepository,
    EventService,
    EventRsvpRepository,
    EventFeedbackRepository,
    EventAudienceReader,
    EventReadings,
    EventGuestService,
    EventRollCallService,
    EventCheckInService,
    EventCheckInHooks,
    EventAnalytics,
    ActivityLogRepository,
    ActivityCreditRepository,
    ActivityCredits,
    // P19.35 (ADR-0294 §3): the ledger settles on a write (`PointsEvents`), a check-in (the hook) and a read.
    PointLedgerRepository,
    PointAccountRepository,
    PointSettlementRepository,
    LeaderboardResultRepository,
    PointsLedger,
    { provide: PointsEvents, useExisting: PointsLedger },
    GamificationService,
    LeaderboardService,
    OfficeGameRepository,
    OfficeGameService,
    ActivityService,
    ActivityReadings,
    // UI-301: *Pakai* as any action of the person's own, one reading for every page.
    OwnActions,
    UsageReadings,
    // UI V1 (Phase 18.11 T4): the ratios over sets of members — the Ratio page's and the Unit Dashboard's.
    ActivityRatioReadings,
    SummaryService,
    MemberPerformanceService,
    CampaignRepository,
    CampaignService,
    /*
     * Phase 18.2: campaigns, the member's side — the chases and the frozen standings, the one named reader of chases
     * (the Summary, the coachee's chips, the Unit Dashboard), the evaluation through production's and activity's own
     * readings, the agent's service, and the bulk standings port Phase 18.3's tree reads.
     */
    CampaignChaseRepository,
    CampaignStandingRepository,
    CampaignChaseReadings,
    CampaignEvaluation,
    CampaignAgentService,
    CampaignStandingsReader,
    // P18.3-T2: the override of a final standing, behind `PUT`/`DELETE …/standings/:membershipId/override`.
    CampaignStandingOverrides,
    CapabilityCatalogRepository,
    CapabilityService,
    /*
     * The upload registry (P4-T11 AC-1, finished 2026-09-18).
     *
     * It was written in Phase 2 and never registered, so nothing could inject it and no
     * route could exist — a module complete enough to pass its own unit tests and absent
     * from the running application. P5-T2 builds the endpoints on top of it.
     */
    AssetRepository,
    AssetService,
    // P18.4-T2 (ADR-0153, D12): the bucket when `GCS_BUCKET` names one; in development and test without one,
    // storage that refuses with `STORAGE_NOT_CONFIGURED` so the API still boots.
    STORAGE_PROVIDER,
    ConfigSnapshotRepository,
    TenantConfigService,
    SettingsOverviewService,
    TemplateService,
    NamedTemplateService,
    // P19.5-T1 (ADR-0214): the template's *Advanced analytics* section, its rules, and the one reader every KPM reads it by.
    AnalyticsTemplateService,
    AnalyticsConfigReader,
    // P19.5-T4: the runs open now in a template's KPMs, counted for the *Bagian* switch (AA UI-022, AT-12).
    { provide: OpenSurveyRuns, useClass: SurveyOpenRuns },
    // P13.2-T7: the copies — an office's settings read across tenants by name, and the copy itself.
    OfficeSettingsSource,
    TemplateCopyService,
    // ADR-0208: a template's Training material, and its push to the KPMs made from it.
    TemplateMaterialService,
    TemplatePushService,
    // P19.23-T4 (ADR-0278): products' drafts and release, *Terbitkan ke KPM*, *Perusahaan baru*.
    ProductDraftService,
    CompanyPublicationService,
    CompanySetupService,
    TemplateSyncService,
    { provide: OfficeCounter, useClass: KpmOfficeCounter },
    ProvisioningService,
    { provide: CampaignKindsApplier, useExisting: ProvisioningService },
    AuditService,
    AuditReadService,
    // P11-T3: the §3.5 read audit, one seam every module that reads a member's data calls.
    SubjectReadAudit,
    LeadRepository,
    LeadService,
    LeadReadings,
    // P19.1-T6: a recruitment lead linked to the membership *+ Add agent* makes from it.
    RecruitLeadLinks,
    GoalRepository,
    GoalService,
    PolicyRepository,
    MonthlyAgentDataRepository,
    ProductionMonthRepository,
    DataUploadBatchRepository,
    DataUploadRowRepository,
    UnregisteredAgentDataRepository,
    UploadCompleteness,
    HeldProductionRows,
    // P19.5-T2 (ADR-0214 §8): a code registering in the KPM moves its held months onto the membership — a port, so the
    // org module does not depend on production.
    { provide: HeldRowsPort, useExisting: HeldProductionRows },
    ProductionMonths,
    ProductionService,
    ProductionImportService,
    ProductionCorrections,
    ProductionReadings,
    // ADR-0195 (P19.1-T4 AC-13): the official APE, one port; `ProductionReadings` answers it until Phase 19.5.
    { provide: OfficialApe, useExisting: ProductionReadings },
    TenantDay,
    NotificationRepository,
    NotificationService,
    // P18.4-T1: on shutdown, stop listening and finish the open requests, then wait for their email.
    GracefulShutdown,
    PasswordService,
    RateLimiter,
    AuthService,
    ContextResolver,
    ImpersonationService,
    TenantService,
    // P19.4-T3 (ADR-0212 §2): the Owner's invitation by email — the one-time link, its limit, `invitedAt`.
    OwnerInvitations,
    // P19.23-T2 AC-3 (OD-420): the Owner invited by WhatsApp — the claim link and the password link handed over.
    OwnerClaims,
    KpmOwnersService,
    // P19.28 (ADR-0286): *Tambah user* and *Masukkan*, and their invitations.
    AddUserService,
    UserInvitationRepository,
    // P19.32-T3 (ADR-0291 §4): a KPM's staff admins.
    StaffInvitationRepository,
    StaffAdminsService,
    AnggotaWaiting,
    // P19.4-T3 (ADR-0211), P19.23-T5 (ADR-0279): Langganan per KPM, Konfirmasi paket and the offer's PDF.
    BillingService,
    PlatformTeamService,
    PlatformSettingsService,
    AnnouncementsService,
    AgencyUpdateRepository,
    AgencyUpdateNotice,
    AgencyUpdatesService,
    /*
     * P19.41 (ADR-0300 §2): web push, **off without the three VAPID keys** (OD-499) — the sender then reports itself off,
     * nothing is asked, written or sent, and every other notice goes as before.
     */
    {
      provide: WebPushSender,
      inject: [ConfigService, Clock],
      useFactory: (config: ConfigService, clock: Clock) =>
        new WebPushSender(vapidKeysFrom((key) => config.get<string>(key)), new FetchPushTransport(), clock),
    },
    PushSubscriptionRepository,
    PushSettingRepository,
    DeviceSessionRepository,
    DeviceReadings,
    CalendarReadings,
    FnaCounts,
    PushNoticeRepository,
    PushLanguages,
    PushOffices,
    PushDelivery,
    PushNotices,
    PushService,
    // P19.40-T3 (ADR-0299 §5; OD-493): the answerer is the intent matcher — no model; another is switched in here.
    BoostFacts,
    { provide: BoostPoints, useClass: GamificationBoostPoints },
    { provide: BoostAnswerer, useClass: IntentBoostAnswerer },
    TanyaBoostService,
    KpmRequestService,
    OrgLevelService,
    // P19.4-T5 (ADR-0213 §2): what names a rung, asked before one is deleted — behind its port, so the ladder's readers
    // reach none of the repositories it reads.
    { provide: OrgLevelReferenceSearch, useClass: OrgLevelReferences },
    RosterImportService,
    MembershipRepository,
    GroupRepository,
    JoinRequestRepository,
    LeaderLimitRequestRepository,
    MembershipHistoryRepository,
    HierarchyService,
    DirectoryService,
    OnboardingService,
    LeaderCodeService,
    MemberNames,
    ApprovalsService,
    // P18.8-T3 (ADR-0170): + Add agent, the invites it makes, and the transfers it asks for.
    MemberInviteRepository,
    TransferRequestRepository,
    InvitesService,
    TransfersService,
    RoleChangeService,
    LeaderChangeService,
    MemberPhoneService,
    MemberJoinedAsService,
    MemberPersonalService,
    PeopleService,
    RosterImportRecordRepository,
    // UI V1 (UI-111): the profile photo, its signed links, and the profile's read-only facts.
    AvatarService,
    AvatarLinks,
    ProfileService,
    LeaderLimitRequestService,
    RemovalService,
    TemporaryPasswordsService,
    AccountRetirementService,
    OrgTreeService,
    // P11-T3: `COACH(actor, subject)`, and every read of a member's data that goes through it.
    CoachResolver,
    // P11-T5 and P11-T6: the sessions, the coaching metrics read over them, and the roster.
    CoachingSessionRepository,
    CoachingReadings,
    PaceStatusReadings,
    CoachingRosterService,
    // P11-T7: the person a coaching page opens on.
    CoacheeService,
    // P11-T5: the session lifecycle, the snapshot finalize takes, and the goal save's session check (P11-T8).
    CoachingSessionService,
    CoachingSnapshotBuilder,
    CoachingSessionGate,
    // P11-T9: the Leader Notes tab — the capability profile and the leader notes.
    CoachingProfileRepository,
    LeaderNoteRepository,
    CoachingProfileService,
    LeaderNoteService,
    // P11-T10: the print, `/coaching/me`'s sessions, and a former coach's (ADR-0077, ADR-0078, ADR-0088).
    CoachingRecordService,
    // Phase 12: the calendar — its entries, the picker and the compare list, its notices, and what
    // leaving does to a member's future entries (D-leave), which `RemovalService` calls through the port.
    CalendarEventRepository,
    CalendarNotices,
    CalendarService,
    // UI V1 (UI-104): lead next actions, open coaching action items and joined events, merged at query time.
    CalendarAutoItems,
    CoachingActionDone,
    CalendarPeopleService,
    CalendarLeave,
    /*
     * P18.2-T7 AC-5: leaving answers two modules — the calendar's future entries and the campaigns' chases — behind the
     * one port `RemovalService` holds.
     */
    CampaignChaseDeparture,
    {
      provide: MemberDeparture,
      inject: [CalendarLeave, CampaignChaseDeparture],
      useFactory: (calendar: CalendarLeave, campaigns: CampaignChaseDeparture) => new MemberDepartures([calendar, campaigns]),
    },
    /*
     * Phase 13: each hire's activation, the engine that completes its linked items, and a leader's new
     * hires — and the three ports through which other modules reach it without depending on it: joining
     * (`ActivationStarter`, org), a goal, lead or day written (`ActivationEvents`), and the session's nav
     * facts (`ActivationNav`, auth).
     */
    ActivationProgressRepository,
    ActivationLinkEngine,
    ActivationProgressService,
    NewHiresService,
    { provide: ActivationStarter, useExisting: ActivationProgressService },
    { provide: ActivationEvents, useExisting: ActivationProgressService },
    { provide: ActivationNav, useExisting: ActivationProgressService },
    /*
     * P18.8-T4 (ADR-0171 §1, §3): each person's first sale, kept on the membership and answered to the leads' and the
     * production file's writes through `SalesEvents`; and a data-backed item's hand tick, saved with its record.
     */
    FirstSaleService,
    { provide: SalesEvents, useExisting: FirstSaleService },
    ActivationItemRecords,
    // P18.8-T6 (ADR-0171 §2, ADR-0173 §3): each new hire's 3M activation, kept once decided, and *Mark left*.
    Activation3MService,
    GroupService,
    // P18.5-T6: the groups and the office on the sidebar's profile line, read with `/auth/me` (ADR-0159 §5).
    ProfileLineReader,
    AdminDelegationService,
    /*
     * Phase 15: the Unit Dashboard — one roster read through the readings the person's own screens use, and
     * a leader's corrections through the month table's own function. No collection of its own.
     */
    UnitDashboardService,
    UnitActivitiesService,
    UnitPotensiService,
    HomeService,
    MemberTourRepository,
    TourService,
    TutorialService,
    /*
     * Phase 17: recruitment tools — the company's playbook (read live, written by the Super Admin, given to a
     * company started from the defaults by `TenantService`), the plan built from it, and an office's pitch.
     */
    RecruitmentPlaybookService,
    RecruitmentPlanService,
    RecruitmentPitchRepository,
    RecruitmentPitchService,
    /*
     * Phase 18: the Owner's reporting — every figure through its owner's readings, the office's people read once,
     * the recruitment target's tenant repository, the campaigns module's one named reader of the carrier rules,
     * and the directory's two columns.
     */
    KpmSetupMarkRepository,
    KpmSetup,
    OfficePeople,
    // P19.3-T3 (OD-258): the office's custom groups, for KPM Analytics' *Lihat untuk*.
    OfficeGroups,
    CarrierRules,
    KpmOverviewService,
    PlatformReads,
    TestAccounts,
    PlatformConsole,
    DirectoryColumns,
    /*
     * Phase 18.3: the Owner's compliance tree — the read, its six categories (each through the module that owns its
     * records), and activation's bulk reader the Activation category reads every hire's activation through.
     */
    ActivationReadings,
    TrainingComplianceCategory,
    GoalsComplianceCategory,
    ActivityComplianceCategory,
    ActivationComplianceCategory,
    EventsComplianceCategory,
    CampaignsComplianceCategory,
    // P19.19-T3 (ADR-0272 §6): the KPM Overview's *Leads Mgmt* card.
    LeadsComplianceCategory,
    AdoptionCategories,
    ComplianceService,
    /*
     * Phase 18.1: the Strategic Leader Forum — the meetings' and the links' tenant repositories, who reads and edits
     * (the tag is the list), the meetings, their minutes and their links, and the scorecard computed through Phase 18's
     * readings, live until the meeting and frozen after.
     */
    LeaderMeetingRepository,
    LeaderMeetingShareLinkRepository,
    LeaderMeetingPeople,
    LeaderMeetingsService,
    LeaderMeetingMinutes,
    LeaderMeetingSharing,
    ...LEADER_SCORECARD_PROVIDERS,
    // P19.5-T4 (ADR-0216): the surveys.
    SurveyRunRepository,
    SurveyParticipationRepository,
    SurveyResponseRepository,
    SurveyOffice,
    SurveyOpening,
    SurveysService,
    SurveyRunsService,
    // P19.22-T7 (ADR-0276 §5): *Analisa kualitatif › Per orang*.
    SurveyPeopleService,
    CoachingSurveyService,
    // P19.5-T3 (ADR-0215): the page's sections, its Quant runs — told of every production write — and the Super Admin's tab.
    AnalyticsTargetRepository,
    QuantRunRepository,
    // P19.17-T4 (ADR-0270 §4): the monthly targets per AB group.
    AbGroupTargetRepository,
    AbGroupTargetsService,
    QuantRuns,
    { provide: ProductionWrites, useExisting: QuantRuns },
    AdvancedAnalyticsService,
    AdminAdvancedAnalytics,
    // P19.7-T2: the proposal's repository, its service, and the one reader the leads and the Unit Dashboard use.
    ProposalRepository,
    ProposalService,
    ProposalReadings,
    // P19.7-T3 (ADR-0222): the PDF — built in memory each time, the fonts loaded once, two renders at most at once.
    ProposalBranding,
    KpmBrandingRepository,
    BrandingReader,
    BrandingService,
    ProposalPdfBuilder,
    ProposalPdfService,
    // P19.15-T4 (ADR-0260): *Kelola data produk* given and removed, and the companies *Data produk* opens.
    ProductDataGrantService,
    ProductDataCompaniesService,
    // P19.15-T1, T4 AC-1 (ADR-0258): who may read and manage, the tables, the engine's loader, Isian, the tab. The
    // *Ilustrasi* column reads `IllustrationSummaries`, which *Ilustrasi* (T2) provides; nothing until then.
    ProductDataAccess,
    RateTableService,
    PremiumCalculator,
    ProductRulesService,
    ProductDataService,
    PremiumImportService,
    PremiumQuoteService,
    PremiumReportService,
    PremiumReportRepository,
    ProductPageService,
    ProductOffer,
    // P19.15-T2 (ADR-0259 §8): the *Ilustrasi* column, from the published illustrations.
    { provide: IllustrationSummaries, useClass: PublishedIllustrations },
    // P19.15-T2, T3 (ADR-0259): the reading (Claude with `ANTHROPIC_API_KEY`, refused without), the intake and its cards,
    // T1's flows a confirmed card goes through, and the illustrations.
    PRODUCT_DATA_READER_PROVIDER,
    IntakeCatalogue,
    IntakeReading,
    IntakeService,
    { provide: IntakeTargets, useClass: RateTableIntakeTargets },
    IllustrationService,
    // P19.24 (ADR-0280): *Laporan KPM* — the pages' readings, the builder, the routes' service.
    KpmReportReadings,
    KpmReportBuilder,
    KpmReportService,
    // P19.39 (ADR-0298): the Financial Needs Analysis.
    FnaRepository,
    FnaDraftRepository,
    FnaReadings,
    FnaPatokanService,
    FnaRatesService,
    FnaPdfBuilder,
    FnaService,
  ],
  exports: [Clock, AuditService],
})
export class AppModule {}
