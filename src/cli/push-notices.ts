import 'reflect-metadata';
import type { Writable } from 'node:stream';
import mongoose from 'mongoose';
import { Clock, SystemClock } from '@/common/clock/clock.port';
import { MongoTarget, mongoTargetFrom } from '@/config/mongo-target';
import { ActivityLogRepository } from '@/modules/activity/activity-log.repository';
import { ActivityLog, ActivityLogSchema } from '@/modules/activity/activity-log.schema';
import { CalendarEventRepository } from '@/modules/calendar/calendar-event.repository';
import { CalendarEvent, CalendarEventSchema } from '@/modules/calendar/calendar-event.schema';
import { CampaignRepository } from '@/modules/campaigns/campaign.repository';
import { Campaign, CampaignSchema } from '@/modules/campaigns/campaign.schema';
import { EventRepository, EventRsvpRepository } from '@/modules/events/event.repository';
import { EventRsvp, EventRsvpSchema } from '@/modules/events/event-rsvp.schema';
import { Event, EventSchema } from '@/modules/events/event.schema';
import { LeadRepository } from '@/modules/leads/lead.repository';
import { Lead, LeadSchema } from '@/modules/leads/lead.schema';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { Membership, MembershipSchema } from '@/modules/org/membership.schema';
import { MonthlyAgentDataRepository } from '@/modules/production/monthly-agent-data.repository';
import { MonthlyAgentData, MonthlyAgentDataSchema } from '@/modules/production/monthly-agent-data.schema';
import { RateTable, RateTableSchema } from '@/modules/product-data/rate-table.schema';
import { Product, ProductSchema } from '@/modules/products/product.schema';
import { PushDelivery, PushLanguages } from '@/modules/push/push-delivery';
import { PushScheduler, type TickReport } from '@/modules/push/push-scheduler';
import {
  PushNoticeRepository, PushSettingRepository, PushSubscriptionRepository,
} from '@/modules/push/push.repositories';
import {
  PushNotice, PushNoticeSchema, PushSetting, PushSettingSchema, PushSubscription, PushSubscriptionSchema,
} from '@/modules/push/push.schema';
import { FetchPushTransport, PushTransport, vapidKeysFrom, WebPushSender } from '@/modules/push/web-push/web-push.sender';
import { SurveyParticipation, SurveyParticipationSchema } from '@/modules/surveys/survey-participation.schema';
import { SurveyParticipationRepository, SurveyRunRepository } from '@/modules/surveys/survey.repositories';
import { SurveyRun, SurveyRunSchema } from '@/modules/surveys/survey-run.schema';
import { Kpm, KpmSchema } from '@/modules/tenants/kpm.schema';
import { User, UserSchema } from '@/modules/users/user.schema';

/**
 * **The push notices' run** (P19.41-T3 AC-1; ADR-0300 §7): every five minutes `agencyboost-notify.timer` runs, through
 * `deploy/bin/notify.sh`, in each deployed environment's API container,
 *
 *   node dist/cli/push-notices.js
 *
 * with the API's own database settings and VAPID keys. It writes the scheduled notices due now in every active KPM (N1,
 * N2, N3, N7–N11, N12's reminder) and sends whatever is due — queued ones from quiet hours at 07.00 included.
 *
 * - **Push off — no VAPID keys — is not a failure** (OD-499): it says so and exits `0`, so a timer enabled before the keys
 *   are set reports nothing.
 * - **Safe to repeat**: every notice's key is the notification, the person, the thing and the office day; a second run
 *   writes nothing new and sends only what is still due. Two runs at once share the work: each notice is claimed.
 * - Plain mongoose, as `daily-notices` is: each KPM's rows through its own repositories (`RequestContext.forJob`).
 * - Prints one line per KPM that queued or sent anything. Exits `0` when it ran, `2` on a usage error, `1` otherwise.
 * - **`--status`** (P19.45-T2 AC-2; ADR-0305) prints `push: on` or `push: off` — what `GET /notifications/push` answers,
 *   from the same keys read the same way (`vapidKeysFrom`) — and touches nothing: no database, no push service.
 *   `deploy.sh` asks it of the API it has just switched to, beside checking the timer.
 */
export const USAGE = 'Usage: node dist/cli/push-notices.js [--status]\n'
  + '       Writes the push notices due now in every active KPM (Asia/Jakarta) and sends whatever is due.\n'
  + '       --status prints push: on or push: off, as GET /notifications/push reports it, and does nothing else.';

const SERVER_SELECTION_TIMEOUT_MS = 10_000;

export class CliError extends Error {
  constructor(message: string, readonly exitCode = 1) {
    super(message);
  }
}

export interface Args {
  /** Say whether push is on, and nothing else. */
  status: boolean;
}

export function parseArgs(argv: readonly string[]): Args {
  if (argv.some((arg) => arg === '--help' || arg === '-h')) throw new CliError(USAGE, 2);
  if (argv.length === 1 && argv[0] === '--status') return { status: true };
  const unknown = argv.find((arg) => arg !== '--status') ?? argv[1];
  if (argv.length > 0) throw new CliError(`Unknown argument ${unknown}.\n${USAGE}`, 2);
  return { status: false };
}

/** The report, a line per KPM that did anything. */
export function describeReport(report: TickReport): string {
  if (report.push === 'off') return 'Push is off: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT are not set. Nothing to send.\n';
  const busy = report.offices.filter((o) => o.queued + o.sent + o.skipped + o.failed + o.retried > 0);
  const lines = busy.map((o) => `  ${o.kpmId}: ${o.queued} queued, ${o.sent} sent, ${o.skipped} skipped, `
    + `${o.retried} to retry, ${o.failed} failed`);
  return `Push notices: ${report.offices.length} KPM(s) run, ${busy.length} with notices.\n${lines.map((l) => `${l}\n`).join('')}`;
}

export interface Io {
  stdout: Writable;
  stderr: Writable;
  env: Readonly<Record<string, string | undefined>>;
  /** The clock, for a test; the system's otherwise. */
  clock?: Clock;
  /** How requests reach the push services, for a test; `fetch` otherwise. */
  transport?: PushTransport;
}

export async function run(argv: readonly string[], io: Io): Promise<number> {
  let connection: mongoose.Connection | null = null;
  try {
    const args = parseArgs(argv);
    const clock = io.clock ?? new SystemClock();
    const sender = new WebPushSender(vapidKeysFrom((key) => io.env[key]), io.transport ?? new FetchPushTransport(), clock);
    if (args.status) {
      io.stdout.write(`push: ${sender.enabled ? 'on' : 'off'}\n`);
      return 0;
    }
    if (!sender.enabled) {
      io.stdout.write(describeReport({ push: 'off', offices: [], errors: [] }));
      return 0;
    }
    const target: MongoTarget | null = mongoTargetFrom(io.env);
    if (!target) throw new CliError('MONGODB_URI is not set. Run it where the API runs, with the API\'s environment.');
    const selection = /[?&]serverSelectionTimeoutMS=/i.test(target.uri)
      ? {}
      : { serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS };
    connection = await mongoose.createConnection(target.uri, { dbName: target.dbName, ...selection }).asPromise();
    // Each model handed to the class that types it: the schemas are the API's own.
    const model = (name: string, schema: mongoose.Schema): never => connection!.model(name, schema) as never;
    const notices = model(PushNotice.name, PushNoticeSchema) as mongoose.Model<unknown>;
    // The idempotency index before the first write, on a database the API has not booted against yet.
    await notices.init();

    const delivery = new PushDelivery(
      sender,
      new PushNoticeRepository(notices as never),
      new PushSubscriptionRepository(model(PushSubscription.name, PushSubscriptionSchema)),
      new PushSettingRepository(model(PushSetting.name, PushSettingSchema)),
      new PushLanguages(model(User.name, UserSchema)),
      clock,
    );
    const scheduler = new PushScheduler({
      kpms: model(Kpm.name, KpmSchema),
      members: new MembershipRepository(model(Membership.name, MembershipSchema)),
      calendar: new CalendarEventRepository(model(CalendarEvent.name, CalendarEventSchema)),
      leads: new LeadRepository(model(Lead.name, LeadSchema)),
      events: new EventRepository(model(Event.name, EventSchema)),
      rsvps: new EventRsvpRepository(model(EventRsvp.name, EventRsvpSchema)),
      activity: new ActivityLogRepository(model(ActivityLog.name, ActivityLogSchema)),
      campaigns: new CampaignRepository(model(Campaign.name, CampaignSchema)),
      monthly: new MonthlyAgentDataRepository(model(MonthlyAgentData.name, MonthlyAgentDataSchema)),
      surveyRuns: new SurveyRunRepository(model(SurveyRun.name, SurveyRunSchema)),
      surveyPeople: new SurveyParticipationRepository(model(SurveyParticipation.name, SurveyParticipationSchema)),
      rateTables: model(RateTable.name, RateTableSchema),
      products: model(Product.name, ProductSchema),
    }, delivery, clock);

    const report = await scheduler.tick();
    io.stdout.write(describeReport(report));
    for (const error of report.errors) io.stderr.write(`push-notices: ${error}\n`);
    return report.errors.length > 0 ? 1 : 0;
  } catch (err) {
    if (err instanceof CliError) {
      io.stderr.write(`${err.message}\n`);
      return err.exitCode;
    }
    io.stderr.write(`push-notices failed: ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  } finally {
    await connection?.close().catch(() => undefined);
  }
}

// Run as the command, never on import: the spec imports `run` and drives it itself.
if (require.main === module) {
  void run(process.argv.slice(2), { stdout: process.stdout, stderr: process.stderr, env: process.env })
    .then((code) => process.exit(code));
}
