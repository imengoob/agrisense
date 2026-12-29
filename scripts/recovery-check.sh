#!/usr/bin/env bash
# Demonstrates two recoveries on the local Compose stack:  scripts/recovery-check.sh http://localhost:8080
#   1. MySQL stops: the API stays alive and reports 503, readings are buffered by the gateway and delivered afterwards.
#   2. Every container is recreated: stored readings are still there.
set -euo pipefail
BASE=${1:-http://localhost:8080}
PASSWORD=$(grep '^DEMO_PASSWORD=' .env | cut -d= -f2)
code() { curl -s -o /dev/null -w '%{http_code}' "$1" || true; }
wait_for() { for _ in $(seq 60); do [ "$(code "$1")" = "$2" ] && return; sleep 2; done; echo "$1 never answered $2" >&2; exit 1; }
total() {
  local token
  token=$(curl -fsS "$BASE/api/v1/auth/login" -H 'content-type: application/json' -d "{\"email\":\"manager@oasis.demo\",\"password\":\"$PASSWORD\"}" | sed 's/.*"accessToken":"\([^"]*\)".*/\1/')
  curl -fsS "$BASE/api/v1/telemetry/readings?pageSize=1${1:-}" -H "authorization: Bearer $token" | sed 's/.*"total":\([0-9]*\).*/\1/'
}

before=$(total); echo "readings before:                  $before"
stopped_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
docker compose stop mysql > /dev/null 2>&1
wait_for "$BASE/api/health/ready" 503
echo "MySQL stopped: ready=$(code "$BASE/api/health/ready") live=$(code "$BASE/api/health/live")"
sleep 25
restarted_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
docker compose start mysql > /dev/null 2>&1
wait_for "$BASE/api/health/ready" 200
sleep 40
during=$(total "&from=$stopped_at&to=$restarted_at")
echo "readings measured during outage:  $during (buffered, then delivered)"
[ "$during" -gt 0 ] || { echo 'The outage lost every reading' >&2; exit 1; }

docker compose down > /dev/null 2>&1
docker compose up -d --wait > /dev/null 2>&1
after=$(total); echo "readings after recreating stack:  $after"
[ "$after" -ge "$before" ] || { echo 'Readings were lost' >&2; exit 1; }
echo 'Recovery verified'
