#!/usr/bin/env bash
# Checks a running deployment from the outside:  scripts/smoke.sh https://example.org [expected version]
set -euo pipefail
BASE=${1:?usage: smoke.sh <base url> [expected version]}; EXPECTED=${2:-}
get() { curl -fsS --retry 12 --retry-delay 5 --retry-all-errors --max-time 15 "$@"; }

health=$(get "$BASE/api/health/ready")
echo "ready:     $health"
if [ -n "$EXPECTED" ] && ! grep -q "\"version\":\"$EXPECTED\"" <<< "$health"; then
  echo "expected version $EXPECTED" >&2; exit 1
fi
get "$BASE/" | grep -q '<app-root>' && echo 'web:       served'
get "$BASE/api/docs-json" | grep -q '"openapi"' && echo 'api docs:  served'
status=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/v1/farms")
if [ "$status" != 401 ]; then echo "expected 401, got $status" >&2; exit 1; fi
echo 'security:  anonymous access refused'
