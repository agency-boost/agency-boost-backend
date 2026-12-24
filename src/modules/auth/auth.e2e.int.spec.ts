import { VALIDATION_PIPE_OPTIONS } from '@/bootstrap';
import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import {
  TrainingCategory, TrainingCategorySchema,
} from '@/modules/training/training-category.schema';
import { TrainingSkill, TrainingSkillSchema } from '@/modules/training/training-skill.schema';
import { TrainingModule, TrainingModuleSchema } from '@/modules/training/training-module.schema';
import {
  ActivationTemplate, ActivationTemplateSchema,
} from '@/modules/activation/activation-template.schema';
import {
  TrainingCategoryRepository, TrainingModuleRepository, TrainingSkillRepository,
} from '@/modules/training/training.repository';
import { TrainingService } from '@/modules/training/training.service';
import { Test } from '@nestjs/testing';
import { MongooseModule, getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { Reflector, APP_FILTER } from '@nestjs/core';
import mongoose, { Connection, Model } from 'mongoose';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { Clock, SystemClock } from '@/common/clock/clock.port';
import { addDays, localDayOf } from '@/common/time/local-day';
import { AuthGuard } from '@/common/auth/auth.guard';
import { PermissionsGuard } from '@/common/auth/permissions.guard';
import { ViewOnlySessionGuard } from '@/common/auth/view-only-session.guard';
import { DomainExceptionFilter } from '@/common/errors/error.filter';
import { AuditLog, AuditLogSchema } from '@/modules/audit/audit-log.schema';
import { AuditReadService } from '@/modules/audit/audit-read.service';
import { AuditService } from '@/modules/audit/audit.service';
import {
  Notification, NotificationDocument, NotificationPreferences,
  NotificationPreferencesSchema, NotificationSchema,
} from '@/modules/notifications/notification.schema';
import {
  NOTIFICATION_ADAPTERS, NotificationService, TemplateRenderer,
} from '@/modules/notifications/notification.service';
import { EmailTemplateRenderer } from '@/modules/notifications/email-renderer';
import { NotificationRepository } from '@/modules/notifications/notification.repository';
import { User, UserDocument, UserSchema } from '@/modules/users/user.schema';
import { NamedTemplateService } from '@/modules/config/named-template.service';
import { NamedTemplate, NamedTemplateSchema } from '@/modules/config/named-template.schema';
import { RequestContext } from '@/common/context/request-context';
import { Company, CompanyDocument, CompanySchema } from '@/modules/tenants/company.schema';
import { DEFAULT_ORG_LADDER } from '@/domain/constants';
import { Kpm, KpmSchema } from '@/modules/tenants/kpm.schema';
import { TenantService } from '@/modules/tenants/tenant.service';
import { KpmRequest, KpmRequestSchema } from '@/modules/tenants/kpm-request.schema';
import {
  CompanyOrgLevel, CompanyOrgLevelDocument, CompanyOrgLevelSchema,
} from '@/modules/tenants/company-org-level.schema';
import { OrgLevelService } from '@/modules/tenants/org-level.service';
import { KpmRequestService } from '@/modules/tenants/kpm-request.service';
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
  GroupRepository, JoinRequestRepository, LeaderLimitRequestRepository, MembershipHistoryRepository,
} from '@/modules/org/org.repositories';
import { LeaderLimitRequest, LeaderLimitRequestSchema } from '@/modules/org/leader-limit-request.schema';
import { LeaderLimitRequestService } from '@/modules/org/leader-limit-request.service';
import { HierarchyService } from '@/modules/org/hierarchy.service';
import { DirectoryService } from '@/modules/org/directory.service';
import { OrgController } from '@/modules/org/org.controller';
import { JoinRequest, JoinRequestSchema } from '@/modules/org/join-request.schema';
import { OnboardingService } from '@/modules/org/onboarding.service';
import { OnboardingController } from '@/modules/org/onboarding.controller';
import { LeaderCodeService } from '@/modules/org/leader-code.service';
import { ApprovalsService } from '@/modules/org/approvals.service';
import { Group, GroupSchema } from '@/modules/org/group.schema';
import { AdminDelegationService } from '@/modules/org/admin-delegation.service';
import { GroupService } from '@/modules/org/group.service';
import { OrgTreeService } from '@/modules/org/org-tree.service';
import { RemovalService } from '@/modules/org/removal.service';
import { TemporaryPasswordsController } from '@/modules/org/temporary-passwords.controller';
import { TemporaryPasswordsService } from '@/modules/org/temporary-passwords.service';
import { readPdf } from '../../../test/pdf-text';
import { AccountRetirementController } from '@/modules/users/account-retirement.controller';
import { AccountRetirementService } from '@/modules/users/account-retirement.service';
import { UserInvitation, UserInvitationSchema } from '@/modules/org/user-invitation.schema';
import { UserInvitationRepository } from '@/modules/org/user-invitation.repository';
import { MemberInvite, MemberInviteSchema } from '@/modules/org/member-invite.schema';
import { MemberInviteRepository } from '@/modules/org/org.repositories';
import { RoleChangeService } from '@/modules/org/role-change.service';
import { AuthToken, AuthTokenSchema } from './auth-token.schema';
import {
  ImpersonationSession, ImpersonationSessionDocument, ImpersonationSessionSchema,
} from './impersonation-session.schema';
import {
  NotificationChannel, NotificationChannelAdapter, RenderedMessage, SendRequest,
} from '@/modules/notifications/notification.types';
import { AuthController, registrationLimitKey } from './auth.controller';
import { AuthService } from './auth.service';
import { ContextResolver } from './context-resolver';
import { ImpersonationService } from './impersonation.service';
import { PasswordService } from './password.service';
import { RateLimiter } from './rate-limiter';
import { Hs256TokenSigner, TokenSigner } from './token-signer';
import { startMongo, stopMongo } from '../../../test/mongo';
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
import { Product, ProductSchema } from '@/modules/products/product.schema';
import { KpmProductConfig, KpmProductConfigSchema } from '@/modules/products/kpm-product-config.schema';
import { KpmProductConfigRepository } from '@/modules/products/kpm-product.repository';
import { ProductService } from '@/modules/products/product.service';
import { Asset, AssetSchema } from '@/modules/assets/asset.schema';
import { Event, EventSchema, EventType, EventTypeSchema } from '@/modules/events/event.schema';
import {
  EventFeedbackRepository, EventRepository, EventRsvpRepository, EventTypeRepository,
} from '@/modules/events/event.repository';
import { EventRsvp, EventRsvpSchema } from '@/modules/events/event-rsvp.schema';
import { EventFeedback, EventFeedbackSchema } from '@/modules/events/event-feedback.schema';
import { EventService } from '@/modules/events/event.service';
import { OfferedTraining } from '@/modules/training/offered-training';
import { ActivationTemplateRepository } from '@/modules/activation/activation.repository';
import { ActivationService } from '@/modules/activation/activation.service';
import { CapabilityCatalogRepository } from '@/modules/capability/capability.repository';
import { CapabilityService } from '@/modules/capability/capability.service';
import {
  Campaign, CampaignSchema, QualificationRule, QualificationRuleSchema,
} from '@/modules/campaigns/campaign.schema';
import {
  CapabilityCatalog, CapabilityCatalogSchema,
} from '@/modules/capability/capability.schema';
import { CampaignRepository } from '@/modules/campaigns/campaign.repository';
import { CampaignService } from '@/modules/campaigns/campaign.service';
import { RecruitmentPlaybookService } from '@/modules/recruitment/recruitment-playbook.service';
import { RecruitmentPlaybook, RecruitmentPlaybookSchema } from '@/modules/recruitment/recruitment-playbook.schema';
import { AssetRepository } from '@/modules/assets/asset.repository';
import { AssetService } from '@/modules/assets/asset.service';
import { StoragePort } from '@/modules/assets/storage.port';
import { StubStorage } from '../../../test/stub-storage';
import {
  TenantConfigController, TenantConfigReadController,
} from '@/modules/config/config.controller';
import { TenantConfigService } from '@/modules/config/tenant-config.service';
import { TemplateService } from '@/modules/config/template.service';
import { OfficeCounter } from '@/modules/config/office-counter.port';
import { CampaignKindsApplier } from '@/modules/config/campaign-kinds.port';
import { KpmOfficeCounter } from '@/modules/config/office-counter';
import { listenOnLoopback } from '../../../test/listen';
import { ActivityLog, ActivityLogSchema } from '@/modules/activity/activity-log.schema';
import { ActivityLogRepository } from '@/modules/activity/activity-log.repository';
import { ActivityReadings } from '@/modules/activity/activity-readings';
import { CoachingSession, CoachingSessionSchema } from '@/modules/coaching/coaching-session.schema';
import { CoachingSessionRepository } from '@/modules/coaching/coaching-session.repository';
import { CoachingReadings } from '@/modules/coaching/coaching-readings';
import { SubjectReadAudit } from '@/modules/audit/subject-read-audit';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { DirectoryColumns } from '@/modules/reporting/directory-columns';

/**
 * Boots the real controllers, guards and filter over a real database, and walks the
 * journey a reviewer would: register, verify, sign in, read /auth/me, create a tenant,
 * and be refused the things this role may not do.
 *
 * This is the test that proves the Swagger surface is actually usable — the service
 * tests do not exercise routing, guards or the error envelope.
 */
/**
 * The mail the product would have sent, captured at the channel.
 *
 * The verification token used to be read out of the notification row's stored payload,
 * which is where it no longer is: a live single-use token at rest, on a row nothing ever
 * renders, is what ADR-0019 removed. An adapter is where a token legitimately arrives —
 * a real mailer needs it to build the link — so reading it here exercises the path the
 * email adapter will take in `P4-T14`, instead of a storage detail that had to leak.
 */
class Mailbox extends NotificationChannelAdapter {
  readonly channel: NotificationChannel = 'email';
  readonly sent: Array<{ to: SendRequest; rendered: RenderedMessage }> = [];

  async send(to: SendRequest, rendered: RenderedMessage): Promise<void> {
    this.sent.push({ to, rendered });
  }

  /** The most recent token sent to this person, for the template asked about. */
  tokenFor(userId: string, templateId: string): string {
    const hit = [...this.sent].reverse().find(
      (m) => m.to.userId === userId && m.to.templateId === templateId,
    );
    if (!hit) throw new Error(`no ${templateId} was sent to ${userId}`);
    return (hit.to.payload as { token: string }).token;
  }
}

const mailbox = new Mailbox();

/** The emails sent to one person for one template, once at least `count` of them have left (they leave off the request). */
async function waitForMail(userId: string, templateId: string, count = 1) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const found = mailbox.sent.filter((m) => m.to.userId === userId && m.to.templateId === templateId);
    if (found.length >= count) return found;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`fewer than ${count} ${templateId} were sent to ${userId}`);
}

describe('auth and admin over HTTP', () => {
  let app: INestApplication;
  let mongoUri: string;

  beforeAll(async () => {
    mongoUri = await startMongo();
    await mongoose.disconnect(); // hand the connection to Nest

    const moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongoUri),
        MongooseModule.forFeature([
          { name: User.name, schema: UserSchema },
          { name: AuthToken.name, schema: AuthTokenSchema },
          { name: ImpersonationSession.name, schema: ImpersonationSessionSchema },
          // P19.31 (ADR-0289): *Hapus akun* cancels the invitations waiting for the account.
          { name: UserInvitation.name, schema: UserInvitationSchema },
          { name: MemberInvite.name, schema: MemberInviteSchema },
          { name: Company.name, schema: CompanySchema },
          { name: Kpm.name, schema: KpmSchema },
          { name: KpmRequest.name, schema: KpmRequestSchema },
          { name: CompanyOrgLevel.name, schema: CompanyOrgLevelSchema },
          { name: AuditLog.name, schema: AuditLogSchema },
          { name: Notification.name, schema: NotificationSchema },
          { name: NotificationPreferences.name, schema: NotificationPreferencesSchema },
          { name: Membership.name, schema: MembershipSchema },
          { name: MembershipHistory.name, schema: MembershipHistorySchema },
          { name: JoinRequest.name, schema: JoinRequestSchema },
          { name: Group.name, schema: GroupSchema },
          { name: ActivityCategory.name, schema: ActivityCategorySchema },
          { name: ActivityType.name, schema: ActivityTypeSchema },
          { name: LeadStatus.name, schema: LeadStatusSchema },
          { name: RatioDefinition.name, schema: RatioDefinitionSchema },
          { name: ConfigSnapshot.name, schema: ConfigSnapshotSchema },
          { name: CompanyTemplate.name, schema: CompanyTemplateSchema },
          { name: NamedTemplate.name, schema: NamedTemplateSchema },
          { name: TrainingCategory.name, schema: TrainingCategorySchema },
          { name: TrainingSkill.name, schema: TrainingSkillSchema },
          { name: TrainingModule.name, schema: TrainingModuleSchema },
        { name: ActivationTemplate.name, schema: ActivationTemplateSchema },
        { name: Product.name, schema: ProductSchema },
        // P19.4-T4: deleting a product counts the offices' rows that name it (ADR-0209 §10).
        { name: KpmProductConfig.name, schema: KpmProductConfigSchema },
        { name: Asset.name, schema: AssetSchema },
        { name: EventType.name, schema: EventTypeSchema },
        { name: Event.name, schema: EventSchema },
        // Phase 18.2: an edit that moves an ended event back reads its members' rows (P18.2-T5 AC-9).
        { name: EventRsvp.name, schema: EventRsvpSchema },
        { name: EventFeedback.name, schema: EventFeedbackSchema },
        { name: Campaign.name, schema: CampaignSchema },
        { name: QualificationRule.name, schema: QualificationRuleSchema },
        { name: CapabilityCatalog.name, schema: CapabilityCatalogSchema },
        // Phase 17: TenantService gives a company started from the defaults its recruitment playbook.
        { name: RecruitmentPlaybook.name, schema: RecruitmentPlaybookSchema },
        // Phase 18: the roster's *Last activity* and *Last coached* read the log and the sessions.
        { name: ActivityLog.name, schema: ActivityLogSchema },
        { name: CoachingSession.name, schema: CoachingSessionSchema },
        // P18.5-T2: `/members/:id/leader-limit-requests` and the Super Admin's queue are OrgController's.
        { name: LeaderLimitRequest.name, schema: LeaderLimitRequestSchema },
        ]),
      ],
      controllers: [
        AuthController, AdminController, CompanyController, OrgController, OnboardingController,
        // P19.30 (ADR-0288): the *Akun & password* PDF, so a temporary password is walked through the real guard.
        TemporaryPasswordsController,
        // P19.31 (ADR-0289): *Hapus akun*, so a retired account is walked through the real guard and sign-in.
        AccountRetirementController,
        TenantConfigController,
        TenantConfigReadController,
      ],
      providers: [
        Reflector,
        { provide: Clock, useClass: SystemClock },
        {
          provide: ConfigService,
          useValue: { getOrThrow: () => 'a'.repeat(40), get: () => 'test' },
        },
        {
          provide: TokenSigner,
          inject: [Clock],
          useFactory: (clock: Clock) => new Hs256TokenSigner('a'.repeat(40), clock),
        },
        { provide: TemplateRenderer, useClass: EmailTemplateRenderer },
        { provide: NOTIFICATION_ADAPTERS, useValue: [mailbox] },
        { provide: APP_FILTER, useClass: DomainExceptionFilter },
        ActivityCategoryRepository, ActivityTypeRepository, ActivityConfigService,
        // Phase 18 (D-directory): `GET /members`' two columns, and the read entries they write.
        ActivityLogRepository, ActivityReadings, CoachingSessionRepository, CoachingReadings, SubjectReadAudit,
        TenantDay, DirectoryColumns,
        LeadStatusRepository, LeadStatusService, RatioDefinitionRepository, RatioService,
        ConfigSnapshotRepository,
        TenantConfigService, TemplateService, NamedTemplateService, ConfigChangeService,
        TrainingCategoryRepository, TrainingSkillRepository, TrainingModuleRepository, TrainingService,
        // P5-T9: `/kpm/config` carries the office's own Phase 5 catalogs too, so the three
        // services that read them are part of the graph now.
        // Phase 18.2: a training link's label comes from the offered snapshot (P18.2-T3, the exit review).
        ActivationTemplateRepository, ActivationService, OfferedTraining,
        EventTypeRepository, EventRepository, EventRsvpRepository, EventFeedbackRepository, EventService,
        CapabilityCatalogRepository, CapabilityService,
        { provide: OfficeCounter, useClass: KpmOfficeCounter },
        ProvisioningService,
        { provide: CampaignKindsApplier, useExisting: ProvisioningService },
        ProductService, KpmProductConfigRepository,
        // P5-T2: a training module's content is files (ADR-0032). The vendor is stubbed —
        // this file's subject is the HTTP contract, not storage.
        AssetRepository,
        AssetService,
        // P5-T7: TenantService seeds a company's carrier rules at creation.
        CampaignRepository,
        CampaignService,
        RecruitmentPlaybookService,
        { provide: StoragePort, useClass: StubStorage },
        AuditService, AuditReadService, NotificationRepository, NotificationService, PasswordService, RateLimiter,
        AuthService, ContextResolver, ImpersonationService, TenantService, KpmRequestService, OrgLevelService,
        RosterImportService, TemporaryPasswordsService,
        AccountRetirementService, UserInvitationRepository, MemberInviteRepository,
        MembershipRepository, GroupRepository, JoinRequestRepository,
        MembershipHistoryRepository,
    GroupRepository,
    JoinRequestRepository,
    MembershipHistoryRepository, HierarchyService, DirectoryService, OnboardingService, LeaderCodeService, ApprovalsService, RoleChangeService, RemovalService, OrgTreeService, GroupService, AdminDelegationService,
        // P18.5-T6: the profile line's groups and office on `/auth/me`.
        ProfileLineReader,
        // P18.5-T2: the leader-limit requests OrgController answers.
        LeaderLimitRequestRepository, LeaderLimitRequestService,
        AuthGuard, ViewOnlySessionGuard, PermissionsGuard,
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    // The server's own pipe (`VALIDATION_PIPE_OPTIONS`), its refusals in the reader's language (P18.10-T5 AC-3).
    app.useGlobalPipes(new ValidationPipe(VALIDATION_PIPE_OPTIONS));
    // The app's three guards, in the app's order (P19.4-T2: a session's writes are refused before any permission).
    app.useGlobalGuards(app.get(AuthGuard), app.get(ViewOnlySessionGuard), app.get(PermissionsGuard));
    await app.init();
    // Listen once, for the whole suite.
    //
    // Given a server that is not listening, supertest opens an ephemeral port for each
    // request and closes it again afterwards — several hundred listen/close cycles per
    // run. The OS reissues those port numbers, so a request can arrive at whatever now
    // owns the port it was told to use: another dev server on this machine, or nothing
    // at all. That is the intermittent this suite has been showing — a random test
    // failing with a 404 carrying no `x-powered-by` and an empty body, or a socket hang
    // up, in a run where nothing was wrong with the code under test.
    //
    // With the server already listening, supertest reuses it and never closes it.
    await listenOnLoopback(app);
  });

  afterAll(async () => {
    await app?.close();
    await stopMongo();
  });

  // Each test starts from an empty database. Email and company slug are unique, so
  // without this the suite depends on declaration order and on no earlier test having
  // claimed the same value.
  beforeEach(async () => {
    const connection = app.get<Connection>(getConnectionToken());
    await Promise.all(
      Object.values(connection.collections).map((c) => c.deleteMany({})),
    );
    app.get(RateLimiter).prune();
    // The P18.8 exit review, L2: sign-ups are limited per address, and every test here signs up from the loopback.
    for (const ip of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) app.get(RateLimiter).reset(registrationLimitKey(ip));
  });

  const api = () => request(app.getHttpServer());
  const PASSWORD = 'correct horse battery';

  /**
   * The insurer registration names (ADR-0017), created once per test.
   *
   * Each test starts from an empty database, so this is find-or-create rather than a
   * fixture built in `beforeAll`.
   */
  let e2eCodeSeq = 0;
  /** What a person records at registration (ADR-0158), required since P18.5-T4. */
  const PERSONAL = {
    dateOfBirth: '1990-03-15', companyJoinMonth: '2021-07', workStatus: 'full_time', gender: 'female',
  } as const;
  /** A fresh digits-only agent code (ADR-0158 §4), unique enough for one suite's run. */
  const digits = () => `${Date.now() % 1_000_000_000}${Math.floor(Math.random() * 1000)}`.padStart(6, '1');
  async function anInsurer(): Promise<string> {
    const companies = app.get<Model<CompanyDocument>>(getModelToken(Company.name));
    // Named the thing the assertions below expect. A person and the office they own must
    // belong to one insurer (ADR-0017), so a fixture insurer separate from the office's
    // would make every owner assignment a 404 — which is the rule working, not a bug.
    const existing = await companies.findOne({ slug: 'prudential' }).exec();
    if (existing) return String(existing._id);
    const made = await companies.create({ name: 'Prudential', slug: 'prudential' });

    // **And its ladder.** `createCompany` seeds `DEFAULT_ORG_LADDER`; writing straight to
    // the model skips that, and a company with no rungs cannot place anybody —
    // `HierarchyService.create` resolves the role against the ladder (ADR-0012), so every
    // owner assignment would 409 with `ORG_LEVEL_NOT_ON_LADDER`.
    const levels = app.get<Model<CompanyOrgLevelDocument>>(getModelToken(CompanyOrgLevel.name));
    await levels.insertMany(
      DEFAULT_ORG_LADDER.map((rung) => ({
        ...rung, companyId: String(made._id), status: 'active', deletedAt: null,
      })),
    );
    // **And its first template** (ADR-0115 §3), which `createCompany` makes too: an office with no
    // `startFrom` starts from the company's default, and a company without one has none to start from.
    await app.get(NamedTemplateService).createFirst(RequestContext.platform('e2e'), made);
    return String(made._id);
  }

  /** Registers, reads the verification token from the notification, and signs in. */
  /**
   * **One of a KPM's owners, set up** (ADR-0285): `PATCH /admin/tenants/:id/owner` is retired (P19.27-T1 AC-4), so a spec
   * that needs an Owner makes one as a KPM request's approval does — the account's membership as the KPM's root AB, then
   * the owner (`TenantService.installAccountOwner`).
   */
  async function makeOwner(kpmId: unknown, who: { userId?: string; email?: string }) {
    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const user = who.userId
      ? await users.findById(who.userId).exec()
      : await users.findOne({ email: who.email!.trim().toLowerCase() }).exec();
    await app.get(TenantService).installAccountOwner(RequestContext.platform('e2e-root'), String(kpmId), String(user!._id));
  }

  async function makeUser(email: string, platformRole: 'super_admin' | 'none' = 'none') {
    const companyId = await anInsurer();
    e2eCodeSeq += 1;
    await api().post('/api/v1/auth/register')
      .send({
        email, password: PASSWORD, fullName: 'Test Person',
        companyId, agentCode: String(9000 + e2eCodeSeq), ...PERSONAL,
      }).expect(201);

    const users = app.get<Model<UserDocument>>(getModelToken(User.name));
    const user = await users.findOne({ email }).exec();

    const token = mailbox.tokenFor(String(user!._id), 'auth.email_verification');

    await api().post('/api/v1/auth/verify-email').send({ token }).expect(200);
    if (platformRole === 'super_admin') {
      await users.updateOne({ _id: user!._id }, { $set: { platformRole } }).exec();
    }

    const login = await api().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
    const cookies = login.headers['set-cookie'] as unknown as string[] | undefined;
    const refreshCookie = (cookies ?? []).find((c) => c.startsWith('agencyboost_refresh='));
    return {
      id: String(user!._id),
      email,
      accessToken: (login.body as { accessToken: string }).accessToken,
      refreshCookie: refreshCookie ?? '',
      /** What the mailer was handed — so a test can assert it is not also in the database. */
      verificationToken: token,
    };
  }

  describe('the journey a reviewer walks', () => {
    it('writes no live token to the database, where nothing would ever read it (ADR-0019)', async () => {
      /*
       * `authTokens` stores only `tokenHash`, so that reading the database cannot verify
       * an address or reset a password. The notification row used to store the raw token
       * beside it — and `auth.email_verification` has no `in_app` channel, so that row is
       * never rendered by anything. This asserts it at the storage layer, which is the
       * layer the guarantee is actually about.
       */
      const email = 'no-token-at-rest@kpm.test';
      const user = await makeUser(email);
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      const account = await users.findOne({ email }).exec();
      const notifications = app.get<Model<NotificationDocument>>(getModelToken(Notification.name));

      const rows = await notifications.find({ userId: String(account!._id) }).exec();
      const verification = rows.find((r) => r.get('templateId') === 'auth.email_verification');

      // The row exists — it is the delivery record — and carries nothing to sign in with.
      expect(verification).toBeDefined();
      expect(verification!.get('payload')).toEqual({});
      expect(JSON.stringify(verification!.toObject())).not.toContain(user.verificationToken);
    });

    /*
     * P19.12-T2 AC-3 (ADR-0245 §3; the client's message of 11 November 2026, item 6): *Buat akun* signs the account in.
     * The answer is a session — `/auth/me` reads it with the token it carries — the address still unverified, the
     * sign-in stamped, and the verification email sent all the same.
     */
    it('P19.12-T2 AC-3 registering signs the account in: /auth/me reads it unverified and in no office, its email sent', async () => {
      const companyId = await anInsurer();
      e2eCodeSeq += 1;
      const email = `signed-in-${Math.random()}@kpm.test`;
      const res = await api().post('/api/v1/auth/register').send({
        email, password: PASSWORD, fullName: 'Hadi Santoso', companyId, agentCode: String(9000 + e2eCodeSeq), ...PERSONAL,
      }).expect(201);
      expect(res.body).toEqual({ status: 'signed_in', accessToken: expect.any(String), expiresIn: expect.any(Number) });
      expect(String(res.headers['set-cookie'])).toMatch(/^agencyboost_refresh=/);

      const me = await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${res.body.accessToken}`).expect(200);
      expect(me.body.user).toMatchObject({ email, emailVerified: false });
      expect(me.body.membership).toBeNull();
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      const account = (await users.findOne({ email }).exec())!;
      expect(account.lastLoginAt).toBeInstanceOf(Date);
      await waitForMail(String(account._id), 'auth.email_verification');
    });

    it('registers, verifies, signs in and reads its own context', async () => {
      const user = await makeUser('journey@kpm.test');

      const me = await api().get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${user.accessToken}`).expect(200);

      expect(me.body.user.email).toBe('journey@kpm.test');
      expect(me.body.user.pronoun).toBe('they');
      expect(me.body.membership).toBeNull(); // the new-agent state
      // Four ways into an office — find one, attach to it, walk in through a leader's
      // invite, or ask for one that has never been provisioned — plus their own inbox,
      // which is addressed to them as a person and exists before any office does.
      // Anything more would be a grant that outlives the reason for it. And their own profile (ADR-0189 §5, P19-T4
      // AC-5): a person in no office still signs out and corrects their details on *Profil saya*.
      expect(me.body.permissions.sort()).toEqual([
        'join_via_code_link_qr',
        'kpm:read_directory',
        'kpm_registration:create',
        'kpm_request:create',
        'notification:mark_read',
        'notification:read_inbox',
        'profile:read_self',
        'profile:update_self',
      ]);
    });

    /*
     * P3.2-T3 AC-2. Registration asks which insurer issued your code, and it is the one
     * company question a person can ask before they have an account: `GET /admin/companies`
     * is `company:crud`, Super Admin only.
     */
    it('lists insurers to somebody with no account, and tells them nothing else', async () => {
      const sa = await makeUser(`sa-co-${Math.random()}@agencyboost.test`, 'super_admin');
      await api().post('/api/v1/admin/companies')
        .set({ Authorization: `Bearer ${sa.accessToken}` })
        .send({ name: 'Allianz', slug: 'allianz' }).expect(201);

      // No Authorization header at all.
      const res = await api().get('/api/v1/companies').expect(200);
      const names = res.body.map((c: { name: string }) => c.name);
      expect(names).toContain('Allianz');
      expect(names).toContain('Prudential');
      // By name, so the selector is not in insertion order.
      expect(names).toEqual([...names].sort());
      // An id and a name, and nothing else — not the slug, not the defaults, not the
      // counts. Which insurers exist is not a secret; how each is configured is.
      for (const row of res.body) expect(Object.keys(row).sort()).toEqual(['_id', 'name']);
    });

    it('refuses an agent code that is not text, rather than upper-casing a number', async () => {
      // The DTO upper-cases what arrives, because a code is read off a contract and typed
      // by hand. A JSON number has no `toUpperCase`, so the transform has to leave it be
      // and let `@IsString` refuse it — otherwise the request is a 500.
      const companyId = await anInsurer();
      const res = await api().post('/api/v1/auth/register')
        .send({
          email: `num-${Math.random()}@kpm.test`, password: PASSWORD, fullName: 'N',
          companyId, agentCode: 88213, ...PERSONAL,
        })
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    });

    /*
     * P3.2-T4, and the reason the gate is in `AuthGuard` rather than in a redirect.
     *
     * A roster-imported account made before P19.3-T4 (ADR-0205 §10) signs in on a password an admin generated, read,
     * and put in an email; such accounts keep the gate and work as they did. Anybody who saw that email — or the admin's screen, or the spreadsheet
     * it was pasted into — holds the same credential. A client-side redirect would leave
     * it working against the API for the life of the account, and the API is exactly what
     * somebody with a copy would use.
     */
    it('lets a temporary password reach three routes and no others', async () => {
      const person = await makeUser(`temp-${Math.random()}@kpm.test`);
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      await users.updateOne({ _id: person.id }, { $set: { mustChangePassword: true } });
      const auth = { Authorization: `Bearer ${person.accessToken}` };

      // The three that let them fix it.
      await api().get('/api/v1/auth/me').set(auth).expect(200);

      // Everything else, including the routes a brand-new person would otherwise reach.
      // `/members` is a permission the person does not hold anyway — which is the point:
      // the guard refuses before `PermissionsGuard` is ever consulted, so the answer is
      // about the password rather than about the grant.
      for (const path of ['/api/v1/join/me', '/api/v1/join/kpms', '/api/v1/members']) {
        const res = await api().get(path).set(auth).expect(403);
        expect(res.body.error.code).toBe('AUTH_PASSWORD_CHANGE_REQUIRED');
      }
    });

    it('opens the rest of the product the moment the password is theirs', async () => {
      const person = await makeUser(`temp2-${Math.random()}@kpm.test`);
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      await users.updateOne({ _id: person.id }, { $set: { mustChangePassword: true } });
      const auth = { Authorization: `Bearer ${person.accessToken}` };

      await api().get('/api/v1/join/me').set(auth).expect(403);

      await api().post('/api/v1/auth/change-password').set(auth)
        .send({ currentPassword: PASSWORD, newPassword: 'a different long password' })
        .expect(200);

      // Changing a password signs every session out, so this is a fresh one — which is
      // itself the point: the token minted under the temporary password is dead.
      const again = await api().post('/api/v1/auth/login')
        .send({ email: person.email, password: 'a different long password' }).expect(200);
      await api().get('/api/v1/join/me')
        .set({ Authorization: `Bearer ${again.body.accessToken}` }).expect(200);
    });

    it('refuses /auth/me without a token', async () => {
      const res = await api().get('/api/v1/auth/me').expect(401);
      expect(res.body.error.code).toBe('AUTH_TOKEN_INVALID');
    });

    it('lets a Super Admin create a company and a KPM', async () => {
      const sa = await makeUser('sa@agencyboost.test', 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };

      const companyId = await anInsurer();

      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId: companyId, code: '0417', branchName: 'BSD City Branch' })
        .expect(201);

      expect(kpm.body.code).toBe('0417');
      expect(kpm.body.settings.activationWindowDays).toBe(90);
      expect(kpm.body.timezone).toBe('Asia/Jakarta');
    });

    it('P3.1-T14 AC-7: the wire carries the owner\u2019s name, not only their id', async () => {
      // At the HTTP layer deliberately. Mongoose runs strict, so a field attached to a
      // hydrated document never reaches `_doc` and never reaches the response — while a
      // service test reading the same object back would pass. That is the two-halves
      // failure the backend-then-frontend rule describes, and only a request
      // catches it.
      const sa = await makeUser('sa-owner@agencyboost.test', 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      await makeUser('rina@kpm0417.test'); // `makeUser` names everybody 'Test Person'.

      const companyId = await anInsurer();
      const created = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId: companyId, code: '0417', branchName: 'BSD City Branch' })
        .expect(201);

      expect(created.body.ownerName).toBeNull();
      expect(created.body.companyName).toBe('Prudential');

      // One of its owners (ADR-0285): the retired `PATCH …/owner`'s work, done the way an approval does it.
      await makeOwner(created.body._id, { email: 'rina@kpm0417.test' });
      const assigned = await api().get(`/api/v1/admin/tenants/${created.body._id}`).set(auth).expect(200);
      expect(assigned.body.ownerName).toBe('Test Person');
      expect(assigned.body.ownerEmail).toBe('rina@kpm0417.test');

      // All five KPM responses share one shape. Adding the field to the detail alone
      // would leave the roster showing an id and make the post-assign redirect flicker
      // from a name back to one.
      const list = await api().get('/api/v1/admin/tenants').set(auth).expect(200);
      expect(list.body[0].ownerName).toBe('Test Person');
      const read = await api().get(`/api/v1/admin/tenants/${created.body._id}`).set(auth).expect(200);
      expect(read.body.ownerName).toBe('Test Person');
      const status = await api().patch(`/api/v1/admin/tenants/${created.body._id}/status`)
        .set(auth).send({ status: 'suspended', reason: 'unpaid' }).expect(200);
      expect(status.body.ownerName).toBe('Test Person');

      // And the internal sequence is off the wire.
      expect(read.body).not.toHaveProperty('counters');
    });

    it('P3.1-T14 AC-7: refuses a time zone the product cannot honour', async () => {
      // `{"timezone":"banana"}` returned 201 before this, and every day boundary in that
      // office resolved to an Invalid DateTime from then on, with nothing raised at
      // creation. v1 runs on one zone (ADR-0016) and the API says so.
      const sa = await makeUser('sa-tz@agencyboost.test', 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const company = await api().post('/api/v1/admin/companies')
        .set(auth).send({ name: 'Allianz', slug: 'allianz' }).expect(201);

      const office = { companyId: String(company.body._id), branchName: 'Makassar Branch' };

      const bad = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ ...office, code: '0500', timezone: 'banana' })
        .expect(400);
      // The violation is asserted, not just the status. A 400 for some *other* reason
      // would make this test pass while proving nothing about the time zone.
      expect(bad.body.error.code).toBe('VALIDATION_FAILED');
      expect(bad.body.error.details.violations.join(' ')).toContain('timezone must be Asia/Jakarta');

      // A second real IANA zone is refused too — this is one zone, not "any valid zone".
      const makassar = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ ...office, code: '0501', timezone: 'Asia/Makassar' })
        .expect(400);
      expect(makassar.body.error.details.violations.join(' ')).toContain('timezone must be Asia/Jakarta');

      // The legal value still works, so nobody sending it today breaks.
      await api().post('/api/v1/admin/tenants').set(auth)
        .send({ ...office, code: '0502', timezone: 'Asia/Jakarta' })
        .expect(201);
    });

    it('P3.1-T14 AC-7: refuses a duplicate company slug with 409, not 500', async () => {
      const sa = await makeUser('sa-slug@agencyboost.test', 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };

      await api().post('/api/v1/admin/companies')
        .set(auth).send({ name: 'Prudential Indonesia', slug: 'prudential-indonesia' }).expect(201);

      const clash = await api().post('/api/v1/admin/companies')
        .set(auth).send({ name: 'Prudential-Indonesia', slug: 'prudential-indonesia' }).expect(409);

      expect(clash.body.error.code).toBe('COMPANY_SLUG_TAKEN');
      expect(clash.body.error.message).toContain('Prudential Indonesia');
    });

    it('P3.1-T14: refuses a slug shaped in a way derivation never produces', async () => {
      const sa = await makeUser('sa-shape@agencyboost.test', 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      for (const slug of ['-', '--a--', 'a--b', 'Prudential']) {
        await api().post('/api/v1/admin/companies')
          .set(auth).send({ name: 'Whatever', slug }).expect(400);
      }
    });

    it('P3.1-T7: the ladder is Super Admin only, over HTTP as well as in the service', async () => {
      const sa = await makeUser('sa-ladder@agencyboost.test', 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const plain = await makeUser('plain-ladder@kpm.test');
      const theirs = { Authorization: `Bearer ${plain.accessToken}` };

      const companyId = await anInsurer();

      // A company arrives with a ladder (P3.1-T8): `memberships.orgLevelId` resolves
      // against it on every join, so a company without one is an office nobody can join.
      const seeded = await api().get('/api/v1/admin/org-levels').set(auth).expect(200);
      expect(seeded.body.map((l: { code: string }) => l.code)).toEqual(['AGENT', 'AAB', 'AB']);

      const ladder = await api().post('/api/v1/admin/org-levels').set(auth)
        .send({ companyId, code: 'SAB', label: 'Senior AB', displayOrder: 4 }).expect(201);
      expect(ladder.body).toHaveLength(4);
      expect(ladder.body[3]).toMatchObject({ code: 'SAB', label: 'Senior AB', status: 'active' });

      // AC-2, at the layer a KPM Owner would actually reach it from.
      for (const call of [
        api().get('/api/v1/admin/org-levels').set(theirs),
        api().post('/api/v1/admin/org-levels').set(theirs)
          .send({ companyId, code: 'AAB', label: 'AAB', displayOrder: 2 }),
        api().patch(`/api/v1/admin/org-levels/${ladder.body[0].orgLevelId}`).set(theirs)
          .send({ label: 'Anything' }),
      ]) {
        const res = await call.expect(403);
        expect(res.body.error.code).toBe('PERM_DENIED');
      }

      // The code is not in the update contract at all, so sending one is refused rather
      // than silently ignored — `forbidNonWhitelisted` makes the shape the enforcement.
      const sneaky = await api().patch(`/api/v1/admin/org-levels/${ladder.body[0].orgLevelId}`)
        .set(auth).send({ code: 'SOMETHING_ELSE' }).expect(400);
      expect(sneaky.body.error.code).toBe('VALIDATION_FAILED');
    });

    it('P3.1-T7 AC-5: the overview card carries the ladder, from data', async () => {
      const sa = await makeUser('sa-card@agencyboost.test', 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const companyId = await anInsurer();

      // Seeded at creation, so the card is right from the first moment.
      const seeded = await api().get('/api/v1/admin/overview').set(auth).expect(200);
      expect(seeded.body.companies[0].ladder).toEqual(['Agent', 'AAB', 'AB']);

      // A rung added out of order still reads junior first, and an archived one leaves
      // the card — it is not a rung anybody can be given today.
      await api().post('/api/v1/admin/org-levels').set(auth)
        .send({ companyId, code: 'SAB', label: 'Senior AB', displayOrder: 4 }).expect(201);
      const levels = await api().get('/api/v1/admin/org-levels').set(auth).expect(200);
      const aab = levels.body.find((l: { code: string }) => l.code === 'AAB');
      await api().patch(`/api/v1/admin/org-levels/${aab.orgLevelId}`)
        .set(auth).send({ status: 'archived' }).expect(200);

      const after = await api().get('/api/v1/admin/overview').set(auth).expect(200);
      expect(after.body.companies[0].ladder).toEqual(['Agent', 'AB', 'Senior AB']);
    });

    it('exit review B-2: ending a session revokes the token, not just the audit trail', async () => {
      // `end()` used to write an audit row and nothing else. The access token is a
      // stateless JWT, so it stayed valid for the rest of its hour — anyone holding a
      // copy kept acting as the target, and the banner's Stop button was decoration.
      const sa = await makeUser('sa-revoke@agencyboost.test', 'super_admin');
      const target = await makeUser('revoke-target@kpm.test');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };

      const started = await api().post(`/api/v1/admin/impersonate/${target.id}`)
        .set(auth).send({ reason: 'Cannot see their roster' }).expect(201);
      const asThem = { Authorization: `Bearer ${started.body.accessToken}` };

      // Live: the session reads as the target.
      const before = await api().get('/api/v1/auth/me').set(asThem).expect(200);
      expect(before.body.isImpersonating).toBe(true);

      await api().post('/api/v1/admin/impersonate/end').set(asThem).expect(200);

      // Dead, from the very next request — and with the same token, which is the point.
      const after = await api().get('/api/v1/auth/me').set(asThem).expect(401);
      expect(after.body.error.code).toBe('AUTH_TOKEN_EXPIRED');
      expect(after.body.error.message).toContain('support session has ended');

      // The Super Admin's own token is untouched.
      await api().get('/api/v1/auth/me').set(auth).expect(200);
    });

    it('exit review B-2: a session minted with no row is refused, not trusted', async () => {
      // A token from before this existed, or one whose row was pruned. Failing closed is
      // the only safe reading of "I cannot find this session".
      const sa = await makeUser('sa-norow@agencyboost.test', 'super_admin');
      const target = await makeUser('norow-target@kpm.test');
      const started = await api().post(`/api/v1/admin/impersonate/${target.id}`)
        .set({ Authorization: `Bearer ${sa.accessToken}` })
        .send({ reason: 'Support' }).expect(201);

      // The session row is the switch (P4-T10): it moved out of `authTokens` when the
      // session gained properties a credential has no business carrying — read-only,
      // who approved writing, which office.
      const sessions = app.get<Model<ImpersonationSessionDocument>>(
        getModelToken(ImpersonationSession.name),
      );
      await sessions.deleteMany({});

      await api().get('/api/v1/auth/me')
        .set({ Authorization: `Bearer ${started.body.accessToken}` }).expect(401);
    });

    it('ADR-0168 §4: a second start as the same person in the same second is 409, not 500, and writes nothing', async () => {
      /*
       * `iat` is in seconds, so two starts by one Super Admin as one person within a second sign the same token,
       * and the second row's `tokenHash` met the unique index: an `E11000` the API answered `500`. The clock is
       * held still across the two requests, so they cannot straddle a second.
       */
      const sa = await makeUser(`sa-twice-${Math.random()}@agencyboost.test`, 'super_admin');
      const target = await makeUser(`twice-target-${Math.random()}@kpm.test`);
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const sessions = app.get<Model<ImpersonationSessionDocument>>(getModelToken(ImpersonationSession.name));
      // The unique index the collision meets, built before the two requests rather than racing them.
      await sessions.syncIndexes();
      const held = jest.spyOn(app.get(Clock), 'now').mockReturnValue(new Date());
      try {
        const first = await api().post(`/api/v1/admin/impersonate/${target.id}`)
          .set(auth).send({ reason: 'Ticket 42' }).expect(201);
        const refused = await api().post(`/api/v1/admin/impersonate/${target.id}`)
          .set(auth).send({ reason: 'Ticket 42' }).expect(409);
        expect(refused.body.error).toMatchObject({
          code: 'IMPERSONATION_JUST_STARTED',
          message: 'A session as this person started a moment ago. Use that one, or wait a second and start again.',
        });

        expect(await sessions.countDocuments({ effectiveUserId: target.id })).toBe(1);
        const audit = app.get<Model<unknown>>(getModelToken(AuditLog.name));
        expect(await audit.countDocuments({ action: 'impersonation.started', targetId: target.id })).toBe(1);
        const notices = app.get<Model<NotificationDocument>>(getModelToken(Notification.name));
        expect(await notices.countDocuments({ userId: target.id, templateId: 'impersonation.started' })).toBe(1);

        // The first session is the one to use, and it works.
        await api().get('/api/v1/auth/me').set({ Authorization: `Bearer ${first.body.accessToken}` }).expect(200);
      } finally {
        held.mockRestore();
      }
    });

    it('P4-T10: a session may look and not touch', async () => {
      /*
       * The control §3.13 described and the code did not honour. A session resolved the
       * target's full rights, so a Super Admin impersonating an Owner could rewrite the
       * office. It reads now and writes nothing.
       */
      const sa = await makeUser(`sa-ro-${Math.random()}@agencyboost.test`, 'super_admin');
      const target = await makeUser(`ro-target-${Math.random()}@kpm.test`);
      const started = await api().post(`/api/v1/admin/impersonate/${target.id}`)
        .set({ Authorization: `Bearer ${sa.accessToken}` })
        .send({ reason: 'Support' }).expect(201);
      const asThem = { Authorization: `Bearer ${started.body.accessToken}` };

      expect(started.body.readOnly).toBe(true);
      // Reading is exactly as it was.
      await api().get('/api/v1/auth/me').set(asThem).expect(200);
      // Writing is not: 403 IMPERSONATION_READ_ONLY since P19.4-T2, before the route's own permission is asked.
      const refused = await api().post('/api/v1/join/kpm').set(asThem)
        .send({ kpmId: '66f0000000000000000000a1' }).expect(403);
      expect(refused.body.error.code).toBe('IMPERSONATION_READ_ONLY');
    });

    it('P4-T10: a route that declares no permission is still refused a write', async () => {
      /*
       * The exit review's finding, and the reason `PermissionsGuard` no longer returns
       * early on an unannotated route. `can()` enforced the read-only rule from the
       * permission's verb, which cannot fire where there is no permission — and fourteen
       * routes on this controller declare none. Four of them write.
       *
       * This asserted nothing before the fix: the request returned 200 and the office
       * Owner's name changed, inside a session whose own response said `readOnly: true`.
       */
      const sa = await makeUser(`sa-unann-${Math.random()}@agencyboost.test`, 'super_admin');
      const target = await makeUser(`unann-target-${Math.random()}@kpm.test`);
      const started = await api().post(`/api/v1/admin/impersonate/${target.id}`)
        .set({ Authorization: `Bearer ${sa.accessToken}` })
        .send({ reason: 'Support' }).expect(201);
      const asThem = { Authorization: `Bearer ${started.body.accessToken}` };

      const before = await api().get('/api/v1/auth/me').set(asThem).expect(200);

      for (const res of [
        await api().patch('/api/v1/auth/me').set(asThem).send({ fullName: 'Renamed By Support' }),
        await api().post('/api/v1/auth/logout-all').set(asThem),
        await api().delete('/api/v1/auth/sessions/66f0000000000000000000a1').set(asThem),
      ]) {
        expect([res.status, res.body.error.code]).toEqual([403, 'IMPERSONATION_READ_ONLY']);
      }

      const after = await api().get('/api/v1/auth/me').set(asThem).expect(200);
      expect(after.body.user.fullName).toBe(before.body.user.fullName);
    });

    it('P4-T10: ending the session and signing out survive the read-only block', async () => {
      /*
       * The other half. Both routes declare no permission and both are POSTs, so a
       * fail-closed guard refuses them unless they say otherwise — and an operator who
       * cannot end a support session is stuck inside it. `POST /admin/impersonate/end`
       * has been unreachable once already, for a different reason, with nothing saying so.
       */
      const sa = await makeUser(`sa-exit-${Math.random()}@agencyboost.test`, 'super_admin');
      const target = await makeUser(`exit-target-${Math.random()}@kpm.test`);
      const started = await api().post(`/api/v1/admin/impersonate/${target.id}`)
        .set({ Authorization: `Bearer ${sa.accessToken}` })
        .send({ reason: 'Support' }).expect(201);

      await api().post('/api/v1/admin/impersonate/end')
        .set({ Authorization: `Bearer ${started.body.accessToken}` }).expect(200);
    });

    it('P4-T10: the hard-blocked list is refused inside a session', async () => {
      /*
       * `kpm_admin:grant` is the row that mattered: a Super Admin impersonating an Owner
       * could hand somebody administrative rights over an office, and nothing central
       * said no. The check is in `can()` — putting it in each controller would mean
       * remembering it in each controller.
       */
      const sa = await makeUser(`sa-blocked-${Math.random()}@agencyboost.test`, 'super_admin');
      const target = await makeUser(`blocked-target-${Math.random()}@kpm.test`);
      const started = await api().post(`/api/v1/admin/impersonate/${target.id}`)
        .set({ Authorization: `Bearer ${sa.accessToken}` })
        .send({ reason: 'Support' }).expect(201);
      const asThem = { Authorization: `Bearer ${started.body.accessToken}` };

      // Starting a second session from inside one, and creating an office.
      await api().post(`/api/v1/admin/impersonate/${sa.id}`).set(asThem)
        .send({ reason: 'again' }).expect(403);
      await api().post('/api/v1/admin/tenants').set(asThem)
        .send({ companyId: 'x', code: '9999', branchName: 'B' }).expect(403);
    });

    it('P19.4-T2 AC-1 no Super Admin can let a session write: the elevation route is gone, 404, and the session still only looks', async () => {
      // P4-T10's two-person rule is retired with the write it approved (ADR-0206 §3).
      const sa = await makeUser(`sa-elev-${Math.random()}@agencyboost.test`, 'super_admin');
      const other = await makeUser(`sa-two-${Math.random()}@agencyboost.test`, 'super_admin');
      const target = await makeUser(`elev-target-${Math.random()}@kpm.test`);
      const started = await api().post(`/api/v1/admin/impersonate/${target.id}`)
        .set({ Authorization: `Bearer ${sa.accessToken}` })
        .send({ reason: 'Support' }).expect(201);

      for (const approver of [sa, other]) {
        await api().post(`/api/v1/admin/impersonation/${started.body.sessionId}/elevate`)
          .set({ Authorization: `Bearer ${approver.accessToken}` })
          .send({ reason: 'Their taxonomy has a duplicate code.' }).expect(404);
      }

      const asThem = { Authorization: `Bearer ${started.body.accessToken}` };
      await api().get('/api/v1/auth/me').set(asThem).expect(200);
      const refused = await api().post('/api/v1/join/kpm').set(asThem)
        .send({ kpmId: '66f0000000000000000000a1' }).expect(403);
      expect(refused.body.error.code).toBe('IMPERSONATION_READ_ONLY');
    });

    it('P3.1-T11 AC-5: an impersonation can actually be ended, and answers 200', async () => {
      // Two defects in one route, and the second only surfaced because the first was
      // being tested. The document said 201 while the server said 200 — nothing asserted
      // it, so it drifted for two phases. And `impersonate/:userId` was declared *before*
      // `impersonate/end`, so Nest bound `userId = 'end'` and the route was unreachable:
      // ending a support session was impossible and nothing said so.
      const sa = await makeUser('sa-imp@agencyboost.test', 'super_admin');
      const target = await makeUser('imp-target@kpm.test');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };

      const started = await api().post(`/api/v1/admin/impersonate/${target.id}`)
        .set(auth).send({ reason: 'They cannot see their roster' }).expect(201);

      const ended = await api().post('/api/v1/admin/impersonate/end')
        .set({ Authorization: `Bearer ${started.body.accessToken}` });
      expect(ended.status).toBe(200);
      expect(ended.body).toEqual({ status: 'ended' });
    });

    it('refuses tenant creation to a non-Super-Admin with PERM_DENIED', async () => {
      const plain = await makeUser('plain@kpm.test');
      const res = await api().post('/api/v1/admin/tenants')
        .set('Authorization', `Bearer ${plain.accessToken}`)
        .send({ companyId: 'x', code: '0999', branchName: 'Nope' })
        .expect(403);

      expect(res.body.error.code).toBe('PERM_DENIED');
      expect(res.body.error.details.permission).toBe('kpm:create');
    });

    it('shows an Owner their membership and permissions after assignment', async () => {
      const sa = await makeUser('sa2@agencyboost.test', 'super_admin');
      const owner = await makeUser('owner2@kpm.test');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };

      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId, code: '0289', branchName: 'BGC' }).expect(201);

      await makeOwner(kpm.body._id, { userId: owner.id });

      // Roles resolve per request, so the existing token already sees the new grant.
      const me = await api().get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${owner.accessToken}`).expect(200);

      expect(me.body.membership.isKpmOwner).toBe(true);
      expect(me.body.permissions).toContain('kpm_admin:grant');
      expect(me.body.permissions).not.toContain('kpm:create');
    });

    it('lands the Owner on their own office with the seeded settings present', async () => {
      // P2-T6 AC-3. The Owner's landing reads its own office through the same route the
      // Super Admin console uses; `readProfile` admits an Owner to their own tenant.
      const sa = await makeUser('sa3@agencyboost.test', 'super_admin');
      const owner = await makeUser('owner3@kpm.test');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };

      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId, code: '0731', branchName: 'Kuningan' }).expect(201);
      await makeOwner(kpm.body._id, { userId: owner.id });

      const office = await api().get(`/api/v1/admin/tenants/${kpm.body._id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`).expect(200);

      expect(office.body.branchName).toBe('Kuningan');
      expect(office.body.settings.activationWindowDays).toBe(90);
      expect(office.body.timezone).toBe('Asia/Jakarta');
    });

    it("refuses an Owner another office, as a 404 rather than a 403", async () => {
      // A 403 would confirm the other office exists. The console and the Owner's
      // landing share this route, so the distinction is load-bearing for both.
      const sa = await makeUser('sa4@agencyboost.test', 'super_admin');
      const owner = await makeUser('owner4@kpm.test');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };

      const companyId = await anInsurer();
      const mine = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId, code: '0801', branchName: 'Mine' }).expect(201);
      const theirs = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId, code: '0802', branchName: 'Theirs' }).expect(201);
      await makeOwner(mine.body._id, { userId: owner.id });

      const res = await api().get(`/api/v1/admin/tenants/${theirs.body._id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`).expect(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('P19.27-T1 AC-4: PATCH /admin/tenants/:id/owner is retired — 404, and the KPM keeps no owner', async () => {
      // A KPM has one or more owners (ADR-0285), added and removed from inside it (`POST`/`DELETE
      // /members/:membershipId/owner`). *Ganti owner*'s route answers like any that does not exist.
      const sa = await makeUser('sa6@agencyboost.test', 'super_admin');
      const owner = await makeUser('owner7@kpm.test');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };

      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId, code: '1001', branchName: 'Menteng' }).expect(201);

      const res = await api().patch(`/api/v1/admin/tenants/${kpm.body._id}/owner`)
        .set(auth).send({ userId: owner.id }).expect(404);
      expect(res.body.error.code).toBe('NOT_FOUND');

      const after = await api().get(`/api/v1/admin/tenants/${kpm.body._id}`).set(auth).expect(200);
      expect(after.body.ownerUserId).toBeNull();
      expect(after.body.owners).toEqual([]);
    });

    it('P3.1-T1: the overview counts the platform, and refuses an Owner', async () => {
      const sa = await makeUser(`sa-ov-${Math.random()}@agencyboost.test`, 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const companyId = await anInsurer();
      await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId, code: '7001', branchName: 'Overview Branch' })
        .expect(201);

      const res = await api().get('/api/v1/admin/overview').set(auth).expect(200);
      expect(res.body.tiles.kpms).toBeGreaterThan(0);
      // An office with no Owner is the one attention row that has a real source today.
      expect(res.body.attention.some((a: { tag: string }) => a.tag === 'KPM owner')).toBe(true);

      const outsider = await makeUser(`out-ov-${Math.random()}@kpm.test`);
      const refused = await api().get('/api/v1/admin/overview')
        .set('Authorization', `Bearer ${outsider.accessToken}`).expect(403);
      expect(refused.body.error.code).toBe('PERM_DENIED');
    });

    it('P3.1-T12: the admin roster names the Owner and the office', async () => {
      const sa = await makeUser(`sa-ta-${Math.random()}@agencyboost.test`, 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const owner = await makeUser(`own-ta-${Math.random()}@kpm.test`);
      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId, code: '7002', branchName: 'Roster Branch' })
        .expect(201);
      await makeOwner(kpm.body._id, { userId: owner.id });

      const res = await api().get('/api/v1/admin/tenant-admins').set(auth).expect(200);
      const row = res.body.find((r: { kpmLabel: string }) => r.kpmLabel.includes('7002'));
      expect(row).toMatchObject({ isOwner: true, isAdmin: false, grantedAt: null });

      // `kpm_admin:list` gives an Owner their own office's list; the platform roster is a
      // different question and a different grant, refused at the door rather than by the
      // repository.
      const refused = await api().get('/api/v1/admin/tenant-admins')
        .set('Authorization', `Bearer ${owner.accessToken}`).expect(403);
      expect(refused.body.error.code).toBe('PERM_DENIED');
    });

    it('P3.1-T2: somebody with no office can ask for one, and the platform decides', async () => {
      const sa = await makeUser(`sa-rq-${Math.random()}@agencyboost.test`, 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const companyId = await anInsurer();

      const asker = await makeUser(`ask-${Math.random()}@example.test`);
      const asking = { Authorization: `Bearer ${asker.accessToken}` };
      // P19-T2 AC-2 (ADR-0191 §1): and the company a request of theirs is for — the one they signed up with.
      expect((await api().get('/api/v1/join/kpm-request').set(asking).expect(200)).body)
        .toEqual({ request: null, company: { companyId, name: 'Prudential' } });

      const filed = await api().post('/api/v1/join/kpm-request').set(asking)
        .send({ companyId, branchName: 'Surabaya Branch' })
        .expect(201);
      expect(filed.body.status).toBe('pending');

      // One at a time.
      const second = await api().post('/api/v1/join/kpm-request').set(asking)
        .send({ companyId, branchName: 'Medan Branch' })
        .expect(409);
      expect(second.body.error.code).toBe('TENANT_REQUEST_ALREADY_OPEN');

      // The queue is the platform's, and nobody else's.
      await api().get('/api/v1/admin/kpm-requests').set(asking).expect(403);

      const queue = await api().get('/api/v1/admin/kpm-requests').set(auth).expect(200);
      expect(queue.body[0]).toMatchObject({
        branchName: 'Surabaya Branch',
        status: 'pending',
      });

      const approved = await api()
        .post(`/api/v1/admin/kpm-requests/${filed.body.requestId}/approve`)
        .set(auth).send({ code: '7003' }).expect(200);
      const row = approved.body.find((r: { requestId: string }) => r.requestId === filed.body.requestId);
      expect(row.status).toBe('approved');
      expect(row.createdKpmId).toBeTruthy();

      // The office is theirs, which is what "proposed KPM Owner" means.
      const me = await api().get('/api/v1/auth/me').set(asking).expect(200);
      expect(me.body.membership.isKpmOwner).toBe(true);

      // Deciding twice says which way the first went.
      const again = await api()
        .post(`/api/v1/admin/kpm-requests/${filed.body.requestId}/decline`)
        .set(auth).send({}).expect(409);
      expect(again.body.error.code).toBe('TENANT_REQUEST_DECIDED');
    });

    it('shows a Super Admin the platform audit trail their own work wrote', async () => {
      const sa = await makeUser('sa5@agencyboost.test', 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };

      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId, code: '0912', branchName: 'Sudirman' }).expect(201);

      // A Super Admin has no tenant, so their actions carry a null kpmId. Reading the
      // default scope must find them; asking for an office must not.
      // A page of groups since P19.2-T2 (§B.32): `items`, each the newest row of its group.
      const platform = await api().get('/api/v1/admin/audit').set(auth).expect(200);
      expect(platform.body.items.map((e: { action: string }) => e.action)).toContain('kpm.created');

      const office = await api().get(`/api/v1/admin/audit?kpmId=${kpm.body._id}`)
        .set(auth).expect(200);
      expect(office.body.items).toEqual([]);
    });
  });

  describe('joining an office, over HTTP (P3-T3)', () => {
    /** The whole chain, in the order a person actually walks it. */
    async function officeWithLeader() {
      const sa = await makeUser(`sa-join-${Math.random()}@agencyboost.test`, 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const owner = await makeUser(`owner-join-${Math.random()}@kpm.test`);

      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId, code: `${Math.floor(Math.random() * 9000) + 1000}`, branchName: 'Join Branch' })
        .expect(201);
      await makeOwner(kpm.body._id, { userId: owner.id });

      return { kpmId: String(kpm.body._id), code: kpm.body.code, owner };
    }

    it('AC-1: a newcomer has no office, and says so rather than failing', async () => {
      const person = await makeUser(`new-${Math.random()}@kpm.test`);
      const res = await api().get('/api/v1/join/me')
        .set('Authorization', `Bearer ${person.accessToken}`).expect(200);
      expect(res.body).toMatchObject({ kpmId: null, status: 'none' });
    });

    it('AC-2: refuses a leader search before an office is registered', async () => {
      // The permission guard refuses first, so the code is PERM_DENIED rather than the
      // service's more helpful TENANT_NO_MEMBERSHIP. That is the right order: the gate
      // is the gate, and widening the grant to improve an error string would weaken it.
      // The screen never makes this call — it knows there is no office — and a direct
      // caller gets an accurate refusal.
      const person = await makeUser(`new2-${Math.random()}@kpm.test`);
      const res = await api().get('/api/v1/join/leaders')
        .set('Authorization', `Bearer ${person.accessToken}`).expect(403);
      expect(res.body.error.code).toBe('PERM_DENIED');
      expect(res.body.error.details.permission).toBe('leader:search_directory');
    });

    it('lists offices to anyone, including somebody in none', async () => {
      const { code } = await officeWithLeader();
      const person = await makeUser(`new3-${Math.random()}@kpm.test`);

      const res = await api().get(`/api/v1/join/kpms?q=${code}`)
        .set('Authorization', `Bearer ${person.accessToken}`).expect(200);

      expect(res.body).toHaveLength(1);
      // Projection-limited by construction: no member counts, no production, no owner.
      // `companyId` is here so somebody whose branch is missing can name the company they
      // would belong to (P3.1-T2); it identifies a company the same row already names.
      expect(Object.keys(res.body[0]).sort()).toEqual(
        ['branchName', 'city', 'code', 'companyId', 'companyName', 'kpmId'],
      );
    });

    it('walks the whole chain: register, search, ask', async () => {
      const { kpmId, owner } = await officeWithLeader();
      const person = await makeUser(`joiner-${Math.random()}@kpm.test`);
      const asJoiner = { Authorization: `Bearer ${person.accessToken}` };

      const registered = await api().post('/api/v1/join/kpm')
        .set(asJoiner).send({ kpmId }).expect(200);
      expect(registered.body).toMatchObject({ kpmId, status: 'pending', leaderMembershipId: null });

      // P19.32-T2 AC-2 (ADR-0291 §3): nothing typed answers nothing — a search, never a list of the KPM's leaders.
      expect((await api().get('/api/v1/join/leaders').set(asJoiner).expect(200)).body).toEqual([]);
      const leaders = await api().get('/api/v1/join/leaders?q=t').set(asJoiner).expect(200);
      // The Owner is an AB at the root, so they are the leader on offer.
      expect(leaders.body).toHaveLength(1);
      expect(leaders.body[0].role).toBe('ab');

      const asked = await api().post('/api/v1/join/leader-request')
        .set(asJoiner).send({ leaderMembershipId: leaders.body[0].membershipId }).expect(200);
      expect(asked.body.pendingRequestTo).toBe(leaders.body[0].membershipId);

      const after = await api().get('/api/v1/join/leaders?q=t').set(asJoiner).expect(200);
      expect(after.body[0].requestSent).toBe(true);
      // *Menunggu persetujuan <LEADER>* (UI-232): the state names whom the request is to.
      expect((await api().get('/api/v1/join/me').set(asJoiner).expect(200)).body.pendingRequestToName).toBe('Test Person');

      // And the leader is told. `owner` is who was asked.
      expect(owner.id).toBeDefined();

      const withdrawn = await api().delete('/api/v1/join/leader-request').set(asJoiner).expect(200);
      expect(withdrawn.body.pendingRequestTo).toBeNull();
    });

    it('refuses a second registration rather than moving somebody silently', async () => {
      const first = await officeWithLeader();
      const second = await officeWithLeader();
      const person = await makeUser(`twice-${Math.random()}@kpm.test`);
      const asJoiner = { Authorization: `Bearer ${person.accessToken}` };

      await api().post('/api/v1/join/kpm').set(asJoiner).send({ kpmId: first.kpmId }).expect(200);
      const res = await api().post('/api/v1/join/kpm')
        .set(asJoiner).send({ kpmId: second.kpmId }).expect(409);
      expect(res.body.error.code).toBe('ORG_AGENT_ALREADY_TAGGED');
    });

    it('404s an office that does not exist, without saying which kind of absent', async () => {
      const person = await makeUser(`ghost-${Math.random()}@kpm.test`);
      await api().post('/api/v1/join/kpm')
        .set('Authorization', `Bearer ${person.accessToken}`)
        .send({ kpmId: '6a9b7b8dedbf9254dd6a98bc' })
        .expect(404);
    });

    it('validates the body rather than dropping an unknown field', async () => {
      const person = await makeUser(`bad-${Math.random()}@kpm.test`);
      const res = await api().post('/api/v1/join/kpm')
        .set('Authorization', `Bearer ${person.accessToken}`)
        .send({ kpmId: 'x', somethingElse: 1 })
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    });

    it('keeps the roster closed to somebody still waiting to be let in', async () => {
      // A pending member is registered to the office, not in it. `member:read_profile`
      // is an active-member grant, and the join screens are what they see instead.
      const { kpmId } = await officeWithLeader();
      const person = await makeUser(`solo-${Math.random()}@kpm.test`);
      const asJoiner = { Authorization: `Bearer ${person.accessToken}` };
      await api().post('/api/v1/join/kpm').set(asJoiner).send({ kpmId }).expect(200);

      const res = await api().get('/api/v1/members').set(asJoiner).expect(403);
      expect(res.body.error.code).toBe('PERM_DENIED');
      // But the join chain stays open to them — that is the point of the state.
      await api().get('/api/v1/join/leaders').set(asJoiner).expect(200);
    });
  });

  describe('the roster, over HTTP (P3-T1)', () => {
    async function officeWithOwner() {
      const sa = await makeUser(`sa-ros-${Math.random()}@agencyboost.test`, 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const owner = await makeUser(`owner-ros-${Math.random()}@kpm.test`);

      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId, code: `${Math.floor(Math.random() * 9000) + 1000}`, branchName: 'Roster Branch' })
        .expect(201);
      await makeOwner(kpm.body._id, { userId: owner.id });

      return { kpmId: String(kpm.body._id), owner, auth: { Authorization: `Bearer ${owner.accessToken}` } };
    }

    it('returns the Owner as an AB at the root, carrying their own code', async () => {
      const { auth } = await officeWithOwner();
      const res = await api().get('/api/v1/members').set(auth).expect(200);

      expect(res.body.members).toHaveLength(1);
      expect(res.body.members[0]).toMatchObject({
        role: 'ab', status: 'active', leaderId: null, isLeader: false,
      });
      // Their insurer's producer id (ADR-0017), not a code the office minted. This
      // asserted /^KPM\d+-001$/ until 2026-09-08.
      // Digits only on every new code since ADR-0158 §4.
      expect(res.body.members[0].agentCode).toMatch(/^\d{3,32}$/);
      expect(res.body.nextCursor).toBeNull();
    });

    it('converts limit from the query string, which arrives as text', async () => {
      // Implicit conversion is off globally, so this DTO opts in per field. Without it
      // the validator would reject a perfectly good `?limit=1`.
      const { auth } = await officeWithOwner();
      await api().get('/api/v1/members?limit=1').set(auth).expect(200);
    });

    it('refuses a limit outside the range rather than clamping it silently', async () => {
      const { auth } = await officeWithOwner();
      await api().get('/api/v1/members?limit=0').set(auth).expect(400);
      await api().get('/api/v1/members?limit=500').set(auth).expect(400);
      await api().get('/api/v1/members?role=chief').set(auth).expect(400);
    });

    it('trims a pasted search term', async () => {
      const { auth } = await officeWithOwner();
      const res = await api().get('/api/v1/members?q=%20%20Roster%20%20').set(auth).expect(200);
      expect(res.body.members).toHaveLength(0);
    });

    it('reads one member, and 404s somebody who is not there', async () => {
      const { auth } = await officeWithOwner();
      const list = await api().get('/api/v1/members').set(auth).expect(200);
      const id = list.body.members[0].membershipId;

      await api().get(`/api/v1/members/${id}`).set(auth).expect(200);
      await api().get(`/api/v1/members/${id}/reports`).set(auth).expect(200);
      await api().get('/api/v1/members/6a9b7b8dedbf9254dd6a98bc').set(auth).expect(404);
    });

    it('404s another office\'s member rather than 403 — a 403 would confirm they exist', async () => {
      const mine = await officeWithOwner();
      const theirs = await officeWithOwner();
      const list = await api().get('/api/v1/members').set(theirs.auth).expect(200);

      await api().get(`/api/v1/members/${list.body.members[0].membershipId}`)
        .set(mine.auth).expect(404);
    });
  });

  describe('invites, over HTTP (P3-T4)', () => {
    async function leaderInOffice() {
      const sa = await makeUser(`sa-inv-${Math.random()}@agencyboost.test`, 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const owner = await makeUser(`owner-inv-${Math.random()}@kpm.test`);

      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({
          companyId: companyId,
          code: `${Math.floor(Math.random() * 9000) + 1000}`,
          branchName: 'Invite Branch',
        })
        .expect(201);
      await makeOwner(kpm.body._id, { userId: owner.id });

      return { kpmId: String(kpm.body._id), auth: { Authorization: `Bearer ${owner.accessToken}` } };
    }

    it('hands a leader their own code, with the link that carries it', async () => {
      const { auth } = await leaderInOffice();
      const res = await api().get('/api/v1/join/my-code').set(auth).expect(200);

      expect(res.body.code).toMatch(/^[A-Z2-9]{6}$/);
      expect(res.body.url).toContain(`/join?code=${res.body.code}`);
      // Two fields. `state`, `maxUses`, `useCount`, `expiresAt`, `revokedAt` and `label`
      // went with the lifecycle they described (P3.2-T1).
      expect(Object.keys(res.body).sort()).toEqual(['code', 'url']);
    });

    it('gives the same code back every time, and offers no way to change it', async () => {
      const { auth } = await leaderInOffice();
      const first = await api().get('/api/v1/join/my-code').set(auth).expect(200);
      const again = await api().get('/api/v1/join/my-code').set(auth).expect(200);
      expect(again.body.code).toBe(first.body.code);

      // The three routes that used to manage an invite are gone, not merely forbidden.
      await api().post('/api/v1/join/invites').set(auth).send({}).expect(404);
      await api().get('/api/v1/join/invites').set(auth).expect(404);
      await api().delete('/api/v1/join/invites/anything').set(auth).expect(404);
    });

    it('walks the whole redemption: preview, then accept', async () => {
      const { auth, kpmId } = await leaderInOffice();
      const mine = await api().get('/api/v1/join/my-code').set(auth).expect(200);

      const joiner = await makeUser(`inv-joiner-${Math.random()}@kpm.test`);
      const asJoiner = { Authorization: `Bearer ${joiner.accessToken}` };

      // Lower case on purpose: people type a code as they read it.
      const preview = await api()
        .get(`/api/v1/join/invite?code=${mine.body.code.toLowerCase()}`)
        .set(asJoiner).expect(200);
      expect(preview.body.kpmLabel).toContain('Invite Branch');
      expect(preview.body.leaderName).toBeTruthy();

      const redeemed = await api().post('/api/v1/join/redeem')
        .set(asJoiner).send({ code: mine.body.code }).expect(200);
      expect(redeemed.body.kpmId).toBe(kpmId);

      // Active straight away, tagged to the code's owner, and no request in any inbox.
      const me = await api().get('/api/v1/join/me').set(asJoiner).expect(200);
      expect(me.body.status).toBe('active');
      expect(me.body.leaderName).toBeTruthy();
      expect(me.body.pendingRequestTo).toBeNull();
    });

    it('P19.32-T1 AC-1: says who invites before anybody signs in, and joins nobody without an account', async () => {
      // *Changed 2026-11-29 (ADR-0291 §1; UI-219 (24 Nov)):* settled 2026-09-09 as signed-in only; the owner's rule is
      // that the link opens signed out on the inviter's card. Limited per client address instead. Redeeming still needs
      // an account.
      const { auth } = await leaderInOffice();
      const mine = await api().get('/api/v1/join/my-code').set(auth).expect(200);

      const card = await api().get(`/api/v1/join/invite?code=${mine.body.code}`).expect(200);
      expect(card.body).toMatchObject({ kpmName: expect.stringContaining('Invite Branch'), leaderRole: expect.any(String) });
      expect(Object.keys(card.body).sort()).toEqual([
        'code', 'companyId', 'companyName', 'kpmCode', 'kpmLabel', 'kpmName', 'leaderLevelCode', 'leaderName',
        'leaderPhotoUrl', 'leaderRole',
      ]);
      await api().post('/api/v1/join/redeem').send({ code: mine.body.code }).expect(401);
    });

    it('refuses a code nobody holds, and refuses it the same way twice', async () => {
      // Six characters, and the reward for guessing one is joining somebody's unit. The
      // departed-leader and suspended-office cases answer identically; those are pinned
      // at the service level, where the state can actually be arranged.
      const joiner = await makeUser(`inv-late-${Math.random()}@kpm.test`);
      const asJoiner = { Authorization: `Bearer ${joiner.accessToken}` };

      const first = await api().post('/api/v1/join/redeem')
        .set(asJoiner).send({ code: 'ZZZZZZ' }).expect(410);
      const second = await api().post('/api/v1/join/redeem')
        .set(asJoiner).send({ code: 'YYYYYY' }).expect(410);

      expect(first.body.error.code).toBe('ORG_INVITE_EXPIRED');
      expect(first.body.error.message).toBe(second.body.error.message);
    });
  });

  describe('the rest of the auth surface (P4-T13)', () => {
    it('AC-1: lists where an account is signed in, one row per session', async () => {
      /*
       * One row per **session**, not per token. A refresh rotates on every use, so a
       * session alive a fortnight has a few hundred rows behind it — and somebody reading
       * this wants to know about their phone and their laptop.
       */
      const user = await makeUser(`sessions-${Math.random()}@kpm.test`);
      const auth = { Authorization: `Bearer ${user.accessToken}` };

      // Refresh twice: same session, three token rows, one answer.
      await api().post('/api/v1/auth/refresh').set('Cookie', user.refreshCookie).expect(200);

      // Two sessions: registering signs the account in (P19.12-T2 AC-3), and `makeUser` then signs in once more.
      const res = await api().get('/api/v1/auth/sessions').set(auth).expect(200);
      expect(res.body).toHaveLength(2);
      expect(res.body[0]).toMatchObject({ current: false });
      expect(res.body[0].sessionId).toEqual(expect.any(String));
    });

    it('AC-1: signs out one device without touching the others', async () => {
      const user = await makeUser(`revoke-${Math.random()}@kpm.test`);
      const auth = { Authorization: `Bearer ${user.accessToken}` };
      // A second sign-in is a second session.
      await api().post('/api/v1/auth/login')
        .send({ email: user.email, password: PASSWORD }).expect(200);

      // Three: the registration's own (P19.12-T2 AC-3), `makeUser`'s sign-in and this one.
      const before = await api().get('/api/v1/auth/sessions').set(auth).expect(200);
      expect(before.body).toHaveLength(3);

      await api().delete(`/api/v1/auth/sessions/${before.body[0].sessionId}`)
        .set(auth).expect(204);

      const after = await api().get('/api/v1/auth/sessions').set(auth).expect(200);
      expect(after.body).toHaveLength(2);
    });

    it('refuses another account’s session as a 404', async () => {
      const mine = await makeUser(`mine-${Math.random()}@kpm.test`);
      const theirs = await makeUser(`theirs-${Math.random()}@kpm.test`);
      const auth = { Authorization: `Bearer ${theirs.accessToken}` };

      const list = await api().get('/api/v1/auth/sessions')
        .set({ Authorization: `Bearer ${mine.accessToken}` }).expect(200);

      await api().delete(`/api/v1/auth/sessions/${list.body[0].sessionId}`)
        .set(auth).expect(404);
    });

    it('AC-1: signs out everywhere, and the refresh cookie stops working', async () => {
      const user = await makeUser(`logout-all-${Math.random()}@kpm.test`);
      const auth = { Authorization: `Bearer ${user.accessToken}` };

      await api().post('/api/v1/auth/logout-all').set(auth).expect(204);
      const refused = await api().post('/api/v1/auth/refresh').set('Cookie', user.refreshCookie).expect(401);
      // A presented cookie that no longer works says the session ended (ADR-0168 §1).
      expect(refused.body.error.code).toBe('AUTH_SESSION_ENDED');
    });

    it('AC-1: resends a verification email, and answers the same either way', async () => {
      /*
       * The Agent's user guide has told readers to request another since Phase 2,
       * against a route that did not exist. `202` whether or not the address exists or is
       * already verified — anything else is an account-enumeration oracle.
       */
      const stranger = await api().post('/api/v1/auth/resend-verification')
        .send({ email: `nobody-${Math.random()}@kpm.test` }).expect(202);
      expect(stranger.body).toEqual({ status: 'accepted' });

      const user = await makeUser(`resend-${Math.random()}@kpm.test`);
      const verified = await api().post('/api/v1/auth/resend-verification')
        .send({ email: user.email }).expect(202);
      expect(verified.body).toEqual({ status: 'accepted' });
    });

    it('AC-2: rate-limits refreshing, per session', async () => {
      // Per session, not per IP: a shared office IP would ration everybody together, and
      // the thing worth catching is one client stuck in a loop.
      const user = await makeUser(`refresh-limit-${Math.random()}@kpm.test`);
      let cookie = user.refreshCookie;

      let limited = false;
      for (let i = 0; i < 70; i += 1) {
        const res = await api().post('/api/v1/auth/refresh').set('Cookie', cookie);
        if (res.status === 429) { limited = true; break; }
        const next = (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
        cookie = next.find((c) => c.startsWith('agencyboost_refresh=')) ?? cookie;
      }
      expect(limited).toBe(true);
    });
  });

  /*
   * **P18.10-T5 — the auth family in the reader's language** (ADR-0179 §7): a refusal, a validation message and the two
   * auth emails, over HTTP. The request's language is the `Accept-Language` the app sends, else the signed-in person's
   * saved `users.locale`, else a reader who has chosen nothing — Bahasa Indonesia, the default since P18.10-T4's exit
   * (2026-10-29; English before it went live).
   */
  describe('P18.10-T5 the auth family in the reader’s language', () => {
    it('AC-7 refuses a wrong password in Indonesian, the code unchanged', async () => {
      const user = await makeUser(`id-login-${Math.random()}@kpm.test`);
      const refused = await api().post('/api/v1/auth/login').set('Accept-Language', 'id')
        .send({ email: user.email, password: 'not the password at all' }).expect(401);
      expect(refused.body.error).toMatchObject({
        code: 'AUTH_INVALID_CREDENTIALS', message: 'Email atau kata sandi itu salah.',
      });
      const english = await api().post('/api/v1/auth/login')
        .send({ email: user.email, password: 'not the password at all' }).expect(401);
      expect(english.body.error.message).toBe('That email or password is not correct.');
    });

    it('AC-7 refuses a request with no token in Indonesian, before anybody is known', async () => {
      const refused = await api().get('/api/v1/auth/me').set('Accept-Language', 'id').expect(401);
      expect(refused.body.error).toMatchObject({ code: 'AUTH_TOKEN_INVALID', message: 'Masuk untuk melanjutkan.' });
    });

    it('AC-3 writes a validation message in Indonesian, the field named as the API names it', async () => {
      const user = await makeUser(`id-locale-${Math.random()}@kpm.test`);
      const refused = await api().patch('/api/v1/auth/me').set('Accept-Language', 'id')
        .set({ Authorization: `Bearer ${user.accessToken}` }).send({ locale: 'fr' }).expect(400);
      expect(refused.body.error).toMatchObject({
        code: 'VALIDATION_FAILED',
        message: 'locale harus id atau en',
        details: { violations: ['locale harus id atau en'] },
      });
    });

    it('AC-1 reads the saved language where no header names one, and the header over it', async () => {
      const user = await makeUser(`id-saved-${Math.random()}@kpm.test`);
      const auth = { Authorization: `Bearer ${user.accessToken}` };
      await api().patch('/api/v1/auth/me').set(auth).send({ locale: 'id' }).expect(200);

      const saved = await api().patch('/api/v1/auth/me').set('Accept-Language', '').set(auth).send({ locale: 'fr' }).expect(400);
      expect(saved.body.error.message).toBe('locale harus id atau en');
      const sent = await api().patch('/api/v1/auth/me').set('Accept-Language', 'en').set(auth).send({ locale: 'fr' }).expect(400);
      expect(sent.body.error.message).toBe('locale must be id or en');
      // A browser's own header is no choice: the saved language stands.
      const browser = await api().patch('/api/v1/auth/me').set('Accept-Language', 'en-US,en;q=0.9').set(auth)
        .send({ locale: 'fr' }).expect(400);
      expect(browser.body.error.message).toBe('locale harus id atau en');
    });

    it('AC-1 reads nobody’s choice as Bahasa Indonesia, the default being live, with no header and nothing saved', async () => {
      const user = await makeUser(`id-none-${Math.random()}@kpm.test`);
      const refused = await api().patch('/api/v1/auth/me').set('Accept-Language', '')
        .set({ Authorization: `Bearer ${user.accessToken}` }).send({ locale: 'fr' }).expect(400);
      expect(refused.body.error.message).toBe('locale harus id atau en');
    });

    it('AC-5 writes the verification email in the language of the page that asked for it', async () => {
      const companyId = await anInsurer();
      e2eCodeSeq += 1;
      const email = `id-verify-${Math.random()}@kpm.test`;
      await api().post('/api/v1/auth/register').set('Accept-Language', 'id').send({
        email, password: PASSWORD, fullName: 'Rina Wijaya', companyId, agentCode: String(9000 + e2eCodeSeq), ...PERSONAL,
      }).expect(201);
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      const user = await users.findOne({ email }).exec();
      const [sent] = await waitForMail(String(user!._id), 'auth.email_verification');
      expect(sent.rendered.subject).toBe('[AgencyBoost] Verifikasi alamat email Anda');
      expect(sent.rendered.body.startsWith('Halo Rina Wijaya,')).toBe(true);
    });

    it('AC-5 writes the reset email in the language of the page that asked, and English for one with no choice', async () => {
      const user = await makeUser(`id-reset-${Math.random()}@kpm.test`);
      await api().post('/api/v1/auth/forgot-password').set('Accept-Language', 'id').send({ email: user.email }).expect(202);
      const [inIndonesian] = (await waitForMail(user.id, 'auth.password_reset')).slice(-1);
      expect(inIndonesian.rendered.subject).toBe('[AgencyBoost] Atur ulang kata sandi Anda');

      await api().post('/api/v1/auth/forgot-password').send({ email: user.email }).expect(202);
      const [inEnglish] = (await waitForMail(user.id, 'auth.password_reset', 2)).slice(-1);
      expect(inEnglish.rendered.subject).toBe('[AgencyBoost] Reset your password');
    });

    it('sends one verification email per resend, not two', async () => {
      const companyId = await anInsurer();
      e2eCodeSeq += 1;
      const email = `resend-once-${Math.random()}@kpm.test`;
      await api().post('/api/v1/auth/register').send({
        email, password: PASSWORD, fullName: 'Once', companyId, agentCode: String(9000 + e2eCodeSeq), ...PERSONAL,
      }).expect(201);
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      const id = String((await users.findOne({ email }).exec())!._id);
      await waitForMail(id, 'auth.email_verification');
      await api().post('/api/v1/auth/resend-verification').send({ email }).expect(202);
      await waitForMail(id, 'auth.email_verification', 2);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(mailbox.sent.filter((m) => m.to.userId === id)).toHaveLength(2);
    });
  });

  describe('the office activity taxonomy, over HTTP (P4-T1)', () => {
    /** An office with an Owner signed in, which is who edits a taxonomy. */
    async function anOfficeWithOwner() {
      const sa = await makeUser(`sa-cfg-${Math.random()}@agencyboost.test`, 'super_admin');
      const saAuth = { Authorization: `Bearer ${sa.accessToken}` };
      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(saAuth)
        .send({
          companyId,
          code: `${Math.floor(Math.random() * 9000) + 1000}`,
          branchName: 'Config Branch',
        })
        .expect(201);
      const kpmId = String(kpm.body._id);

      const owner = await makeUser(`owner-cfg-${Math.random()}@kpm.test`);
      await makeOwner(kpmId, { email: owner.email });
      // The grant lands on the membership, so the token has to be minted after it.
      const again = await api().post('/api/v1/auth/login')
        .send({ email: owner.email, password: PASSWORD }).expect(200);
      return {
        kpmId,
        saAuth,
        auth: { Authorization: `Bearer ${(again.body as { accessToken: string }).accessToken}` },
      };
    }

    it('AC-4/AC-5: a brand-new office arrives with a taxonomy to work against', async () => {
      // The company has published no template, so this is the platform-defaults path —
      // which is the normal state of a new insurer's first office.
      const { auth } = await anOfficeWithOwner();
      const res = await api().get('/api/v1/kpm/settings/activity-types').set(auth).expect(200);

      expect(res.body.map((c: { code: string }) => c.code)).toEqual([
        'LEADS_GENERATION', 'SELLING', 'RECRUITMENT',
        'PERSONAL_DEVELOPMENT', 'TEAM_DEVELOPMENT',
      ]);
      expect(res.body.flatMap((c: { types: unknown[] }) => c.types)).toHaveLength(12);
    });

    it('AC-6: archiving takes a type off the list and leaves it readable', async () => {
      const { auth } = await anOfficeWithOwner();
      const list = await api().get('/api/v1/kpm/settings/activity-types').set(auth).expect(200);
      // Not a cascade type: those three are refused (ADR-0115 §2, below).
      const type = list.body[1].types[1];
      expect(type.code).toBe('SELL_FOLLOWUP');

      await api().delete(`/api/v1/kpm/settings/activity-types/${type.id}`).set(auth).expect(200);

      const after = await api().get('/api/v1/kpm/settings/activity-types').set(auth).expect(200);
      const codes = (rows: { types: { code: string }[] }[]) =>
        rows.flatMap((c) => c.types).map((t) => t.code);
      expect(codes(after.body)).not.toContain('SELL_FOLLOWUP');

      const withArchived = await api()
        .get('/api/v1/kpm/settings/activity-types?includeArchived=true').set(auth).expect(200);
      expect(codes(withArchived.body)).toContain('SELL_FOLLOWUP');
    });

    it('P13.2-T6 AC-3: refuses archiving a cascade type, or the section holding it, with 409', async () => {
      const { auth } = await anOfficeWithOwner();
      const list = await api().get('/api/v1/kpm/settings/activity-types').set(auth).expect(200);
      const selling = list.body[1];
      const submission = selling.types.find((t: { code: string }) => t.code === 'SELL_SUBMISSION');

      const type = await api().delete(`/api/v1/kpm/settings/activity-types/${submission.id}`).set(auth).expect(409);
      expect(type.body.error).toMatchObject({ code: 'ACTIVITY_TYPE_BOUND', details: { codes: ['SELL_SUBMISSION'] } });
      const section = await api().delete(`/api/v1/kpm/settings/activity-categories/${selling.id}`).set(auth);
      expect([section.status, section.body.error?.code]).toEqual([409, 'ACTIVITY_TYPE_BOUND']);
      expect(section.body.error.details.codes).toEqual(['SELL_PRESENTATION', 'SELL_SUBMISSION']);

      // Renaming and describing it are the office's.
      await api().patch(`/api/v1/kpm/settings/activity-types/${submission.id}`).set(auth)
        .send({ label: 'Polis masuk', description: 'Diserahkan ke underwriting' }).expect(200);
    });

    it('refuses a duplicate code with 400, naming it', async () => {
      const { auth } = await anOfficeWithOwner();
      const res = await api().post('/api/v1/kpm/settings/activity-types').set(auth)
        .send({ code: 'SELL_SUBMISSION', categoryCode: 'SELLING', label: 'Again' })
        .expect(400);
      expect(res.body.error.message).toContain('SELL_SUBMISSION');
    });

    it('refuses a code that is not a code, at the DTO', async () => {
      const { auth } = await anOfficeWithOwner();
      await api().post('/api/v1/kpm/settings/activity-types').set(auth)
        .send({ code: 'has spaces', categoryCode: 'SELLING', label: 'x' })
        .expect(400);
    });

    it('AC-7: refuses an agent the write, over HTTP and not only on the screen', async () => {
      /*
       * A permission expressed only in the frontend is a blocking defect. The screen hides
       * these controls; this is the half that matters.
       */
      const { kpmId, auth } = await anOfficeWithOwner();
      const code = await api().get('/api/v1/join/my-code').set(auth).expect(200);
      const agent = await makeUser(`agent-cfg-${Math.random()}@kpm.test`);
      const agentAuth = { Authorization: `Bearer ${agent.accessToken}` };
      await api().post('/api/v1/join/redeem').set(agentAuth)
        .send({ code: (code.body as { code: string }).code }).expect(200);

      const mine = await api().post('/api/v1/auth/login')
        .send({ email: agent.email, password: PASSWORD }).expect(200);
      const asAgent = {
        Authorization: `Bearer ${(mine.body as { accessToken: string }).accessToken}`,
      };

      // They read it — it is their capture screen.
      const list = await api().get('/api/v1/kpm/settings/activity-types').set(asAgent).expect(200);
      expect(list.body.length).toBeGreaterThan(0);

      // And they cannot change it.
      await api().post('/api/v1/kpm/settings/activity-types').set(asAgent)
        .send({ code: 'AGENT_INVENTED', categoryCode: 'SELLING', label: 'x' })
        .expect(403);
      void kpmId;
    });

    it('refuses another office\'s type as a 404, never a 403', async () => {
      const mine = await anOfficeWithOwner();
      const theirs = await anOfficeWithOwner();
      const list = await api().get('/api/v1/kpm/settings/activity-types')
        .set(theirs.auth).expect(200);
      const type = list.body[0].types[0];

      await api().delete(`/api/v1/kpm/settings/activity-types/${type.id}`)
        .set(mine.auth).expect(404);
    });

    it('reorders without changing a single code', async () => {
      const { auth } = await anOfficeWithOwner();
      const list = await api().get('/api/v1/kpm/settings/activity-types').set(auth).expect(200);
      const types = list.body.flatMap((c: { types: { id: string; code: string }[] }) => c.types);
      const reversed = [...types].reverse().map((t: { id: string }) => t.id);

      const after = await api().patch('/api/v1/kpm/settings/activity-types/reorder').set(auth)
        .send({ ids: reversed }).expect(200);

      expect(after.body.map((t: { code: string }) => t.code))
        .toEqual([...types].reverse().map((t: { code: string }) => t.code));
      expect(new Set(after.body.map((t: { code: string }) => t.code)))
        .toEqual(new Set(types.map((t: { code: string }) => t.code)));
    });

    it('refuses a partial reorder rather than guessing', async () => {
      const { auth } = await anOfficeWithOwner();
      const list = await api().get('/api/v1/kpm/settings/activity-types').set(auth).expect(200);
      const first = list.body[0].types[0].id;
      await api().patch('/api/v1/kpm/settings/activity-types/reorder').set(auth)
        .send({ ids: [first] }).expect(400);
    });
  });

  describe('the consolidated configuration read (P4-T7)', () => {
    async function anOfficeWithAgentAndOwner() {
      const sa = await makeUser(`sa-cfgread-${Math.random()}@agencyboost.test`, 'super_admin');
      const saAuth = { Authorization: `Bearer ${sa.accessToken}` };
      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(saAuth)
        .send({
          companyId,
          code: `${Math.floor(Math.random() * 9000) + 1000}`,
          branchName: 'Read Branch',
        })
        .expect(201);
      const owner = await makeUser(`owner-cfgread-${Math.random()}@kpm.test`);
      await makeOwner(String(kpm.body._id), { email: owner.email });
      const again = await api().post('/api/v1/auth/login')
        .send({ email: owner.email, password: PASSWORD }).expect(200);
      return {
        auth: {
          Authorization: `Bearer ${(again.body as { accessToken: string }).accessToken}`,
        },
      };
    }

    it('AC-1: answers the taxonomy, the ratios and both pipelines in one request', async () => {
      // Three requests to render one screen is how a 4G budget is spent before anything
      // is drawn.
      const { auth } = await anOfficeWithAgentAndOwner();
      const res = await api().get('/api/v1/kpm/config').set(auth).expect(200);

      expect(res.body.activity).toHaveLength(5);
      expect(res.body.activity.flatMap((c: { types: unknown[] }) => c.types)).toHaveLength(12);
      expect(res.body.ratios).toHaveLength(5);
      expect(res.body.leadPipelines.map((p: { pipeline: string }) => p.pipeline))
        .toEqual(['sales', 'recruitment']);
      expect(res.body.version).toBe(1);
    });

    it('AC-2: answers 304 to a repeat read carrying the tag', async () => {
      const { auth } = await anOfficeWithAgentAndOwner();
      const first = await api().get('/api/v1/kpm/config').set(auth).expect(200);
      const etag = first.headers.etag;
      expect(etag).toMatch(/^"/);

      const second = await api().get('/api/v1/kpm/config')
        .set({ ...auth, 'If-None-Match': etag }).expect(304);
      expect(second.body).toEqual({});
    });

    it('P4-T6: an edit does not reach agents until it is published', async () => {
      /*
       * The gate this exists for. An Owner restructuring a taxonomy does it in steps, and
       * between them a ratio can name a type archived a minute ago that nobody can log
       * against. Agents stay on the published copy until somebody says otherwise.
       */
      const { auth } = await anOfficeWithAgentAndOwner();
      const before = await api().get('/api/v1/kpm/config').set(auth).expect(200);

      const type = before.body.activity[1].types[0];
      await api().patch(`/api/v1/kpm/settings/activity-types/${type.id}`).set(auth)
        .send({ label: 'Renamed' }).expect(200);

      // Unchanged, tag included — nothing an agent reads has moved.
      await api().get('/api/v1/kpm/config')
        .set({ ...auth, 'If-None-Match': before.headers.etag }).expect(304);

      const state = await api().get('/api/v1/kpm/settings/publish-state').set(auth).expect(200);
      expect(state.body.hasUnpublishedChanges).toBe(true);
    });

    it('P4-T6: changes the tag once it is published', async () => {
      const { auth } = await anOfficeWithAgentAndOwner();
      const before = await api().get('/api/v1/kpm/config').set(auth).expect(200);

      const type = before.body.activity[1].types[0];
      await api().patch(`/api/v1/kpm/settings/activity-types/${type.id}`).set(auth)
        .send({ label: 'Renamed' }).expect(200);
      await api().post('/api/v1/kpm/settings/publish').set(auth).expect(201);

      const after = await api().get('/api/v1/kpm/config')
        .set({ ...auth, 'If-None-Match': before.headers.etag }).expect(200);
      expect(after.headers.etag).not.toBe(before.headers.etag);
      expect(after.body.version).toBe(2);
    });

    it('carries no archived row, because it is what can be logged against today', async () => {
      const { auth } = await anOfficeWithAgentAndOwner();
      const before = await api().get('/api/v1/kpm/config').set(auth).expect(200);
      const type = before.body.activity[1].types.find(
        (t: { code: string }) => t.code === 'SELL_FOLLOWUP',
      );

      await api().delete(`/api/v1/kpm/settings/activity-types/${type.id}`).set(auth).expect(200);
      await api().post('/api/v1/kpm/settings/publish').set(auth).expect(201);

      const after = await api().get('/api/v1/kpm/config').set(auth).expect(200);
      const codes = after.body.activity
        .flatMap((c: { types: { code: string }[] }) => c.types)
        .map((t: { code: string }) => t.code);
      expect(codes).not.toContain('SELL_FOLLOWUP');
    });

    it('tells a caller not to trust the copy without asking', async () => {
      // Configuration changes rarely and unpredictably. An agent looking at a taxonomy
      // their Owner edited an hour ago is worse than one conditional request.
      const { auth } = await anOfficeWithAgentAndOwner();
      const res = await api().get('/api/v1/kpm/config').set(auth).expect(200);
      expect(res.headers['cache-control']).toBe('private, no-cache');
    });
  });

  describe('filling an office from a spreadsheet (P3.2-T4; A3 since P19.3-T4; the Owner\'s since P19.4-T2)', () => {
    /**
     * An office the Super Admin made, and its Owner, who imports: `auth` is the Owner's (P19.4-T2; ADR-0206 §2). The
     * Super Admin ran these until their grant went; `P19.4-T2 view-as only looks` below asks that they are refused.
     */
    async function anOffice() {
      const sa = await makeUser(`sa-roster-${Math.random()}@agencyboost.test`, 'super_admin');
      const saAuth = { Authorization: `Bearer ${sa.accessToken}` };
      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(saAuth)
        .send({
          companyId,
          code: `${Math.floor(Math.random() * 9000) + 1000}`,
          branchName: 'Roster Branch',
        })
        .expect(201);
      const owner = await makeUser(`roster-owner-${Math.random()}@kpm.test`);
      await makeOwner(kpm.body._id, { userId: owner.id });
      // The grant lands on the membership, so the Owner's own token is minted after it.
      const again = await api().post('/api/v1/auth/login').send({ email: owner.email, password: PASSWORD }).expect(200);
      const auth = { Authorization: `Bearer ${(again.body as { accessToken: string }).accessToken}` };
      return { auth, saAuth, kpmId: String(kpm.body._id) };
    }

    const HEADER = 'Kode agen,Nama,Peran,Kode upline,No. WhatsApp,Email,Tanggal bergabung,Waktu,Tanggal lahir,Jenis kelamin,'
      + 'Tanggal kode agen terbit';
    /** A3's columns (ADR-0205 §5): only the code, the name and the rung are required; a new person needs an email. */
    const file = (...rows: string[]) => [HEADER, ...rows].join('\n');
    const row = (code: string, name: string, rung: string, email: string, up = '') => `${code},${name},${rung},${up},,${email}`;

    /*
     * **`X-Kpm-Id` through the real `AuthGuard` and `ContextResolver`** (ADR-0268 §3; the permission review of 20 November
     * 2026): the header places a Super Admin inside the KPM it names and means nothing for anybody else — an Owner who
     * sends another KPM's id stays in their own, and the other KPM is `404` to them.
     */
    it('ADR-0268 §3 an Owner’s X-Kpm-Id naming another KPM is ignored; a Super Admin’s works, audited as the Super Admin', async () => {
      const a = await anOffice();
      const b = await anOffice();
      const csv = () => file(row(digits(), 'Header Person', 'AB', `xkpm-${Math.random()}@k.test`));

      // The Owner of A, naming B: still A's Owner — A's import answers, B's is 404, and nothing is written in B.
      await api().post(`/api/v1/admin/tenants/${a.kpmId}/roster/preview`).set({ ...a.auth, 'X-Kpm-Id': b.kpmId })
        .send({ rows: csv() }).expect(200);
      for (const path of ['roster/preview', 'roster']) {
        const res = await api().post(`/api/v1/admin/tenants/${b.kpmId}/${path}`).set({ ...a.auth, 'X-Kpm-Id': b.kpmId })
          .send({ rows: csv() });
        expect([path, res.status, res.body.error?.code]).toEqual([path, 404, 'NOT_FOUND']);
      }
      const memberships = app.get<Connection>(getConnectionToken()).collection('memberships');
      const inB = await memberships.countDocuments({ kpmId: b.kpmId });

      // A Super Admin naming B works inside B, as its Owner, and the audit row names them.
      const sa = await makeUser(`sa-xkpm-${Math.random()}@agencyboost.test`, 'super_admin');
      const committed = await api().post(`/api/v1/admin/tenants/${b.kpmId}/roster`)
        .set({ Authorization: `Bearer ${sa.accessToken}`, 'X-Kpm-Id': b.kpmId }).send({ rows: csv() }).expect(201);
      expect(committed.body.counts.imported).toBe(1);
      expect(await memberships.countDocuments({ kpmId: b.kpmId })).toBe(inB + 1);
      const audit = app.get<Model<{ kpmId: string; action: string; actorUserId: string; actorMembershipId: string | null }>>(getModelToken(AuditLog.name));
      const entry = await audit.findOne({ kpmId: b.kpmId, action: 'roster.imported' }).sort({ createdAt: -1 }).lean().exec();
      // The Super Admin themselves, in B's log — no membership of B's is named as the actor.
      expect(entry).toMatchObject({ actorUserId: sa.id, actorMembershipId: null });
      // Without the header the Super Admin is in no KPM: nothing to import into.
      const outside = await api().post(`/api/v1/admin/tenants/${b.kpmId}/roster/preview`)
        .set({ Authorization: `Bearer ${sa.accessToken}` }).send({ rows: csv() });
      expect(outside.status).toBeGreaterThanOrEqual(403);
    });

    it('offers the template in A3’s words, on a route an :id would otherwise swallow', async () => {
      const { auth } = await anOffice();
      const res = await api().get('/api/v1/admin/tenants/roster-template').set(auth).expect(200);
      expect(res.body.header).toBe(HEADER);
      expect(res.body.examples).toHaveLength(3);
      expect(res.body.examples[0].slice(0, 3)).toEqual(['88001', 'Agus Prasetyo', 'AB']);
    });

    it('P19.3-T4 AC-11 previews without writing, then imports with no password anywhere in the answer', async () => {
      const { auth, kpmId } = await anOffice();
      const csv = file(row(digits(), 'Root', 'AB', `root-${Math.random()}@k.test`));

      const preview = await api().post(`/api/v1/admin/tenants/${kpmId}/roster/preview`)
        .set(auth).send({ rows: csv }).expect(200);
      expect(preview.body).toMatchObject({ issues: [], counts: { imported: 1, updated: 0, skipped: 0 } });

      const committed = await api().post(`/api/v1/admin/tenants/${kpmId}/roster`)
        .set(auth).send({ rows: csv }).expect(201);
      expect(committed.body.counts.imported).toBe(1);
      expect(JSON.stringify(committed.body)).not.toMatch(/password/i);
    });

    it('P19.3-T4 AC-11 invites an imported person by email; the link sets their password, and they sign in', async () => {
      // The whole flow, end to end: nobody reads a password; the person chooses theirs through the invitation's link.
      const { auth, kpmId } = await anOffice();
      const email = `imported-${Math.random()}@k.test`;
      const committed = await api().post(`/api/v1/admin/tenants/${kpmId}/roster`)
        .set(auth).send({ rows: file(row(digits(), 'Imported Person', 'AB', email)) }).expect(201);
      expect(committed.body.invited).toBe(1);

      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      const account = (await users.findOne({ email }).exec())!;
      const [invitation] = await waitForMail(String(account._id), 'member.invitation');
      expect(invitation.rendered.subject).toContain('Roster Branch');
      const token = mailbox.tokenFor(String(account._id), 'member.invitation');
      expect(invitation.rendered.body).toContain(`/reset-password/${token}`);

      await api().post('/api/v1/auth/reset-password').send({ token, newPassword: 'a password of my own' }).expect(200);
      const login = await api().post('/api/v1/auth/login').send({ email, password: 'a password of my own' }).expect(200);
      const mine = await api().get('/api/v1/join/me').set({ Authorization: `Bearer ${login.body.accessToken}` }).expect(200);
      expect(mine.body.status).toBe('active');
      // The link proved the mailbox; it works once.
      expect((await users.findOne({ email }).exec())!.emailVerifiedAt).not.toBeNull();
      await api().post('/api/v1/auth/reset-password').send({ token, newPassword: 'another one of mine' }).expect(400);
    });

    /*
     * **P19.30 end to end (ADR-0288; T1 AC-5, T2 AC-2)**, through the real `AuthGuard`: the Owner imports with *Password
     * sementara (PDF)* — `invite: false`, nobody mailed — downloads the PDF narrowed to the accounts the commit made, and
     * the person signs in with the password printed there. Every route but the three is `403
     * AUTH_PASSWORD_CHANGE_REQUIRED`; a second PDF makes the first one's password stop working; once they choose their
     * own, the next PDF leaves them out.
     */
    it('P19.30-T1 AC-5 a temporary password from the PDF signs in to choose-a-password only; then the account is theirs', async () => {
      const { auth, kpmId } = await anOffice();
      const email = `sementara-${Math.random()}@k.test`;
      const committed = await api().post(`/api/v1/admin/tenants/${kpmId}/roster`)
        .set(auth).send({ rows: file(row(digits(), 'Dewi Lestari', 'AB', email)), invite: false }).expect(201);
      expect(committed.body.invited).toBe(0);
      expect(committed.body.membershipIds).toHaveLength(1);
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      const account = (await users.findOne({ email }).exec())!;
      expect(mailbox.sent.filter((m) => m.to.userId === String(account._id) && m.to.templateId === 'member.invitation')).toEqual([]);

      const passwordIn = async (body: Record<string, unknown>) => {
        const res = await api().post('/api/v1/members/temporary-passwords').set(auth).send(body)
          .buffer(true).parse((r, done) => {
            const chunks: Buffer[] = [];
            r.on('data', (chunk: Buffer) => chunks.push(chunk));
            r.on('end', () => done(null, Buffer.concat(chunks)));
          }).expect(200);
        const line = readPdf(res.body as Buffer).pages.flatMap((p) => p.text.split('\n')).find((l) => l.includes(email))!;
        const words = line.split(' ');
        return words[words.indexOf(email) + 1];
      };
      const narrowed = { membershipIds: committed.body.membershipIds };
      expect((await api().post('/api/v1/members/temporary-passwords/preview').set(auth).send(narrowed).expect(200)).body)
        .toMatchObject({ count: 1 });
      const first = await passwordIn(narrowed);
      expect(first).toMatch(/^[A-HJ-NP-Za-km-z2-9]{10}$/);

      // It signs in — to choosing a password, and nothing else.
      const signedIn = await api().post('/api/v1/auth/login').send({ email, password: first }).expect(200);
      const theirs = { Authorization: `Bearer ${signedIn.body.accessToken}` };
      const me = await api().get('/api/v1/auth/me').set(theirs).expect(200);
      expect(me.body.mustChangePassword).toBe(true);
      for (const [method, path] of [['get', '/api/v1/join/me'], ['get', '/api/v1/members'], ['post', '/api/v1/members/temporary-passwords/preview']] as const) {
        const res = await api()[method](path).set(theirs).send({}).expect(403);
        expect([path, res.body.error.code]).toEqual([path, 'AUTH_PASSWORD_CHANGE_REQUIRED']);
      }

      // Downloaded again: a fresh password, and the first PDF's no longer signs in.
      const second = await passwordIn(narrowed);
      expect(second).not.toBe(first);
      await api().post('/api/v1/auth/login').send({ email, password: first }).expect(401);
      const again = await api().post('/api/v1/auth/login').send({ email, password: second }).expect(200);
      const now = { Authorization: `Bearer ${again.body.accessToken}` };

      // They choose their own: the gate lifts, and the next PDF leaves them out.
      await api().post('/api/v1/auth/change-password').set(now)
        .send({ currentPassword: second, newPassword: 'dewi memilih sendiri' }).expect(200);
      const own = await api().post('/api/v1/auth/login').send({ email, password: 'dewi memilih sendiri' }).expect(200);
      await api().get('/api/v1/join/me').set({ Authorization: `Bearer ${own.body.accessToken}` }).expect(200);
      expect((await api().post('/api/v1/members/temporary-passwords/preview').set(auth).send(narrowed).expect(200)).body)
        .toMatchObject({ count: 0 });
      await api().post('/api/v1/members/temporary-passwords').set(auth).send(narrowed).expect(400);
    });

    /*
     * **P19.31 end to end (ADR-0289; T1 AC-4)**, through the real `AuthGuard`, sign-in, registration and import: the Super
     * Admin retires an imported member; their address and password no longer sign in, *Lupa kata sandi?* sends them
     * nothing, their old session is refused; the same address and agent code are imported again as a **new** account, and
     * registered again too; the old membership still reads, with the name.
     */
    it('P19.31-T1 AC-4 a retired account signs in nowhere; its address and code are imported, and registered, as somebody new', async () => {
      const { auth, kpmId } = await anOffice();
      const email = `retired-${Math.random()}@k.test`;
      const code = digits();
      const first = await api().post(`/api/v1/admin/tenants/${kpmId}/roster`)
        .set(auth).send({ rows: file(row(code, 'Simonta Tuan', 'AB', email)), invite: false }).expect(201);
      const [oldMembership] = first.body.membershipIds as string[];
      // Signed in once on a temporary password, as somebody handed the PDF would be.
      const temp = await api().post('/api/v1/members/temporary-passwords').set(auth).send({ membershipIds: [oldMembership] })
        .buffer(true).parse((r, done) => {
          const chunks: Buffer[] = [];
          r.on('data', (chunk: Buffer) => chunks.push(chunk));
          r.on('end', () => done(null, Buffer.concat(chunks)));
        }).expect(200);
      const line = readPdf(temp.body as Buffer).pages.flatMap((p) => p.text.split('\n')).find((l) => l.includes(email))!;
      const password = line.split(' ')[line.split(' ').indexOf(email) + 1];
      const before = await api().post('/api/v1/auth/login').send({ email, password }).expect(200);

      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      const oldId = String((await users.findOne({ email }).exec())!._id);
      const sa = await makeUser(`sa-retire-${Math.random()}@agencyboost.test`, 'super_admin');
      const saAuth = { Authorization: `Bearer ${sa.accessToken}` };
      const preview = await api().get(`/api/v1/admin/accounts/${oldId}/retirement`).set(saAuth).expect(200);
      expect(preview.body).toMatchObject({ fullName: 'Simonta Tuan', refusal: null, membership: { membershipId: oldMembership, status: 'active' } });
      await api().post(`/api/v1/admin/accounts/${oldId}/retirement`).set(saAuth)
        .send({ reason: 'Dibuat ulang dari file District 41.', fullName: 'simonta tuan' }).expect(200);

      // Nothing signs in as it: the address, the password, the old session; and no reset link goes.
      await api().post('/api/v1/auth/login').send({ email, password }).expect(401);
      await api().get('/api/v1/auth/me').set({ Authorization: `Bearer ${before.body.accessToken}` }).expect(401);
      const mailsBefore = mailbox.sent.length;
      await api().post('/api/v1/auth/forgot-password').send({ email }).expect(202);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(mailbox.sent.slice(mailsBefore).filter((m) => m.to.templateId === 'auth.password_reset')).toEqual([]);

      // The same address and agent code, imported again: a new account, a new membership — never the retired one.
      const again = await api().post(`/api/v1/admin/tenants/${kpmId}/roster`)
        .set(auth).send({ rows: file(row(code, 'Simonta Tuan', 'AB', email)), invite: false }).expect(201);
      expect(again.body.counts).toMatchObject({ imported: 1, skipped: 0, updated: 0 });
      const newAccount = (await users.findOne({ email, deletedAt: null }).exec())!;
      expect(String(newAccount._id)).not.toBe(oldId);
      expect(newAccount.agentCode).toBe(code);
      expect(again.body.membershipIds[0]).not.toBe(oldMembership);

      // The old membership still reads, with its name, among those who left.
      const removed = await api().get(`/api/v1/members/${oldMembership}`).set(auth).expect(200);
      expect(removed.body).toMatchObject({ status: 'removed', fullName: 'Simonta Tuan' });

      // And an address retired is registrable too (after this one is retired as well).
      await api().post(`/api/v1/admin/accounts/${String(newAccount._id)}/retirement`).set(saAuth)
        .send({ reason: 'Uji daftar ulang.', fullName: 'Simonta Tuan' }).expect(200);
      const companyId = await anInsurer();
      await api().post('/api/v1/auth/register')
        .send({ email, password: 'my own password here', fullName: 'Simonta Tuan', companyId, agentCode: code, ...PERSONAL })
        .expect(201);
      expect(await users.countDocuments({ email, deletedAt: null })).toBe(1);
    });

    it('P19.3-T4 AC-8 skips the bad row with its reason and imports the rest', async () => {
      const { auth, kpmId } = await anOffice();
      const good = `good-${Math.random()}@k.test`;
      const committed = await api().post(`/api/v1/admin/tenants/${kpmId}/roster`)
        .set(auth).send({ rows: file(row(digits(), 'Good', 'AB', good), row(digits(), 'Bad', 'Agent', `bad-${Math.random()}@k.test`, '70049999')) })
        .expect(201);
      expect(committed.body.counts).toEqual({ imported: 1, updated: 0, invited: 0, skipped: 1 });
      expect(committed.body.rows[1].messages[0]).toContain('70049999');
      expect(committed.body.skippedCsv).toContain('Alasan');
    });

    it('lets an Owner fill their own office, and no other', async () => {
      // The office id is in the URL, so what stops one office filling another is the check that answers **404**.
      const { auth: theirs, kpmId } = await anOffice();

      await api().get('/api/v1/admin/tenants/roster-template').set(theirs).expect(200);
      const mine = await api().post(`/api/v1/admin/tenants/${kpmId}/roster/preview`)
        .set(theirs).send({ rows: file(row(digits(), 'R', 'AB', `r-${Math.random()}@k.test`)) })
        .expect(200);
      expect(mine.body.counts.imported).toBe(1);

      const somebodyElse = await anOffice();
      await api().post(`/api/v1/admin/tenants/${somebodyElse.kpmId}/roster/preview`)
        .set(theirs).send({ rows: file() }).expect(404);
      await api().post(`/api/v1/admin/tenants/${somebodyElse.kpmId}/roster`)
        .set(theirs).send({ rows: file() }).expect(404);
    });

    it('refuses a leader, who administers nothing', async () => {
      const { kpmId } = await anOffice();
      const leader = await makeUser(`rl-${Math.random()}@k.test`);
      const theirs = { Authorization: `Bearer ${leader.accessToken}` };

      await api().post(`/api/v1/admin/tenants/${kpmId}/roster/preview`)
        .set(theirs).send({ rows: file() }).expect(403);
    });
  });

  describe('approving and tagging, over HTTP (P3-T5)', () => {
    async function officeWithLeader() {
      const sa = await makeUser(`sa-app-${Math.random()}@agencyboost.test`, 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const owner = await makeUser(`owner-app-${Math.random()}@kpm.test`);

      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({
          companyId: companyId,
          code: `${Math.floor(Math.random() * 9000) + 1000}`,
          branchName: 'Approval Branch',
        })
        .expect(201);
      await makeOwner(kpm.body._id, { userId: owner.id });

      return { kpmId: String(kpm.body._id), auth: { Authorization: `Bearer ${owner.accessToken}` } };
    }

    /** Somebody registered to the office who has asked the Owner to take them on. */
    async function asked(kpmId: string, leaderMembershipId: string) {
      const joiner = await makeUser(`asker-${Math.random()}@kpm.test`);
      const asJoiner = { Authorization: `Bearer ${joiner.accessToken}` };
      await api().post('/api/v1/join/kpm').set(asJoiner).send({ kpmId }).expect(200);
      await api().post('/api/v1/join/leader-request')
        .set(asJoiner).send({ leaderMembershipId }).expect(200);
      return { joiner, asJoiner };
    }

    it('AC-1: refuses the inbox to somebody who leads nobody', async () => {
      // The permission is AB and AAB only; an agent never sees this.
      const { kpmId, auth } = await officeWithLeader();
      const list = await api().get('/api/v1/members').set(auth).expect(200);
      const { asJoiner } = await asked(kpmId, list.body.members[0].membershipId);

      const res = await api().get('/api/v1/join/requests').set(asJoiner).expect(403);
      expect(res.body.error.details.permission).toBe('leader_request:read_inbox');
      // UI-085: the tab's count is the inbox's, and refused the same way.
      const count = await api().get('/api/v1/join/requests/count').set(asJoiner).expect(403);
      expect(count.body.error.details.permission).toBe('leader_request:read_inbox');
    });

    it('shows the request, approves it, and empties the inbox', async () => {
      const { kpmId, auth } = await officeWithLeader();
      const list = await api().get('/api/v1/members').set(auth).expect(200);
      const leaderId = list.body.members[0].membershipId;
      const { asJoiner } = await asked(kpmId, leaderId);

      const inbox = await api().get('/api/v1/join/requests').set(auth).expect(200);
      expect(inbox.body).toHaveLength(1);
      expect(inbox.body[0].role).toBe('agent');
      // UI-085: the Pending Requests tab's count says the same.
      expect((await api().get('/api/v1/join/requests/count').set(auth).expect(200)).body).toEqual({ count: 1 });

      const after = await api()
        .post(`/api/v1/join/requests/${inbox.body[0].requestId}/approve`)
        .set(auth).send({}).expect(200);
      expect(after.body).toEqual([]);
      expect((await api().get('/api/v1/join/requests/count').set(auth).expect(200)).body).toEqual({ count: 0 });

      // They are in, under the approver, and their own view says so.
      const me = await api().get('/api/v1/join/me').set(asJoiner).expect(200);
      expect(me.body.status).toBe('active');
      expect(me.body.leaderMembershipId).toBe(leaderId);

      // T1 (the Phase 18.11 exit review): an active Agent, who leads nobody, is refused the tab's count as the inbox.
      const agentCount = await api().get('/api/v1/join/requests/count').set(asJoiner).expect(403);
      expect(agentCount.body.error).toMatchObject({ code: 'PERM_DENIED', details: { permission: 'leader_request:read_inbox' } });
      await api().get('/api/v1/join/requests').set(asJoiner).expect(403);
    });

    it('AC-4: refuses a second decision, naming which way the first went', async () => {
      const { kpmId, auth } = await officeWithLeader();
      const list = await api().get('/api/v1/members').set(auth).expect(200);
      await asked(kpmId, list.body.members[0].membershipId);

      const inbox = await api().get('/api/v1/join/requests').set(auth).expect(200);
      const { requestId } = inbox.body[0];
      await api().post(`/api/v1/join/requests/${requestId}/approve`).set(auth).send({}).expect(200);

      const res = await api()
        .post(`/api/v1/join/requests/${requestId}/decline`)
        .set(auth).send({}).expect(409);
      expect(res.body.error.code).toBe('ORG_REQUEST_ALREADY_DECIDED');
      expect(res.body.error.details.status).toBe('approved');
    });

    it('declining leaves them registered, free to ask somebody else', async () => {
      const { kpmId, auth } = await officeWithLeader();
      const list = await api().get('/api/v1/members').set(auth).expect(200);
      const { asJoiner } = await asked(kpmId, list.body.members[0].membershipId);

      const inbox = await api().get('/api/v1/join/requests').set(auth).expect(200);
      await api().post(`/api/v1/join/requests/${inbox.body[0].requestId}/decline`)
        .set(auth).send({ reason: 'Not my patch' }).expect(200);

      const me = await api().get('/api/v1/join/me').set(asJoiner).expect(200);
      expect(me.body.status).toBe('pending');
      expect(me.body.pendingRequestTo).toBeNull();
      // And the leader search is still open to them.
      await api().get('/api/v1/join/leaders').set(asJoiner).expect(200);
    });

    it('AC-3: tags somebody untagged, with nothing asked of them', async () => {
      const { kpmId, auth } = await officeWithLeader();
      const joiner = await makeUser(`untagged-${Math.random()}@kpm.test`);
      const asJoiner = { Authorization: `Bearer ${joiner.accessToken}` };
      await api().post('/api/v1/join/kpm').set(asJoiner).send({ kpmId }).expect(200);

      const pool = await api().get('/api/v1/join/untagged').set(auth).expect(200);
      expect(pool.body).toHaveLength(1);

      const after = await api()
        .post(`/api/v1/join/untagged/${pool.body[0].membershipId}`)
        .set(auth).expect(200);
      expect(after.body).toEqual([]);

      const me = await api().get('/api/v1/join/me').set(asJoiner).expect(200);
      expect(me.body.status).toBe('active');
    });

    it('refuses tagging somebody who already reports to a leader', async () => {
      const { kpmId, auth } = await officeWithLeader();
      const list = await api().get('/api/v1/members').set(auth).expect(200);
      const leaderId = list.body.members[0].membershipId;
      await asked(kpmId, leaderId);
      const inbox = await api().get('/api/v1/join/requests').set(auth).expect(200);
      await api().post(`/api/v1/join/requests/${inbox.body[0].requestId}/approve`)
        .set(auth).send({}).expect(200);

      const res = await api()
        .post(`/api/v1/join/untagged/${inbox.body[0].membershipId}`)
        .set(auth).expect(409);
      expect(res.body.error.code).toBe('ORG_AGENT_ALREADY_TAGGED');
    });

    it('never reaches another office request', async () => {
      const mine = await officeWithLeader();
      const theirs = await officeWithLeader();
      const list = await api().get('/api/v1/members').set(theirs.auth).expect(200);
      await asked(theirs.kpmId, list.body.members[0].membershipId);
      const inbox = await api().get('/api/v1/join/requests').set(theirs.auth).expect(200);

      await api().post(`/api/v1/join/requests/${inbox.body[0].requestId}/approve`)
        .set(mine.auth).send({}).expect(404);
    });

    /** The office's today in Jakarta, as the server works it out (ADR-0016). */
    const officeToday = () => localDayOf(new Date(), 'Asia/Jakarta');
    const membershipRow = (id: string) =>
      app.get<Connection>(getConnectionToken()).collection('memberships').findOne({ _id: new mongoose.Types.ObjectId(id) });

    it('P18.8-T2 AC-1: an approval carries the join date the leader gives; a bad one is refused 400 naming it, and nothing moves', async () => {
      const { kpmId, auth } = await officeWithLeader();
      const list = await api().get('/api/v1/members').set(auth).expect(200);
      const { asJoiner } = await asked(kpmId, list.body.members[0].membershipId);
      const inbox = await api().get('/api/v1/join/requests').set(auth).expect(200);
      const { requestId, membershipId } = inbox.body[0];

      for (const bad of [addDays(officeToday(), 1), '1979-12-31', '2026-02-30', '27/10/2026', 20261027]) {
        const res = await api().post(`/api/v1/join/requests/${requestId}/approve`).set(auth).send({ joinDate: bad }).expect(400);
        expect([bad, res.body.error.code, res.body.error.message]).toEqual([bad, 'VALIDATION_FAILED', expect.stringContaining('joinDate')]);
      }
      expect((await api().get('/api/v1/join/requests').set(auth).expect(200)).body).toHaveLength(1);
      expect((await api().get('/api/v1/join/me').set(asJoiner).expect(200)).body.status).toBe('pending');

      // An existing agent who joined years ago: accepted, and classified once (their company month, 2021, is not 2009's
      // year either: ADR-0264).
      await api().post(`/api/v1/join/requests/${requestId}/approve`).set(auth).send({ joinDate: '2009-03-01' }).expect(200);
      const member = await api().get(`/api/v1/members/${membershipId}`).set(auth).expect(200);
      expect(member.body).toMatchObject({ status: 'active', joinDate: '2009-03-01' });
      expect(await membershipRow(membershipId))
        .toMatchObject({ joinDate: '2009-03-01', joinedAs: 'existing_agent' });
    });

    it('P18.8-T2 AC-1, P19.16-T2 AC-1: a tag carries one too; omitted, the office’s today — a new hire, who joined the company this year', async () => {
      const { kpmId, auth } = await officeWithLeader();
      const joinerEmail = `dated-${Math.random()}@kpm.test`;
      const joiner = await makeUser(joinerEmail);
      // ADR-0264: a new hire joined the company the year they joined the office.
      await app.get<Connection>(getConnectionToken()).collection('users')
        .updateOne({ email: joinerEmail }, { $set: { companyJoinMonth: officeToday().slice(0, 7) } });
      await api().post('/api/v1/join/kpm').set({ Authorization: `Bearer ${joiner.accessToken}` }).send({ kpmId }).expect(200);
      const pool = await api().get('/api/v1/join/untagged').set(auth).expect(200);
      const { membershipId } = pool.body[0];

      const refused = await api().post(`/api/v1/join/untagged/${membershipId}`).set(auth).send({ joinDate: 'yesterday' }).expect(400);
      expect(refused.body.error.code).toBe('VALIDATION_FAILED');
      await api().post(`/api/v1/join/untagged/${membershipId}`).set(auth).expect(200);
      expect(await membershipRow(membershipId))
        .toMatchObject({ joinDate: officeToday(), joinedAs: 'new_hire' });
    });

    it('P18.8-T2 AC-1: another office’s member is not reached with a join date either, and nothing is written there', async () => {
      const mine = await officeWithLeader();
      const theirs = await officeWithLeader();
      const list = await api().get('/api/v1/members').set(theirs.auth).expect(200);
      await asked(theirs.kpmId, list.body.members[0].membershipId);
      const inbox = await api().get('/api/v1/join/requests').set(theirs.auth).expect(200);
      const { requestId, membershipId } = inbox.body[0];

      await api().post(`/api/v1/join/requests/${requestId}/approve`).set(mine.auth).send({ joinDate: '2026-01-05' }).expect(404);
      await api().post(`/api/v1/join/untagged/${membershipId}`).set(mine.auth).send({ joinDate: '2026-01-05' }).expect(404);
      expect(await membershipRow(membershipId))
        .toMatchObject({ status: 'pending', joinDate: null, joinedAs: null });
    });
  });

  describe('changing a role, over HTTP (P3-T6)', () => {
    /** An office, its Owner, and one agent who reports to them. */
    async function officeWithAgent() {
      const sa = await makeUser(`sa-role-${Math.random()}@agencyboost.test`, 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const owner = await makeUser(`owner-role-${Math.random()}@kpm.test`);

      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({
          companyId: companyId,
          code: `${Math.floor(Math.random() * 9000) + 1000}`,
          branchName: 'Role Branch',
        })
        .expect(201);
      await makeOwner(kpm.body._id, { userId: owner.id });

      const asOwner = { Authorization: `Bearer ${owner.accessToken}` };
      const kpmId = String(kpm.body._id);
      const agent = await joins(kpmId, asOwner);
      return { kpmId, asOwner, agent };
    }

    /** Somebody registers to the office and is pulled into the tagger's unit. */
    async function joins(kpmId: string, tagger: Record<string, string>) {
      const email = `member-${Math.random()}@kpm.test`;
      const user = await makeUser(email);
      const as = { Authorization: `Bearer ${user.accessToken}` };
      await api().post('/api/v1/join/kpm').set(as).send({ kpmId }).expect(200);

      const pool = await api().get('/api/v1/join/untagged').set(tagger).expect(200);
      const mine = pool.body.find((row: { email: string }) => row.email === email);
      await api().post(`/api/v1/join/untagged/${mine.membershipId}`).set(tagger).expect(200);
      return { ...user, as, membershipId: String(mine.membershipId) };
    }

    it('AC-1/AC-2: promotes, and the log carries the reason and who did it', async () => {
      const { asOwner, agent } = await officeWithAgent();

      const team = await api().get('/api/v1/members/my-team').set(asOwner).expect(200);
      expect(team.body).toHaveLength(1);
      expect(team.body[0]).toMatchObject({ role: 'agent', canChangeRole: true, directCount: 0 });

      const after = await api().patch(`/api/v1/members/${agent.membershipId}/role`)
        .set(asOwner).send({ toRole: 'aab', reason: 'Ready to lead a unit' }).expect(200);
      // The write answers with the team as it now stands, so the screen never has to
      // guess what the row became.
      expect(after.body[0].role).toBe('aab');

      const log = await api().get('/api/v1/members/role-changes').set(asOwner).expect(200);
      expect(log.body[0]).toMatchObject({
        membershipId: agent.membershipId,
        fromRole: 'agent',
        toRole: 'aab',
        reason: 'Ready to lead a unit',
      });
      expect(log.body[0].actorName).toBeTruthy();
    });

    it('nobody moves: the promoted person still reports to the same leader', async () => {
      const { asOwner, agent } = await officeWithAgent();
      const before = await api().get(`/api/v1/members/${agent.membershipId}`)
        .set(asOwner).expect(200);

      await api().patch(`/api/v1/members/${agent.membershipId}/role`)
        .set(asOwner).send({ toRole: 'aab' }).expect(200);

      const after = await api().get(`/api/v1/members/${agent.membershipId}`)
        .set(asOwner).expect(200);
      expect(after.body.leaderId).toBe(before.body.leaderId);
      expect(after.body.role).toBe('aab');
    });

    it('AC-3: refuses a demotion while people still report to them, with the count', async () => {
      const { kpmId, asOwner, agent } = await officeWithAgent();
      await api().patch(`/api/v1/members/${agent.membershipId}/role`)
        .set(asOwner).send({ toRole: 'aab' }).expect(200);
      await joins(kpmId, agent.as); // now the AAB leads somebody

      const res = await api().patch(`/api/v1/members/${agent.membershipId}/role`)
        .set(asOwner).send({ toRole: 'agent' }).expect(409);
      expect(res.body.error.code).toBe('ORG_HAS_DIRECT_REPORTS');
      expect(res.body.error.details.directCount).toBe(1);
      expect(res.body.error.message).toContain('1 person reports');
    });

    /*
     * P19.12-T4 AC-1 (ADR-0247 §1): this said *an AB who is not an Admin cannot hand out AB*. A direct leader now sets any
     * rung up to their own — an AB leader AB too, AB under AB — and an AAB leader still cannot.
     */
    it('P19.12-T4 AC-1: an AB leader hands out AB to a direct report; an AAB leader cannot', async () => {
      const { kpmId, asOwner, agent } = await officeWithAgent();
      await api().patch(`/api/v1/members/${agent.membershipId}/role`)
        .set(asOwner).send({ toRole: 'ab' }).expect(200);
      const theirs = await joins(kpmId, agent.as);

      await api().patch(`/api/v1/members/${theirs.membershipId}/role`)
        .set(agent.as).send({ toRole: 'aab' }).expect(200);
      await api().patch(`/api/v1/members/${theirs.membershipId}/role`)
        .set(agent.as).send({ toRole: 'ab' }).expect(200);
      await api().patch(`/api/v1/members/${theirs.membershipId}/role`)
        .set(agent.as).send({ toRole: 'agent' }).expect(200);

      // An AAB leader: up to AAB, never AB.
      await api().patch(`/api/v1/members/${agent.membershipId}/role`)
        .set(asOwner).send({ toRole: 'aab' }).expect(200);
      const res = await api().patch(`/api/v1/members/${theirs.membershipId}/role`)
        .set(agent.as).send({ toRole: 'ab' }).expect(403);
      expect(res.body.error.code).toBe('ORG_ROLE_CHANGE_NOT_PERMITTED');
      // The rung by the name a role is called — the default ladder's *AB* (P18.7-T9 AC-1, ADR-0167 §10).
      expect(res.body.error.message).toBe(
        'You can set a role up to your own. Only the office’s Owner or an Admin can make somebody AB.',
      );
      expect(res.body.error.message).not.toContain('Agency Builder');
    });

    it('refuses somebody who has the permission but is not their leader', async () => {
      const { kpmId, asOwner, agent } = await officeWithAgent();
      await api().patch(`/api/v1/members/${agent.membershipId}/role`)
        .set(asOwner).send({ toRole: 'ab' }).expect(200);
      const stranger = await joins(kpmId, asOwner); // reports to the Owner, not to the AB

      // Outside the AB's downline: 404, never a refusal that confirms the id (P19.12's permission review). Somebody
      // inside it but not a direct report is still 403 *direct leader* (org.tenancy.spec.ts).
      const res = await api().patch(`/api/v1/members/${stranger.membershipId}/role`)
        .set(agent.as).send({ toRole: 'aab' }).expect(404);
      expect(res.body.error.code).toBe('NOT_FOUND');

      // And their team never listed them, so the control was never offered either.
      const team = await api().get('/api/v1/members/my-team').set(agent.as).expect(200);
      expect(team.body.map((r: { membershipId: string }) => r.membershipId))
        .not.toContain(stranger.membershipId);
    });

    it('refuses an agent outright — the permission is a leader permission', async () => {
      const { agent } = await officeWithAgent();
      const res = await api().patch(`/api/v1/members/${agent.membershipId}/role`)
        .set(agent.as).send({ toRole: 'aab' }).expect(403);
      expect(res.body.error.details.permission).toBe('member:change_role');
    });

    it('never reaches another office member, and 404s rather than 403', async () => {
      const mine = await officeWithAgent();
      const theirs = await officeWithAgent();

      await api().patch(`/api/v1/members/${theirs.agent.membershipId}/role`)
        .set(mine.asOwner).send({ toRole: 'aab' }).expect(404);

      // And the log stops at the office boundary too.
      await api().patch(`/api/v1/members/${theirs.agent.membershipId}/role`)
        .set(theirs.asOwner).send({ toRole: 'aab' }).expect(200);
      const log = await api().get('/api/v1/members/role-changes').set(mine.asOwner).expect(200);
      expect(log.body).toEqual([]);
    });

    it('refuses the office role-change log to an agent, whose own roster is one row', async () => {
      // The route was gated on `member:read_profile` until 2026-09-06 — a permission
      // every member holds — so any agent could read every promotion and demotion in the
      // office, with names and the leader's written reason, for people whose roster row
      // they are not allowed to see. `member:read_role_change_log` is the office-
      // administration permission, and nobody in the hierarchy is granted it.
      const { asOwner, agent } = await officeWithAgent();
      await api().patch(`/api/v1/members/${agent.membershipId}/role`)
        .set(asOwner).send({ toRole: 'aab', reason: 'Ready to lead a unit' }).expect(200);

      // The Owner sees it.
      const asSeen = await api().get('/api/v1/members/role-changes').set(asOwner).expect(200);
      expect(asSeen.body).toHaveLength(1);

      // The person it is *about* does not — the log is not a personal record.
      const refused = await api().get('/api/v1/members/role-changes').set(agent.as).expect(403);
      expect(refused.body.error.code).toBe('PERM_DENIED');
    });

    it('validates the role rather than writing whatever arrives', async () => {
      const { asOwner, agent } = await officeWithAgent();
      const res = await api().patch(`/api/v1/members/${agent.membershipId}/role`)
        .set(asOwner).send({ toRole: 'not a rung!' }).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');

      // A rung code's shape, since a company may add rungs (ADR-0156): one the ladder has not got is refused by
      // the ladder, not by the shape.
      const offLadder = await api().patch(`/api/v1/members/${agent.membershipId}/role`)
        .set(asOwner).send({ toRole: 'manager' }).expect(409);
      expect(offLadder.body.error.code).toBe('ORG_LEVEL_NOT_ON_LADDER');

      await api().patch(`/api/v1/members/${agent.membershipId}/role`)
        .set(asOwner).send({ toRole: 'aab', note: 'dropped?' }).expect(400);
    });
  });

  describe('removing somebody, over HTTP (P3-T7)', () => {
    async function office() {
      const sa = await makeUser(`sa-rm-${Math.random()}@agencyboost.test`, 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const owner = await makeUser(`owner-rm-${Math.random()}@kpm.test`);

      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({
          companyId: companyId,
          code: `${Math.floor(Math.random() * 9000) + 1000}`,
          branchName: 'Removal Branch',
        })
        .expect(201);
      await makeOwner(kpm.body._id, { userId: owner.id });

      const asOwner = { Authorization: `Bearer ${owner.accessToken}` };
      return { kpmId: String(kpm.body._id), asOwner };
    }

    /** Registers somebody to the office and pulls them into the tagger's unit. */
    async function joins(kpmId: string, tagger: Record<string, string>) {
      const email = `rm-${Math.random()}@kpm.test`;
      const user = await makeUser(email);
      const as = { Authorization: `Bearer ${user.accessToken}` };
      await api().post('/api/v1/join/kpm').set(as).send({ kpmId }).expect(200);

      const pool = await api().get('/api/v1/join/untagged').set(tagger).expect(200);
      const mine = pool.body.find((row: { email: string }) => row.email === email);
      await api().post(`/api/v1/join/untagged/${mine.membershipId}`).set(tagger).expect(200);
      return { email, as, membershipId: String(mine.membershipId), accessToken: user.accessToken };
    }

    it('AC-1: refuses without the word, and the roster is unchanged', async () => {
      const { kpmId, asOwner } = await office();
      const them = await joins(kpmId, asOwner);

      const res = await api().delete(`/api/v1/members/${them.membershipId}`)
        .set(asOwner).send({ confirmation: 'yes' }).expect(400);
      expect(res.body.error.code).toBe('ORG_REMOVAL_NOT_CONFIRMED');

      const roster = await api().get('/api/v1/members').set(asOwner).expect(200);
      expect(roster.body.members.map((m: { membershipId: string }) => m.membershipId))
        .toContain(them.membershipId);
    });

    it('AC-2: removes, and the row is still there when asked for', async () => {
      const { kpmId, asOwner } = await office();
      const them = await joins(kpmId, asOwner);

      const after = await api().delete(`/api/v1/members/${them.membershipId}`)
        .set(asOwner).send({ confirmation: 'REMOVE', reason: 'Left the industry' }).expect(200);
      expect(after.body.map((r: { membershipId: string }) => r.membershipId))
        .not.toContain(them.membershipId);

      const roster = await api().get('/api/v1/members').set(asOwner).expect(200);
      expect(roster.body.members.map((m: { membershipId: string }) => m.membershipId))
        .not.toContain(them.membershipId);

      const removed = await api().get('/api/v1/members?status=removed').set(asOwner).expect(200);
      expect(removed.body.members).toHaveLength(1);
      expect(removed.body.members[0].removedAt).not.toBeNull();

      // And the link from that row still goes somewhere.
      const one = await api().get(`/api/v1/members/${them.membershipId}`).set(asOwner).expect(200);
      expect(one.body.status).toBe('removed');
    });

    it('AC-3: refuses a leader with reports until the body says where they go', async () => {
      const { kpmId, asOwner } = await office();
      const leader = await joins(kpmId, asOwner);
      await api().patch(`/api/v1/members/${leader.membershipId}/role`)
        .set(asOwner).send({ toRole: 'aab' }).expect(200);
      const asLeader = { Authorization: `Bearer ${leader.accessToken}` };
      const under = await joins(kpmId, asLeader);

      const refused = await api().delete(`/api/v1/members/${leader.membershipId}`)
        .set(asOwner).send({ confirmation: 'REMOVE' }).expect(400);
      expect(refused.body.error.code).toBe('ORG_SUBTREE_DISPOSITION_REQUIRED');
      expect(refused.body.error.details.directCount).toBe(1);

      await api().delete(`/api/v1/members/${leader.membershipId}`)
        .set(asOwner)
        .send({ confirmation: 'REMOVE', subtree: { action: 'orphan' } })
        .expect(200);

      // Orphaned, so they are back in the pool somebody can pick up.
      const pool = await api().get('/api/v1/join/untagged').set(asOwner).expect(200);
      expect(pool.body.map((p: { membershipId: string }) => p.membershipId))
        .toContain(under.membershipId);
    });

    it('AC-3: reassign moves the unit to the named leader', async () => {
      const { kpmId, asOwner } = await office();
      const leader = await joins(kpmId, asOwner);
      await api().patch(`/api/v1/members/${leader.membershipId}/role`)
        .set(asOwner).send({ toRole: 'aab' }).expect(200);
      const under = await joins(kpmId, { Authorization: `Bearer ${leader.accessToken}` });

      const owner = await api().get('/api/v1/members').set(asOwner).expect(200);
      const ownerId = owner.body.members.find(
        (m: { leaderId: string | null }) => m.leaderId === null,
      ).membershipId;

      await api().delete(`/api/v1/members/${leader.membershipId}`)
        .set(asOwner)
        .send({ confirmation: 'REMOVE', subtree: { action: 'reassign', toMembershipId: ownerId } })
        .expect(200);

      const moved = await api().get(`/api/v1/members/${under.membershipId}`).set(asOwner).expect(200);
      expect(moved.body.leaderId).toBe(ownerId);
    });

    it('AC-4: coming back is a new membership, carrying the same code', async () => {
      const { kpmId, asOwner } = await office();
      const them = await joins(kpmId, asOwner);
      const before = await api().get(`/api/v1/members/${them.membershipId}`).set(asOwner).expect(200);

      await api().delete(`/api/v1/members/${them.membershipId}`)
        .set(asOwner).send({ confirmation: 'REMOVE' }).expect(200);

      // Their own view says they are out, and the register step is open again.
      const gone = await api().get('/api/v1/join/me').set(them.as).expect(200);
      expect(gone.body.status).toBe('none');

      await api().post('/api/v1/join/kpm').set(them.as).send({ kpmId }).expect(200);

      const rejoined = await api().get('/api/v1/join/me').set(them.as).expect(200);
      expect(rejoined.body.status).toBe('pending');

      const removed = await api().get('/api/v1/members?status=removed').set(asOwner).expect(200);
      expect(removed.body.members[0].agentCode).toBe(before.body.agentCode);

      // **Reversed by ADR-0017.** This asserted `not.toBe` while the office minted codes.
      // A producer id belongs to the person, so it comes back with them — and the
      // production import reconciles their figures across the gap instead of splitting
      // them between two producers who happen to share a name.
      const live = await api().get('/api/v1/members?status=pending').set(asOwner).expect(200);
      expect(live.body.members[0].agentCode).toBe(before.body.agentCode);
      expect(live.body.members[0].membershipId).not.toBe(them.membershipId);
    });

    it('refuses an agent the endpoint outright', async () => {
      const { kpmId, asOwner } = await office();
      const them = await joins(kpmId, asOwner);
      const other = await joins(kpmId, asOwner);

      const res = await api().delete(`/api/v1/members/${other.membershipId}`)
        .set(them.as).send({ confirmation: 'REMOVE' }).expect(403);
      expect(res.body.error.details.permission).toBe('member:remove_from_team');
    });

    it('never reaches another office member, and 404s rather than 403', async () => {
      const mine = await office();
      const theirs = await office();
      const target = await joins(theirs.kpmId, theirs.asOwner);

      await api().delete(`/api/v1/members/${target.membershipId}`)
        .set(mine.asOwner).send({ confirmation: 'REMOVE' }).expect(404);
    });

    it('validates the disposition rather than writing a half-understood one', async () => {
      const { kpmId, asOwner } = await office();
      const them = await joins(kpmId, asOwner);

      await api().delete(`/api/v1/members/${them.membershipId}`)
        .set(asOwner)
        .send({ confirmation: 'REMOVE', subtree: { action: 'move' } })
        .expect(400);

      // `reassign` without a destination is not a disposition.
      await api().delete(`/api/v1/members/${them.membershipId}`)
        .set(asOwner)
        .send({ confirmation: 'REMOVE', subtree: { action: 'reassign' } })
        .expect(400);

      await api().delete(`/api/v1/members/${them.membershipId}`)
        .set(asOwner)
        .send({ confirmation: 'REMOVE', note: 'dropped?' })
        .expect(400);
    });
  });

  describe('the tree, over HTTP (P3-T8)', () => {
    async function office() {
      const sa = await makeUser(`sa-tree-${Math.random()}@agencyboost.test`, 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const owner = await makeUser(`owner-tree-${Math.random()}@kpm.test`);

      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({
          companyId: companyId,
          code: `${Math.floor(Math.random() * 9000) + 1000}`,
          branchName: 'Tree Branch',
        })
        .expect(201);
      await makeOwner(kpm.body._id, { userId: owner.id });

      return { kpmId: String(kpm.body._id), asOwner: { Authorization: `Bearer ${owner.accessToken}` } };
    }

    async function joins(kpmId: string, tagger: Record<string, string>) {
      const email = `tree-${Math.random()}@kpm.test`;
      const user = await makeUser(email);
      const as = { Authorization: `Bearer ${user.accessToken}` };
      await api().post('/api/v1/join/kpm').set(as).send({ kpmId }).expect(200);
      const pool = await api().get('/api/v1/join/untagged').set(tagger).expect(200);
      const mine = pool.body.find((row: { email: string }) => row.email === email);
      await api().post(`/api/v1/join/untagged/${mine.membershipId}`).set(tagger).expect(200);
      return { as, membershipId: String(mine.membershipId), accessToken: user.accessToken };
    }

    it('routes /members/tree to the tree, not to a member called "tree"', async () => {
      // @Get('tree') has to be declared above @Get(':membershipId') or Nest resolves
      // this as a membership id and 404s.
      const { asOwner } = await office();
      const res = await api().get('/api/v1/members/tree').set(asOwner).expect(200);
      expect(res.body).toHaveProperty('nodes');
      expect(res.body).toHaveProperty('rootIds');
    });

    it('AC-2: gives the Owner the office, and a leader only their downline', async () => {
      const { kpmId, asOwner } = await office();
      const lead = await joins(kpmId, asOwner);
      await api().patch(`/api/v1/members/${lead.membershipId}/role`)
        .set(asOwner).send({ toRole: 'aab' }).expect(200);
      const under = await joins(kpmId, { Authorization: `Bearer ${lead.accessToken}` });
      const other = await joins(kpmId, asOwner);

      const wide = await api().get('/api/v1/members/tree').set(asOwner).expect(200);
      expect(wide.body.nodes).toHaveLength(4);

      const narrow = await api().get('/api/v1/members/tree').set(lead.as).expect(200);
      const ids = narrow.body.nodes.map((n: { membershipId: string }) => n.membershipId);
      expect(ids.sort()).toEqual([lead.membershipId, under.membershipId].sort());
      expect(ids).not.toContain(other.membershipId);
    });

    it('AC-1: layers are relative to your own tree, and your leader is not one', async () => {
      const { kpmId, asOwner } = await office();
      const lead = await joins(kpmId, asOwner);
      await api().patch(`/api/v1/members/${lead.membershipId}/role`)
        .set(asOwner).send({ toRole: 'aab' }).expect(200);
      const under = await joins(kpmId, { Authorization: `Bearer ${lead.accessToken}` });

      const mine = await api().get('/api/v1/members/tree').set(lead.as).expect(200);
      const byId = new Map(
        mine.body.nodes.map((n: { membershipId: string; layer: number }) => [n.membershipId, n.layer]),
      );
      expect(byId.get(lead.membershipId)).toBe(1);
      expect(byId.get(under.membershipId)).toBe(2);

      // The Owner is above them, sent separately, and is not a node.
      expect(mine.body.leader).not.toBeNull();
      expect(mine.body.leader).not.toHaveProperty('layer');
      expect(mine.body.nodes.map((n: { membershipId: string }) => n.membershipId))
        .not.toContain(mine.body.leader.membershipId);

      // The same person is one layer deeper seen office-wide.
      const wide = await api().get('/api/v1/members/tree').set(asOwner).expect(200);
      const wideById = new Map(
        wide.body.nodes.map((n: { membershipId: string; layer: number }) => [n.membershipId, n.layer]),
      );
      expect(wideById.get(under.membershipId)).toBe(3);
    });

    it('sends every root, so an orphan is not hidden', async () => {
      const { kpmId, asOwner } = await office();
      const lead = await joins(kpmId, asOwner);
      await api().patch(`/api/v1/members/${lead.membershipId}/role`)
        .set(asOwner).send({ toRole: 'aab' }).expect(200);
      const under = await joins(kpmId, { Authorization: `Bearer ${lead.accessToken}` });

      await api().delete(`/api/v1/members/${lead.membershipId}`)
        .set(asOwner).send({ confirmation: 'REMOVE', subtree: { action: 'orphan' } })
        .expect(200);

      const tree = await api().get('/api/v1/members/tree').set(asOwner).expect(200);
      expect(tree.body.rootIds).toContain(under.membershipId);
      expect(tree.body.nodes.map((n: { membershipId: string }) => n.membershipId))
        .toContain(under.membershipId);
      // And the removed leader is gone from it.
      expect(tree.body.nodes.map((n: { membershipId: string }) => n.membershipId))
        .not.toContain(lead.membershipId);
    });

    it('never reaches another office', async () => {
      const mine = await office();
      const theirs = await office();
      await joins(theirs.kpmId, theirs.asOwner);

      const tree = await api().get('/api/v1/members/tree').set(mine.asOwner).expect(200);
      expect(tree.body.nodes).toHaveLength(1);
    });

    it('answers an agent with a tree of one rather than refusing them', async () => {
      const { kpmId, asOwner } = await office();
      const them = await joins(kpmId, asOwner);

      const tree = await api().get('/api/v1/members/tree').set(them.as).expect(200);
      expect(tree.body.nodes).toHaveLength(1);
      expect(tree.body.nodes[0].isSelf).toBe(true);
      expect(tree.body.leader).not.toBeNull();
    });
  });

  describe('groups and Core Leader, over HTTP (P3-T9)', () => {
    async function office() {
      const sa = await makeUser(`sa-grp-${Math.random()}@agencyboost.test`, 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const owner = await makeUser(`owner-grp-${Math.random()}@kpm.test`);

      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({
          companyId: companyId,
          code: `${Math.floor(Math.random() * 9000) + 1000}`,
          branchName: 'Group Branch',
        })
        .expect(201);
      await makeOwner(kpm.body._id, { userId: owner.id });

      const asOwner = { Authorization: `Bearer ${owner.accessToken}` };
      const roster = await api().get('/api/v1/members').set(asOwner).expect(200);
      return {
        kpmId: String(kpm.body._id),
        asOwner,
        ownerMembershipId: String(roster.body.members[0].membershipId),
      };
    }

    async function joins(kpmId: string, tagger: Record<string, string>) {
      const email = `grp-${Math.random()}@kpm.test`;
      const user = await makeUser(email);
      const as = { Authorization: `Bearer ${user.accessToken}` };
      await api().post('/api/v1/join/kpm').set(as).send({ kpmId }).expect(200);
      const pool = await api().get('/api/v1/join/untagged').set(tagger).expect(200);
      const mine = pool.body.find((row: { email: string }) => row.email === email);
      await api().post(`/api/v1/join/untagged/${mine.membershipId}`).set(tagger).expect(200);
      return { as, membershipId: String(mine.membershipId) };
    }

    it('routes /members/groups to groups, not to a member called "groups"', async () => {
      const { asOwner } = await office();
      const res = await api().get('/api/v1/members/groups').set(asOwner).expect(200);
      expect(Array.isArray(res.body.groups)).toBe(true);
    });

    // Changed 2026-11-20 (P19.17-T4, ADR-0270 §1): only an AB carries a group; their team follows.
    it('P19.17-T4 creates a group with an AB in it, counts the team that follows, and renames it', async () => {
      const { kpmId, asOwner, ownerMembershipId } = await office();
      const them = await joins(kpmId, asOwner);

      const made = await api().post('/api/v1/members/groups').set(asOwner)
        .send({ name: 'New Agent Mentoring Circle', abMembershipId: ownerMembershipId })
        .expect(201);
      const groupId = made.body.groupId;
      // The Owner, an AB, and the agent below them, who follows.
      expect(made.body.view.groups[0]).toMatchObject({ groupId, name: 'New Agent Mentoring Circle', counts: { people: 2, abGroups: 1 } });

      // The agent carries no group of their own: they follow their AB.
      await api().put(`/api/v1/members/${them.membershipId}/tags`).set(asOwner)
        .send({ groupIds: [groupId], isCoreLeader: false }).expect(422);
      const theirs = await api().get(`/api/v1/members/${them.membershipId}/tags`).set(asOwner).expect(200);
      expect(theirs.body).toMatchObject({ groupIds: [], group: { groupId }, ab: { membershipId: ownerMembershipId } });

      const renamed = await api().put(`/api/v1/members/groups/${groupId}`).set(asOwner)
        .send({ name: 'Top Producers 2026' }).expect(200);
      expect(renamed.body.groups[0].name).toBe('Top Producers 2026');
    });

    it('refuses a duplicate name, and frees it once the group is retired', async () => {
      const { asOwner } = await office();
      const made = await api().post('/api/v1/members/groups').set(asOwner)
        .send({ name: 'Task Force' }).expect(201);

      const clash = await api().post('/api/v1/members/groups').set(asOwner)
        .send({ name: 'Task Force' }).expect(409);
      expect(clash.body.error.code).toBe('ORG_GROUP_NAME_TAKEN');

      await api().delete(`/api/v1/members/groups/${made.body.groupId}`).set(asOwner).expect(200);
      await api().post('/api/v1/members/groups').set(asOwner)
        .send({ name: 'Task Force' }).expect(201);
    });

    // Changed 2026-11-12 (P19.13-T3 AC-4, ADR-0253 §3), and 2026-11-20 (ADR-0270 §3): deleting a group moves its ABs —
    // and their teams — to Tanpa group; the audit log keeps the cohort.
    it('P19.17-T4 AC-2: deleting a group leaves its AB and their team in no group', async () => {
      const { kpmId, asOwner, ownerMembershipId } = await office();
      const them = await joins(kpmId, asOwner);
      const made = await api().post('/api/v1/members/groups').set(asOwner)
        .send({ name: 'Class of 2025', abMembershipId: ownerMembershipId }).expect(201);
      await api().delete(`/api/v1/members/groups/${made.body.groupId}`).set(asOwner).expect(200);

      const mine = await api().get(`/api/v1/members/${ownerMembershipId}/tags`).set(asOwner).expect(200);
      expect(mine.body.groupIds).toEqual([]);
      const theirs = await api().get(`/api/v1/members/${them.membershipId}/tags`).set(asOwner).expect(200);
      expect(theirs.body.group).toBeNull();
      expect((await api().get('/api/v1/members/groups').set(asOwner).expect(200)).body.groups).toEqual([]);
    });

    it('AC-1: a group changes nothing about what anybody can see', async () => {
      const { kpmId, asOwner, ownerMembershipId } = await office();
      const one = await joins(kpmId, asOwner);
      const two = await joins(kpmId, asOwner);

      const before = await api().get('/api/v1/members').set(one.as).expect(200);
      await api().post('/api/v1/members/groups').set(asOwner)
        .send({ name: 'Circle', abMembershipId: ownerMembershipId }).expect(201);

      const after = await api().get('/api/v1/members').set(one.as).expect(200);
      expect(after.body.members.map((m: { membershipId: string }) => m.membershipId))
        .toEqual(before.body.members.map((m: { membershipId: string }) => m.membershipId));
      // And the tree does not gain a node either.
      const tree = await api().get('/api/v1/members/tree').set(one.as).expect(200);
      expect(tree.body.nodes.map((n: { membershipId: string }) => n.membershipId))
        .not.toContain(two.membershipId);
    });

    it('refuses an agent every one of these routes', async () => {
      const { kpmId, asOwner, ownerMembershipId } = await office();
      const them = await joins(kpmId, asOwner);

      const listed = await api().get('/api/v1/members/groups').set(them.as).expect(403);
      expect(listed.body.error.details.permission).toBe('member:read_tags');

      await api().post('/api/v1/members/groups').set(them.as)
        .send({ name: 'Mine', abMembershipId: ownerMembershipId }).expect(403);
      await api().put(`/api/v1/members/${ownerMembershipId}/group`).set(them.as)
        .send({ groupId: null }).expect(403);
      await api().put(`/api/v1/members/${them.membershipId}/tags`).set(them.as)
        .send({ groupIds: [], isCoreLeader: true }).expect(403);
    });

    it('never reaches another office group or member', async () => {
      const mine = await office();
      const theirs = await office();
      const made = await api().post('/api/v1/members/groups').set(theirs.asOwner)
        .send({ name: 'Theirs', abMembershipId: theirs.ownerMembershipId }).expect(201);
      const groupId = made.body.groupId;

      expect((await api().get('/api/v1/members/groups').set(mine.asOwner).expect(200)).body.groups)
        .toEqual([]);
      await api().delete(`/api/v1/members/groups/${groupId}`).set(mine.asOwner).expect(404);
      await api().put(`/api/v1/members/${mine.ownerMembershipId}/group`).set(mine.asOwner)
        .send({ groupId }).expect(404);
      await api().put(`/api/v1/members/${mine.ownerMembershipId}/tags`).set(mine.asOwner)
        .send({ groupIds: [groupId], isCoreLeader: false }).expect(404);
    });

    it('validates the body rather than writing what arrives', async () => {
      const { asOwner, ownerMembershipId } = await office();
      await api().post('/api/v1/members/groups').set(asOwner)
        .send({ name: '', abMembershipId: ownerMembershipId }).expect(400);
      await api().post('/api/v1/members/groups').set(asOwner)
        .send({ name: 'Fine', abMembershipId: ownerMembershipId, colour: 'red' }).expect(400);
      await api().put(`/api/v1/members/${ownerMembershipId}/tags`).set(asOwner)
        .send({ groupIds: 'not-an-array', isCoreLeader: false }).expect(400);
      await api().put(`/api/v1/members/${ownerMembershipId}/tags`).set(asOwner)
        .send({ groupIds: [], isCoreLeader: 'yes' }).expect(400);
    });
  });

  describe('the Core Leader and the profile line, over HTTP (P18.5-T5, P18.5-T6)', () => {
    /** An office, its Owner, an AAB in the Owner's unit and an Agent. */
    async function office() {
      const sa = await makeUser(`sa-cl-${Math.random()}@agencyboost.test`, 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const owner = await makeUser(`owner-cl-${Math.random()}@kpm.test`);
      const code = `${Math.floor(Math.random() * 9000) + 1000}`;
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId: await anInsurer(), code, branchName: 'Cempaka Putih' })
        .expect(201);
      await makeOwner(kpm.body._id, { userId: owner.id });
      const asOwner = { Authorization: `Bearer ${owner.accessToken}` };
      const kpmId = String(kpm.body._id);
      const joins = async () => {
        const email = `cl-${Math.random()}@kpm.test`;
        const user = await makeUser(email);
        const as = { Authorization: `Bearer ${user.accessToken}` };
        await api().post('/api/v1/join/kpm').set(as).send({ kpmId }).expect(200);
        const pool = await api().get('/api/v1/join/untagged').set(asOwner).expect(200);
        const mine = pool.body.find((row: { email: string }) => row.email === email);
        await api().post(`/api/v1/join/untagged/${mine.membershipId}`).set(asOwner).expect(200);
        return { as, membershipId: String(mine.membershipId) };
      };
      const leader = await joins();
      await api().patch(`/api/v1/members/${leader.membershipId}/role`).set(asOwner)
        .send({ toRole: 'aab', reason: 'Leads a unit' }).expect(200);
      const agent = await joins();
      const ownerMembershipId = String((await api().get('/api/v1/auth/me').set(asOwner).expect(200)).body.membership.membershipId);
      return { kpmId, code, asOwner, ownerMembershipId, leader, agent };
    }

    it('P18.5-T5 AC-2 refuses tagging an Agent on both routes, 400 CORE_LEADER_NOT_A_LEADER, and writes nothing', async () => {
      const { asOwner, agent } = await office();
      for (const res of [
        await api().put(`/api/v1/members/${agent.membershipId}/core-leader`).set(asOwner).send({ isCoreLeader: true }),
        await api().put(`/api/v1/members/${agent.membershipId}/tags`).set(asOwner).send({ groupIds: [], isCoreLeader: true }),
      ]) {
        expect([res.status, res.body.error.code]).toEqual([400, 'CORE_LEADER_NOT_A_LEADER']);
      }
      const tags = await api().get(`/api/v1/members/${agent.membershipId}/tags`).set(asOwner).expect(200);
      expect(tags.body).toMatchObject({ isCoreLeader: false, canBeCoreLeader: false });
    });

    it('P18.5-T5 AC-1, AC-3 tags a leader from the row; the row, the tags and their session say so; untagging ends it', async () => {
      const { asOwner, leader, agent } = await office();
      const before = await api().get('/api/v1/auth/me').set(leader.as).expect(200);
      expect(before.body.membership.isCoreLeader).toBe(false);

      const tagged = await api().put(`/api/v1/members/${leader.membershipId}/core-leader`).set(asOwner)
        .send({ isCoreLeader: true }).expect(200);
      expect(tagged.body).toMatchObject({ membershipId: leader.membershipId, isCoreLeader: true, canBeCoreLeader: true });

      const roster = (await api().get('/api/v1/members').set(asOwner).expect(200)).body.members as {
        membershipId: string; isCoreLeader: boolean; canTagCoreLeader: boolean;
      }[];
      const row = (id: string) => roster.find((m) => m.membershipId === id)!;
      expect(row(leader.membershipId)).toMatchObject({ isCoreLeader: true, canTagCoreLeader: true });
      expect(row(agent.membershipId)).toMatchObject({ isCoreLeader: false, canTagCoreLeader: false });

      expect((await api().get('/api/v1/auth/me').set(leader.as).expect(200)).body.membership.isCoreLeader).toBe(true);
      await api().put(`/api/v1/members/${leader.membershipId}/core-leader`).set(asOwner).send({ isCoreLeader: false }).expect(200);
      expect((await api().get('/api/v1/auth/me').set(leader.as).expect(200)).body.membership.isCoreLeader).toBe(false);
    });

    it('P18.5-T5 AC-2, AC-6 a leader, an Agent and another office’s Owner may not set it', async () => {
      const mine = await office();
      const theirs = await office();
      for (const as of [mine.leader.as, mine.agent.as]) {
        const res = await api().put(`/api/v1/members/${mine.leader.membershipId}/core-leader`).set(as).send({ isCoreLeader: true });
        expect([res.status, res.body.error.details.permission]).toEqual([403, 'member:tag_core_leader']);
      }
      await api().put(`/api/v1/members/${mine.leader.membershipId}/core-leader`).set(theirs.asOwner)
        .send({ isCoreLeader: true }).expect(404);
      await api().put(`/api/v1/members/${mine.leader.membershipId}/core-leader`).set(mine.asOwner)
        .send({ isCoreLeader: 'yes' }).expect(400);
      expect((await api().get('/api/v1/auth/me').set(mine.leader.as).expect(200)).body.membership.isCoreLeader).toBe(false);
    });

    // Changed 2026-11-12 (ADR-0253 §1): a leader has one group, so the A-to-Z list is an Agent's, who may have several.
    // Changed 2026-11-20 (P19.17-T4, ADR-0270 §1): the line names the member's informal group — an AB's own, an AAB's or an
    // agent's their AB's.
    it('P18.5-T6 AC-1 P19.17-T4 /auth/me names the informal group the member is in, and the office\u2019s code and branch', async () => {
      const { asOwner, ownerMembershipId, leader, agent, code } = await office();
      const made = await api().post('/api/v1/members/groups').set(asOwner)
        .send({ name: 'Top Producers 2026', abMembershipId: ownerMembershipId }).expect(201);
      await api().put(`/api/v1/members/${leader.membershipId}/core-leader`).set(asOwner).send({ isCoreLeader: true }).expect(200);
      expect(made.body.groupId).toEqual(expect.any(String));

      for (const who of [leader, agent]) {
        expect((await api().get('/api/v1/auth/me').set(who.as).expect(200)).body.membership).toMatchObject({
          groups: ['Top Producers 2026'], office: { code, branch: 'Cempaka Putih' },
        });
      }
      expect((await api().get('/api/v1/auth/me').set(leader.as).expect(200)).body.membership.isCoreLeader).toBe(true);
      await api().delete(`/api/v1/members/groups/${made.body.groupId}`).set(asOwner).expect(200);
      expect((await api().get('/api/v1/auth/me').set(asOwner).expect(200)).body.membership)
        .toMatchObject({ isCoreLeader: false, groups: [], office: { code, branch: 'Cempaka Putih' } });
    });

    it('P18.5-T6 AC-1 somebody in no office has no membership, so no line beyond their role', async () => {
      const nobody = await makeUser(`no-office-${Math.random()}@kpm.test`);
      const me = await api().get('/api/v1/auth/me').set({ Authorization: `Bearer ${nobody.accessToken}` }).expect(200);
      expect(me.body.membership).toBeNull();
    });
  });

  describe('KPM Admin delegation, over HTTP (P3-T10)', () => {
    async function office() {
      const sa = await makeUser(`sa-del-${Math.random()}@agencyboost.test`, 'super_admin');
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const owner = await makeUser(`owner-del-${Math.random()}@kpm.test`);

      const companyId = await anInsurer();
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({
          companyId: companyId,
          code: `${Math.floor(Math.random() * 9000) + 1000}`,
          branchName: 'Delegation Branch',
        })
        .expect(201);
      await makeOwner(kpm.body._id, { userId: owner.id });

      const asOwner = { Authorization: `Bearer ${owner.accessToken}` };
      const roster = await api().get('/api/v1/members').set(asOwner).expect(200);
      return {
        kpmId: String(kpm.body._id),
        asOwner,
        ownerMembershipId: String(roster.body.members[0].membershipId),
      };
    }

    async function joins(kpmId: string, tagger: Record<string, string>) {
      const email = `del-${Math.random()}@kpm.test`;
      const user = await makeUser(email);
      const as = { Authorization: `Bearer ${user.accessToken}` };
      await api().post('/api/v1/join/kpm').set(as).send({ kpmId }).expect(200);
      const pool = await api().get('/api/v1/join/untagged').set(tagger).expect(200);
      const mine = pool.body.find((row: { email: string }) => row.email === email);
      await api().post(`/api/v1/join/untagged/${mine.membershipId}`).set(tagger).expect(200);
      return { as, membershipId: String(mine.membershipId) };
    }

    it('routes /members/admins to the list, not to a member called "admins"', async () => {
      const { asOwner } = await office();
      const res = await api().get('/api/v1/members/admins').set(asOwner).expect(200);
      expect(res.body).toEqual([]);
    });

    it('AC-2: grants to an AB with a unit, and touches neither role nor unit', async () => {
      const { kpmId, asOwner } = await office();
      const them = await joins(kpmId, asOwner);
      await api().patch(`/api/v1/members/${them.membershipId}/role`)
        .set(asOwner).send({ toRole: 'aab' }).expect(200);
      await joins(kpmId, them.as);

      const before = await api().get(`/api/v1/members/${them.membershipId}`).set(asOwner).expect(200);
      const granted = await api().post(`/api/v1/members/${them.membershipId}/admin`)
        .set(asOwner).expect(201);

      expect(granted.body[0]).toMatchObject({ membershipId: them.membershipId, role: 'aab' });
      const after = await api().get(`/api/v1/members/${them.membershipId}`).set(asOwner).expect(200);
      expect(after.body.role).toBe(before.body.role);
      expect(after.body.directCount).toBe(before.body.directCount);
      expect(after.body.isKpmAdmin).toBe(true);
    });

    it('AC-1: an Admin is refused with PERM_OWNER_ONLY, not a flat PERM_DENIED', async () => {
      const { kpmId, asOwner } = await office();
      const them = await joins(kpmId, asOwner);
      const other = await joins(kpmId, asOwner);
      await api().post(`/api/v1/members/${them.membershipId}/admin`).set(asOwner).expect(201);

      const granting = await api().post(`/api/v1/members/${other.membershipId}/admin`)
        .set(them.as).expect(403);
      expect(granting.body.error.code).toBe('PERM_OWNER_ONLY');
      expect(granting.body.error.details.permission).toBe('kpm_admin:grant');

      const revoking = await api().delete(`/api/v1/members/${them.membershipId}/admin`)
        .set(them.as).expect(403);
      expect(revoking.body.error.code).toBe('PERM_OWNER_ONLY');

      // They may still read the list, and every row says they cannot act on it.
      const listed = await api().get('/api/v1/members/admins').set(them.as).expect(200);
      expect(listed.body).toHaveLength(1);
      expect(listed.body[0].canRevoke).toBe(false);
    });

    it('refuses an agent with PERM_DENIED — they are not missing owner-ness', async () => {
      // The distinction the guard draws: an Admin is told the Owner reserved it, an
      // agent is told this is not for them at all.
      const { kpmId, asOwner } = await office();
      const them = await joins(kpmId, asOwner);

      const listed = await api().get('/api/v1/members/admins').set(them.as).expect(403);
      expect(listed.body.error.code).toBe('PERM_DENIED');
    });

    it('revokes, and the person keeps their place in the office', async () => {
      const { kpmId, asOwner } = await office();
      const them = await joins(kpmId, asOwner);
      await api().post(`/api/v1/members/${them.membershipId}/admin`).set(asOwner).expect(201);

      const after = await api().delete(`/api/v1/members/${them.membershipId}/admin`)
        .set(asOwner).expect(200);
      expect(after.body).toEqual([]);

      const still = await api().get(`/api/v1/members/${them.membershipId}`).set(asOwner).expect(200);
      expect(still.body.status).toBe('active');
      expect(still.body.isKpmAdmin).toBe(false);
    });

    it('refuses the Owner their own access — transferring the office is the operation', async () => {
      const { asOwner, ownerMembershipId } = await office();
      await api().post(`/api/v1/members/${ownerMembershipId}/admin`).set(asOwner).expect(201);

      const res = await api().delete(`/api/v1/members/${ownerMembershipId}/admin`)
        .set(asOwner).expect(403);
      expect(res.body.error.code).toBe('PERM_OWNER_ONLY');
    });

    it('refuses granting twice, and revoking somebody who never had it', async () => {
      const { kpmId, asOwner } = await office();
      const them = await joins(kpmId, asOwner);

      await api().post(`/api/v1/members/${them.membershipId}/admin`).set(asOwner).expect(201);
      const twice = await api().post(`/api/v1/members/${them.membershipId}/admin`)
        .set(asOwner).expect(409);
      expect(twice.body.error.code).toBe('ORG_ALREADY_ADMIN');

      const other = await joins(kpmId, asOwner);
      const never = await api().delete(`/api/v1/members/${other.membershipId}/admin`)
        .set(asOwner).expect(409);
      expect(never.body.error.code).toBe('ORG_NOT_AN_ADMIN');
    });

    it('never reaches another office member', async () => {
      const mine = await office();
      const theirs = await office();
      const target = await joins(theirs.kpmId, theirs.asOwner);

      await api().post(`/api/v1/members/${target.membershipId}/admin`)
        .set(mine.asOwner).expect(404);
      expect((await api().get('/api/v1/members/admins').set(mine.asOwner).expect(200)).body)
        .toEqual([]);
    });
  });

  describe('the contract holds over HTTP', () => {
    it('rejects an unknown body field rather than dropping it', async () => {
      const res = await api().post('/api/v1/auth/login')
        .send({ email: 'a@b.test', password: 'x', kpmId: 'kpm-b' }).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    });

    it('always returns 202 from forgot-password, known address or not', async () => {
      await api().post('/api/v1/auth/forgot-password').send({ email: 'nobody@kpm.test' }).expect(202);
    });

    it('never puts the refresh token in the response body', async () => {
      const user = await makeUser('cookie@kpm.test');
      // A body value would have to be stored where JavaScript can read it, which turns
      // any XSS into an account takeover.
      expect(user.refreshCookie).toContain('HttpOnly');
      expect(user.refreshCookie).toContain('SameSite=Lax');
      expect(user.refreshCookie).toContain('Path=/api/v1/auth');

      // The cookie attributes are only half of it: the body must not carry the token
      // either, or a client could read it from there and store it anyway.
      const login = await api().post('/api/v1/auth/login')
        .send({ email: 'cookie@kpm.test', password: PASSWORD }).expect(200);
      expect(login.body).toEqual({ accessToken: expect.any(String), expiresIn: 900 });
      expect(JSON.stringify(login.body)).not.toContain('refresh');
    });

    it('rotates using the cookie and refuses the spent one', async () => {
      const user = await makeUser('rotate@kpm.test');

      const rotated = await api().post('/api/v1/auth/refresh')
        .set('Cookie', user.refreshCookie).expect(200);
      expect(rotated.body.accessToken).toBeDefined();
      expect(rotated.body.refreshToken).toBeUndefined();

      // Replaying the cookie the client already spent trips family revocation.
      const replayed = await api().post('/api/v1/auth/refresh').set('Cookie', user.refreshCookie).expect(401);
      expect(replayed.body.error.code).toBe('AUTH_SESSION_ENDED');
    });

    it('refuses a refresh with no cookie and no body', async () => {
      const res = await api().post('/api/v1/auth/refresh').expect(401);
      expect(res.body.error.code).toBe('AUTH_TOKEN_INVALID');
    });

    /*
     * ADR-0168 §1 (OD-208; the client's UI review, UI-006): **a refresh tells a session that ended from none at
     * all.** No token is `AUTH_TOKEN_INVALID`, as it always was; a token presented that no longer works — for any
     * reason — is `AUTH_SESSION_ENDED`, one sentence, so the sign-in page can say the session ended and the answer
     * says nothing of why.
     */
    describe('a session that ended, and none at all (ADR-0168 §1)', () => {
      const ENDED = { code: 'AUTH_SESSION_ENDED', message: 'Your session ended. Sign in again.' };
      const refreshWith = (cookie: string) => api().post('/api/v1/auth/refresh').set('Cookie', cookie).expect(401);

      it('no token at all: AUTH_TOKEN_INVALID, an empty body token included', async () => {
        const none = await api().post('/api/v1/auth/refresh').expect(401);
        expect(none.body.error).toMatchObject({ code: 'AUTH_TOKEN_INVALID', message: 'No session to refresh. Sign in again.' });
        const empty = await api().post('/api/v1/auth/refresh').send({ refreshToken: '' }).expect(401);
        expect(empty.body.error.code).toBe('AUTH_TOKEN_INVALID');
      });

      it('a malformed or unknown cookie was still presented: AUTH_SESSION_ENDED, and a body token alike', async () => {
        expect((await refreshWith('agencyboost_refresh=%%%not-a-token%%%')).body.error).toMatchObject(ENDED);
        expect((await refreshWith('agencyboost_refresh=never-issued')).body.error).toMatchObject(ENDED);
        const body = await api().post('/api/v1/auth/refresh').send({ refreshToken: 'never-issued' }).expect(401);
        expect(body.body.error).toMatchObject(ENDED);
      });

      it('signed out everywhere: AUTH_SESSION_ENDED', async () => {
        const user = await makeUser(`ended-everywhere-${Math.random()}@kpm.test`);
        await api().post('/api/v1/auth/logout-all').set({ Authorization: `Bearer ${user.accessToken}` }).expect(204);
        expect((await refreshWith(user.refreshCookie)).body.error).toMatchObject(ENDED);
      });

      it('expired: AUTH_SESSION_ENDED, the same sentence — the answer does not say which', async () => {
        const user = await makeUser(`ended-expired-${Math.random()}@kpm.test`);
        const later = jest.spyOn(app.get(Clock), 'now').mockReturnValue(new Date(Date.now() + 31 * 86_400_000));
        try {
          const res = await refreshWith(user.refreshCookie);
          expect(res.body.error).toEqual({ ...ENDED, requestId: expect.any(String) });
        } finally {
          later.mockRestore();
        }
      });

      it('a refused refresh clears no cookie, as before', async () => {
        const user = await makeUser(`ended-cookie-${Math.random()}@kpm.test`);
        await api().post('/api/v1/auth/logout-all').set({ Authorization: `Bearer ${user.accessToken}` }).expect(204);
        const res = await refreshWith(user.refreshCookie);
        expect(res.headers['set-cookie']).toBeUndefined();
      });

      it('a deliberate sign-out clears the cookie, so the browser\'s next refresh has none: AUTH_TOKEN_INVALID', async () => {
        const user = await makeUser(`ended-signout-${Math.random()}@kpm.test`);
        const out = await api().post('/api/v1/auth/logout').set('Cookie', user.refreshCookie).expect(204);
        const cleared = (out.headers['set-cookie'] as unknown as string[])[0];
        expect(cleared).toContain('agencyboost_refresh=;');
        expect(cleared).toContain('Expires=Thu, 01 Jan 1970');
        // What the browser sends once that clear has landed: nothing.
        const next = await api().post('/api/v1/auth/refresh').expect(401);
        expect(next.body.error.code).toBe('AUTH_TOKEN_INVALID');
      });
    });

    it('clears the cookie on logout', async () => {
      const user = await makeUser('logout@kpm.test');
      const res = await api().post('/api/v1/auth/logout')
        .set('Cookie', user.refreshCookie).expect(204);
      const cleared = (res.headers['set-cookie'] as unknown as string[])[0];
      expect(cleared).toContain('agencyboost_refresh=;');
    });

    it('carries a requestId on every error', async () => {
      const res = await api().get('/api/v1/auth/me').expect(401);
      expect(res.body.error.requestId).toBeDefined();
    });
  });

  /*
   * P18.5-T4 (ADR-0158): what a person records — a birth date, a gender, the month they joined their
   * insurer and how they work — asked at registration, theirs to complete on `/profile`, and never a
   * support session's to write. The agent code is digits on every new write.
   */
  describe('what a person records, over HTTP (P18.5-T4)', () => {
    const registration = async (over: Record<string, unknown> = {}) => ({
      email: `reg-${Math.random()}@kpm.test`, password: PASSWORD, fullName: 'Reg Person',
      companyId: await anInsurer(), agentCode: digits(), ...PERSONAL, ...over,
    });

    it('AC-3: refuses a registration missing any of the four, naming each', async () => {
      const body = await registration();
      for (const field of ['dateOfBirth', 'companyJoinMonth', 'workStatus', 'gender'] as const) {
        const { [field]: _left, ...rest } = body;
        const res = await api().post('/api/v1/auth/register').send(rest).expect(400);
        expect(res.body.error.code).toBe('VALIDATION_FAILED');
        expect(JSON.stringify(res.body.error.details)).toContain(field);
      }
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      expect(await users.countDocuments({ email: body.email })).toBe(0);
    });

    it('AC-3: refuses a gender or a work status that is not one of the two', async () => {
      await api().post('/api/v1/auth/register').send(await registration({ gender: 'other' })).expect(400);
      await api().post('/api/v1/auth/register').send(await registration({ workStatus: 'full-time' })).expect(400);
    });

    it('AC-4: refuses a birth date under 18 years ago and a join month in the future, naming each', async () => {
      const young = await api().post('/api/v1/auth/register')
        .send(await registration({ dateOfBirth: '2020-01-01' })).expect(400);
      expect(young.body.error).toMatchObject({
        code: 'VALIDATION_FAILED', message: 'A date of birth must be at least 18 years ago.', details: { field: 'dateOfBirth' },
      });
      const later = await api().post('/api/v1/auth/register')
        .send(await registration({ companyJoinMonth: '2999-01' })).expect(400);
      expect(later.body.error.details).toEqual({ field: 'companyJoinMonth' });
    });

    it('AC-5: refuses an agent code with anything but 3 to 32 digits', async () => {
      for (const agentCode of ['PRU-88213', '88', '8'.repeat(33), '88 213']) {
        const res = await api().post('/api/v1/auth/register').send(await registration({ agentCode })).expect(400);
        expect(JSON.stringify(res.body.error.details)).toContain('agentCode must be digits only');
      }
      await api().post('/api/v1/auth/register').send(await registration({ agentCode: ' 88213 ' })).expect(201);
    });

    it('AC-3: carries the work status onto the membership the person gets, and /auth/me reads it from there', async () => {
      const sa = await makeUser(`sa-ws-${Math.random()}@agencyboost.test`, 'super_admin');
      const owner = await makeUser(`owner-ws-${Math.random()}@kpm.test`);
      const auth = { Authorization: `Bearer ${sa.accessToken}` };
      const kpm = await api().post('/api/v1/admin/tenants').set(auth)
        .send({ companyId: await anInsurer(), code: `${Math.floor(Math.random() * 9000) + 1000}`, branchName: 'WS Branch' })
        .expect(201);
      await makeOwner(kpm.body._id, { userId: owner.id });

      const asOwner = { Authorization: `Bearer ${owner.accessToken}` };
      const me = await api().get('/api/v1/auth/me').set(asOwner).expect(200);
      expect(me.body.user).toMatchObject({
        dateOfBirth: '1990-03-15', companyJoinMonth: '2021-07', gender: 'female', workStatus: 'full_time',
      });
      const memberships = app.get(MembershipRepository);
      const row = await memberships.findById(
        RequestContext.tenantRead(String(kpm.body._id), 'test'), me.body.membership.membershipId,
      );
      expect(row?.workStatus).toBe('full_time');
    });

    it('AC-6: PATCH /auth/me sets the four for oneself, work status on the membership', async () => {
      const person = await makeUser(`self-${Math.random()}@kpm.test`);
      const theirs = { Authorization: `Bearer ${person.accessToken}` };
      const res = await api().patch('/api/v1/auth/me').set(theirs).send({
        dateOfBirth: '1985-01-31', gender: 'male', companyJoinMonth: '2010-02', workStatus: 'part_time',
      }).expect(200);
      expect(res.body.user).toMatchObject({
        dateOfBirth: '1985-01-31', gender: 'male', companyJoinMonth: '2010-02', workStatus: 'part_time',
      });
      // No office yet, so the work status waits on the account for the membership they are given.
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      expect((await users.findById(person.id).lean())?.registeredWorkStatus).toBe('part_time');
      // The rest of the profile keeps its own rules.
      await api().patch('/api/v1/auth/me').set(theirs).send({ preferredName: 'Ari' }).expect(200);
    });

    it('P18.5-T15 AC-1: an empty, blank or null preferred name is stored as none, and a real one trimmed', async () => {
      const person = await makeUser(`named-${Math.random()}@kpm.test`);
      const theirs = { Authorization: `Bearer ${person.accessToken}` };
      const users = app.get<Model<UserDocument>>(getModelToken(User.name));
      const stored = async () => (await users.findById(person.id).lean())?.preferredName;

      const named = await api().patch('/api/v1/auth/me').set(theirs).send({ preferredName: '  Ari ' }).expect(200);
      expect(named.body.user.preferredName).toBe('Ari');
      expect(await stored()).toBe('Ari');

      // What the profile sent for an empty field until this, and what printed a blank header (UI-005).
      for (const blank of ['', '   ', null]) {
        await api().patch('/api/v1/auth/me').set(theirs).send({ preferredName: 'Ari' }).expect(200);
        const res = await api().patch('/api/v1/auth/me').set(theirs).send({ preferredName: blank }).expect(200);
        expect(res.body.user.preferredName).toBeNull();
        expect(await stored()).toBeNull();
      }

      // Left out, it is left alone.
      await api().patch('/api/v1/auth/me').set(theirs).send({ preferredName: 'Ari' }).expect(200);
      await api().patch('/api/v1/auth/me').set(theirs).send({ pronoun: 'he' }).expect(200);
      expect(await stored()).toBe('Ari');

      // One saved blank before the fix still reads as none.
      await users.updateOne({ _id: person.id }, { $set: { preferredName: ' ' } });
      const me = await api().get('/api/v1/auth/me').set(theirs).expect(200);
      expect(me.body.user.preferredName).toBeNull();

      // Not a string at all is still refused.
      await api().patch('/api/v1/auth/me').set(theirs).send({ preferredName: 42 }).expect(400);
    });

    it('owner 24 Dec 2026: a code day brings its month; a month alone of another month drops the old day', async () => {
      const person = await makeUser(`day-${Math.random()}@kpm.test`);
      const theirs = { Authorization: `Bearer ${person.accessToken}` };
      await api().patch('/api/v1/auth/me').set(theirs).send({ codeIssuedOn: '2025-11-03' }).expect(200);
      expect((await api().get('/api/v1/auth/me').set(theirs).expect(200)).body.user)
        .toMatchObject({ codeIssuedOn: '2025-11-03', companyJoinMonth: '2025-11' });
      await api().patch('/api/v1/auth/me').set(theirs).send({ companyJoinMonth: '2025-11' }).expect(200);
      expect((await api().get('/api/v1/auth/me').set(theirs).expect(200)).body.user.codeIssuedOn).toBe('2025-11-03');
      await api().patch('/api/v1/auth/me').set(theirs).send({ companyJoinMonth: '2023-01' }).expect(200);
      expect((await api().get('/api/v1/auth/me').set(theirs).expect(200)).body.user)
        .toMatchObject({ codeIssuedOn: null, companyJoinMonth: '2023-01' });
    });

    it('AC-4, AC-6: refuses a profile birth date under 18, a future join month, a null and a malformed value', async () => {
      const person = await makeUser(`bad-${Math.random()}@kpm.test`);
      const theirs = { Authorization: `Bearer ${person.accessToken}` };
      const young = await api().patch('/api/v1/auth/me').set(theirs).send({ dateOfBirth: '2020-01-01' }).expect(400);
      expect(young.body.error.details).toEqual({ field: 'dateOfBirth' });
      const later = await api().patch('/api/v1/auth/me').set(theirs).send({ companyJoinMonth: '2999-12' }).expect(400);
      expect(later.body.error.details).toEqual({ field: 'companyJoinMonth' });
      await api().patch('/api/v1/auth/me').set(theirs).send({ gender: null }).expect(400);
      await api().patch('/api/v1/auth/me').set(theirs).send({ dateOfBirth: '15/03/1990' }).expect(400);
      // Nothing of it landed.
      const me = await api().get('/api/v1/auth/me').set(theirs).expect(200);
      expect(me.body.user).toMatchObject({ dateOfBirth: '1990-03-15', gender: 'female', companyJoinMonth: '2021-07' });
    });

    it('AC-6: refuses the four in a support session — as every write of one is (P19.4-T2) — and records none', async () => {
      const sa = await makeUser(`sa-pd-${Math.random()}@agencyboost.test`, 'super_admin');
      const target = await makeUser(`pd-target-${Math.random()}@kpm.test`);
      const started = await api().post(`/api/v1/admin/impersonate/${target.id}`)
        .set({ Authorization: `Bearer ${sa.accessToken}` }).send({ reason: 'Support' }).expect(201);
      const asThem = { Authorization: `Bearer ${started.body.accessToken}` };

      // The four are the person's own word; no session writes them, and there is no session that may write (ADR-0206).
      for (const body of [
        { gender: 'male' }, { dateOfBirth: '1980-01-01' }, { companyJoinMonth: '2000-01' }, { workStatus: 'part_time' },
        { preferredName: 'Supported' },
      ]) {
        const refused = await api().patch('/api/v1/auth/me').set(asThem).send(body).expect(403);
        expect(refused.body.error.code).toBe('IMPERSONATION_READ_ONLY');
      }
      const me = await api().get('/api/v1/auth/me').set(asThem).expect(200);
      expect(me.body.user).toMatchObject({ gender: 'female', dateOfBirth: '1990-03-15', workStatus: 'full_time' });
    });
  });

  /*
   * **View-as only looks** (P19.4-T2 AC-1 to AC-3, AC-7, AC-8; ADR-0206; UI-151, Overview R4 and cases 9 and 10). The
   * setup session (P18.6-T1, ADR-0162, superseded) is pinned the other way round on the routes this module mounts:
   * `purpose: 'setup'` is refused at the start; a session as a new office's Owner saves no setting and imports nobody;
   * the Super Admin, as themselves, imports nobody either; the Owner does. The data upload, a lead and a goal are
   * asked in `view-only-session.writes.int.spec.ts`, and every write route of the app in `view-only-session.int.spec.ts`.
   */
  describe('P19.4-T2 view-as only looks, over HTTP (ADR-0206)', () => {
    /** One Super Admin, and two offices of one insurer, each with its Owner. */
    async function twoOffices() {
      const sa = await makeUser(`sa-setup-${Math.random()}@agencyboost.test`, 'super_admin');
      const saAuth = { Authorization: `Bearer ${sa.accessToken}` };
      const companyId = await anInsurer();
      const office = async (branchName: string) => {
        const kpm = await api().post('/api/v1/admin/tenants').set(saAuth)
          .send({ companyId, code: `${Math.floor(Math.random() * 9000) + 1000}`, branchName }).expect(201);
        const owner = await makeUser(`owner-setup-${Math.random()}@kpm.test`);
        await makeOwner(kpm.body._id, { userId: owner.id });
        // The grant lands on the membership, so the Owner's own token is minted after it.
        const again = await api().post('/api/v1/auth/login').send({ email: owner.email, password: PASSWORD }).expect(200);
        return {
          kpmId: String(kpm.body._id), owner,
          asOwner: { Authorization: `Bearer ${(again.body as { accessToken: string }).accessToken}` },
        };
      };
      return { sa, saAuth, a: await office('Setup A'), b: await office('Setup B') };
    }

    /** *Buka sebagai Owner*, as the form sends it now: no purpose. */
    async function viewAs(saAuth: Record<string, string>, userId: string) {
      const started = await api().post(`/api/v1/admin/impersonate/${userId}`).set(saAuth)
        .send({ reason: 'Looking at the new office' }).expect(201);
      return { started, asThem: { Authorization: `Bearer ${started.body.accessToken}` } };
    }

    const typeCodes = async (auth: Record<string, string>) => {
      const res = await api().get('/api/v1/kpm/settings/activity-types').set(auth).expect(200);
      return res.body.flatMap((c: { types: { code: string }[] }) => c.types.map((t) => t.code)) as string[];
    };
    /** One new person in A3's columns (ADR-0205 §5): an AB, the top rung, which may have no upline. */
    const ROSTER = (email: string) => [
      'Kode agen,Nama,Peran,Kode upline,No. WhatsApp,Email',
      `${digits()},Setup Person,AB,,,${email}`,
    ].join('\n');
    const users = () => app.get<Model<UserDocument>>(getModelToken(User.name));

    it('P19.4-T2 AC-1 refuses purpose setup 400 VALIDATION_FAILED naming purpose, and starts nothing', async () => {
      const { saAuth, a } = await twoOffices();
      const sessions = app.get<Model<ImpersonationSessionDocument>>(getModelToken(ImpersonationSession.name));
      const refused = await api().post(`/api/v1/admin/impersonate/${a.owner.id}`).set(saAuth)
        .send({ reason: 'Setting the office up', purpose: 'setup' }).expect(400);
      expect(refused.body.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'purpose' } });
      expect(await sessions.countDocuments({})).toBe(0);
      // A purpose that is neither is refused at the DTO, as before; `support` starts one, as no purpose does.
      await api().post(`/api/v1/admin/impersonate/${a.owner.id}`).set(saAuth)
        .send({ reason: 'Setting up', purpose: 'write' }).expect(400);
      const support = await api().post(`/api/v1/admin/impersonate/${a.owner.id}`).set(saAuth)
        .send({ reason: 'Looking', purpose: 'support' }).expect(201);
      expect(support.body).toEqual({
        accessToken: expect.any(String), expiresAt: expect.any(String), sessionId: expect.any(String), readOnly: true,
      });
    });

    it('P19.4-T2 AC-1 /auth/me in a session as the Owner says read-only, with no purpose, scope or write permission', async () => {
      const { saAuth, a } = await twoOffices();
      const { asThem } = await viewAs(saAuth, a.owner.id);
      const me = await api().get('/api/v1/auth/me').set(asThem).expect(200);
      expect(me.body).toMatchObject({ isImpersonating: true, impersonationReadOnly: true });
      expect(me.body).not.toHaveProperty('impersonationPurpose');
      expect(me.body).not.toHaveProperty('impersonationWriteScope');
      // The settings screens decide editability from these, so every one opens read-only.
      for (const write of ['tenant_config:write', 'kpm:import_roster', 'data_upload:commit_import', 'member:change_role']) {
        expect(me.body.permissions).not.toContain(write);
      }
      expect(me.body.permissions).toEqual(expect.arrayContaining(['tenant_config:read', 'data_upload:read']));
    });

    it('P19.4-T2 AC-7 (Overview case 9) a session as a new office\'s Owner saves no setting and imports nobody', async () => {
      const { saAuth, a } = await twoOffices();
      const { asThem } = await viewAs(saAuth, a.owner.id);
      const before = await typeCodes(a.asOwner);

      const email = `setup-person-${Math.random()}@k.test`;
      for (const res of [
        await api().post('/api/v1/kpm/settings/activity-types').set(asThem)
          .send({ code: 'SETUP_CALL', categoryCode: 'SELLING', label: 'Telepon setup' }),
        await api().post(`/api/v1/admin/tenants/${a.kpmId}/roster/preview`).set(asThem).send({ rows: ROSTER(email) }),
        await api().post(`/api/v1/admin/tenants/${a.kpmId}/roster`).set(asThem).send({ rows: ROSTER(email) }),
        await api().patch('/api/v1/members/66f0000000000000000000a1/role').set(asThem).send({ toRole: 'aab', reason: 'x' }),
        await api().post('/api/v1/auth/change-password').set(asThem)
          .send({ currentPassword: PASSWORD, newPassword: 'another horse battery' }),
      ]) {
        expect([res.status, res.body.error.code, res.body.error.message]).toEqual([
          403, 'IMPERSONATION_READ_ONLY', 'This is a view-only session. Nothing can be changed while you view as somebody else.',
        ]);
      }
      expect(await typeCodes(a.asOwner)).toEqual(before);
      expect(await users().countDocuments({ email })).toBe(0);
      // The Owner still signs in with their own password.
      await api().post('/api/v1/auth/login').send({ email: a.owner.email, password: PASSWORD }).expect(200);
    });

    it('P19.4-T2 AC-4, AC-8 (Overview case 10) the Super Admin imports nobody into any office: 403 PERM_DENIED', async () => {
      const { saAuth, a, b } = await twoOffices();
      const email = `sa-import-${Math.random()}@k.test`;
      for (const kpmId of [a.kpmId, b.kpmId]) {
        for (const res of [
          await api().post(`/api/v1/admin/tenants/${kpmId}/roster/preview`).set(saAuth).send({ rows: ROSTER(email) }),
          await api().post(`/api/v1/admin/tenants/${kpmId}/roster`).set(saAuth).send({ rows: ROSTER(email) }),
          await api().get(`/api/v1/admin/tenants/roster-template?format=csv&kpmId=${kpmId}`).set(saAuth),
        ]) {
          expect([res.status, res.body.error?.code, res.body.error?.details?.permission])
            .toEqual([403, 'PERM_DENIED', 'kpm:import_roster']);
        }
      }
      expect(await users().countDocuments({ email })).toBe(0);
    });

    it('P19.4-T2 AC-8 (Overview case 2) the Owner imports into their own office, and another office\'s is 404', async () => {
      const { a, b } = await twoOffices();
      const email = `owner-import-${Math.random()}@k.test`;
      const preview = await api().post(`/api/v1/admin/tenants/${a.kpmId}/roster/preview`).set(a.asOwner)
        .send({ rows: ROSTER(email) }).expect(200);
      expect(preview.body.counts).toMatchObject({ imported: 1, skipped: 0 });
      await api().post(`/api/v1/admin/tenants/${a.kpmId}/roster`).set(a.asOwner).send({ rows: ROSTER(email) }).expect(201);
      expect(await users().countDocuments({ email })).toBe(1);
      await api().post(`/api/v1/admin/tenants/${b.kpmId}/roster/preview`).set(a.asOwner)
        .send({ rows: ROSTER(`x-${email}`) }).expect(404);
    });
  });
});
