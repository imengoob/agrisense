#!/usr/bin/env bash
# Runs on the server:  ./deploy.sh <image tag>
# Starts the given version, checks it, and puts the previous version back if the check fails.
set -euo pipefail
cd "$(dirname "$0")"

TAG=${1:?usage: ./deploy.sh <image tag>}
STATE=.deployed-tag
PREVIOUS=$(cat "$STATE" 2>/dev/null || true)
compose() { docker compose -f docker-compose.prod.yml "$@"; }

start() {
  export IMAGE_TAG=$1
  compose pull --quiet
  # --wait fails when a health check does not pass, readiness of MySQL included.
  compose up -d --remove-orphans --wait --wait-timeout 300
  compose exec -T api node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(async (r) => { const b = await r.json(); console.log(b); process.exit(r.ok && b.version === process.env.APP_VERSION ? 0 : 1); }, () => process.exit(1))"
}

if start "$TAG"; then
  [ "$PREVIOUS" = "$TAG" ] || echo "$PREVIOUS" > .previous-tag
  echo "$TAG" > "$STATE"
  docker image prune -af --filter 'until=168h' > /dev/null
  echo "Deployed $TAG"
  exit 0
fi

echo "Version $TAG failed its checks" >&2
compose logs --tail 60 api >&2 || true
if [ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$TAG" ]; then
  echo "Rolling back to $PREVIOUS" >&2
  start "$PREVIOUS"
fi
exit 1
