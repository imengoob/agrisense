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

The application runs on [Railway](https://railway.com), on the free plan.

```mermaid
flowchart LR
  DEV["git push main"] --> CI["GitHub Actions<br/>lint, tests, build, browser tests"]
  CI --> SCAN["Images: build, scan"] --> REG[("GitHub Container<br/>Registry")]
  SCAN --> CALL["Deploy, Railway API"]
  USER["Browser"] -->|HTTPS| WEB
  subgraph RW["Railway project"]
    WEB["agrisense-web<br/>nginx"] -->|private network| API["agrisense-api<br/>API and simulator"] -->|private network| DB[("MySQL<br/>volume")]
  end
  CALL --> RW
  REG --> RW
```

Only the web server has a public address. MySQL and the API are reachable on the private network of the project only.

### Why Railway

- It asks for no payment card, and the brief asks not to purchase anything.
- It runs the images of the pipeline unchanged, with a MySQL volume, a private network and HTTPS.

The first choice was a virtual machine with Azure for Students, but the school account was not eligible, and the ordinary trial asks for a card. Other options considered: Render has no free MySQL and its free services sleep after 15 minutes, which would stop the live monitoring. The free MySQL plan of Aiven was withdrawn on 21 December 2026. Kubernetes brings nothing to a single instance.

### What the free plan imposes

| Limit | Adaptation |
| --- | --- |
| Three services | The simulator runs in the API container: `backend/src/hosted.ts` starts both and restarts the simulator if it stops. Locally they stay separate |
| 0.5 GB of memory each | Smaller MySQL buffer, no performance schema, limited Node.js heap |
| 0.5 GB of disk | No binary log, readings kept 10 days, one reading per sensor every 30 seconds |
| 5 $ of usage a month | Services stop when it is used up |

### Create the project

1. New project, *Database → MySQL*. Start command: `docker-entrypoint.sh mysqld --innodb-use-native-aio=0 --disable-log-bin --performance-schema=OFF --innodb-buffer-pool-size=96M --innodb-redo-log-capacity=33554432 --max-connections=40 --default-time-zone=+00:00`. Do not add public access.
2. *Docker image* `ghcr.io/<owner>/agrisense-api:<tag>`. Start command `node dist/hosted.js`, health check `/api/health/ready`, and these variables:

   ```
   NODE_ENV=production
   PORT=3000
   DB_HOST=${{MySQL.MYSQLHOST}}
   DB_PORT=${{MySQL.MYSQLPORT}}
   DB_USER=${{MySQL.MYSQLUSER}}
   DB_PASSWORD=${{MySQL.MYSQLPASSWORD}}
   DB_NAME=${{MySQL.MYSQLDATABASE}}
   DB_POOL_SIZE=8
   COOKIE_SECURE=true
   TRUST_PROXY_HOPS=2
   SEED_DEMO_DATA=true
   DEMO_PASSWORD=<your choice, at least 10 characters>
   READINGS_RETENTION_DAYS=10
   SIM_INTERVAL_SEC=30
   NODE_OPTIONS=--max-old-space-size=256
   ```

   `JWT_SECRET` and `SIMULATOR_KEYS` are derived from the generated database password when they are not set.
3. *Docker image* `ghcr.io/<owner>/agrisense-web:<tag>`. Health check `/healthz`, a generated domain on port 8080, and:

   ```
   PORT=8080
   API_URL=http://${{agrisense-api.RAILWAY_PRIVATE_DOMAIN}}:3000
   ```

### Connect GitHub

*Settings → Secrets and variables → Actions*:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `RAILWAY_TOKEN` | Project token, from *Project settings → Tokens*. It only reaches this environment |
| Variable | `RAILWAY_ENVIRONMENT_ID` `RAILWAY_API_SERVICE_ID` `RAILWAY_WEB_SERVICE_ID` | Read in the address bar of Railway |
| Variable | `APP_DOMAIN` | Public domain, without `https://` |
| Variable | `DEPLOY_ENABLED` | `true` |

Then push to `main`, or run the *CI/CD* workflow by hand.

## Pipeline

`.github/workflows/ci-cd.yml`. Each stage needs the previous one, so a failed check prevents publication and deployment.

| Stage | Runs on | Content |
| --- | --- | --- |
| Backend | Every push to main and pull request | Lint, format, build, unit and integration tests with MySQL, coverage, audit |
| Frontend | Same | Lint, format, unit tests, production build, audit |
| End-to-end | Same | Full stack with Compose, smoke test, browser tests, recovery demonstration |
| Images | `main` | Build, Trivy scan, publication to `ghcr.io/<owner>/agrisense-api` and `-web` |
| Deploy | `main`, when `DEPLOY_ENABLED` is `true` | Start the new version of the API then of the web server, smoke test over HTTPS, rollback on failure |

Coverage, browser report, screenshots and scan results are attached to each run.

## Versions and rollback

Images are tagged `sha-<first 12 characters of the commit>`. The pipeline deploys that tag, never `latest`. `/api/health/ready` returns the running version, and the smoke test only passes if it is the expected one.

**Automatic.** Railway keeps the running version until the new one passes its health check. If it does not, or if the smoke test over HTTPS fails, `deploy/railway.mjs` restores the images that were running before and the pipeline fails.

**By hand.** Run the *Rollback* workflow with a tag, or use *Deployments → Rollback* on Railway.

Migrations are not reverted by a rollback, so a migration must stay compatible with the previous version: add first, remove in a later release.

## Costs

Nothing is paid. Railway's free plan includes 5 $ of usage a month, GitHub Actions and the registry are free for a public repository, and the certificate is included. Deleting the Railway project removes everything.

## Alternative: your own server

`deploy/` also contains what is needed to run the same images on one Ubuntu machine, behind Caddy with automatic certificates. The pipeline does not use it, and the Azure script has not been run on a real subscription.

In [Azure Cloud Shell](https://shell.azure.com), with a student subscription:

```bash
git clone https://github.com/<owner>/agrisense && cd agrisense
./deploy/azure-create.sh <owner>
```

The script finds a region the subscription may use and a small free size, creates the machine, opens ports 80 and 443, installs Docker, adds swap, generates the secrets in `/opt/agrisense/.env`.

On another provider, copy `deploy/setup-server.sh` and `scripts/generate-env.sh` to an Ubuntu server, point a domain at it, and run `sudo ./setup-server.sh <domain> ghcr.io/<owner>/agrisense <user>`.

The demo password is on the server: `grep DEMO_PASSWORD /opt/agrisense/.env`. Deploy with `cd /opt/agrisense && ./deploy.sh <tag>` and go back with `./rollback.sh [tag]`. `deploy.sh` waits for the health checks and restores the previous version if they fail.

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

Operations on the server:

```bash
cd /opt/agrisense && export IMAGE_TAG=$(cat .deployed-tag)
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs --tail 100 api
# Backup and restore
docker compose -f docker-compose.prod.yml exec -T mysql sh -c 'exec mysqldump --single-transaction -uroot -p"$MYSQL_ROOT_PASSWORD" agrisense' | gzip > backup.sql.gz
gunzip -c backup.sql.gz | docker compose -f docker-compose.prod.yml exec -T mysql sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" agrisense'
```
