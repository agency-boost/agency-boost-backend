#!/usr/bin/env bash
#
# The push notices' run (P19.41-T3, ADR-0300 §7): in each deployed environment, the scheduled push notices due now —
# N1 07.30, N2 20.00, N3 thirty minutes before, N7 20.30, N8, N9, N10 on the 5th, N11, N12's reminder — written once
# each, and whatever is due sent, the ones queued through quiet hours at 07.00 included. agencyboost-notify.timer runs
# it every five minutes; it is also safe by hand, and a second run writes nothing twice:
#
#   sudo /opt/agencyboost/bin/notify.sh            # every deployed environment
#   sudo /opt/agencyboost/bin/notify.sh staging    # one
#
# It runs `node dist/cli/push-notices.js` inside each environment's running API container, with that API's own
# database settings and VAPID keys, exactly as daily.sh runs its commands. **Push is off until the VAPID keys are in
# that environment's api.env** (OD-499): the command then says so and exits 0, so the timer may be enabled first.
#
# Unlike daily.sh it does not take the VM-wide lock, which a deploy or a backup holds for minutes: a run that waited
# would pile up behind it every five minutes. It takes its own, without waiting — a run still going makes the next one
# step aside — and an API that is not running (a deploy restarting it) is skipped, not failed: the next run, five
# minutes on, catches up (PUSH_RULES.CATCH_UP_MINUTES). A command that ran and failed is a failure, logged as
# AGENCYBOOST_NOTIFY_FAILED by agencyboost-notify-failed.service. Exit 0 when every environment ran or was skipped.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
. "$here/lib.sh"

require_root

if [[ $# -gt 1 ]]; then
  echo 'usage: notify.sh [staging|prod]' >&2
  exit 64
fi
if [[ $# -eq 1 ]]; then
  require_env "$1"
  envs=("$1")
else
  envs=("${AB_ENVS[@]}")
fi

# Its own lock, never waited for: the run before this one is still sending.
exec 8>"${AB_NOTIFY_LOCK:-/run/lock/agencyboost-notify.lock}"
if ! flock --nonblock 8; then
  log 'the previous push run is still going: this one steps aside'
  exit 0
fi

failed=""
for env in "${envs[@]}"; do
  # An environment never deployed here has no API to run it in.
  [[ -s $(state_of "$env")/current ]] || continue
  service=api-$env
  id=$(container_of "$service")
  if [[ -z $id || $(docker inspect --format '{{.State.Status}}' "$id") != running ]]; then
    log "$service is not running: no push run for $env this time"
    continue
  fi
  dc exec -T "$service" node dist/cli/push-notices.js || failed+=" $env"
done

[[ -z $failed ]] || die "the push run failed for:$failed"
