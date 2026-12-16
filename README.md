# agency-boost-backend

NestJS API for AgencyBoost, a multi-tenant SaaS for insurance agency offices (KPM).

Its app is [`agency-boost-frontend`](https://github.com/agency-boost/agency-boost-frontend), a Next.js app on
Vercel. The two repositories are worked on side by side: clone both into one folder, as `backend/` and `frontend/`
(*Setup*), because a few specs in each read the other at `../frontend` or `../backend`.

Operating the deployed API (secrets, DNS, deploys, rollback, backups and restores, MongoDB upgrades, mail) is in
[`RUNBOOK.md`](RUNBOOK.md). The migrations have their own notes in [`src/migrations/README.md`](src/migrations/README.md).

## Stack

NestJS 10 · MongoDB 7.0 (Mongoose 8) · Google Cloud Storage · Jest · Docker · GitHub Actions · Google Compute
Engine (one VM for staging and production, ADR-0155)

## Setup

### Prerequisites

- **Node 24 and pnpm 10.33.** `package.json` pins both (`engines.node`, `packageManager`). `corepack enable` once per
  machine lets Node supply that pnpm; `npm i -g pnpm@10.33.0` works as well.
- **Docker**, for a local MongoDB 7.0 (a native `mongod` 7.0 serves as well) and for the `deploy/ci/` scripts.
- **`gcloud`**, only if you work on uploads (*Storage is off by default*, below).

### First run

```bash
mkdir agencyboost && cd agencyboost        # one folder for both repositories
git clone https://github.com/agency-boost/agency-boost-backend.git backend
git clone https://github.com/agency-boost/agency-boost-frontend.git frontend

# MongoDB 7.0, the version staging, production and the tests run. It has no password: keep it on loopback.
docker run -d --name agencyboost-mongo -p 127.0.0.1:27017:27017 mongo:7.0

cd backend
pnpm install
cp .env.example .env
```

Then set three things in `.env`:

- `MONGODB_URI=mongodb://127.0.0.1:27017`. `MONGODB_DB_NAME` can stay `agencyboost`: the database is yours alone.
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`: two different values of at least 32 characters each, from
  `openssl rand -base64 48`.
- Leave `GCS_BUCKET` empty and `MAIL_PROVIDER=log` unless you work on uploads or mail.

Every key is described in *Configuration*. A missing or malformed one stops the process at boot, naming the key.

```bash
pnpm migrate       # the API never migrates at boot; run this after pulling a change that adds a migration
pnpm seed:demo     # the demo data (below)
pnpm dev           # http://localhost:3001; OpenAPI at http://localhost:3001/api/docs
```

Then start the app from `../frontend` as its README describes. Its sign-in screen, in `next dev`, lists the seeded
accounts and signs you in with one click.

### The demo data

`pnpm seed:demo` writes a demonstration platform into the database `.env` names: one insurer (Prudential) and the
platform's *Template* company; its offices, chiefly KPM 0417 *BSD City Branch*, which holds the full cast, KPM 0555
*Kelapa Gading Branch*, a second office so tenant isolation is something you can see, and KPM 0999, suspended, plus
smaller offices that each show one state (a subscription, a template, an invitation); and accounts for every role and
every state a screen has to show (an unverified email and a temporary password among them). The cast is chosen to make
states reachable, not to look populous. The content an office would type is in Bahasa Indonesia, as the product's users write it. At the end it
prints a guide naming which account shows what.

| Account | Password | Is |
|---|---|---|
| `superadmin@agencyboost.test` | `demo super admin` | Super Admin, the platform console |
| `owner@kpm0417.test` | `demo password 0417` | KPM Owner of 0417, and an AB at the root of its tree |
| `rina@kpm0417.test` | `demo password rina` | An Agent under the AAB Sari |
| The other seeded accounts, such as `admin@kpm0417.test` (KPM Admin and an AB), `agus@kpm0417.test` (an AB), `sari@kpm0417.test` (an AAB), `budi@kpm0417.test` (an Agent with 42 open leads), `owner@kpm0555.test` | `demo password field`, except the few the guide names with their own | As the guide says |

These are demo credentials: the seed runs locally and on staging, never in production.

- **The seed prints the database and host it writes to** before writing anything.
- **Without `--reset` it leaves rows that exist** and adds what is missing, so a second run writes no duplicate.
  **`pnpm seed:demo --reset` empties the collections the seed owns first**, then seeds.
- **It refuses `NODE_ENV=production`.**
- **Without storage it skips its demonstration PDFs**, and says so.
- **The owner's 23 lessons** are attached only when `SEED_LESSONS_DIR` names the product owner's delivered lesson
  folder (*The owner's 23 lessons*, under *Deployment*), and storage is configured. Without either, the seed skips them
  and says so.

### Storage is off by default

With `GCS_BUCKET` empty the API boots, and every upload, file link and confirm answers `503 STORAGE_NOT_CONFIGURED`;
everything else works. That is allowed only for `NODE_ENV` `development` and `test`.

To work on uploads, use a dev bucket of your own whose CORS allows `POST` from `http://localhost:3000`, and a signer
service account that holds `roles/storage.objectCreator` and `roles/storage.objectViewer` on it and nothing that
deletes, as in staging and production. Your Google account needs `roles/iam.serviceAccountTokenCreator` on that signer.
Then sign in as the signer, so the API's Application Default Credentials can sign upload forms and read links:

```bash
gcloud auth application-default login \
  --impersonate-service-account=<signer>@<project>.iam.gserviceaccount.com
```

```bash
# .env
GCS_BUCKET=<your-dev-bucket>
STORAGE_KEY_PREFIX=dev          # "prod" is refused outside production
```

There is no key file anywhere: plain user credentials cannot sign, and no environment ever holds a JSON key. Run
`pnpm seed:demo --reset` afterwards to get the demonstration files.

### Mail locally

`MAIL_PROVIDER=log` writes each email, links included, to the API's log, so you can register and follow the
verification link without sending anything. To see the emails as a mail client would, run a catcher such as Mailpit
(`docker run -p 8025:8025 -p 1025:1025 axllent/mailpit`), set `MAIL_PROVIDER=smtp`, `SMTP_HOST=localhost`,
`SMTP_PORT=1025`, and read them at `http://localhost:8025`. To send one message with your settings:
`pnpm build && node --env-file=.env dist/cli/send-test-mail.js you@example.com`. A laptop never uses staging's or
production's Resend key. Restart `pnpm dev` after a change to `.env`.

### Tests

| Script | Runs | Needs |
|---|---|---|
| `pnpm test` | Everything but the live-bucket and performance suites | `../frontend` beside this repository (one spec, below) |
| `pnpm test:unit` | `*.spec.ts`, without the integration, tenancy, live and performance suites | The same |
| `pnpm test:integration` | `*.int.spec.ts`: every endpoint's happy path, validation failures and permissions, against an in-memory MongoDB | — |
| `pnpm test:tenancy` | `*.tenancy.spec.ts`: KPM A can neither read nor write KPM B, route by route | — |
| `pnpm test:coverage` | `pnpm test` with the coverage ratchet: global 80%, `src/domain/` 95%, tenancy, permissions, auth and request context 100% | The same as `pnpm test` |
| `pnpm test:performance` | `*.performance.spec.ts`, one suite at a time (`--runInBand`): the read budgets (*Performance*, below) | A machine doing nothing else |
| `pnpm test:storage-live` | `*.live.spec.ts`: signed uploads, links and copies against a real bucket, including that a replayed form, a 26 MB file and a renamed executable are refused | `GCS_LIVE_BUCKET=<bucket>` (and `GCS_LIVE_PREFIX`, default `dev`), with Application Default Credentials impersonating the runtime signer, never yourself. Skipped, saying so, without the bucket |

- **Tests never touch your database and read no `.env`.** Jest's global setup starts `mongodb-memory-server`, and
  each worker gets a database of its own. The first run downloads a MongoDB binary (about 165 MB) into
  `~/.cache/mongodb-binaries` and reuses it after that. Under `NODE_ENV=test`, `app.module.ts` skips `.env`, and a
  suite that boots the real `AppModule` imports `test/boot-env.ts` above it, so a suite runs on a laptop exactly as it
  does on CI.
- **One spec reads the frontend:** `src/domain/constants/language.spec.ts` reads `../frontend/src/i18n/language.ts`,
  so the two halves' language switch cannot drift. Locally it fails without the frontend beside this repository; on
  CI, where this repository is checked out alone, it is skipped.
- **Run the timezone matrix before a PR touching dates**, as CI does. It catches code that reads the server's clock
  instead of the tenant's: `TZ=UTC pnpm test:integration && TZ=America/New_York pnpm test:integration`.
- **The live suite leaves its objects behind**, because the signer cannot delete. Clear them with an identity that
  may: `gcloud storage rm -r "gs://<bucket>/dev/live-test-*" "gs://<bucket>/dev/company/live-test-*"`.

The other scripts: `pnpm lint` (no warnings allowed), `pnpm typecheck`, `pnpm build`, `pnpm migrate`, and
**`pnpm openapi`, which regenerates `openapi.json`**. Run it after any API change and commit the result: CI fails on
a stale document, and the frontend's client is checked against it. `pnpm premium-tables:load` loads a premium-table
package through the API as a Super Admin (`AB_EMAIL` and `AB_PASSWORD`, or `AB_TOKEN`; its usage line says the rest).

### Common problems

| Symptom | Cause |
|---|---|
| `connect ECONNREFUSED 127.0.0.1:27017` when starting the API or seeding | The local MongoDB is not running: `docker start agencyboost-mongo` |
| `Invalid configuration — the process will not start` | The line after it names the key. Usually a JWT secret under 32 characters, or `MONGODB_URI` empty |
| `EADDRINUSE :::3001` | An API you started earlier is still running |
| An upload is refused with `STORAGE_NOT_CONFIGURED` | `GCS_BUCKET` is empty, the local default (*Storage is off by default*) |
| `Permission 'iam.serviceAccounts.signBlob' denied` on an upload or a file link | Your credentials cannot sign as the signer: they must come from `gcloud auth application-default login --impersonate-service-account=…`, and you need `roles/iam.serviceAccountTokenCreator` on it |
| `403` from `storage.googleapis.com` on an upload | The signer lacks `storage.objectCreator` on the bucket, or the form expired. A `403` on sending the same form twice is correct: a replay is refused. A CORS error instead means the bucket's CORS does not allow `POST` from `http://localhost:3000` |
| Every query returns empty | No tenant context: a repository was called outside a request scope |
| Dates off by one | The server clock was read instead of the injected clock and the tenant's timezone |
| `403` where a test expects data | Check what you asserted: across tenants the API answers `404`, never `403` |
| Tests are slow the first time | The in-memory MongoDB binary is downloading |
| `language.spec.ts` fails with `ENOENT` | `../frontend` is missing (*Tests*) |
| `DEP0190 DeprecationWarning … shell option true` from `pnpm dev` | Raised by `@nestjs/cli` 10.4.9, not by this code; it goes with the Nest 11 upgrade. `pnpm start` runs `node dist/main` without the CLI |

## Configuration

The API reads its configuration from the environment and validates it at boot (`src/config/env.validation.ts`). A
missing or malformed key stops the process with *Invalid configuration — the process will not start* and the key
named; on a VM, `deploy.sh` then puts the previous image back. Locally the keys are in `.env`, from `.env.example`. On
each VM environment the whole file is the Secret Manager secret `api-env-<env>`, read **raw**: no quotes, no `$`
expansion, no comment after a value ([`RUNBOOK.md`, *Filling Secret Manager*](RUNBOOK.md#6-filling-secret-manager)).

Defaults are the code's. `.env.example` writes a few differently for a laptop: `LOG_LEVEL=debug`,
`CORS_ORIGINS=http://localhost:3000`, `MAIL_PROVIDER=log`.

| Variable | Required | Default | What it does |
|---|---|---|---|
| `NODE_ENV` | no | `development` | `development`, `test`, `staging` or `production`. Selects a profile and nothing in business logic: `production` hides `/api/docs`, refuses `log` mail and stops on a mail credential the provider refuses; `staging` and `production` require `GCS_BUCKET` and `TRUST_PROXY`. The seed refuses `production` |
| `PORT` | no | `3001` | The HTTP port. On the VM Caddy reaches it over the compose network; it is never published |
| `LOG_LEVEL` | no | `info` | `debug`, `info`, `warn`, `error` or `silent` |
| `MONGODB_URI` | **yes** | — | Locally `mongodb://127.0.0.1:27017`. On the VM the environment's own app user at the compose service `mongo`, never root |
| `MONGODB_DB_NAME` | no | `agencyboost` | The database the API, the migrations and the seed use. On the VM `agencyboost_staging` or `agencyboost`, matching the URI |
| `JWT_ACCESS_SECRET` | **yes** | — | At least 32 characters (`openssl rand -base64 48`), per environment. Rotating it costs each signed-in client one refresh |
| `JWT_REFRESH_SECRET` | **yes** | — | At least 32 characters, different from the access secret. Rotating it signs everybody out |
| `ACCESS_TOKEN_TTL` | no | `15m` | The access token's lifetime |
| `REFRESH_TOKEN_TTL` | no | `30d` | The refresh cookie's lifetime |
| `GCS_BUCKET` | staging, production | unset | The private bucket every file lives in, one per environment. Unset, every upload and file link answers `503 STORAGE_NOT_CONFIGURED` (development and test only). There are no storage credentials in configuration: the client uses Application Default Credentials |
| `GCS_PROJECT_ID` | no | unset | The bucket's project, only when Application Default Credentials cannot tell |
| `STORAGE_KEY_PREFIX` | no | `dev` | `dev`, `staging` or `prod`: the first segment of every object key, `<prefix>/<owner>/<folder>/<id>`. `prod` is required in production and refused everywhere else |
| `MAIL_PROVIDER` | no | unset | `resend`, `gmail`, `sendgrid`, `mailjet`, `clicksend`, `ses`, `smtp` or `log`. A preset fills the host, the port and TLS. Unset, `MAIL_TRANSPORT` decides, and with neither it is `smtp`. **`log` is refused in production** |
| `RESEND_API_KEY` | with `resend` | — | A Resend *Sending access* key, `re_…`, one per environment. Read by nothing else, never logged |
| `MAIL_FROM` | **yes** | — | `AgencyBoost <address>`. With `resend`, an address on the domain verified in Resend (`gmail.com` and reserved domains are refused); with `gmail`, the Gmail address itself |
| `MAIL_REPLY_TO` | no | unset | Where replies go, when not to `MAIL_FROM` |
| `SMTP_HOST` | with `smtp` | the preset's | The relay. With a preset, written only to override it, and boot warns |
| `SMTP_PORT` | no | the preset's; `587` for `smtp` | `465` is implicit TLS, any other port STARTTLS |
| `SMTP_USER` | with a preset | empty | The login. SendGrid's is the literal word `apikey` |
| `SMTP_PASSWORD` | with a preset | empty | The password, API key or Gmail App Password. Never logged |
| `SMTP_TIMEOUT_MS` | no | `5000` | How long an SMTP server may take to answer the dial and to greet, 1000–60000 |
| `MAIL_TRANSPORT` | no | unset | The older key, `smtp` or `log`, read only when `MAIL_PROVIDER` is unset |
| `ANTHROPIC_API_KEY` | no | unset | Reading uploads and illustrations with Claude. **On hold: unset in every environment** (*Reading uploads with Claude*, below). When written it must start `sk-ant-` |
| `ANTHROPIC_MODEL` | no | `claude-opus-5-5` | The model that reads them |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | no; all three or none | unset | Web push's key pair and contact (`mailto:` or `https://`). None: push is off and everything else works. A pair that does not match refuses to boot. On the VMs they come from the secret `api-vapid-<env>`, never from `api-env-<env>` ([`RUNBOOK.md`, *Push notifications*](RUNBOOK.md#12-push-notifications)) |
| `APP_ORIGIN` | no | `http://localhost:3000` | The app's origin, not the API's: every link an email or an invite carries is built from it |
| `CORS_ORIGINS` | in practice | empty | Exact origins, comma-separated, no trailing slash. It is the CORS allow-list and the `Origin` guard on `/auth/login`, `/auth/refresh` and `/auth/logout` (`403 AUTH_ORIGIN_REFUSED`). Empty, the app cannot call the API |
| `COOKIE_CROSS_SITE` | no | `false` | `true` only when the app and the API are on different registrable domains: the refresh cookie becomes `SameSite=None; Secure`, and an `http://` `APP_ORIGIN` is refused. `false` in every environment today, since every host is on `agencyboost.id` |
| `RATE_LIMIT_LOGIN_PER_15M` | no | `5` | Wrong passwords per client address per 15 minutes before sign-in is refused |
| `TRUST_PROXY` | staging, production | unset (trust nothing) | `false`, or the number of proxies in front: `1` behind Caddy. Without it every client has Caddy's address and one person's wrong passwords lock everybody out. `true` is refused: a client could choose its own address with a header |
| `DEFAULT_TENANT_TIMEZONE` | no | `Asia/Jakarta` | Only the default for a tenant created without one. Runtime code reads `kpms.timezone`. `Asia/Jakarta` is the only tenant timezone v1 accepts |
| `APP_BASE_URL` | no | unset | Read by nothing. Accepted, if it is a URL, so an older file still boots |

**Boot also refuses these combinations:** a preset without `SMTP_USER` or `SMTP_PASSWORD`; SendGrid with a user other
than `apikey`; `smtp` without `SMTP_HOST`; `resend` without `RESEND_API_KEY`, or with a key not starting `re_` (quotes
included); `log` mail in production, through either key; `COOKIE_CROSS_SITE=true` with an `http://` `APP_ORIGIN`; two
of the three VAPID keys.

**At start-up** the API logs one line naming the mail provider and the sender, never a password or key, then any
warning, then checks the provider: an SMTP login, or Resend accepting the key. In production a refused login or key
stops the API; elsewhere it is a warning.

**Read by commands and tests, not by the API:**

| Variable | Read by | What it does |
|---|---|---|
| `SEED_LESSONS_DIR` | `pnpm seed:demo` | The owner's lesson folder. Unset, the seed skips the lessons |
| `GCS_LIVE_BUCKET`, `GCS_LIVE_PREFIX` | `pnpm test:storage-live` | The bucket the live suite writes to, and its key prefix (default `dev`) |
| `AB_EMAIL`, `AB_PASSWORD`, or `AB_TOKEN` | `pnpm premium-tables:load` | A Super Admin's sign-in, or an access token |

The VM's own settings (`/opt/agencyboost/env/compose.env`: the API hosts, the image registry and the memory limits) are
written by `bootstrap.sh` and described in [`RUNBOOK.md`, *Memory on the e2-small*](RUNBOOK.md#17-memory-on-the-e2-small).

## The rules that bite here

These are structural guarantees. Each is pinned by tests; breaking one is a bug, not a style choice.

- **Tenant scoping cannot be forgotten.** Every tenant-scoped or per-user collection carries a required `kpmId`, and
  `kpmId` leads every index on it. Queries go through `TenantScopedRepository`
  (`src/common/tenancy/tenant-scoped.repository.ts`), which injects `kpmId` from the request context. **A service
  that injects a Mongoose model directly is a defect**, even when its query is correct today.
- **Super Admin is the only cross-tenant reader**, and only through explicitly named unscoped methods
  (`findInOfficeAcrossTenants`, `countInOfficesAcrossTenants`), never through a missing filter.
- **Every tenant-scoped route has an integration test proving KPM A cannot read or write KPM B** (`*.tenancy.spec.ts`).
- **404, not 403, for a resource in another tenant.** A `403` would confirm that the id exists.
- **Identity is global; participation is per tenant.** `users` holds one account per person. `memberships` holds one
  record per (user, KPM) with the hierarchy role, leader edge, agent code and status. **The membership `_id` is the
  foreign key on every per-user document**, never `userId` and never a name. A person who leaves and rejoins gets a new
  membership, and their history stays with the tenant that owns it.
- **Configuration is never hard-deleted.** Activity types, lead statuses, training modules and their peers carry a
  stable semantic `code` that never changes once published (`SELL_SUBMISSION`), a monotonically increasing `version`,
  and `status: active | archived` with `archivedAt`. Archived configuration stays readable, so historical data still
  renders.
- **Reference by code, never by display position.** Ratio formulas, the goal cascade, activation and analytics refer
  to activity types by `code`. Display order is reorderable; the goal cascade binds to `LEADS_CONTACTED`,
  `SELL_PRESENTATION` and `SELL_SUBMISSION`, not to items 3, 4 and 6.
- **The org hierarchy is append-only.** Leader edges carry `validFrom` and `validTo`; the current one has
  `validTo: null`. Closing an edge writes `validTo` and never deletes the row.
- **Soft delete everywhere.** Every collection has `deletedAt`, and nothing is hard-deleted. Erasure is a deliberate,
  audited, cascading operation (Indonesia's PDP law, UU 27/2022), never a `deleteOne()`.
- **One source per constant.** Every benchmark, threshold, conversion factor and window lives once, in
  `src/domain/constants`, pinned by a unit test. The frontend reads it from the API or mirrors it under a test that
  compares the two; it never declares its own.
- **One definition per metric.** "Active agent", "monthly active agent", "coached", "on track" and "compliant" each
  have exactly one definition, in `src/domain/metrics/registry.ts`. A screen that needs a variant gets a new named
  metric there, never a local reinterpretation.
- **Money is integer minor units** (IDR sen) with an explicit currency, never a float.
- **Time is UTC in storage, and days are the tenant's.** Every "today", "this week" and "this month" resolves in the
  tenant's timezone, read from `kpms.timezone`; v1 accepts only `Asia/Jakarta`, but the column is read every time, so
  the server's zone never decides a day. **Inject the clock port** (`src/common/clock/clock.port.ts`); never
  `new Date()` in a service. CI runs the integration suites under three timezones to catch it.
- **Nothing branches on `NODE_ENV` in business logic.** It selects a configuration profile and nothing else.

## Deployment

**Staging and production share one VM** in one Google Cloud project (ADR-0155, which supersedes ADR-0152 in part). On
it, Docker Compose runs Caddy, one API per environment, and one MongoDB whose data sits on its own disk. Files are in
Cloud Storage (ADR-0153), the frontend is on Vercel, and branches map to environments per ADR-0154. The operator's
procedures are [`RUNBOOK.md`](RUNBOOK.md).

```
 https://staging.agencyboost.id (Vercel) ─┐     https://agencyboost.id (Vercel) ─┐
                                          ▼                                      ▼
 https://staging-api.agencyboost.id ─┐            https://api.agencyboost.id ─┐
                                     ▼                                         ▼
 VM agencyboost-backend (e2-small, 2 GB, Ubuntu 26.04), asia-southeast2-b, project project-2bac9fc9-f453-47b4-a29
   Docker Compose, one project
     caddy :80/:443            two sites, TLS from Let's Encrypt, HSTS, 30 MB bodies          128m
       ├▶ api-staging :3001    NODE_ENV=staging,    database agencyboost_staging              512m
       └▶ api-prod    :3001    NODE_ENV=production, database agencyboost                      512m
            └▶ mongo           127.0.0.1:27017 only; one user per database, readWrite on it   700m
   boot disk   20 GB
   data disk   mongodb, 10 GB, at /mnt/mongo-data   snapshots every 4 h, kept 14 days
   identity    api-runtime (scope cloud-platform), shared by both APIs
 ├─ gs://agencyboost-staging-assets, gs://agencyboost-prod-assets   private; uploads by signed POST
 ├─ gs://agencyboost-backups   prefixes staging/ (7 days) and prod/ (30 days); the VM may add, never delete
 ├─ Secret Manager   api-env-staging, api-env-prod, mongo-root; api-vapid-staging, api-vapid-prod (push, optional)
 └─ Artifact Registry   agencyboost-staging, agencyboost-prod; immutable tags; each written by its own builder

 GitHub Actions ──WIF──▶ gh-builder-<env>: build, push ──▶ gh-deployer-<env>: IAP SSH ──▶ sudo deploy.sh <env> <image@digest>
```

### Environments and branches

| | Branch | API | App (Vercel) | Service on the VM | Database | Registry | Secret |
|---|---|---|---|---|---|---|---|
| **Staging** | `development` | `staging-api.agencyboost.id` | `staging.agencyboost.id` | `api-staging` | `agencyboost_staging` | `agencyboost-staging` | `api-env-staging` |
| **Production** | `main` | `api.agencyboost.id` | `agencyboost.id` | `api-prod` | `agencyboost` | `agencyboost-prod` | `api-env-prod` |

A push to `development` deploys staging. A push to `main`, which arrives through a release PR from `development`
merged with a merge commit, deploys production. There are no per-PR environments. **Release the backend first**, then
promote the frontend on Vercel (the frontend's README, *Deployment (Vercel)*). Staging holds the demo data and nothing
else; **production is never seeded**.

All four hosts share the site `agencyboost.id`, so the refresh cookie stays `SameSite=Lax`
(`COOKIE_CROSS_SITE=false`). Each API accepts its own app's origin and no other, the sibling environment's included.

### What keeps the two apart on one VM, and what does not

What does:
- Each environment has its own API container and env file.
- Each has its own database, reached by **its own MongoDB user, holding `readWrite` on that database and nothing
  else**. `deploy.sh` and `seed.sh` ask Mongo for that user's roles before every deploy and seed, and refuse anything
  wider. The staging seed's `--reset` therefore cannot touch production's database.
- Each has its own bucket, registry and Caddy site.
- Each has its own GitHub identities: the staging deployer may run only `deploy.sh staging …` and `seed.sh staging …`,
  and the production deployer only `deploy.sh prod …`.

**What does not: an accepted risk, recorded in ADR-0155**:
- Both APIs run as the same VM identity, `api-runtime`. Through it the staging API can read production's secret and
  bucket.
- A staging deploy installs `deploy/`'s scripts as root, so whoever can push to `development` can reach production on
  this VM.
- One Mongo and one VM mean one outage takes both down.

ADR-0155 accepted this only while production held no real data, as the product's security requirements set out.
**Production has served real offices since about 2 November 2026 (ADR-0192), so that premise no longer holds**:
production is to move to a VM of its own, the original ADR-0152 shape, or that isolation is to be built. What then
happens to staging is the product owner's open decision; until it is taken, treat every staging change as one that can
reach production.

### Memory

An e2-small has 2 GB. `compose.yml` holds every service to a budget:
- MongoDB: 700m, with a 0.25 GB WiredTiger cache;
- each API: 512m, with `NODE_OPTIONS=--max-old-space-size=384`;
- Caddy: 128m.

`bootstrap.sh` adds 2 GB of swap, which a migration or a seed running beside both APIs leans on. Resize to
**e2-medium** before more offices arrive, or sooner if the staging seed runs out of memory
([`RUNBOOK.md`, *Memory on the e2-small*](RUNBOOK.md#17-memory-on-the-e2-small)).

### What `deploy.yml` does

On a push to `development` or `main`, or by hand from that branch (`workflow_dispatch`):

1. **`target`**: `development` → `staging` and `main` → `production` (on the VM: `staging`, `prod`). A manual run
   must name the environment its branch deploys.
2. **`ci`**: the whole of `ci.yml` (below). Nothing after it runs unless it is green. A manual run may tick
   **`skip_ci`**, for an urgent release of a commit that already passed CI on `development`; build, the pre-deploy
   snapshot, deploy and smoke still run, and a push never skips it.
3. **`build`**: authenticates through Workload Identity Federation as **`gh-builder-<env>`**, which may push to that
   environment's repository and do nothing else. It authenticates with a bare access token, so no credentials file is
   ever written where `COPY . .` could carry it into an image. It builds the `runtime` stage and pushes it to
   `asia-southeast2-docker.pkg.dev/<GCP_PROJECT_ID>/agencyboost-<env>/api`, tagged `<commit>-<run id>-<attempt>`.
   - **Every run builds; nothing is reused.** Production builds from the `main` commit with no build cache imported.
   - Tags are immutable, and this one is unique per build.
4. **`deploy`**: in the GitHub environment, as **`gh-deployer-<env>`**, one at a time per environment and never
   cancelled halfway.
   - **It deploys only if its commit is still the head of the branch.** A re-run always deploys, because that is the
     rollback.
   - A production deploy first snapshots the data disk `mongodb`, which holds both databases; a staging deploy takes no
     snapshot.
   - Then `deploy/` is copied to the VM over IAP, and `sudo /opt/agencyboost/bin/deploy.sh <env> --bundle …
     <image@digest>` runs there, as a systemd unit of its own whose journal the job follows. A dropped SSH session never
     stops a deploy.

   The unit:
   - takes the VM-wide lock, which deploys of both environments, the seed and the backup share;
   - refuses to run unless `/mnt/mongo-data` is mounted and carries the sentinel file;
   - installs the new `compose.yml`, `Caddyfile`, scripts and units, and has Caddy validate a changed Caddyfile;
   - renders `env/api-<env>.env` from `api-env-<env>`. It refuses one whose `NODE_ENV` or `MONGODB_DB_NAME` belongs to
     the other environment, or one with a `<placeholder>` left in it. It appends push's keys from `api-vapid-<env>` when
     that secret has a readable version, and refuses to switch push off where it was on unless the manual run ticked
     **`allow_push_off`**. On the very first deploy it renders `mongo-root` too, and refuses it without all six keys;
   - **proves that environment's database user holds `readWrite` on its own database and nothing else**;
   - warns when mongo's or Caddy's definition in `compose.yml` has changed, without recreating either;
   - pulls the image by digest, and runs that environment's **migrations in a one-off container** while its API keeps
     serving;
   - replaces `api-<env>` and only that container. The old one gets 40 s to finish open requests and queued email,
     and Caddy holds requests through the swap (`lb_try_duration 45s`);
   - waits up to 180 s for it to be **healthy**. A crash, a restart or an unhealthy report puts that environment's
     previous image back, with the env file it last ran with, and fails the job;
   - records the digest and keeps each environment's current and previous images;
   - enables the push timer, and checks that the new API reports push as the env file says.

   A failure before the switch leaves the VM as it was. **A deploy never restarts MongoDB or the other environment's
   API.**
5. **`smoke`**: from outside, against that environment's host:
   - ready is 200;
   - HSTS is set;
   - `/api/v1/auth/me` without a token is 401;
   - CORS answers the app's origin and no other;
   - `/api/docs` is 200 on staging and 404 in production.

   A failed smoke test turns the run red and does not roll back: a person decides.

### GitHub configuration

**No secret is stored in GitHub for this repository's CI or deploy**; every value is an identifier, and Google
credentials come from Workload Identity Federation per run. `deploy/gcp/provision.sh` prints the values. Set them on
both GitHub environments, `staging` and `production`:

| Variable | The same in both | Example |
|---|---|---|
| `GCP_PROJECT_ID` | yes | `project-2bac9fc9-f453-47b4-a29` |
| `GCP_WIF_PROVIDER` | yes | `projects/<number>/locations/global/workloadIdentityPools/github/providers/github-oidc` |
| `GCE_INSTANCE` | yes | `agencyboost-backend` |
| `GCE_ZONE` | yes | `asia-southeast2-b` |
| `GCP_BUILD_SA` | per environment | `gh-builder-staging@…` / `gh-builder-prod@…` |
| `GCP_DEPLOY_SA` | per environment | `gh-deployer-staging@…` / `gh-deployer-prod@…` |
| `API_HOST` | per environment | `staging-api.agencyboost.id` / `api.agencyboost.id` |
| `APP_ORIGIN` | per environment | `https://staging.agencyboost.id` / `https://agencyboost.id` |

The registry is not a variable: it follows from `GCP_PROJECT_ID` and the environment.

**The frontend's repository holds the one secret that concerns this one**: `BACKEND_DEPLOY_KEY`, a read-only deploy
key of this repository, so the frontend's CI can read this repository's `openapi.json` and `src/`
([`RUNBOOK.md`, *GitHub settings*](RUNBOOK.md#73-the-frontends-backend_deploy_key)).

**The environments are the approval gate.** `production` allows deployments from `main` only, and `staging` from
`development` only. The Workload Identity provider accepts a token only from this repository (pinned by numeric id),
and for each environment only from its branch and its workflow files: `deploy.yml`, plus `seed-staging.yml` on
staging. **Renaming either workflow file breaks the login** until `provision.sh` runs again.

### Adopting the VM, step by step

The VM exists already (`agencyboost-backend`, made in the console). These steps make it the deployment target, in this
order. [`RUNBOOK.md`, *Adopting the VM*](RUNBOOK.md#4-adopting-the-vm) has the checks after each one.

1. **Provision the project around it**, from a laptop signed in to `gcloud` as a project Owner. Read the dry run first:

   ```bash
   deploy/gcp/provision.sh --project project-2bac9fc9-f453-47b4-a29 \
     --alert-email <ops address> --dry-run
   ```

   It looks up the two numeric ids WIF is pinned to (the repository's owner and the repository) itself: through `gh`
   when it is signed in (`gh auth login`), else GitHub's public API, which answers only for a public repository. If
   neither can, it stops and says how to read them in a browser (the repository page's source,
   `octolytics-dimension-user_id` and `octolytics-dimension-repository_id`); then pass them with
   `--github-owner-id <n> --github-repo-id <n>`.

   Then run it without `--dry-run`. It creates or adopts:
   - the five service accounts (`api-runtime`, `gh-builder-staging`, `gh-builder-prod`, `gh-deployer-staging`,
     `gh-deployer-prod`) and their roles;
   - the three buckets, with CORS and lifecycle, and the two immutable registries;
   - the three secrets, empty;
   - the WIF pool and provider;
   - the firewall rules: web for this VM, and SSH from IAP only;
   - the static address, promoted from the VM's ephemeral `34.101.182.17`;
   - the snapshot schedule on disk `mongodb`;
   - OS Login, and deletion protection;
   - with `--alert-email`, the backup-failure alert.

   It never stops the VM.
2. **Change the VM's identity.** It runs as the default compute account with limited scopes, so it cannot read Secret
   Manager, sign upload URLs or write a backup. `provision.sh` prints three commands: stop, `set-service-account` to
   `api-runtime` with scope `cloud-platform`, and start. Run them, or re-run `provision.sh` with
   `--apply-vm-identity`. This is a minute or so of downtime, and the address stays because it is static by now.
3. **DNS**: A records for `api.agencyboost.id` and `staging-api.agencyboost.id`, both to the static address.
4. **Fill the three secrets**:
   - `api-env-staging` and `api-env-prod` from [`deploy/env/api.env.example`](deploy/env/api.env.example), one per
     environment;
   - `mongo-root` from [`deploy/env/mongo.env.example`](deploy/env/mongo.env.example).

   Use `gcloud secrets versions add <secret> --data-file=-`, as
   [`RUNBOOK.md`, *Filling Secret Manager*](RUNBOOK.md#6-filling-secret-manager) does, so no secret reaches your shell
   history.
5. **Bootstrap the VM, once**:

   ```bash
   gcloud compute scp --recurse --tunnel-through-iap --zone=asia-southeast2-b deploy agencyboost-backend:agencyboost-bootstrap
   gcloud compute ssh agencyboost-backend --tunnel-through-iap --zone=asia-southeast2-b \
     --command='sudo bash agencyboost-bootstrap/vm/bootstrap.sh && rm -rf agencyboost-bootstrap'
   ```

   On Ubuntu 26.04 (and 24.04, and Debian 12) it does the following:
   - installs Docker. It uses Docker's apt repository when it publishes the release, else Ubuntu's `docker.io` and
     `docker-compose-v2`, and refuses a compose older than 2.30;
   - installs the Cloud CLI;
   - installs the Ops Agent where Google supports the release. Otherwise it warns: logs then stay on the VM, and the
     backup alert stays blind;
   - turns on security updates, and adds 2 GB of swap;
   - sets up the data disk `mongodb`. It is formatted XFS **only if it is blank**, reused as it is if it already holds
     a filesystem, and refused if it holds a partition table;
   - installs `/opt/agencyboost`, the systemd units and timers, and the two deployers' sudoers rules.
6. **Set the GitHub variables** (above), and restrict each environment's deployment branches.
7. **Deploy staging**: run `deploy` from `development`, then `seed staging`.
8. **Deploy production**: run `deploy` from `main`, then create the first Super Admin (below).
9. **Close port 22 to the world.** The default network's `default-allow-ssh` opens it for every VM in the project.
   `provision.sh` prints the command to delete it, and does not run it, because the rule is not this VM's alone.

### On the VM

`/opt/agencyboost` mirrors `deploy/`: `compose.yml`, `Caddyfile`, `bin/` and `mongo/init/`. It also has two
directories of its own:
- `env/`: the rendered secrets, mode 0700;
- `state/staging/` and `state/prod/`: each environment's current and previous digests.

Use `sudo /opt/agencyboost/bin/compose.sh ps` or `… logs api-prod` rather than calling compose directly. Every deploy
and seed is in the journal: `sudo journalctl -u 'agencyboost-deploy-*'`, and `-u 'agencyboost-seed-*'`.

**At boot, `agencyboost.service` runs `compose up --no-recreate`.** It starts the environments that have been deployed,
creates what is missing and starts what is stopped. It never recreates a container whose definition has changed: a
reboot does not restart MongoDB onto a new definition. When `compose.yml` changes mongo's or Caddy's definition, every
deploy prints a loud warning (and a GitHub Actions annotation) until a person recreates that service at a quiet time:
`sudo /opt/agencyboost/bin/compose.sh up --detach --no-deps --force-recreate mongo` (or `caddy`). Recreating mongo
stops both environments for a few seconds
([`RUNBOOK.md`, *Upgrading MongoDB*](RUNBOOK.md#15-upgrading-mongodb)).

Three timers run on the VM: the nightly backup (01:30 Jakarta), the daily run (00:10 Jakarta: the premium-table notices
and the subscription lapses) and push notices (every five minutes). Each reports a failure in the journal
([`RUNBOOK.md`, *The daily run*](RUNBOOK.md#11-the-daily-run)).

### Rolling back

- **Re-run the `deploy` job of an earlier green run** of that environment (Actions → that run → Re-run jobs). It
  deploys that run's digest again; a re-run skips the "still the branch head" check. Nothing is migrated backwards:
  every migration leaves the database readable by the version before it (*CI/CD*, *Migrations*, below).
- Or, on the VM, as an operator:
  `sudo /opt/agencyboost/bin/deploy.sh prod "$(sudo cat /opt/agencyboost/state/prod/previous)"` (with `staging` in both
  places for staging).
- A deploy whose image never turns healthy has already rolled itself back; the job is red.
- Data: the scheduled snapshots, production's pre-deploy snapshot, and the nightly dumps (below).

The details, an older digest and the frontend's half are in [`RUNBOOK.md`, *Rollback*](RUNBOOK.md#13-rollback).

### Seeding staging

Actions → **seed staging** → run from `development`, typing `reset staging`. It builds the `tools` image into
`agencyboost-staging` and runs `sudo /opt/agencyboost/bin/seed.sh staging …` on the VM, in a systemd unit of its own.
- **It connects as staging's database user**, after proving that user's only role is `readWrite` on
  `agencyboost_staging`, so its `--reset` cannot touch production's database.
- The workflow has a concurrency group of its own, and the VM's lock keeps it apart from deploys and backups.

Production cannot be seeded at all: the workflow has no production path, `seed.sh` takes `staging` and nothing else,
and the sudoers rules allow it to staging's deployer alone.

### The first Super Admin

A production database starts with nobody who can sign in until one is made, once, by hand. Production has one already;
this is for a database built from nothing:

```bash
gcloud compute ssh agencyboost-backend --tunnel-through-iap --zone=asia-southeast2-b
sudo /opt/agencyboost/bin/create-super-admin.sh prod owner@example.com --name "Full Name"
```

The password is asked for twice and never echoed. It runs in `api-prod`, so the account lands in production's
database. It refuses when a Super Admin already exists; after the first, make others from the console.

### Reading uploads with Claude

*Unggah file* and the illustration's reading can send uploaded files to Anthropic's Claude API (ADR-0259) with
`ANTHROPIC_API_KEY`, a key of each environment's own. **That is on hold** (ADR-0262): **no environment has an
`ANTHROPIC_API_KEY`, and none is to be added** until the product owner lifts the hold. The API is built to run without
it: the screens say reading is not switched on, `POST` to either reading endpoint answers `503 AI_READING_OFF`, and the
premium table's own Excel/CSV upload works. When the hold is lifted, the key goes into a new version of
`api-env-<env>` and the same image is redeployed; no code changes. The key is checked for its shape at boot
(`sk-ant-…`), never logged, and read only by `src/modules/product-data/ai/claude-reader.ts`. Tests never call the API:
they inject a fake reader (`PRODUCT_DATA_READER`).

### Mail

**The provider is chosen by the environment alone** (ADR-0182): `MAIL_PROVIDER` is `resend`, `gmail`, `sendgrid`,
`mailjet`, `clicksend`, `ses`, `smtp` (any relay `SMTP_HOST` names) or `log`
(`src/modules/notifications/mail-provider.ts`).

**Every email goes through Resend** (ADR-0244): `MAIL_PROVIDER=resend` sends through Resend's HTTP API
(`resend.adapter.ts`, `resend-client.ts`) with `RESEND_API_KEY`, a *Sending access* key of each environment's own, from
an address on the domain verified in Resend (`MAIL_FROM=AgencyBoost <no-reply@notify.agencyboost.id>`). It throttles
itself to five requests a second, retries a rate limit, a conflict, a server error or a timeout under one idempotency
key, and records Resend's id for each email on its notification row (`delivery.email.providerMessageId`). Gmail, from
the product's account with an App Password per environment (ADR-0186), is the **manual rollback**: an edit of
`api-env-<env>` and a redeploy, never an automatic fallback. Which one an environment uses is the `MAIL_PROVIDER` line
of its secret, and the API's first log lines name it.

Every email is multipart, its HTML derived from the text, with `MAIL_REPLY_TO` when set. To switch, add a new version of
`api-env-<env>` and redeploy the same image. Then send one message with that environment's settings and look in the
inbox and the spam folder:

```bash
sudo /opt/agencyboost/bin/send-test-mail.sh staging you@example.com    # node dist/cli/send-test-mail.js in api-staging
```

It prints the provider and the server's answer (with Resend, `Resend id: …`), never the password or the key, and
exits 0 when the server accepted the message. Resend's setup step by step, the Gmail fallback, switching and staying
out of spam: [`RUNBOOK.md`, *Mail*](RUNBOOK.md#19-mail).

### The Prudential proposal fields

The owner's Prudential proposal-fields draft of 3 November 2026 is written into one company's catalogue by the operator
(ADR-0225):

```bash
sudo /opt/agencyboost/bin/import-proposal-fields.sh prod prudential   # node dist/cli/import-proposal-fields.js in api-prod
```

It matches products by code, writes only fields nobody has edited, never overwrites a Super Admin's, reports what it
wrote, left unchanged, skipped and could not find, and changes nothing on a second run. Exit 0 when it ran.

### The owner's 23 lessons

The owner's 23 training lessons are attached to one company's template modules by the operator, **never from the
image**. They come from the product owner's delivered lesson folder: 23 numbered lesson folders, an `index.html` and a
`_pdf-upload/` folder of the lessons' A4 PDFs. It is not in this repository; obtain it from the product owner. Copy it to
the VM, then:

```bash
sudo /opt/agencyboost/bin/import-lessons.sh prod prudential ~/training-modules --from-kpm 00001 --dry-run
sudo /opt/agencyboost/bin/import-lessons.sh prod prudential ~/training-modules --from-kpm 00001   # node dist/cli/import-lessons.js in api-prod
```

`--from-kpm` reads which lesson each module takes from that KPM's own lesson PDFs (production's KaiZen, KPM `00001`);
without it a module takes the lesson titled as it is. Each lesson goes first in its modules with its A4 PDF beside it,
in a new published version of the template's *Training*; no KPM is written. Its last line is one summary, all zeros on a
second run. The demo seed does the same when `SEED_LESSONS_DIR` names the folder. The steps, per company, are in
[`RUNBOOK.md`](RUNBOOK.md#10-the-owners-lessons-and-the-prudential-proposal-fields).

### Backups

- **Snapshots of the data disk `mongodb`**:
  - every 4 hours, kept 14 days, covering both databases, since there is one disk;
  - every production deploy takes one first. Those are labelled `predeploy=true` and **do not expire**: the deployer
    may create them but not delete them, so prune them by hand:
    `gcloud compute snapshots list --project=project-2bac9fc9-f453-47b4-a29 --filter="labels.predeploy=true AND creationTimestamp<-P30D" --format="value(name)"`.
- **`mongodump`, nightly** at 01:30 Jakarta time (`agencyboost-backup.timer`), one archive per deployed environment's
  database:
  - `gs://agencyboost-backups/prod/…`, kept 30 days;
  - `gs://agencyboost-backups/staging/…`, kept 7 days.

  The VM's role on that bucket creates, lists and reads objects, and can neither delete nor overwrite one.
  `sudo systemctl start agencyboost-backup` takes one now.
- **A failed backup reports itself**: its `OnFailure=` unit logs `AGENCYBOOST_BACKUP_FAILED`, which the alert from
  `provision.sh --alert-email` mails out. Without the Ops Agent or the alert, look for it with
  `journalctl -t agencyboost-backup -p err`, and read **why** with `journalctl -u agencyboost-backup -n 40`: the first
  shows only that a run failed.
- Both kinds live in this one project, so **neither survives the project being deleted**. A backup bucket in a
  separate project, or a locked retention policy, is not built yet.
- Restore drills, real restores, Mongo upgrades and secret rotation are in
  [`RUNBOOK.md`, *Backups and restore*](RUNBOOK.md#14-backups-and-restore) and the sections after it.

The Vercel function files (`vercel.json`, `api/index.js`, `src/serverless.ts`, `public/`) are the API's retired staging
path (ADR-0041). Nothing deploys them.

## CI/CD

**`ci.yml`** runs on every pull request, and as the first job of every deploy (`workflow_call`), on Node 24:

| Job | What fails it |
|---|---|
| `quality` | Unscoped `pnpm.overrides` (below); `pnpm lint`; `pnpm typecheck`; `pnpm test:unit`; `openapi.json` not what `pnpm openapi` produces |
| `integration` | `test:integration` and `test:tenancy`, each under `TZ=UTC`, `Asia/Jakarta` and `America/New_York` |
| `coverage` | The coverage ratchet: global 80%, domain 95%, tenancy and permissions 100% branch |
| `performance` | `pnpm test:performance`: a read over its budget at p95, one suite at a time (*Performance*, below). No other run includes these suites (`jest.config.ts` says why) |
| `audit` | `pnpm audit --audit-level high`. It ignores two advisories, the two ids in `pnpm.auditConfig.ignoreGhsas`. **GHSA-vfj7-8cjw-p6xm** (`braces` ≤ 3.0.3, stack exhaustion on deeply nested patterns) has no patched release. It reaches this repository only through build and test tooling (`@nestjs/cli`'s file watcher, Jest's glob matching), and every pattern it is given is one we wrote, never a user's; it comes off the day a patched release appears. **GHSA-qmhq-mh7j-xr7c** (the `mongodb` driver before 7.8.0 follows an SRV record outside the expected domain) is patched only in driver 7, and Mongoose 8 pins driver 6 (`mongoose>mongodb` is held at 6.22 for GHSA-77w5-j825-v4qm). It needs a `mongodb+srv://` connection string, and staging and production connect with `mongodb://…@mongo:27017` (`deploy/env/api.env.example`), so no deployed API resolves an SRV record. It comes off with the move to Mongoose 9, whose driver is 7.9, **by 31 January 2027** (ADR-0307); that move changes the query types the tenant-scoped repositories are written in (`FilterQuery` and the query overloads: 91 type errors when tried), so it is a change of its own. Until then, a deployment that switches to a `mongodb+srv://` address lands Mongoose 9 first. Every other high or critical advisory fails the job |
| `container` | The runtime or tools image does not build. The runtime image runs as root, cannot load argon2, or its readiness does not answer 200 beside a database, 503 once the database stops, and 200 when it returns (`deploy/ci/container-smoke.sh`). Either image carries a `gha-creds*` credentials file or an `.env`: the job plants decoys of both in the build context first (`deploy/ci/no-secrets-in-image.sh`) |
| `scripts` | `bash -n` or shellcheck on any `deploy/**/*.sh`. Or `deploy/compose.yml` that does not resolve, publishes an API, binds Mongo beyond loopback, would create the data directory, gives an environment's API (or the staging seed) the other environment's env file, or leaves a service without a memory limit or an API without a heap cap (`deploy/ci/compose-config.sh`) |

The `deploy/ci/` scripts run the same on a laptop with Docker, from this directory.

**Every `pnpm.overrides` entry is scoped to a dependency path**, `"parent>child"`, never a bare package name, and
`quality` fails on a bare one. A transitive advisory is fixed with an override, and a bare override moves every copy of
that package in the tree, including those an unrelated consumer needs at an older major. That happened once: a bare
`glob` override collapsed every `glob` to v13 and broke `test-exclude@6`, which needs glob 7's callable export, and it
surfaced only on a clean install, because a stale `node_modules` kept the old copy. An override comes off once its
parent ships the fix. The threshold is never lowered to make an advisory pass.

**Jest reads no `.env`.** Under `NODE_ENV=test`, `app.module.ts` skips the file, and a suite that imports the real
`AppModule` imports `test/boot-env.ts` above it, so a suite runs on a laptop exactly as it does on CI.

**Every action in every workflow is pinned by commit**, with its version in a comment beside it. A tag can be moved,
and whoever moves it would run with this repository's deploy identity. **`.github/dependabot.yml`** proposes new pins
weekly, as ordinary PRs. The Dockerfile's base image and `deploy/compose.yml`'s images are pinned by digest too, and
moved by hand. Every workflow's token is read-only (`permissions: contents: read`); the deploy jobs add only
`id-token: write`, for Workload Identity Federation.

**`deploy.yml`** is above. **`seed-staging.yml`** is manual, staging only.

### Performance

`pnpm test:performance` holds the API's reads to their budgets. Each `*.performance.spec.ts` seeds an office at scale
beside a second one (up to the v1 ceiling of **500 members per KPM**, with a year of activity, leads and sessions),
reads each endpoint twenty times, and asserts the p95 of those reads, server time only. The budgets:

| Read | p95 budget |
|---|---|
| An API read: the agent's day, Summary, compliance, ratios, the Dashboard's widest preset, a goal plan, a lead list, the calendar, the coach's reads, a unit's coaching roster | 300 ms |
| Saving a day of activity | 500 ms |
| The Unit Dashboard for a unit of 50; events, their list and their summary; a campaign's dialog | 2 s |
| At the 500-member ceiling: *KPM Overview* and its *Performa vs target*; each category of the Owner's compliance tree; a Strategic Leader Forum meeting, the forum list and the scorecard | 3 s |

At the ceiling the Unit Dashboard (5 s), the whole coaching roster (3 s) and a campaign's standings (5 s) are
recorded rather than budgeted, with a bound that catches a read gone per person. The suites also assert each read's
query plan: no `COLLSCAN` on a tenant-scoped collection, and a number of queries that does not grow with the office. They run alone, in a CI job of their own, because a p95 taken beside other
workers, or under coverage instrumentation, measures those and not the read. The CI runner has two vCPUs, and its
timings are the ones a budget must hold on. A budget that fails is reported and investigated, not raised.

### Migrations

Schema changes ship as versioned, forward-only, idempotent migrations in `src/migrations/`, listed in
`src/migrations/migrations.ts` ([`src/migrations/README.md`](src/migrations/README.md)). On a VM, `deploy.sh` runs
them in a one-off container of the new image **while the old version keeps serving**, and replaces the API only if
they succeed; a failed migration leaves the old version running and the workflow red. Locally, `pnpm migrate`.

**Every migration leaves the database readable by the version before it**, because a rollback returns to the previous
image without reversing anything. A change that cannot be rolled forward safely is split into deploys: the additive
change, then the backfill, then the change that depends on them. `src/migrations/migrations.empty-db.spec.ts` runs the
whole list twice on an empty database, in the unit tests, and asserts the second run changed nothing.

### How the two repositories' workflows fit together

- **Backend** (this repository): `ci.yml` on every pull request, and as `deploy.yml`'s first job on every push to
  `development` (staging) and `main` (production); `seed-staging.yml` by hand. The backend deploys itself.
- **Frontend**: its own CI on every pull request and every push to `development` and `main`, cloning this repository
  beside it read-only with `BACKEND_DEPLOY_KEY`. **Vercel builds the frontend**: `development` is served at
  `staging.agencyboost.id` as soon as it builds, and `main` produces a staged production deployment that a person
  promotes by hand.
- **A release** is a release PR `development → main` in each repository with changes. **Release the backend first**:
  merge its release PR, let `deploy.yml` deploy and smoke-test production, then merge the frontend's and promote its
  staged deployment once its CI is green. The API's changes are additive (`v1`; a field or an endpoint is added, never
  renamed or removed in place), so a new API under the old frontend is safe, and the reverse is not. To roll both back,
  reverse the order: frontend first, then backend.

## Status

Every role's screens and their endpoints have shipped, from the agent's daily loop through the Owner's reporting and
compliance, the platform console, proposals, the financial needs analysis and push notifications on the phone.
Production has served real offices since about 2 November 2026; the hardening for real customer data is outstanding:
production on a VM of its own (or the isolation between the two environments), data-subject requests and erasure, a
backup copy outside the project, a penetration test and secret-rotation policy, and an end-to-end test layer.
