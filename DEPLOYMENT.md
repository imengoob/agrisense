# Deployment

## Live address

**Not deployed yet.** Once it is:

| | |
| --- | --- |
| Application | `https://<APP_DOMAIN>` |
| API documentation | `https://<APP_DOMAIN>/api/docs` |
| Health | `https://<APP_DOMAIN>/api/health/ready` |

## Local

```bash
cp .env.example .env
docker compose up -d --build --wait
scripts/smoke.sh http://localhost:8080
```

| Service | Image | Published |
| --- | --- | --- |
| `web` | Angular files served by nginx, proxy to the API | 8080 |
| `api` | NestJS | 3000, on this computer only |
| `simulator` | Same image as the API, another command | |
| `mysql` | mysql:8.4, volume `mysql-data` | Nothing |

Each service has a health check, and starts once the ones it needs are healthy.

## Production

One virtual machine runs the same containers behind Caddy.

```mermaid
flowchart LR
  DEV["git push main"] --> CI["GitHub Actions<br/>lint, tests, build, browser tests"]
  CI --> SCAN["Images: build, scan"] --> REG[("GitHub Container<br/>Registry")]
  SCAN --> SSH["Deploy over SSH"]
  subgraph VM["Virtual machine"]
    CADDY["Caddy :443"] --> WEB["web"] --> API["api"] --> DB[("mysql<br/>volume")]
    SIM["simulator"] --> API
  end
  SSH --> VM
  REG --> VM
```

### Why a virtual machine on Azure for Students

- It needs no payment card, which the brief asks not to use.
- MySQL stays on a private network with a persistent disk, exactly as in the local environment.
- Nothing is specific to Azure: any Ubuntu server with ports 80 and 443 works the same way.

Alternatives considered: Render has no free MySQL and its free services sleep after 15 minutes, which would stop the live monitoring. The free MySQL plan of Aiven was withdrawn on 21 December 2026. Kubernetes brings nothing to a single instance.

### Create the server

In [Azure Cloud Shell](https://shell.azure.com), with a student subscription:

```bash
git clone https://github.com/<owner>/agrisense && cd agrisense
./deploy/azure-create.sh <owner>
```

The script finds a region the subscription may use and a small free size, creates the machine, opens ports 80 and 443, installs Docker, adds swap, generates the secrets in `/opt/agrisense/.env`, and prints the values GitHub needs.

On another provider, copy `deploy/setup-server.sh` and `scripts/generate-env.sh` to an Ubuntu server, point a domain at it, and run `sudo ./setup-server.sh <domain> ghcr.io/<owner>/agrisense <user>`.

### Connect GitHub

*Settings → Secrets and variables → Actions*:

| Kind | Name | Value |
| --- | --- | --- |
| Variable | `DEPLOY_ENABLED` | `true` |
| Variable | `APP_DOMAIN` | Domain of the server |
| Variable | `SSH_USER` | `deploy` |
| Secret | `SSH_PRIVATE_KEY` | Private key printed by the script |
| Secret | `SSH_KNOWN_HOSTS` | Output of `ssh-keyscan -t ed25519 <domain>` |

Then push to `main`, or run the *CI/CD* workflow by hand. The registry needs no secret: the pipeline uses the token GitHub gives to each run.

The demo password is on the server: `grep DEMO_PASSWORD /opt/agrisense/.env`.

## Pipeline

`.github/workflows/ci-cd.yml`. Each stage needs the previous one, so a failed check prevents publication and deployment.

| Stage | Runs on | Content |
| --- | --- | --- |
| Backend | Every push to main and pull request | Lint, format, build, unit and integration tests with MySQL, coverage, audit |
| Frontend | Same | Lint, format, unit tests, production build, audit |
| End-to-end | Same | Full stack with Compose, smoke test, browser tests, recovery demonstration |
| Images | `main` | Build, Trivy scan, publication to `ghcr.io/<owner>/agrisense-api` and `-web` |
| Deploy | `main`, when `DEPLOY_ENABLED` is `true` | Copy the configuration, start the new version, smoke test over HTTPS, rollback on failure |

Coverage, browser report, screenshots and scan results are attached to each run.

## Versions and rollback

Images are tagged `sha-<first 12 characters of the commit>`; `latest` is for convenience and never deployed. `/api/health/ready` returns the running version, and a deployment only succeeds if it is the expected one.

**Automatic.** `deploy/deploy.sh` waits for the health checks. If they fail, it restores the previous version and reports the failure. The pipeline does the same if the smoke test over HTTPS fails.

**By hand.** Run the *Rollback* workflow, with a tag or empty for the previous version; or on the server:

```bash
cd /opt/agrisense && ./rollback.sh [tag]
```

Migrations are not reverted by a rollback, so a migration must stay compatible with the previous version: add first, remove in a later release.

**Rehearsal.** Deploying two good versions, then a third whose API exits at once, on a local copy of the production stack (29 December 2026). Registry downloads and Caddy were replaced by stand-ins:

```
=== deploy v1
{ status: 'ok', version: 'v1', uptimeSec: 16, database: 'up' }
Deployed v1
=== deploy v2
{ status: 'ok', version: 'v2', uptimeSec: 16, database: 'up' }
Deployed v2
=== deploy v3
dependency failed to start: container agrisense-api-1 is unhealthy
Version v3 failed its checks
Rolling back to v2
{ status: 'ok', version: 'v2', uptimeSec: 16, database: 'up' }
exit 1
== rollback
Deployed v1
```

## Costs

| Item | Cost |
| --- | --- |
| Virtual machine, B2ats v2 or B1s | 750 free hours a month in the student offer, enough for one machine |
| 32 GB disk, public address | A few dollars a month, taken from the 100 $ student credit. Check the current price in the Azure calculator |
| GitHub Actions and registry | Free for a public repository |
| Certificate | Free, Let's Encrypt |

`az group delete --name agrisense` removes everything.

## Operations

```bash
cd /opt/agrisense && export IMAGE_TAG=$(cat .deployed-tag)
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs --tail 100 api
# Backup and restore
docker compose -f docker-compose.prod.yml exec -T mysql sh -c 'exec mysqldump --single-transaction -uroot -p"$MYSQL_ROOT_PASSWORD" agrisense' | gzip > backup.sql.gz
gunzip -c backup.sql.gz | docker compose -f docker-compose.prod.yml exec -T mysql sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" agrisense'
```

A new deployment interrupts the service for about half a minute while the API restarts. Browsers reconnect and gateways send what they buffered.
