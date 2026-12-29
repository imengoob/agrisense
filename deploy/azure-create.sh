#!/usr/bin/env bash
# Creates the server on Azure and prints what GitHub needs. Run it in Azure Cloud Shell (https://shell.azure.com),
# where the `az` command is already installed and signed in:
#   git clone https://github.com/<you>/agrisense && cd agrisense && ./deploy/azure-create.sh <you>
# Remove everything afterwards with:  az group delete --name agrisense
set -euo pipefail
cd "$(dirname "$0")/.."
GITHUB_OWNER=${1:?usage: azure-create.sh <github user or organization>}
GROUP=agrisense; VM=agrisense; USER_NAME=deploy
LABEL=agrisense-$(openssl rand -hex 3)
KEY=~/.ssh/agrisense_deploy
[ -f "$KEY" ] || ssh-keygen -t ed25519 -N '' -C agrisense-deploy -f "$KEY" -q

# Student subscriptions may only use a few regions, listed in a policy. REGIONS="..." overrides the detection.
REGIONS=${REGIONS:-$(az policy assignment list --query "[].parameters.listOfAllowedLocations.value[]" -o tsv)}
REGIONS=${REGIONS:-francecentral italynorth swedencentral}
created=''
for region in $REGIONS; do
  for size in Standard_B2ats_v2 Standard_B1s Standard_B2ts_v2; do
    echo "Trying $size in $region"
    az group create --name "$GROUP" --location "$region" -o none || continue
    if az vm create --resource-group "$GROUP" --name "$VM" --location "$region" --size "$size" \
        --image Ubuntu2404 --admin-username "$USER_NAME" --ssh-key-values "$KEY.pub" \
        --public-ip-sku Standard --public-ip-address-dns-name "$LABEL" --os-disk-size-gb 32 -o none; then
      created=$region; break 2
    fi
    az group delete --name "$GROUP" --yes -o none || true
  done
done
[ -n "$created" ] || { echo 'No allowed region has a free server size available. Set REGIONS and retry.' >&2; exit 1; }
az vm open-port --resource-group "$GROUP" --name "$VM" --port 80,443 --priority 900 -o none

DOMAIN=$LABEL.$created.cloudapp.azure.com
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "$USER_NAME@$DOMAIN")
for _ in $(seq 30); do "${SSH[@]}" true 2> /dev/null && break; sleep 5; done
tar -c -C deploy . -C ../scripts generate-env.sh | "${SSH[@]}" 'mkdir -p ~/setup && tar -x -C ~/setup'
"${SSH[@]}" "sudo bash ~/setup/setup-server.sh $DOMAIN ghcr.io/$GITHUB_OWNER/agrisense $USER_NAME"

cat <<EOF

GitHub > Settings > Secrets and variables > Actions
  Variables: DEPLOY_ENABLED = true
             APP_DOMAIN     = $DOMAIN
             SSH_USER       = $USER_NAME
  Secrets:   SSH_KNOWN_HOSTS = output of:  ssh-keyscan -t ed25519 $DOMAIN
             SSH_PRIVATE_KEY = output of:  cat $KEY
Then run the "CI/CD" workflow on main. The application will be at https://$DOMAIN
EOF
