#!/usr/bin/env bash
# Deploy an image to Fly.io, retrying when flyctl fails (used by ci.yml and fly-deploy.yml).
# The app's volume pins its machine to one host; when that host is short of CPUs, Fly refuses the
# update ("insufficient CPUs available ... on the current host") until capacity frees up, so a few
# attempts a minute apart usually get through. Exits non-zero if every attempt fails.
#   scripts/fly-deploy-retry.sh IMAGE [extra flyctl deploy arguments...]
# Env: FLY_APP (default geospax), FLY_DEPLOY_ATTEMPTS (default 4), FLY_DEPLOY_DELAY seconds (default 60)
set -euo pipefail

image="${1:?usage: fly-deploy-retry.sh IMAGE [flyctl deploy args...]}"
shift
app="${FLY_APP:-geospax}"
attempts="${FLY_DEPLOY_ATTEMPTS:-4}"
delay="${FLY_DEPLOY_DELAY:-60}"

for ((i = 1; i <= attempts; i++)); do
  echo "fly deploy: attempt $i of $attempts ($image)"
  if flyctl deploy -a "$app" --config fly.toml --ha=false --image "$image" "$@"; then
    echo "fly deploy: succeeded on attempt $i"
    exit 0
  else
    status=$?
  fi
  echo "::warning::fly deploy attempt $i of $attempts failed (exit $status)"
  if ((i < attempts)); then
    echo "fly deploy: waiting ${delay}s before the next attempt"
    sleep "$delay"
  fi
done
echo "::error::fly deploy failed after $attempts attempts"
exit 1
