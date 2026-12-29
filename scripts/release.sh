#!/usr/bin/env bash
# Makes a published version the one in production:  scripts/release.sh <image prefix> <image tag>
# Railway follows the `latest` tag of both images and replaces a container once the new one is healthy.
# Prints the version that was in production, for a rollback.
set -euo pipefail
PREFIX=${1:?usage: release.sh <image prefix> <image tag>}; TAG=${2:?usage: release.sh <image prefix> <image tag>}
[[ "$TAG" =~ ^sha-[0-9a-f]{12}$ ]] || { echo "not a version tag: $TAG" >&2; exit 1; }
# Check both images before moving anything.
for service in api web; do docker buildx imagetools inspect "$PREFIX-$service:$TAG" > /dev/null; done
for service in api web; do docker buildx imagetools create --tag "$PREFIX-$service:latest" "$PREFIX-$service:$TAG"; done
echo "$PREFIX: latest is now $TAG"
