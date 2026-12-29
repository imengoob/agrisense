#!/usr/bin/env bash
# Waits until a deployment answers with the expected version:  scripts/wait-version.sh <base url> <version> [minutes]
set -euo pipefail
BASE=${1:?usage: wait-version.sh <base url> <version> [minutes]}; VERSION=${2:?missing version}; MINUTES=${3:-20}
END=$((SECONDS + MINUTES * 60)); last=''
while [ "$SECONDS" -lt "$END" ]; do
  now=$(curl -s --max-time 10 "$BASE/api/health/ready" | sed -n 's/.*"version":"\([^"]*\)".*/\1/p' || true)
  [ "$now" = "$last" ] || echo "running: ${now:-no answer}"
  last=$now
  [ "$now" != "$VERSION" ] || exit 0
  sleep 10
done
echo "$VERSION is not running after $MINUTES minutes" >&2
exit 1
