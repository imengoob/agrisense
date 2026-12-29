#!/usr/bin/env bash
# Runs on the server:  ./rollback.sh [image tag]     (default: the version deployed before the current one)
set -euo pipefail
cd "$(dirname "$0")"
TAG=${1:-$(cat .previous-tag 2>/dev/null || true)}
[ -n "$TAG" ] || { echo 'No previous version is recorded; pass an image tag' >&2; exit 1; }
exec ./deploy.sh "$TAG"
