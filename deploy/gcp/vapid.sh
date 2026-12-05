#!/usr/bin/env bash
#
# Make push's key pair for one environment and keep it in Secret Manager as the secret api-vapid-<env> (P19.45-T2,
# ADR-0305). That environment's next deploy reads it and appends it to the API's env file: push is on.
#
#   deploy/gcp/vapid.sh --project <id> <staging|prod> [--subject <mailto:…|https://…>] [--dry-run]
#
# **Once per environment, and never again.** A phone subscribes with its environment's public key, and a new pair would
# make every phone allow notifications again (ADR-0300). So this never makes a second pair for an api-vapid-<env> that
# already holds a version, of any state, and has no --force. Switching push off is disabling that version, never
# replacing it (docs/03-engineering/deployment-gcp.md §9.4).
#
# **Safe to run again.** The read access (step 5) is its own idempotent step: run for an api-vapid-<env> that already
# holds a version, the script makes no keys, applies api-runtime's binding again and stops — which finishes a run that
# stopped after adding the version, and mends a binding lost since.
#
# In order:
#   1. for an api-vapid-<env> that already holds a version: applies step 5 alone, makes no keys, and stops (exit 0);
#      one created with no version is used as it is
#   2. makes a P-256 key pair with Node's crypto into a private temporary directory, checks the pair, and adds
#      VAPID_SUBJECT: the private key is never printed, never on a command line, and gone with the directory at the end
#   3. creates the secret, replicated in Jakarta only, as provision.sh creates api-env-<env>
#   4. adds the file as its first version (--data-file)
#   5. lets api-runtime — the VM's identity, which reads api-env-<env> — read it (roles/secretmanager.secretAccessor)
#   6. prints the public key, which is public, and what comes next
#
# Options:
#   --project <id>     the GCP project (required)
#   --subject <value>  VAPID_SUBJECT, the contact the push services may use (RFC 8292 §2.1): a mailto: address somebody
#                      reads, or an https:// URL. Default: the environment's app origin, https://staging.agencyboost.id
#                      or https://agencyboost.id
#   --region <region>  where the secret is replicated (default asia-southeast2, Jakarta)
#   --dry-run          print every command that would change something, and change nothing
#
# Needs gcloud, signed in as somebody who may create secrets and set their IAM policy, and node 16 or later.
set -euo pipefail
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
umask 077

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# The same checks deploy.sh makes of this secret (vapid_problems).
# shellcheck source=../bin/lib.sh
. "$here/../bin/lib.sh"

usage() { sed -n '3,35p' "$0" | sed 's/^# \{0,1\}//'; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }
say() { printf '\n== %s\n' "$*" >&2; }
note() { printf '   %s\n' "$*" >&2; }

dry_run=0
# Everything that changes something goes through here, so --dry-run is exact.
run() {
  printf '+ %s\n' "$*" >&2
  if ((dry_run)); then return 0; fi
  "$@"
}

# --- arguments -------------------------------------------------------------------------------------

project="" env="" subject="" region=asia-southeast2
while (($#)); do
  case $1 in
    --project) project=${2:?}; shift 2 ;;
    --subject) subject=${2:?}; shift 2 ;;
    --region) region=${2:?}; shift 2 ;;
    --dry-run) dry_run=1; shift ;;
    -h | --help) usage; exit 0 ;;
    staging | prod) [[ -z $env ]] || die "one environment at a time"; env=$1; shift ;;
    production) [[ -z $env ]] || die "one environment at a time"; env=prod; shift ;;
    *) usage >&2; die "unknown argument: $1" ;;
  esac
done
[[ -n $project ]] || die "--project is required (see --help)"
[[ -n $env ]] || die "name the environment: staging or prod (see --help)"
if [[ -z $subject ]]; then
  if [[ $env == prod ]]; then subject=https://agencyboost.id; else subject=https://staging.agencyboost.id; fi
fi
command -v gcloud >/dev/null || die "gcloud is not installed"
command -v node >/dev/null || die "node is not installed"

readonly secret=api-vapid-$env
readonly runtime_sa=api-runtime@$project.iam.gserviceaccount.com

# Step 5, idempotent: adding a binding that is there already changes nothing. Never touches the keys.
grant_read() {
  run gcloud secrets add-iam-policy-binding "$secret" --project="$project" \
    --member="serviceAccount:$runtime_sa" --role=roles/secretmanager.secretAccessor >/dev/null
}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if ((dry_run)); then say "DRY RUN: nothing below is changed"; fi

# --- 1 ---------------------------------------------------------------------------------------------

say "$secret in $project"
create=1
if gcloud secrets describe "$secret" --project="$project" >/dev/null 2>&1; then
  versions=$(gcloud secrets versions list "$secret" --project="$project" --format='value(name)' --limit=1)
  if [[ -n $versions ]]; then
    note "$secret already holds a version: $env's keys were made once and are never made again, since every phone"
    note "subscribed with them would have to allow notifications again. No key pair is made, and its versions are untouched."
    say "api-runtime's read access to $secret, applied again"
    grant_read
    say "done: $secret is as it was; $runtime_sa may read it"
    note "This finishes a run that stopped after adding the version, or mends a binding lost since. Next: deploy $env."
    note "To switch push off for $env, disable that version and deploy with allow_push_off (deployment-gcp.md §9.4)."
    exit 0
  fi
  note "$secret exists with no version: its first is added below"
  create=0
fi

# --- 2 ---------------------------------------------------------------------------------------------

# The JWK's x and y make the uncompressed point (0x04 ‖ x ‖ y) the browsers take as applicationServerKey; d is the
# private scalar. The pair is checked by deriving the public key from d again. Only the file holds them.
say "a P-256 key pair for $env"
# shellcheck disable=SC2016
node -e '
  const c = require("node:crypto");
  const j = c.generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" });
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(j.x, "base64url"), Buffer.from(j.y, "base64url")]);
  const again = c.createECDH("prime256v1");
  again.setPrivateKey(Buffer.from(j.d, "base64url"));
  if (!again.getPublicKey().equals(pub)) { console.error("the key pair does not check out"); process.exit(1); }
  process.stdout.write("VAPID_PUBLIC_KEY=" + pub.toString("base64url") + "\nVAPID_PRIVATE_KEY=" + j.d + "\n");
' >"$work/$secret"
printf 'VAPID_SUBJECT=%s\n' "$subject" >>"$work/$secret"
problems=$(vapid_problems "$work/$secret")
[[ -z $problems ]] || die "the new keys are not what deploy.sh accepts: $(echo "$problems" | paste -sd ';' - | sed 's/;/; /g')"
public_key=$(sed -n 's/^VAPID_PUBLIC_KEY=//p' "$work/$secret")
note "made; VAPID_SUBJECT=$subject"

# --- 3, 4, 5 ---------------------------------------------------------------------------------------

if ((create)); then
  # Replicated in Jakarta only: the API's credentials stay in the region its data does (UU 27/2022), as provision.sh's.
  run gcloud secrets create "$secret" --project="$project" \
    --replication-policy=user-managed --locations="$region" --labels=app=agencyboost
fi
run gcloud secrets versions add "$secret" --project="$project" --data-file="$work/$secret" >/dev/null
# If this fails, the version is in: run the script again, and step 1 applies the binding alone.
grant_read

# --- 6 ---------------------------------------------------------------------------------------------

say "done"
note "$secret holds $env's VAPID keys; $runtime_sa may read it."
note "Public key (public by design; the private key was never shown):"
note "  $public_key"
note "Next: deploy $env again — its deploy log then says 'push is on for $env' and 'api-$env reports push: on'."
note "Never run this for $env again: the keys stay for as long as phones are subscribed with them."
