# AgriSense

AgriSense helps agricultural organizations see how dry each parcel is, react to problems early and irrigate only where needed. It receives readings from (simulated) field sensors, detects abnormal conditions with configurable rules, manages the resulting incidents and explains what to irrigate, how much and why.

![Overview: each column is a soil core showing moisture against the optimal band of the crop](docs/evidence/desktop-overview.png)

| | |
| --- | --- |
| Live application | https://agrisense-web-production-d88e057d.up.railway.app |
| API documentation | https://agrisense-web-production-d88e057d.up.railway.app/api/docs, or [docs/openapi.json](docs/openapi.json) |
| Video | [Demonstration, 3 min 40](https://agrisense-web-production-d88e057d.up.railway.app/demo-video.mp4), or [the file](frontend/public/demo-video.mp4) |
| Evaluators | [SUBMISSION.md](SUBMISSION.md): the proof of each requirement |
| Stack | Angular 21, NestJS 11, TypeScript, MySQL 8.4, Socket.IO, Docker, GitHub Actions |

## Quick start

You need Docker with Compose v2, and about 3 GB of free disk space. Nothing else.

```bash
cp .env.example .env
docker compose up -d --build --wait
```

Open **http://localhost:8080** and sign in:

| Role | Email | Password (local only) |
| --- | --- | --- |
| Platform administrator | `admin@agrisense.demo` | `dev-only-Demo-2027` |
| Farm manager, Oasis Verte | `manager@oasis.demo` | same |
| Operator, Oasis Verte | `operator@oasis.demo` | same |
| Farm manager, Sahel Agro | `manager@sahel.demo` | same |
| Operator, Sahel Agro | `operator@sahel.demo` | same |

The database is migrated and filled with 14 days of history on the first start, and the simulator begins sending readings from 33 sensors at once. To see an alert appear: *Devices* → set a soil probe to **Abnormally low** → wait about one minute on *Overview*. [HOW_TO_USE.md](HOW_TO_USE.md) walks through every role.

Stop with `docker compose down`. Add `-v` to erase the data as well.

If port 8080 or 3000 is taken, change `WEB_PORT` or `API_PORT` in `.env`.

## Environment variables

`.env.example` documents all of them. The API checks them at start-up and refuses to run when one is missing or malformed, or when a `dev-only` secret is used with `NODE_ENV=production`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `DB_HOST` `DB_PORT` `DB_NAME` `DB_USER` `DB_PASSWORD` | | MySQL connection. Compose sets the host itself |
| `DB_SSL` | false | Encrypts the connection to MySQL. Required when the server does not accept passwords in clear connections |
| `JWT_SECRET` | | Signs access tokens, 32 characters or more |
| `ACCESS_TOKEN_TTL_SEC` `REFRESH_TOKEN_TTL_SEC` | 900, 604800 | Session lifetimes |
| `COOKIE_SECURE` | false | Must be `true` behind HTTPS |
| `SEED_DEMO_DATA` `DEMO_PASSWORD` | false, none | Creates the demo data once, on an empty database |
| `SIMULATOR_KEYS` | none | One ingestion key per demo organization |
| `MONITOR_INTERVAL_SEC` | 10 | Period of the check for silent sensors and escalations |
| `RECOMMENDATION_INTERVAL_SEC` | 60 | Period of the irrigation advice |
| `READINGS_RETENTION_DAYS` | 365 | Older readings are purged every night |
| `RATE_LIMIT_PER_MINUTE` `LOGIN_RATE_LIMIT_PER_MINUTE` `INGEST_RATE_LIMIT_PER_MINUTE` | 300, 10, 1200 | Per client address |
| `TRUST_PROXY_HOPS` | 1 | Reverse proxies in front of the API |
| `SIM_SCENARIO` `SIM_INTERVAL_SEC` `SIM_ANOMALY_RATE` `SIM_NOISE_RATE` | live, 0, 0.003, 0.02 | Simulator behaviour, see below |

## Development without containers

You need Node.js 22 and a MySQL 8 server. `docker compose -f docker-compose.dev.yml up -d` starts only MySQL, on `127.0.0.1:3306`.

```bash
cp .env.example .env
cd backend && npm ci && npm run start:dev      # API on http://localhost:3000
cd frontend && npm ci && npm start             # Web on http://localhost:4200, proxies /api
cd backend && npm run simulator                # Sensors
```

### Migrations and seed data

Both run by themselves when the API starts (`RUN_MIGRATIONS`, `SEED_DEMO_DATA`). By hand, from `backend/`:

```bash
npm run migration:run
npm run migration:revert
npm run seed          # does nothing if the database already has users
```

### Simulator

```bash
npm run simulator -- --scenario drought --interval 5
npm run simulator -- --help
```

| Scenario | Effect |
| --- | --- |
| `live` (default) | Each sensor follows the behaviour chosen on the *Devices* page |
| `normal` | Only plausible values |
| `drought` `heatwave` `leak` `low-reservoir` | Pushes the matching measurement past its rule |
| `outage` | One sensor in three is silent |

Units, timestamps and assumptions of the simulated environment are described in [ARCHITECTURE.md](ARCHITECTURE.md#simulated-environment).

### Tests

```bash
cd backend && npm test                      # unit
cd backend && npm run test:integration      # needs MySQL, see TESTING.md
cd frontend && npm test                     # unit
cd frontend && npx playwright install chromium && npm run e2e     # needs the Compose stack
```

## Repository

```
backend/    NestJS API, detection engine, simulator, migrations, tests, load test
frontend/   Angular application, unit and browser tests, nginx configuration
deploy/     Production Compose file, HTTPS proxy, deploy, rollback and server scripts
scripts/    Secret generation, smoke test, recovery demonstration
docs/       OpenAPI document and test evidence
```

## Documentation

[How to use](HOW_TO_USE.md) · [Architecture](ARCHITECTURE.md) · [Database](DATABASE.md) · [API](API.md) · [Security](SECURITY.md) · [Deployment](DEPLOYMENT.md) · [Testing](TESTING.md) · [AI usage](AI_USAGE.md) · [Limitations](LIMITATIONS.md)
