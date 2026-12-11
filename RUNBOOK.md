# Operator runbook

How to stand up, deploy, release, roll back, back up, restore and operate the AgencyBoost API on Google Cloud, and how
its mail is set up. [`README.md`](README.md) explains what the deployment is (*Deployment*) and what each
configuration key means (*Configuration*); this file says what to do. The frontend's Vercel settings are in the
frontend's README, *Deployment (Vercel)*.

**Account-specific values are placeholders in angle brackets** (`<project-number>`, `<your-email>`). Fixed names (the
project id, the VM, buckets, secrets, service accounts) are written out exactly. **A secret's value never goes on a
command line, in a chat, an issue or a commit**: it goes from where it is made into a file in a private temporary
directory, through an editor, and from there into Secret Manager.

> **Staging and production are not isolated on this VM.** They share one host, one MongoDB and its root user, and one
> runtime identity, `api-runtime`, which can read both environments' secrets and sign for both buckets. Each deployer
> runs `deploy.sh` as root, and root on the VM is root over both. A flaw that lets somebody run code in the staging
> API, or a stolen staging deploy credential, reaches production. ADR-0155 accepted this while production held no real
> data; **production has served real offices since about 2 November 2026** (ADR-0192). Until production has a VM of its
> own or the isolation is built, treat staging as part of production, and run anything that stops MongoDB in a quiet
> window (Jakarta night).

**Contents.** [1 The target](#1-the-target) · [2 Words](#2-words-used-here) · [3 Prerequisites](#3-prerequisites) ·
[4 Adopting the VM](#4-adopting-the-vm) · [5 DNS](#5-dns) · [6 Secret Manager](#6-filling-secret-manager) ·
[7 GitHub](#7-github-settings) · [8 First staging deploy](#8-the-first-staging-deploy) ·
[9 Production](#9-releasing-to-production) · [10 Lessons](#10-the-owners-lessons-and-the-prudential-proposal-fields) ·
[11 Daily run](#11-the-daily-run) · [12 Push](#12-push-notifications) · [13 Rollback](#13-rollback) ·
[14 Backups](#14-backups-and-restore) · [15 MongoDB](#15-upgrading-mongodb) · [16 Secrets](#16-rotating-secrets) ·
[17 Memory](#17-memory-on-the-e2-small) · [18 Costs](#18-rough-costs) · [19 Mail](#19-mail) ·
[20 Claude](#20-reading-uploads-with-claude-on-hold) · [21 Troubleshooting](#21-troubleshooting) ·
[22 Not covered](#22-not-covered-here)

## 1. The target

| | Staging | Production |
|---|---|---|
| Branch, GitHub environment, `<env>` on the VM | `development`, `staging`, `staging` | `main`, `production`, `prod` |
| API host, app origin | `staging-api.agencyboost.id`, `https://staging.agencyboost.id` | `api.agencyboost.id`, `https://agencyboost.id` |
| Compose services | `api-staging`; `tools-staging` for the seed (`up` never starts it) | `api-prod` |
| Database, its user | `agencyboost_staging`, `agencyboost_staging` | `agencyboost`, `agencyboost_prod` |
| Assets bucket; backups | `agencyboost-staging-assets`; `gs://agencyboost-backups/staging/`, 7 days | `agencyboost-prod-assets`; `…/prod/`, 30 days |
| Registry | `asia-southeast2-docker.pkg.dev/project-2bac9fc9-f453-47b4-a29/agencyboost-staging` | `…/agencyboost-prod` |
| Secrets | `api-env-staging`; `api-vapid-staging` (push, optional) | `api-env-prod`; `api-vapid-prod` |
| Builder, deployer | `gh-builder-staging`, `gh-deployer-staging` | `gh-builder-prod`, `gh-deployer-prod` |

**Shared**: project `project-2bac9fc9-f453-47b4-a29`, zone `asia-southeast2-b` (Jakarta); VM `agencyboost-backend`,
e2-small, Ubuntu 26.04 LTS minimal; data disk `mongodb`, 10 GB, `/dev/disk/by-id/google-mongodb` at `/mnt/mongo-data`;
static address `agencyboost-backend-ip`, `34.101.182.17`; network `default`, VM tag `agencyboost-backend`; snapshot
schedule `agencyboost-mongodb`; secret `mongo-root`; service account `api-runtime`; WIF pool `github`, provider
`github-oidc`; one Caddy and one `mongo:7.0.45`. Each registry is written only by its own builder, with immutable tags,
and `deploy.sh <env>` accepts only `<that registry>/api@sha256:<64 hex>`.

## 2. Words used here

| Term | Meaning |
|---|---|
| **WIF** (Workload Identity Federation) | GitHub Actions proves who it is to Google with a short-lived token GitHub signs, instead of a stored key. Nothing to leak or rotate |
| **IAP** TCP forwarding | SSH reaches the VM through Google, from `35.235.240.0/20`; IAM decides who may connect. Port 22 is closed to the internet |
| **OS Login** | IAM decides who may log in (`roles/compute.osLogin`) and who gets `sudo` (`roles/compute.osAdminLogin`). No SSH keys in metadata |
| **Access scope** | A ceiling, set on the VM, on what its service account's token may call. With `cloud-platform`, IAM alone decides |
| **Digest** | `sha256:…`, an image's content hash. A tag can move; a digest cannot |
| **Sentinel file** | `/mnt/mongo-data/.agencyboost-data-disk`. Missing means the directory is not the data disk |
| **OOM kill** | The kernel stopping a process at a memory limit, a container's or the VM's |
| **RPO / RTO** | How much recent data a restore may lose; how long it takes |
| **SPF, DKIM, DMARC** | DNS records that let a receiver check mail claiming a domain: who may send it, the domain's signature, and what to do when neither checks out |
| **FCV** | MongoDB's feature compatibility version, raised separately in a major upgrade (§15) |

## 3. Prerequisites

- **Access**: Owner on the project to provision. Day to day, `roles/iap.tunnelResourceAccessor`,
  `roles/compute.osAdminLogin` and `roles/iam.serviceAccountUser` on `api-runtime`. Admin on both repositories in the
  `agency-boost` GitHub organisation. The DNS zone at Hostinger (hPanel). The product owner's Resend account (§19).
- **Tools**: `gcloud`, `gh`, `openssl`, `curl`, `dig`, `nc`, and Node 16 or later for `vapid.sh`. Cloud Shell has
  Docker, for the restore drill.
- **Confirm the VM** is the one the scripts expect; if anything differs, stop, and pass `--instance`, `--zone`,
  `--data-disk` to every script:

  ```bash
  gcloud auth login; P=project-2bac9fc9-f453-47b4-a29
  gcloud projects describe $P --format='value(projectId,projectNumber)'          # <project-number>
  gcloud compute instances describe agencyboost-backend --project=$P --zone=asia-southeast2-b \
    --format='value(status,machineType.basename(),networkInterfaces[0].accessConfigs[0].natIP)'   # RUNNING e2-small 34.101.182.17
  ```

"On the VM" below means after `gcloud compute ssh agencyboost-backend --project=project-2bac9fc9-f453-47b4-a29
--zone=asia-southeast2-b --tunnel-through-iap`. **On the VM, run compose only through
`sudo /opt/agencyboost/bin/compose.sh`**, which supplies the project, both variable files and the deployed
environments' profiles. **Never `down` the stack or restart Mongo through it**: both environments run on that Mongo.

## 4. Adopting the VM

Once per VM, in the order of README's *Adopting the VM, step by step*. These are the details and the checks.

**Provision** (step 1). `deploy/gcp/provision.sh` creates everything around the VM for both environments and never
creates or stops a VM. It is idempotent where gcloud allows: what exists is reported and left, and IAM bindings, CORS
and lifecycle rules are applied again. A snapshot schedule cannot be edited: detach it, delete it and run again. Its
first line names the GitHub ids WIF is pinned to: the provider trusts those numbers, not names, which can be
re-registered by somebody else. It grants `api-runtime` create and read on both assets buckets **and nothing that
deletes** (so a replayed upload form is refused), the custom role `agencyboostBackupWriter` on the backup bucket
(create, get, list; **no delete**), `signBlob` on itself, and read on the three secrets and both registries. Each
builder may write its own registry and nothing else; each deployer may tunnel and log in, with no registry write and
nothing in Storage or Secret Manager, and `gh-deployer-prod` may create, never delete, a data-disk snapshot. It ends by
printing the GitHub variables (§7.1), the DNS records (§5) and the commands below. Checks:

```bash
P=project-2bac9fc9-f453-47b4-a29; Z=asia-southeast2-b; VM=agencyboost-backend
gcloud compute addresses describe agencyboost-backend-ip --project=$P --region=asia-southeast2 --format='value(address,status)'   # 34.101.182.17 IN_USE
gcloud compute instances describe $VM --project=$P --zone=$Z --format='value(deletionProtection,metadata.items)'                # True, enable-oslogin TRUE
gcloud compute disks describe mongodb --project=$P --zone=$Z --format='value(resourcePolicies)'                                  # …/agencyboost-mongodb
```

**The static address.** An ephemeral address is released when the VM stops. If the first check says otherwise, promote
it before anything stops the VM; nothing restarts:
`gcloud compute addresses create agencyboost-backend-ip --addresses=34.101.182.17 --region=asia-southeast2 --project=$P`.

**The VM's identity** (step 2). As created, the VM runs as the default compute account with narrow scopes, so it can
neither read Secret Manager, sign a URL nor write a backup. **Never give the default account `cloud-platform`**: it
usually holds Editor on the whole project. Both environments are down for the minute this takes (or run
`provision.sh --apply-vm-identity`):

```bash
gcloud compute instances stop $VM --project=$P --zone=$Z
gcloud compute instances set-service-account $VM --project=$P --zone=$Z \
  --service-account=api-runtime@$P.iam.gserviceaccount.com --scopes=cloud-platform
gcloud compute instances start $VM --project=$P --zone=$Z
```

**Port 22 and OS Login** (step 9). `default-allow-ssh` opens 22 to the world for every VM on the network; once
`agencyboost-allow-iap-ssh` exists, check `gcloud compute instances list --project=$P` and delete it
(`gcloud compute firewall-rules delete default-allow-ssh --project=$P`), or narrow it to `35.235.240.0/20`.
`default-allow-rdp` can go too. With OS Login on, metadata keys stop working; remove them, since they outlive their
owners: `gcloud compute instances remove-metadata $VM --project=$P --zone=$Z --keys=ssh-keys`.

**Bootstrap** (step 5). Look at the disk first (`lsblk -f /dev/disk/by-id/google-mongodb` on the VM). `bootstrap.sh` is
idempotent and keeps your edits to `env/compose.env`. A blank disk is formatted XFS, a disk with a filesystem is reused,
and a disk with a partition table but no filesystem is refused (clear it with `wipefs --all` only if it holds nothing
you need). It mounts by UUID with `nofail`, creates `db/` owned by `999:999` and writes the sentinel. Security updates
**never reboot automatically**. Options: `--deployer-staging`, `--deployer-prod`, `--image-registry`,
`--api-host-staging`, `--api-host-prod`, `--data-device`, `--swap` (`0` for none). It starts no container.

**Why the sentinel**: `nofail` lets the VM boot without its disk, and then `/mnt/mongo-data` is an empty directory on
the boot disk, where a Mongo would serve new, empty databases. The bind mount refuses to create its source,
`agencyboost.service` and `deploy.sh` check mountpoint and sentinel, and the sentinel exists only on the real disk.
**Never create it by hand to get a deploy through.** Checks, on the VM:

```bash
findmnt /mnt/mongo-data; sudo ls -lan /mnt/mongo-data       # xfs; db/ owned 999 999, and .agencyboost-data-disk
free -h; swapon --show                                      # 2 GB of swap
systemctl list-timers 'agencyboost-*'                       # backup 01:30, daily 00:10, notify every 5 min
systemctl is-active google-cloud-ops-agent                  # active, or bootstrap.sh said why not
```

**Without the Ops Agent the backup-failure alert is blind** and logs stay on the VM: check the backups by hand each
morning (§14.1), and run `bootstrap.sh` again once Google supports the release.

## 5. DNS

The zone `agencyboost.id` is at Hostinger (nameservers `*.dns-parking.com`): hPanel, *Domains*, `agencyboost.id`,
*DNS / Nameservers*, *DNS records*. hPanel appends `.agencyboost.id` to each name. TTL 300 while setting up.

| Name | Type | Value | For |
|---|---|---|---|
| `api`, `staging-api` | A | `34.101.182.17` | The two APIs, one Caddy |
| `@` | A | The address Vercel shows | The production app |
| `www`, `staging` | CNAME | The targets Vercel shows | `www` redirects to the apex; the staging app |
| `resend._domainkey.notify` | TXT | `p=…`, the DKIM key Resend shows | Resend's DKIM (§19.2) |
| `send.notify` | MX | `10 feedback-smtp.ap-northeast-1.amazonses.com` | Resend's bounce address |
| `send.notify` | TXT | `v=spf1 include:amazonses.com ~all` | SPF for that bounce address |
| `_dmarc` | TXT | `v=DMARC1; p=none; rua=mailto:<a mailbox somebody reads>` | DMARC, reporting only |
| `@` | CAA | `0 issue "letsencrypt.org"`, `0 issue "sectigo.com"` | Only if the zone already holds CAA records |

**Both API names must resolve before the first deploy**: Caddy requests both certificates when it starts, and Let's
Encrypt allows five failed validations per host per hour. **One SPF record per name**: a second fails both. DMARC stays
`p=none` until its reports show every legitimate sender passing. Sectigo covers Caddy's fallback issuer, ZeroSSL.

```bash
dig +short api.agencyboost.id A; dig +short staging-api.agencyboost.id A    # 34.101.182.17, twice
dig +short TXT resend._domainkey.notify.agencyboost.id; dig +short MX send.notify.agencyboost.id; dig +short TXT _dmarc.agencyboost.id
```

## 6. Filling Secret Manager

**GitHub holds only identifiers; Secret Manager holds the runtime configuration.**

| Secret | Holds | Read |
|---|---|---|
| `api-env-staging`, `api-env-prod` | One environment's whole env file, every key of README's *Configuration*. Template: [`deploy/env/api.env.example`](deploy/env/api.env.example) | At **every** deploy of that environment, `latest`, to `/opt/agencyboost/env/api-<env>.env` (0600). A new version takes effect at the next deploy |
| `mongo-root` | Mongo's root user and **both** app users, six keys. Template: [`deploy/env/mongo.env.example`](deploy/env/mongo.env.example) | **Once**, on the first deploy of either environment. Mongo reads it only when it initialises an empty disk, and creates each app user with `readWrite` on its own database only |
| `api-vapid-<env>` (optional) | Push's three keys (§12) | At every deploy, appended to the env file. Absent, push is off |

**The files are read raw**: one `KEY=value` a line, the value literally everything after the first `=`. No quotes
(`MAIL_FROM="…"` would send from a name with quote marks), no `$` expansion, no comment after a value. **`deploy.sh`
refuses, before anything moves**: an `api-env-<env>` without the exact lines `NODE_ENV=staging` and
`MONGODB_DB_NAME=agencyboost_staging` (or `NODE_ENV=production` and `MONGODB_DB_NAME=agencyboost`); any `<placeholder>`;
a `mongo-root` missing a key; and, before every deploy and seed, a `MONGODB_URI` whose user holds anything but
`readWrite` on that environment's database. **After the first start, editing `mongo-root` changes no password** (§16).

### 6.1 Writing the versions without leaving secrets in your shell history

All three in one session: each app user's password goes into both `mongo-root` and its environment's file. `openssl`
writes generated values into files, so your history keeps only commands; each Resend key is pasted in the editor.

```bash
umask 077; work=$(mktemp -d)
staging_pw=$(openssl rand -hex 32); prod_pw=$(openssl rand -hex 32)   # hex: no URL-encoding inside MONGODB_URI

cat > "$work/mongo-root" <<EOF
MONGO_INITDB_ROOT_USERNAME=root
MONGO_INITDB_ROOT_PASSWORD=$(openssl rand -hex 32)
MONGO_PROD_USERNAME=agencyboost_prod
MONGO_PROD_PASSWORD=$prod_pw
MONGO_STAGING_USERNAME=agencyboost_staging
MONGO_STAGING_PASSWORD=$staging_pw
EOF

cat > "$work/api-env-staging" <<EOF
NODE_ENV=staging
PORT=3001
LOG_LEVEL=info
MONGODB_URI=mongodb://agencyboost_staging:$staging_pw@mongo:27017/agencyboost_staging?authSource=agencyboost_staging
MONGODB_DB_NAME=agencyboost_staging
JWT_ACCESS_SECRET=$(openssl rand -base64 48)
JWT_REFRESH_SECRET=$(openssl rand -base64 48)
ACCESS_TOKEN_TTL=15m
REFRESH_TOKEN_TTL=30d
GCS_BUCKET=agencyboost-staging-assets
STORAGE_KEY_PREFIX=staging
MAIL_PROVIDER=resend
RESEND_API_KEY=<resend-api-key-staging>
SMTP_TIMEOUT_MS=5000
MAIL_FROM=AgencyBoost <no-reply@notify.agencyboost.id>
APP_ORIGIN=https://staging.agencyboost.id
CORS_ORIGINS=https://staging.agencyboost.id
COOKIE_CROSS_SITE=false
RATE_LIMIT_LOGIN_PER_15M=5
TRUST_PROXY=1
DEFAULT_TENANT_TIMEZONE=Asia/Jakarta
EOF
"${EDITOR:-vi}" "$work/api-env-staging"    # replace <resend-api-key-staging> with the "AgencyBoost staging" key (§19.2)
```

`api-env-prod` is written the same way, with **its own freshly generated JWT secrets** (no secret is shared between
environments) and these lines different: `NODE_ENV=production`,
`MONGODB_URI=mongodb://agencyboost_prod:$prod_pw@mongo:27017/agencyboost?authSource=agencyboost`,
`MONGODB_DB_NAME=agencyboost`, `GCS_BUCKET=agencyboost-prod-assets`, `STORAGE_KEY_PREFIX=prod`,
`RESEND_API_KEY=<resend-api-key-production>`, `APP_ORIGIN` and `CORS_ORIGINS` `https://agencyboost.id`. **No
`ANTHROPIC_API_KEY` in either** (§20). The heap cap is in `compose.yml`, so no env file can raise it.

```bash
P=project-2bac9fc9-f453-47b4-a29
gcloud secrets versions add mongo-root      --project=$P --data-file=- < "$work/mongo-root"
gcloud secrets versions add api-env-staging --project=$P --data-file=- < "$work/api-env-staging"
gcloud secrets versions add api-env-prod    --project=$P --data-file=- < "$work/api-env-prod"
rm -rf "$work"; unset staging_pw prod_pw work
```

`api-env-prod` is written in the same session because Mongo creates **both** app users when it first starts, at
staging's first deploy: production's password must already be in `mongo-root`, and the same value in `api-env-prod`.

### 6.2 Changing a running file

**Never write a running environment's file again from §6.1**: it would generate a new Mongo password, the database
user keeps the first one, and the deploy stops at the user check. Edit the latest version:

```bash
P=project-2bac9fc9-f453-47b4-a29; S=api-env-staging          # or api-env-prod
umask 077; work=$(mktemp -d)
gcloud secrets versions access latest --secret=$S --project=$P > "$work/env"
grep -oE '^[A-Z_]+=' "$work/env"                              # the keys alone, no value printed
"${EDITOR:-vi}" "$work/env"
grep -nE '=<' "$work/env"                                     # nothing: deploy.sh refuses a placeholder
gcloud secrets versions add $S --project=$P --data-file=- < "$work/env"
rm -rf "$work"; unset work
```

Then redeploy that environment's current image (§16), and once it is healthy disable the old version
(`gcloud secrets versions disable <old-version> --secret=$S --project=$P`). Destroy it once no rollback needs it.

## 7. GitHub settings

### 7.1 Environments and variables

In `agency-boost/agency-boost-backend`, *Settings → Environments*: **`staging`**, deployment branches limited to
`development`, and **`production`**, limited to `main`. Each holds the eight variables of README's *GitHub
configuration*, from `provision.sh`'s output, and no secrets:

```bash
R=agency-boost/agency-boost-backend; P=project-2bac9fc9-f453-47b4-a29
for e in staging production; do
  gh variable set GCP_PROJECT_ID   --repo $R --env $e --body $P
  gh variable set GCP_WIF_PROVIDER --repo $R --env $e --body "projects/<project-number>/locations/global/workloadIdentityPools/github/providers/github-oidc"
  gh variable set GCE_INSTANCE     --repo $R --env $e --body agencyboost-backend
  gh variable set GCE_ZONE         --repo $R --env $e --body asia-southeast2-b
done
for pair in staging:staging production:prod; do e=${pair%%:*}; s=${pair##*:}
  gh variable set GCP_BUILD_SA  --repo $R --env $e --body gh-builder-$s@$P.iam.gserviceaccount.com
  gh variable set GCP_DEPLOY_SA --repo $R --env $e --body gh-deployer-$s@$P.iam.gserviceaccount.com
done
gh variable set API_HOST   --repo $R --env staging --body staging-api.agencyboost.id
gh variable set API_HOST   --repo $R --env production --body api.agencyboost.id
gh variable set APP_ORIGIN --repo $R --env staging --body https://staging.agencyboost.id
gh variable set APP_ORIGIN --repo $R --env production --body https://agencyboost.id
```

### 7.2 Branches and the production gate

`development` is staging: work lands there, with linear history. `main` is production: only release PRs from
`development`, **merged with a merge commit**, so the next release PR does not offer released commits again. A
production fix is made on `development` and released, never committed to `main`.

**The organisation is on GitHub Free**, where a private repository has no branch protection: this repository's `main`
accepts a push from anybody with write access, so **the production gate is who can write** (the product owner and the
project owner), together with two settings that hold on Free: `production` accepts runs from `main` only, and WIF lets
a run use production's builder or deployer only inside `production`, on `main`, from `deploy.yml`. On a paid plan,
protect `main` (a PR with one approval from a second person, the required checks `quality`, `integration (UTC)`,
`integration (Asia/Jakarta)`, `integration (America/New_York)`, `coverage`, `performance`, `audit`, `container`,
`scripts`; no force push, deletion or bypass) and `development` (no force push or deletion, linear history). **On the
shared VM the gate guards the pipeline, not the host**: staging's deployer is root on the same VM.

### 7.3 The frontend's `BACKEND_DEPLOY_KEY`

This repository's CI and deploy need no secret. The frontend's CI reads this repository's `openapi.json` and `src/`
beside its checkout with **`BACKEND_DEPLOY_KEY`, a read-only deploy key of this repository**, a repository secret and a
Dependabot secret of the frontend (a Dependabot PR's run sees only the latter); without it the frontend's `quality`
fails. The organisation must allow deploy keys (*Settings → Member privileges → Deploy keys → Enabled*). Then, signed
in to `gh` as an owner of both repositories:

```bash
ssh-keygen -t ed25519 -N '' -C 'agency-boost-frontend CI: read the backend' -f ./backend-ci
gh repo deploy-key add ./backend-ci.pub --repo agency-boost/agency-boost-backend --title 'agency-boost-frontend CI (read-only)'
gh secret set BACKEND_DEPLOY_KEY --repo agency-boost/agency-boost-frontend < ./backend-ci
gh secret set BACKEND_DEPLOY_KEY --repo agency-boost/agency-boost-frontend --app dependabot < ./backend-ci
rm ./backend-ci ./backend-ci.pub
```

A lost key is replaced, not recovered.

## 8. The first staging deploy

Before you start: §4 done, both API names resolve, all three secrets hold a real version, the `staging` environment
has its variables, and Vercel's staging domain and variables are set (the frontend's README). A run that starts
earlier fails at the GCP login and reaches nothing.

### 8.1 Deploy

```bash
gh workflow run deploy.yml --repo agency-boost/agency-boost-backend --ref development -f environment=staging
gh run watch --repo agency-boost/agency-boost-backend
```

README's *What `deploy.yml` does* lists every step. To follow it on the VM: `journalctl -fu 'agencyboost-deploy-*'`;
afterwards `journalctl -t agencyboost-deploy --since today`. A deploy waits up to 10 minutes for the VM-wide lock.

The first deploy creates Mongo, which creates its root user and both app users from `mongo-root`, and Caddy, which
requests both certificates. **No later deploy restarts, recreates or stops Mongo**; one that finds Mongo stopped
refuses, so start it deliberately (`sudo /opt/agencyboost/bin/compose.sh start mongo`) and deploy again. Until
production's first deploy, `https://api.agencyboost.id` holds a request for 45 s and answers `502`.

**Success**: the run is green; `compose.sh ps` lists `caddy`, `mongo` and `api-staging` (healthy);
`sudo cat /opt/agencyboost/state/staging/current` names the digest; the log says *staging's database user holds
readWrite on agencyboost_staging and nothing else*.

### 8.2 Seed staging

```bash
gh workflow run seed-staging.yml --repo agency-boost/agency-boost-backend --ref development -f confirm='reset staging'
```

The input must be exactly `reset staging`, on `development`. It builds the `tools` image, pushes it to staging's
registry and runs `seed.sh staging <image@digest>` on the VM: `pnpm seed:demo --reset` in a one-off `tools-staging`
container, under the VM-wide lock. Its log names the database before emptying anything: read `agencyboost_staging`
there. It cannot reach production: `seed.sh` takes `staging` alone, checks the env file's two lines and the user's
roles, `seed:demo` refuses `NODE_ENV=production`, and the staging user has no right on `agencyboost` anyway. Watch
memory meanwhile (`free -h`, `vmstat 5`): swap in use is expected; `si`/`so` high for minutes means e2-medium (§17).

### 8.3 Smoke test and checks worth running once

```bash
curl -s https://staging-api.agencyboost.id/api/health/ready                       # {"status":"ok","checks":{"database":"up"}}
curl -sI https://staging-api.agencyboost.id/api/health/ready | grep -i strict-transport
curl -s -o /dev/null -w '%{http_code}\n' https://staging-api.agencyboost.id/api/docs   # 200 on staging
curl -si -X OPTIONS https://staging-api.agencyboost.id/api/v1/auth/login \
  -H 'Origin: https://example.com' -H 'Access-Control-Request-Method: POST' | grep -i '^access-control-allow-origin'   # nothing
curl -si -X POST https://staging-api.agencyboost.id/api/v1/auth/refresh \
  -H 'Origin: https://agencyboost.id' -H 'Cookie: agencyboost_refresh=drill' | head -1        # 403: the Origin guard
nc -vz -w 5 34.101.182.17 27017; nc -vz -w 5 34.101.182.17 3001                   # both time out
```

SSL Labs should grade the host A. On the VM, the staging user cannot read production's database (its password is
`MONGO_STAGING_PASSWORD` in `mongo-root`), and a backup lands:

```bash
sudo /opt/agencyboost/bin/compose.sh exec mongo mongosh --quiet -u agencyboost_staging -p \
  --authenticationDatabase agencyboost_staging agencyboost --eval 'db.getCollectionNames()'   # not authorized on agencyboost
sudo systemctl start agencyboost-backup    # then, on your machine: gcloud storage ls gs://agencyboost-backups/staging/
```

**The readiness drill** (`compose.sh stop mongo`: readiness `503`; `start mongo`: `200`) and proving the backup alert
(stop Mongo, start a backup, wait for the mail) **take production down too**: only in a window.

## 9. Releasing to production

### 9.1 Before a release

1. **A recent backup** under both prefixes: `gcloud storage ls -l gs://agencyboost-backups/prod/ | tail -3`, and `staging/`.
2. **Memory**: on the VM, `free -h` and `sudo docker stats --no-stream`. Any `OOMKilled=true`, or *available* under about
   600 MB, means e2-medium first (§17).
3. **`api-env-prod` complete**, if you changed it: in a copy made as in §6.2, `grep -nE '=<'` prints nothing, and
   `grep -cE '^(NODE_ENV=production|MONGODB_DB_NAME=agencyboost|APP_ORIGIN=https://agencyboost.id|CORS_ORIGINS=https://agencyboost.id|STORAGE_KEY_PREFIX=prod|TRUST_PROXY=1)$'`
   prints `6`.
4. **Vercel**: `agencyboost.id` is the production domain, `www` redirects to it, and *Auto-assign Custom Production
   Domains* is off, so the frontend waits to be promoted (the frontend's README).
5. **The change can be rolled back**: every migration in it leaves the database readable by the version before it.

### 9.2 The release

1. **The backend's release PR**, `development → main`, merged with *Create a merge commit*. The push to `main` runs
   `deploy.yml` in `production`: CI, an image built afresh with no build cache, **a pre-deploy snapshot of disk
   `mongodb`** (holding staging's database too), `deploy.sh prod`, which replaces `api-prod` alone, and the smoke test.
   For an urgent release of a commit that already passed CI on `development`, a manual run from `main` may tick
   `skip_ci`.
2. **Mail**, on the VM: `sudo /opt/agencyboost/bin/send-test-mail.sh prod '<your-email>'` prints `Resend id: …`, and
   `sudo /opt/agencyboost/bin/compose.sh logs --tail 300 api-prod | grep -E 'Mail:|Resend|SMTP'` shows no warning.
3. **The frontend's release PR**, then **promote** its staged deployment once its CI is green on that commit and the
   backend's smoke test passed. Never *Force Promote*.
4. **What production must refuse**:

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' https://api.agencyboost.id/api/docs                     # 404
   curl -si -X OPTIONS https://api.agencyboost.id/api/v1/auth/login -H 'Origin: https://staging.agencyboost.id' \
     -H 'Access-Control-Request-Method: POST' | grep -i '^access-control-allow-origin'               # nothing
   curl -si -X POST https://api.agencyboost.id/api/v1/auth/login -H 'Content-Type: application/json' \
     -H 'Origin: https://staging.agencyboost.id' --data '{"email":"x@example.com","password":"xxxxxxxxxx"}' | head -1   # 403
   curl -sI https://www.agencyboost.id | grep -i -E '^(HTTP|location)'                               # 308 to https://agencyboost.id/
   ```

**Never seed production**: no workflow targets it, its deployer may not run `seed.sh`, and `seed:demo` refuses it.

### 9.3 A production database built from nothing

Its migrations create the platform's *Template* company and default template when they first write. Nobody can sign
in until the first Super Admin is made, once, on the VM:

```bash
sudo /opt/agencyboost/bin/create-super-admin.sh prod '<your-email>' --name '<Your Name>'
```

It runs `node dist/cli/create-super-admin.js` in `api-prod`, reads the password from standard input (twice, not
echoed), and refuses an email with an account or a second Super Admin. Exit 0 created, 1 failed, 2 usage. Test the
sign-in against the API before promoting the frontend (a password without `"` or `\`):

```bash
read -rs SA_PASSWORD
printf '{"email":"%s","password":"%s"}' '<your-email>' "$SA_PASSWORD" | curl -s -o /dev/null -w '%{http_code}\n' \
  -X POST https://api.agencyboost.id/api/v1/auth/login -H 'Content-Type: application/json' --data-binary @-   # 200
unset SA_PASSWORD
```

Production's push keys are its own, made at its release (§12), never staging's.

## 10. The owner's lessons and the Prudential proposal fields

**The 23 lessons** are attached once per company, by the operator, never from the image. The command reads a copy of
the product owner's delivered lesson folder (23 numbered lesson folders, `index.html` and `_pdf-upload/`; obtain it
from the product owner) that you put on the VM; the wrapper copies it into the API container for the run and removes
it after. Staging gets them the same way, since its seed runs without the folder: do it there first, with `staging`.

```bash
# your machine
gcloud compute scp --recurse --tunnel-through-iap --zone=asia-southeast2-b --project=project-2bac9fc9-f453-47b4-a29 \
  <lessons-folder> agencyboost-backend:~/training-modules
# on the VM: a dry run against KaiZen (KPM 00001), which writes nothing and prints the table by module code
sudo /opt/agencyboost/bin/import-lessons.sh prod prudential ~/training-modules --from-kpm 00001 --dry-run
# then attach: the Template company first, then each insurer, by slug or id as /admin/companies shows it
sudo /opt/agencyboost/bin/import-lessons.sh prod template ~/training-modules --from-kpm 00001
sudo /opt/agencyboost/bin/import-lessons.sh prod prudential ~/training-modules --from-kpm 00001
rm -rf ~/training-modules
```

- The dry run should show 31 modules and nothing *unmapped*. If several KPMs have the code `00001`, give KaiZen's id
  (its page's address under `/admin/tenants/`).
- Each run prints a line per module and one summary last; a second run changes nothing (`0 module(s) attached, 31
  unchanged …`). A template holding a draft of its *Training* is skipped, saying so: publish or discard the draft in
  the console and run again. `--template <id>` limits it to one template. Exit 0 ran, 1 failed, 2 usage.
- **Existing KPMs** get the lessons only when a Super Admin applies the template (the company's template, *Dipakai N
  KPM*, *Terapkan*); a KPM that changed its modules keeps them unless ticked and confirmed. New KPMs have them on day
  one. To check, open a module on `/training` as a member and press *Buka file*.

**The Prudential proposal fields** (the owner's draft of 3 November 2026):
`sudo /opt/agencyboost/bin/import-proposal-fields.sh prod prudential`. It matches products by code, writes only fields
nobody has edited, never overwrites a Super Admin's, and changes nothing on a second run.

## 11. The daily run

`agencyboost-daily.timer` fires at **00:10 Jakarta** (`Persistent=true`). `/opt/agencyboost/bin/daily.sh` takes the
VM-wide lock and, **for each deployed environment**, runs in its API container:

- `node dist/cli/daily-notices.js`: tells every Super Admin fifteen days before a premium table in force ends with
  nothing after it, and a company's KPM Owners when a new version comes into force; once per table version;
- `node dist/cli/subscription-lapses.js`: suspends every active KPM whose subscription ended more than **seven days**
  ago (its own day), not kept active and not renewed, with an audit row. Nobody is suspended twice.

**Nothing depends on it**: premiums, statuses and counters are computed on every read, and requests refuse a KPM past
its grace by themselves. A missed run only means nobody was told. Both are safe to repeat, or to run for a missed day:

```bash
sudo /opt/agencyboost/bin/daily.sh                     # every deployed environment; or: daily.sh staging
sudo /opt/agencyboost/bin/compose.sh exec -T api-prod node dist/cli/daily-notices.js --today 2026-12-01
sudo /opt/agencyboost/bin/compose.sh exec -T api-prod node dist/cli/subscription-lapses.js --today 2026-12-01
```

`bootstrap.sh` enables the timer; `deploy.sh` installs units but enables nothing, so a VM older than the timer needs
`sudo systemctl enable --now agencyboost-daily.timer` once. **A failed run** logs `AGENCYBOOST_DAILY_FAILED`:
`journalctl -t agencyboost-daily -p err`; why: `journalctl -u agencyboost-daily -n 40`. No alert mails it.

## 12. Push notifications

**Push is off for an environment until it has its keys**; nothing else changes without them. The keys live in a secret
of their own, `api-vapid-<env>`, which every deploy appends to the env file. **Never put VAPID keys in
`api-env-<env>`**: the deploy refuses keys in both.

**Switching push on, once per environment**, from this repository, signed in to `gcloud` as a project owner:

```bash
deploy/gcp/vapid.sh --project project-2bac9fc9-f453-47b4-a29 staging --dry-run
deploy/gcp/vapid.sh --project project-2bac9fc9-f453-47b4-a29 staging        # or prod
```

It makes a P-256 pair with Node's `crypto` (the private key never printed or on a command line), creates the secret in
`asia-southeast2`, grants `api-runtime` read, and prints the public key (87 characters, starting `B`). `VAPID_SUBJECT`
is the app origin unless `--subject mailto:<address>`. **For a secret that already holds a version it makes no keys**: it
re-applies `api-runtime`'s read access and stops, which finishes an interrupted run or mends a lost binding. **An
environment's keys are made once, never again**: phones subscribe with the public key, and a new pair would make every
phone allow notifications again.

Then **deploy that environment again**. Its log says `push is on for <env>`, `agencyboost-notify.timer is enabled and
active` and `api-<env> reports push: on`. A pair that does not match stops the new API at boot, and the deploy rolls
back. **The deploy, where push was on, stops before the switch** if the secret is missing, disabled or unreadable, so
push never goes off by accident (usually a lost IAM binding: run `vapid.sh` again). Malformed keys, extra keys, keys in
both secrets, or any other read failure also stop it, naming keys, never values.

**The timer** (`agencyboost-notify.timer`, every five minutes) runs `/opt/agencyboost/bin/notify.sh`: for each deployed
environment whose API is running, `node dist/cli/push-notices.js` inside it writes the scheduled notices now due in
every active KPM and sends what is due, including those held through quiet hours. It takes its own lock and steps aside
if a run is still going; an API not running, or an image without the push run, is skipped, not failed. Immediate
notices are sent by the API in the request; the timer only picks up what it did not finish.

```bash
sudo /opt/agencyboost/bin/notify.sh                                                        # or: notify.sh staging
sudo /opt/agencyboost/bin/compose.sh exec -T api-staging node dist/cli/push-notices.js --status    # push: on | off
journalctl -u agencyboost-notify -n 40; journalctl -t agencyboost-notify -p err            # AGENCYBOOST_NOTIFY_FAILED
```

**Switching push off**, never by deleting or replacing the secret: disable its version, then deploy with
`allow_push_off`, which the workflow hands to `deploy.sh` as `--allow-push-off` (a push never sets it).
Subscriptions stay; nothing is sent. **On again**: `gcloud secrets versions enable <version> --secret=api-vapid-<env>`
and deploy; the same keys bring every subscription back.

```bash
gcloud secrets versions disable latest --secret=api-vapid-staging --project=project-2bac9fc9-f453-47b4-a29
gh workflow run deploy.yml --repo agency-boost/agency-boost-backend --ref development -f environment=staging -f allow_push_off=true
```

## 13. Rollback

Every rollback is **per environment**: one environment's API goes back; the other, and Mongo, are left alone.

- **Automatic**: a new container not healthy within 180 s brings back the previous image with the env file it last ran
  with, and the run goes red. A failure before the switch (a secret, the pull, the migrations) changes nothing. A failed
  smoke test does not roll back: a person decides.
- **From GitHub**: open an earlier green run of `deploy.yml`, *Re-run jobs* on its `deploy` job. It deploys that run's
  digest inside the same environment gate; a re-run is never skipped as stale.
- **On the VM, to the previous image**, kept locally, so it never depends on the registry:
  `sudo /opt/agencyboost/bin/deploy.sh prod "$(sudo cat /opt/agencyboost/state/prod/previous)"` (`staging` in both
  places for staging).
- **To an older digest**, from the newest 40 the registry keeps; `deploy.sh` refuses anything but that environment's
  own `…/api@sha256:<digest>`:

  ```bash
  gcloud artifacts docker images list asia-southeast2-docker.pkg.dev/project-2bac9fc9-f453-47b4-a29/agencyboost-prod/api \
    --include-tags --sort-by=~CREATE_TIME --limit=10
  sudo /opt/agencyboost/bin/deploy.sh prod asia-southeast2-docker.pkg.dev/project-2bac9fc9-f453-47b4-a29/agencyboost-prod/api@sha256:<digest>
  ```

A manual production rollback skips the release gate: write down who, when and why, **then revert the bad change on
`development` and release it**, or the next push to `main` deploys it again. **Migrations are forward-only**: the older
image runs against the migrated schema, which every migration keeps readable by the version before it. **The frontend**
rolls back with Vercel's *Instant Rollback*; when both go back, **frontend first, then backend**. Restoring data is §14.

## 14. Backups and restore

### 14.1 What runs

README's *Backups* lists them: data-disk snapshots every 4 hours (14 days, both databases), a pre-deploy snapshot per
production deploy (kept until deleted), and a nightly `mongodump` per database at 01:30 Jakarta (7 days staging, 30
production). The dump waits up to 30 minutes for the VM-wide lock, so it never runs during migrations or a seed; it is
tested before upload, and **the VM can add and read backups, never overwrite or delete them**. **Worst case**: 4 hours
from a snapshot, a day from a dump; **neither survives the project's deletion.** A failure logs
`AGENCYBOOST_BACKUP_FAILED` (`journalctl -t agencyboost-backup -p err`; why: `journalctl -u agencyboost-backup -n 40`).
Check the newest with `gcloud storage ls -l gs://agencyboost-backups/prod/ | tail -3`, and `staging/`. **Prune
pre-deploy snapshots** now and then, keeping the latest: list them with
`gcloud compute snapshots list --project=project-2bac9fc9-f453-47b4-a29 --filter='labels.predeploy=true' --sort-by=~creationTimestamp`,
then `gcloud compute snapshots delete <name> --project=project-2bac9fc9-f453-47b4-a29`.

### 14.2 The restore drill

Run both halves now, since production holds real data, and whenever the backup path changes. **Never on a laptop**: an
archive is personal data under Indonesia's PDP law.

**(a) One database's archive into a throwaway Mongo, in Cloud Shell**, for `agencyboost` then `agencyboost_staging`:

```bash
gcloud config set project project-2bac9fc9-f453-47b4-a29
DB=agencyboost; PREFIX=prod                     # then DB=agencyboost_staging; PREFIX=staging
gcloud storage ls -l gs://agencyboost-backups/$PREFIX/ | sort -k2 | tail -3      # the newest <archive>
mkdir -p ~/drill && gcloud storage cp gs://agencyboost-backups/$PREFIX/<archive> ~/drill/
docker run -d --name drill -v ~/drill:/drill:ro mongo:7.0.45
docker exec drill mongorestore --archive=/drill/<archive> --gzip --nsInclude="$DB.*"
docker exec drill mongosh --quiet "$DB" --eval 'db.getCollectionNames().sort().forEach(c => print(c, db.getCollection(c).countDocuments()))'
docker rm -f drill && rm -rf ~/drill
```

Run the same count on the VM (`compose.sh exec mongo mongosh --quiet -u root -p --authenticationDatabase admin "$DB"
--eval '…'`, the root password from `mongo-root`). Every collection is there, every count matches or trails only by
writes after the dump.

**(b) The disk from a snapshot, on a temporary VM**: both databases, and the RTO.

```bash
P=project-2bac9fc9-f453-47b4-a29; Z=asia-southeast2-b; date -u +%FT%TZ
gcloud compute snapshots list --project=$P --filter='sourceDisk~/disks/mongodb$' --sort-by=~creationTimestamp --limit=5
gcloud compute disks create drill-data --project=$P --zone=$Z --type=pd-balanced --source-snapshot=<snapshot-name>
gcloud compute instances create drill-vm --project=$P --zone=$Z --machine-type=e2-medium \
  --image-family=cos-stable --image-project=cos-cloud --no-service-account --no-scopes \
  --network=default --tags=agencyboost-backend --metadata=enable-oslogin=TRUE \
  --disk=name=drill-data,device-name=drill-data,auto-delete=no
```

The VM has no service account, so it reaches nothing in the project; the tag admits IAP SSH. On `drill-vm`:

```bash
sudo mkdir -p /mnt/disks/drill && sudo mount /dev/disk/by-id/google-drill-data /mnt/disks/drill
sudo docker run -d --name drill -v /mnt/disks/drill/db:/data/db mongo:7.0.45
sudo docker logs -f drill                        # until "Waiting for connections": the journal is replayed
for DB in agencyboost agencyboost_staging; do
  sudo docker exec -it drill mongosh --quiet -u root -p --authenticationDatabase admin "$DB" \
    --eval 'db.getCollectionNames().sort().forEach(c => print(c, db.getCollection(c).countDocuments()))'
done
date -u +%FT%TZ                                  # RTO = end − start
```

Then delete `drill-vm` and, separately, `drill-data` (`gcloud compute instances delete …`, `gcloud compute disks
delete …`), and record the drill in §14.4.

### 14.3 A real restore

**One database from its dump**, the other untouched; `--drop` replaces each collection the archive holds, and what was
written since the dump is lost:

```bash
DB=agencyboost; ENV=prod                                     # or agencyboost_staging, staging
sudo gcloud storage cp gs://agencyboost-backups/$ENV/<archive> /var/tmp/restore.archive.gz
sudo /opt/agencyboost/bin/compose.sh stop api-$ENV           # nothing writes while it restores
sudo /opt/agencyboost/bin/compose.sh cp /var/tmp/restore.archive.gz mongo:/tmp/restore.archive.gz
sudo /opt/agencyboost/bin/compose.sh exec mongo mongorestore -u root --authenticationDatabase admin \
  --archive=/tmp/restore.archive.gz --gzip --nsInclude="$DB.*" --drop       # asks for the root password
sudo /opt/agencyboost/bin/compose.sh exec mongo rm /tmp/restore.archive.gz; sudo rm /var/tmp/restore.archive.gz
sudo /opt/agencyboost/bin/compose.sh start api-$ENV
```

**The whole disk from a snapshot: both databases go back.** Make `<restored-disk>` as in (b), then, with both
environments down:

```bash
gcloud compute instances stop agencyboost-backend --project=$P --zone=$Z
gcloud compute instances detach-disk agencyboost-backend --disk=mongodb --project=$P --zone=$Z
gcloud compute instances attach-disk agencyboost-backend --disk=<restored-disk> --device-name=mongodb --project=$P --zone=$Z
gcloud compute disks add-resource-policies <restored-disk> --resource-policies=agencyboost-mongodb --project=$P --zone=$Z
gcloud compute instances start agencyboost-backend --project=$P --zone=$Z
```

The restored disk carries the old UUID and the sentinel, so it mounts and the stack starts; it has no snapshot schedule
until the fourth command. Keep the old disk. **One database back to a snapshot's time**: restore the snapshot on a drill
VM, `mongodump --db=<database> --archive --gzip` there, and restore that archive as above.

### 14.4 Drill log

| Date | Database | Half | Archive or snapshot | Counts matched | RTO | By |
|---|---|---|---|---|---|---|
| | | | | | | |

## 15. Upgrading MongoDB

**One Mongo serves both environments, so every Mongo change is a window for both**, and a copy of the disk is the only
trial. The image is pinned in `deploy/compose.yml` by tag and digest; a deploy installs the file but **Mongo restarts
only when a person recreates it**. Keep the tests on the deployed version (`mongodb-memory-server` runs 7.0;
`deploy/ci/container-smoke.sh` starts `mongo:7.0`): move them in the same commit as the pin, through `development`.

**Recreating Mongo or Caddy.** When `compose.yml` changes either's definition, every deploy warns (*definition
drifted*, and a `::warning::`) and applies nothing. In a window:

```bash
gcloud compute disks snapshot mongodb --project=project-2bac9fc9-f453-47b4-a29 --zone=asia-southeast2-b \
  --snapshot-names=mongodb-before-recreate-$(date -u +%Y%m%d%H%M) --storage-location=asia-southeast2   # your machine
sudo /opt/agencyboost/bin/compose.sh up -d --no-deps --force-recreate mongo    # on the VM; or caddy
sudo /opt/agencyboost/bin/compose.sh ps                                         # mongo healthy, then both APIs
```

Mongo gets 60 s to checkpoint; both APIs answer `503` on readiness meanwhile and recover by themselves. Caddy drops
open connections for a second.

- **Try a new version on a copy first**: a drill VM from a fresh snapshot (§14.2 b) running the new image.
- **A patch release**: move the pin through `development`, snapshot, then `compose.sh pull mongo` and
  `compose.sh up -d --no-deps mongo`; confirm with `db.version()`.
- **A major release**, one at a time: read the compatibility notes and the driver Mongoose ships; confirm the FCV is
  `7.0` (`db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })`); move pin and tests, try a copy,
  snapshot, recreate `mongo`, check both environments. **Leave the FCV at `7.0` for about a week**, while the 7.0 image
  can still come back; then `db.adminCommand({ setFeatureCompatibilityVersion: "8.0", confirm: true })`. After that,
  only a snapshot goes back.

**Reboots restart Mongo and both APIs.** Security updates never reboot; when a kernel needs one, reboot in a window.
`agencyboost.service` brings the stack back with `up --no-recreate`, after checking the data disk.

## 16. Rotating secrets

**`api-env-<env>`**: a new version (§6.2), then redeploy that environment's current image, which renders it; then
disable the old version.

```bash
sudo /opt/agencyboost/bin/deploy.sh prod "$(sudo cat /opt/agencyboost/state/prod/current)"   # or staging
```

- **`JWT_REFRESH_SECRET` signs everybody out**: schedule it. `JWT_ACCESS_SECRET` costs each client one refresh.
- **A Resend key**: a new *Sending access* key limited to `notify.agencyboost.id`, a new version, a redeploy,
  `send-test-mail.sh <env>`, then delete the old key. **A leaked key is deleted first**: mail fails, and production
  refuses to start, until the new one is in.
- **A Gmail App Password** (the fallback): a new one, a new version, a redeploy, a test, then delete the old one.
- **`api-vapid-<env>` is never rotated** (§12). A leaked private key is the exception: a new secret by hand, on the
  product owner's word, knowing every member must allow notifications again.
- **WIF has nothing to rotate.**

**Mongo's passwords are not a deploy**: Mongo read `mongo-root` once, so editing the secret changes nothing. Change
the database first, then the secrets, then the VM's files. Every `mongo-root` version is the whole file.

- **An app user**, one environment at a time (its new connections fail until step 4):
  1. on the VM, `sudo /opt/agencyboost/bin/compose.sh exec mongo mongosh -u root -p --authenticationDatabase admin
     agencyboost --eval 'db.changeUserPassword("agencyboost_prod", passwordPrompt())'` with a new
     `openssl rand -hex 32` (staging: database and user `agencyboost_staging`);
  2. a new `api-env-<env>` version with it in `MONGODB_URI`;
  3. a new `mongo-root` version with it in `MONGO_PROD_PASSWORD` or `MONGO_STAGING_PASSWORD`, then
     `sudo rm /opt/agencyboost/env/mongo.env` (or a rebuild from an empty disk would use the old one);
  4. redeploy that environment's current image.
- **Root**: `db.getSiblingDB("admin").changeUserPassword("root", passwordPrompt())`, a new `mongo-root` version,
  `sudo rm /opt/agencyboost/env/mongo.env`, a redeploy of either environment, then, the same day in a window, recreate
  Mongo (§15): `backup.sh` authenticates with the container's copy, and every backup fails until then.

## 17. Memory on the e2-small

Two APIs, Mongo, Caddy, Docker and the system share 2 GB, and the seed runs beside them. **Every container has a hard
limit**, so one that grows is killed and restarted at its own limit rather than starving the others: Mongo 700 MB with
a 0.25 GB cache (`MONGO_CACHE_GB`, `MONGO_MEM_LIMIT`), each API and `tools-staging` 512 MB (`API_MEM_LIMIT`) with a
384 MB heap set in `compose.yml`, Caddy 128 MB (`CADDY_MEM_LIMIT`), plus 2 GB of swap. The variables are in
`/opt/agencyboost/env/compose.env`, yours to edit; `bootstrap.sh` only adds missing keys. The limits are ceilings: about
1.85 GB, 2.35 GB with the seed. A proposal PDF is built in the API's memory, at most two at once per API, about 100 MB
at worst.

```bash
free -h; swapon --show; sudo docker stats --no-stream
sudo dmesg -T | grep -i -E 'out of memory|killed process'
sudo docker inspect -f '{{.Name}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' $(sudo docker ps -aq)
vmstat 5 5                           # si and so high for minutes = thrashing
```

**Move to e2-medium (4 GB)** before more offices arrive, or when the seed is killed for memory, a container shows
`OOMKilled=true` in normal use, or swap traffic stays high. About US$15 a month more, a minute or two down, the address
kept:

```bash
P=project-2bac9fc9-f453-47b4-a29; Z=asia-southeast2-b; VM=agencyboost-backend
gcloud compute instances stop $VM --project=$P --zone=$Z
gcloud compute instances set-machine-type $VM --project=$P --zone=$Z --machine-type=e2-medium
gcloud compute instances start $VM --project=$P --zone=$Z
```

Then raise the limits, since a bigger machine changes nothing by itself: `MONGO_CACHE_GB=0.75`,
`MONGO_MEM_LIMIT=1200m`, `API_MEM_LIMIT=768m` in `compose.env`, and the heap cap in `deploy/compose.yml` to `576`
through `development`. The APIs take theirs at the next deploy; Mongo's need a recreate in a window (§15).

## 18. Rough costs

Estimates: confirm in Google Cloud's calculator for `asia-southeast2` and on each vendor's pricing page.

| Item | Per month |
|---|---|
| The VM (e2-small), its disks, the static address, snapshots, buckets, egress | about US$25–35 |
| e2-medium instead | about US$15 more |
| Production on a VM of its own (e2-standard-2) | about US$80–100 more |
| Resend | Free: 100 emails a day, 3,000 a month, shared by both environments. Pro: US$20 for 50,000 |
| Vercel, GitHub | Vercel's free plan for the frontend; GitHub Free |

## 19. Mail

### 19.1 How mail leaves, and choosing `MAIL_PROVIDER`

`NotificationService.send` writes the notification row inside the request and answers; the email is started beside
it, **not awaited**, and the row's `delivery.email.status` goes `pending`, then `sent` or `failed` with the error. One
adapter sends, chosen by `MAIL_PROVIDER` at start-up. **There is no automatic fallback**: Gmail sends from another
domain, which fails DMARC for the product's, and an email Resend accepted without answering would arrive twice. A real
provider refuses a reserved address (`.test`, `example.com` …) before sending, so the seed's people read `failed`. One
killed for memory can leave a row `pending`; the person asks again.

**Resend is the provider for both environments** (ADR-0244, README's *Mail*), from the subdomain
`notify.agencyboost.id`, so the product's mail never shares a reputation with a mailbox on `agencyboost.id`. Gmail is
the manual rollback (§19.3). The SMTP presets stay for a later change of mind: `sendgrid` (`SMTP_USER` the literal
`apikey`), `mailjet` (API key and secret key), `clicksend` (existing customers only), `ses` (Jakarta, an account out of
SES's sandbox) and `smtp` (any relay `SMTP_HOST` names); each needs the sending domain authenticated with it first (its
`include:` in the name's one SPF record, its DKIM records). **Compute Engine blocks outbound port 25**; 587 and 465 are
open.

### 19.2 Resend, step by step

1. **Verify the sending domain.** In Resend, *Domains*, *Add Domain*: **`notify.agencyboost.id`**, region **Tokyo
   (`ap-northeast-1`)**. In its settings, **turn off open and click tracking**, which rewrite every link and add an
   invisible image. Add the three records Resend shows (§5), copying the values from its page, and `_dmarc` if the zone
   has none. Check with `dig` (§5), then *Verify DNS Records*: *Verified* within minutes to a few hours.
2. **Two API keys**: *API Keys*, *Create API Key*, **`AgencyBoost staging`** and **`AgencyBoost production`**, permission
   **Sending access**, domain `notify.agencyboost.id`. Each `re_…` key is shown once. Two keys, so revoking one never
   stops the other environment's mail. A sending-only key cannot list domains, so start-up says the domain is not
   checked there: expected.
3. **The From**: `AgencyBoost <no-reply@notify.agencyboost.id>`; no mailbox is needed. `MAIL_REPLY_TO`, optional, is a
   mailbox somebody reads; without it a reply is lost.
4. **The plan**: the free plan's quota is shared by both environments. **Move to Pro before an import of more than
   about 80 people or a busy office**: a roster import sends one invitation per row at once, and past the day's quota
   the rest are recorded `failed`.
5. **Each key into its secret**, editing the latest version (§6.2). Set these lines, unquoted, and remove `SMTP_USER`,
   `SMTP_PASSWORD`, `SMTP_HOST`, `SMTP_PORT` and `MAIL_TRANSPORT`:

   ```
   MAIL_PROVIDER=resend
   RESEND_API_KEY=<the AgencyBoost staging key, re_…>
   MAIL_FROM=AgencyBoost <no-reply@notify.agencyboost.id>
   ```

   Check the mail lines with secrets hidden before adding the version:
   `grep -E '^(MAIL_|SMTP_|RESEND_)' "$work/env" | sed -E 's/^(SMTP_PASSWORD=|RESEND_API_KEY=).*/\1********/'`. Then:

   ```bash
   sudo /opt/agencyboost/bin/deploy.sh staging "$(sudo cat /opt/agencyboost/state/staging/current)"
   sudo /opt/agencyboost/bin/compose.sh logs --tail 300 api-staging | grep -E 'Mail:|Resend|SMTP_'
   sudo /opt/agencyboost/bin/send-test-mail.sh staging <your own address>
   ```

   The log shows `Mail: provider resend via the HTTP API at api.resend.com` and `Resend API key accepted`; the test
   prints `Resend id: …`. Production: the same with `api-env-prod`, its own key, `prod`. An image built before Resend
   support refuses `resend` at boot and is rolled back: deploy the current image on the old mail lines first.
6. **Keep the way back** a while: the Gmail App Passwords stay valid, and the pre-switch versions are disabled, not
   destroyed. Locally, `.env` stays `MAIL_PROVIDER=log`; a developer trying Resend makes a key of their own.

### 19.3 Gmail, the fallback

From the product's account `agencyboostid@gmail.com`: turn on **2-Step Verification** (`https://myaccount.google.com`,
*Security*), then at `https://myaccount.google.com/apppasswords` create **`AgencyBoost staging`** and **`AgencyBoost
production`**, one per environment so either can be revoked alone. Google shows 16 letters once; spaces may stay.

```
MAIL_PROVIDER=gmail
SMTP_USER=agencyboostid@gmail.com
SMTP_PASSWORD=<that environment's App Password>
MAIL_FROM=AgencyBoost <agencyboostid@gmail.com>
```

**`MAIL_FROM` must be the Gmail address**: Gmail rewrites any other, and one that survives fails DMARC. A consumer
account sends to about **500 recipients a day**, shared by both environments (`550 5.4.5` past it). Changing the
account's password, turning 2-Step Verification off or deleting the App Password revokes it (`535`).

### 19.4 Switching, and back

**Edit the latest version of `api-env-<env>`** (§6.2), redeploy the same image, read the start-up lines, run
`send-test-mail.sh`, then disable the old version. **Back to Gmail** is the same edit the other way (§19.3's lines in,
`RESEND_API_KEY` out), or enable the pre-switch version, disable the newer one, and redeploy. Nothing falls back by
itself: emails that failed stay `failed`, and the person asks again (the verification link resent, *Lupa kata sandi?*, a
new invitation). If a shared quota runs out, staging moves to `log`, never production.

### 19.5 Testing: `send-test-mail.sh`

```bash
sudo /opt/agencyboost/bin/send-test-mail.sh staging you@example.com
sudo /opt/agencyboost/bin/send-test-mail.sh staging you@example.com --subject "Email check 2"
```

Type it without square brackets. It runs `node dist/cli/send-test-mail.js` in `api-<env>`, with exactly what that API
booted with, sends once, and prints the provider and the answer (`Sent. The server answered: 250 …`, or `Resend id: …`)
or the reason with a hint, never a password or key. Exit 0: **accepted**; 1: refused; 2: usage. **Then look** in the
inbox **and** spam folder; in Gmail, *Show original* shows SPF, DKIM and DMARC each `PASS`; Resend's *Emails* shows the
id *Delivered*, *Bounced* or *Complained*; `https://www.mail-tester.com` scores a message sent to its one-time address
(9 or 10 is good). Then one real flow on the staging app: register, or *Lupa kata sandi?*.

### 19.6 Staying out of spam

From matches what authenticates (the Gmail address with Gmail; `notify.agencyboost.id` with Resend), never
`@gmail.com` through a third party. Tracking off, no link shorteners, every link the app's own, from an `https`
`APP_ORIGIN`. One From name, `AgencyBoost`; every message multipart. **Warm up**: a new sending domain has no
reputation, so send the tests first and let volume grow over days; a whole office's roster import on day one is the
burst to avoid.

### 19.7 When mail fails

**Start-up warnings**, after the `Mail:` line: `MAIL_FROM is …, but Gmail is signed in as …` (use the Gmail address);
`MAIL_FROM is a gmail.com address sent through …` (send from the product's domain); `SMTP_HOST=… overrides the …
preset's` (remove `SMTP_HOST`, `SMTP_PORT`); `SMTP_PASSWORD is ignored: MAIL_PROVIDER=resend` (remove the Gmail lines);
`notify.agencyboost.id is pending in Resend` or `is not verified` (§19.2 step 1); `Resend refused RESEND_API_KEY` (a new
key); `Resend could not be checked at start-up` (nothing, if `send-test-mail.sh` works).

```bash
sudo /opt/agencyboost/bin/compose.sh logs --since 2h api-staging | grep -i 'delivery failed'
sudo /opt/agencyboost/bin/compose.sh exec mongo mongosh --quiet -u root -p --authenticationDatabase admin agencyboost_staging \
  --eval 'db.notifications.find({ "delivery.email.status": "failed" }, { templateId: 1, "delivery.email": 1, createdAt: 1 }).sort({ createdAt: -1 }).limit(10)'
```

For a mail somebody says never came, look up the row's `providerMessageId` in Resend's *Emails*.

| Error | Usual cause | Fix |
|---|---|---|
| `403 validation_error` *domain is not verified* | Records not found, or `MAIL_FROM` on another domain | §19.2 step 1 |
| `401 missing_api_key`, *API key is invalid*, `restricted_api_key`, `suspended_api_key` | Key missing, mistyped, quoted, deleted or suspended; production does not start | A new key, a new version, a redeploy |
| `429 daily_quota_exceeded`, `monthly_quota_exceeded` | The shared quota. Never retried | Wait, or a larger plan; staging to `log` |
| `429 rate_limit_exceeded` after three attempts | Over ten requests a second across the team | Nothing else on the team's keys, or a higher limit |
| `422 invalid_parameter`, `400 validation_error` | `MAIL_FROM` or `MAIL_REPLY_TO` not an address | `AgencyBoost <no-reply@notify.agencyboost.id>`; a bare address |
| `ETIMEDOUT`, `ENOTFOUND`, `ECONNRESET`, no status | Provider unreachable from the VM | Outbound 443 (465, 587); the provider's status page |
| `535`, `534 5.7.9` (SMTP) | Wrong or revoked password; Gmail given the account's own password | A new App Password; SendGrid's user is `apikey` |
| Gmail spam, *similar to messages identified as spam*, all three `PASS` | Reputation, not authentication | *Not spam*, the sender in contacts; a real email rather than a test; time |
| `sent`, nothing arrived | The receiver dropped or delayed it | mail-tester, §19.6; Gmail search `in:anywhere` |

## 20. Reading uploads with Claude: on hold

*Unggah file* and the illustration's reading can send uploaded files to Anthropic's Claude API with
`ANTHROPIC_API_KEY`. **That is on hold by the product owner's decision: no environment has an `ANTHROPIC_API_KEY`, none
is to be added until the owner lifts the hold, and the API must run without it**, which it does: the screens say
reading is not switched on, `POST` to either reading endpoint answers `503 AI_READING_OFF`, and the premium table's
Excel and CSV upload, the proposal's calculation and the daily run work as built. To lift it, on the owner's word: a key
per environment from the Anthropic Console (with a monthly spend limit), a new version of that environment's secret
(§6.2), and a redeploy of the same image.

## 21. Troubleshooting

| Symptom | Usual cause | Check, then fix |
|---|---|---|
| Signed out on every reload | The refresh cookie is never sent: `COOKIE_CROSS_SITE` not `false`, the app on another domain (a `*.vercel.app` URL), or plain http | The app on its own domain; DevTools, *Application*, *Cookies* shows `agencyboost_refresh` for the API host |
| CORS refusals; sign-in answers `403 AUTH_ORIGIN_REFUSED` | `CORS_ORIGINS` not the exact app origin; for Swagger on staging, `TRUST_PROXY` not `1` | Fix it (§6.2), redeploy |
| The browser blocks the upload `POST` to `storage.googleapis.com` | The bucket's CORS does not name the origin | `gcloud storage buckets describe gs://agencyboost-<env>-assets`; fix `deploy/gcp/cors.<env>.json`; `gcloud storage buckets update gs://agencyboost-<env>-assets --cors-file=deploy/gcp/cors.<env>.json` |
| `signBlob` permission denied, or a deploy cannot read a secret that has a version | The VM runs as the default account or with narrow scopes; the IAM Credentials API is off | `gcloud compute instances describe agencyboost-backend --zone=asia-southeast2-b --format='value(serviceAccounts[0].email,serviceAccounts[0].scopes)'` must show `api-runtime` and `cloud-platform` (§4) |
| After a stop and start, the API hosts point at nobody | The address was still ephemeral | Promote the new address (§4), change both A records (§5) |
| SSH: *Permission denied (publickey)*, or IAP does not connect | Missing OS Login or IAP roles (§3); the IAP rule or the VM's tag missing | `--tunnel-through-iap`; `provision.sh` again restores rule and tag |
| `deploy.sh`: *not a mount point*, or no sentinel | The disk detached (attach it with device name `mongodb`) or not mounted | `findmnt /mnt/mongo-data`, `lsblk -f`, `grep /mnt/mongo-data /etc/fstab`, `sudo mount /mnt/mongo-data`. **Never create the sentinel by hand** |
| `bootstrap.sh`: compose older than 2.30.0 | Ubuntu's `docker-compose-v2` too old | Docker's own packages for the release, then again |
| `deploy.sh`: *mongo exists but is exited* | Somebody stopped Mongo | Find out why, `compose.sh start mongo`, deploy again |
| `deploy.sh`: *could not read secret*, *is empty*, *does not contain the line NODE_ENV=…* | No version; `api-runtime` cannot read it; the other environment's file | §6 |
| `deploy.sh` or `seed.sh`: *database user is not confined to …* | `MONGODB_URI` names root or the other user, or the roles were widened | The environment's own user; as root `db.getSiblingDB("<db>").getUser("<user>")`, back to `readWrite` alone |
| `deploy.sh`: *expected …/agencyboost-<env>/api@sha256:<64 hex>* | A tag, another environment's image or registry | That environment's own image by digest (§13) |
| A deploy refuses before Mongo exists: a key missing from `mongo-root` | Half-filled secret | A complete version; `sudo rm /opt/agencyboost/env/mongo.env` if one was rendered |
| `deploy.sh`: push *would switch it off* | `api-vapid-<env>` unreadable or disabled where push was on | `vapid.sh` again, or deploy with `allow_push_off` (§12) |
| A deploy warns `mongo`'s or `caddy`'s definition drifted | `compose.yml` changed it | Recreate it in a window (§15) |
| TLS errors on an API host | No A record yet, port 80 closed, CAA, or Let's Encrypt's rate limit | `dig +short <host>`; `compose.sh logs caddy \| grep -i -E 'acme\|certificate'`; after a rate limit, wait an hour |
| `api.agencyboost.id` hangs 45 s, then `502` | `api-prod` not running | `compose.sh ps`; deploy it |
| Readiness `503` on both hosts | Mongo down or unreachable | `compose.sh ps`, `compose.sh logs --tail 100 mongo api-staging api-prod`, `df -h /mnt/mongo-data` |
| Five wrong passwords lock everybody out; sessions show `172.…` | `TRUST_PROXY` unset or `false` | `TRUST_PROXY=1`, redeploy |
| *Invalid configuration — the process will not start* | A key is invalid; the log names it | Usually quotes around a value, `TRUST_PROXY=true`, a JWT secret under 32 characters |
| A container restarted, `OOMKilled=true`; the VM slow to answer | A memory limit; swapping | §17 |
| A nightly backup failed | Mongo down; the root password changed without recreating Mongo (§16); the bucket unreachable | `journalctl -u agencyboost-backup --since yesterday`; fix; `sudo systemctl start agencyboost-backup` |
| Backup upload: *does not have storage.objects.list access* | `agencyboostBackupWriter` without `storage.objects.list` | `gcloud iam roles update agencyboostBackupWriter --project=project-2bac9fc9-f453-47b4-a29 --add-permissions=storage.objects.list`, a minute, back up again |
| No backup-failure mail ever | No Ops Agent (§4), or no `--alert-email` | `systemctl is-active google-cloud-ops-agent`; check backups by hand daily |
| Emails stuck at `pending` | The process was killed, not stopped | §17; the person asks again |
| Mail fails or lands in spam | §19.7 | `send-test-mail.sh <env> <address>` first |
| `deploy.yml` fails at the GCP login | Wrong `GCP_WIF_PROVIDER`, `GCP_BUILD_SA` or `GCP_DEPLOY_SA`; a run outside its environment, branch or workflow file (**a renamed workflow needs `provision.sh` again**); a recreated repository | Compare with `provision.sh`'s output; `gcloud iam workload-identity-pools providers describe github-oidc --location=global --workload-identity-pool=github --project=project-2bac9fc9-f453-47b4-a29 --format='value(attributeCondition)'` |

## 22. Not covered here

Not built, and not in this runbook: **production on a VM of its own, or the isolation that would make sharing safe**
(ADR-0155's exit), and what then happens to staging, the product owner's open decision; a backup copy outside the
project, so a dump survives the project's deletion; alerts beyond the backup's (the daily run's and push's failures are
logged, not mailed); a WAF or load balancer; a MongoDB replica set, which nothing needs while no code uses
transactions; incident response and on-call; a penetration test and a secret-rotation policy; erasure in storage, which
needs a delete-capable signer the runtime does not have.
