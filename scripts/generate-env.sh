#!/usr/bin/env bash
# Prints a production .env with strong random secrets:  scripts/generate-env.sh <domain> <image prefix> > .env
# Example image prefix: ghcr.io/your-github-name/agrisense
set -euo pipefail
DOMAIN=${1:?usage: generate-env.sh <domain> <image prefix>}
PREFIX=$(echo "${2:?usage: generate-env.sh <domain> <image prefix>}" | tr '[:upper:]' '[:lower:]')
secret() { openssl rand -hex "$1"; }
cat <<EOF
APP_DOMAIN=$DOMAIN
IMAGE_PREFIX=$PREFIX
NODE_ENV=production
LOG_LEVEL=info
MYSQL_ROOT_PASSWORD=$(secret 24)
DB_NAME=agrisense
DB_USER=agrisense
DB_PASSWORD=$(secret 24)
DB_POOL_SIZE=10
JWT_SECRET=$(secret 48)
COOKIE_SECURE=true
SEED_DEMO_DATA=true
DEMO_PASSWORD=Agri-$(secret 6)
SIMULATOR_KEYS=ags_$(secret 20),ags_$(secret 20)
READINGS_RETENTION_DAYS=90
EOF
