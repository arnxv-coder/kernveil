#!/usr/bin/env bash
# Promote a previous production deployment (Vercel deployment URL or id) and verify health.
# Usage: VERCEL_TOKEN=... VERCEL_ORG_ID=... VERCEL_PROJECT_ID=... ./scripts/rollback.sh <deployment-url> [site-url]
set -euo pipefail

target="${1:-}"
site="${2:-https://kernscan.in}"
if [[ -z "$target" ]]; then
  echo "Usage: $0 <deployment-url-or-id> [site-url]" >&2
  exit 1
fi
if [[ -z "${VERCEL_TOKEN:-}" ]]; then
  echo "VERCEL_TOKEN is required." >&2
  exit 1
fi

if [[ "$target" == http://* || "$target" == https://* ]]; then
  npx --yes vercel@latest rollback "$target" --token "$VERCEL_TOKEN" --yes
elif [[ -n "${VERCEL_ORG_ID:-}" && -n "${VERCEL_PROJECT_ID:-}" ]]; then
  npx --yes vercel@latest rollback "$target" --token "$VERCEL_TOKEN" --yes
else
  echo "Pass a full deployment URL or set VERCEL_ORG_ID and VERCEL_PROJECT_ID for a deployment id." >&2
  exit 1
fi

echo "Waiting for health on $site ..."
for i in $(seq 1 20); do
  body="$(curl -fsS --max-time 10 "$site/api/health" || true)"
  if [[ -n "$body" ]]; then
    echo "$body"
    echo "Rollback live. Confirm 'commit' above is the intended previous release."
    exit 0
  fi
  sleep 6
done
echo "Health check did not answer within 2 minutes; check the Vercel dashboard." >&2
exit 1
