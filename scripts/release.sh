#!/usr/bin/env bash
# Makes a published version the one in production:  scripts/release.sh <image prefix> <image tag>
# The `production` branch names the images to run. Railway watches it, and replaces a container once the new one
# is healthy. Its history is the history of the releases.
set -euo pipefail
PREFIX=${1:?usage: release.sh <image prefix> <image tag>}; TAG=${2:?usage: release.sh <image prefix> <image tag>}
[[ "$TAG" =~ ^sha-[0-9a-f]{12}$ ]] || { echo "not a version tag: $TAG" >&2; exit 1; }
# Check both images before changing anything.
for service in api web; do docker manifest inspect "$PREFIX-$service:$TAG" > /dev/null; done

DIR=$(mktemp -d)
trap 'git worktree remove --force "$DIR"' EXIT
git fetch -q --depth 1 origin production
git worktree add -q --detach "$DIR" FETCH_HEAD
for service in api web; do
  mkdir -p "$DIR/$service"
  echo "FROM $PREFIX-$service:$TAG" > "$DIR/$service/Dockerfile"
done
git -C "$DIR" add -A
git -C "$DIR" -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
  commit -q --allow-empty -m "release: $TAG"
git -C "$DIR" push -q origin HEAD:production
echo "production is now $TAG"
