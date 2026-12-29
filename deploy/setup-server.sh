#!/usr/bin/env bash
# Prepares a fresh Ubuntu server, once:  sudo ./setup-server.sh <domain> <image prefix> <deploy user>
set -euo pipefail
DOMAIN=${1:?domain}; PREFIX=${2:?image prefix}; DEPLOY_USER=${3:?deploy user}
DIR=/opt/agrisense

command -v docker > /dev/null || curl -fsSL https://get.docker.com | sh
usermod -aG docker "$DEPLOY_USER"
# MySQL and Node need more than 1 GB for short moments, at start-up in particular.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
mkdir -p "$DIR"
if [ ! -f "$DIR/.env" ]; then
  bash "$(dirname "$0")/generate-env.sh" "$DOMAIN" "$PREFIX" > "$DIR/.env"
fi
chmod 600 "$DIR/.env"
chown -R "$DEPLOY_USER" "$DIR"
echo "Ready. Demo password: $(grep ^DEMO_PASSWORD= "$DIR/.env" | cut -d= -f2)"
