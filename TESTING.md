# Testing

## Strategy

| Level | Tools | What it proves | Tests |
| --- | --- | --- | --- |
| Backend unit | Jest | Decisions: rules, cooldown, advice, water, validation, simulator, derived secrets | 65 |
| Backend integration | Jest, Supertest, **real MySQL** | HTTP to database: access, isolation, duplicates, concurrency, incidents, reports, encrypted connection | 43 |
| Frontend unit | Vitest | Session renewal, forms, loading state, wording | 15 |
| End-to-end | Playwright, axe | Real browser on the complete stack, simulator included | 14 |

137 tests, run by the pipeline on every push. Raw results of the first version (133 tests), 29 December 2026: [backend](docs/evidence/backend-tests.txt), [frontend](docs/evidence/frontend-unit-tests.txt), [browser](docs/evidence/e2e-results.txt).

MySQL is not mocked: unique keys, locks and window functions are part of the behaviour. Time is not awaited either: tests move the stored dates back.

## Commands

```bash
# Backend, in backend/
npm test
TEST_DB_USER=root TEST_DB_PASSWORD=root npm run test:integration
TEST_DB_USER=root TEST_DB_PASSWORD=root npm run test:cov

# Frontend, in frontend/
npm test
npx playwright install chromium
npm run e2e
```

**Integration tests** need a MySQL 8 server and an account that may create databases (`TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER`, `TEST_DB_PASSWORD`; default `root`/`root` on `127.0.0.1:3306`). They drop and recreate `agrisense_test`. With `docker-compose.dev.yml`, the root password is `dev-only-root-password`.

**Browser tests** need the Compose stack. Set these in `.env` first: the tests sign in many times, and random faults would disturb them.

```
LOGIN_RATE_LIMIT_PER_MINUTE=500
SIM_ANOMALY_RATE=0
```

`E2E_BASE_URL` targets another address, `E2E_EVIDENCE=<folder>` saves screenshots.

## Requirements covered

| Requirement | Tests |
| --- | --- |
| Authentication | Hardened cookie, uniform errors, lock and unlock, rotation and replay, forged tokens, immediate deactivation; sign-in in the browser |
| Role-based access | Operators cannot configure, managers cannot create administrators, administrators must choose an organization; hidden pages in the browser |
| Tenant isolation | Every list, reads and writes by id, links in the API and in raw SQL, header, body, ingestion key; address typed in the browser |
| Validation | 12 cases for readings, 7 for rules, field-level errors |
| Duplicate telemetry | In one batch, across batches, 8 simultaneous sends |
| Late readings | Stored, without effect on the latest value or alerts |
| Alert cooldown | Decision function; reminders, suppression and reopening with the database |
| Incident transitions | Allowed and refused transitions, two simultaneous resolutions |
| Resource calculations | Savings, irrigation volume, flow integration with a gap, checked against hand-computed values |
| Critical frontend workflows | Incident from appearance to resolution, rule, farm, device, export |

## Acceptance scenarios

| Scenario | Automated in |
| --- | --- |
| Abnormal readings | `workflows.spec.ts`: a manager makes a probe abnormal; the incident appears on the operator's screen without a reload |
| Repeated readings | `telemetry.int-spec.ts`: "opens one incident for repeated and concurrent breaches", "suppresses a recurrence during the cooldown" |
| Disconnected sensor | `workflows.spec.ts` and `telemetry.int-spec.ts` |
| Cross-organization access | `access.int-spec.ts`, "Tenant isolation" |
| Recovery | `scripts/recovery-check.sh`, below |

## Live application

Checked on 29 December 2026, version `sha-2b13be2480b2` on Railway: `scripts/smoke.sh` over HTTPS (health, web, API documentation, anonymous access refused), redirection to HTTPS, live connection endpoint, sign-in with three demo accounts, each limited to its own organization, and 33 sensors out of 33 online.

## Coverage

Backend, unit and integration together: **91 % of statements, 92 % of lines, 82 % of functions, 70 % of branches**. The branch figure is lowered by code TypeScript generates for decorators. Frontend coverage is not measured.

## Recovery

`scripts/recovery-check.sh http://localhost:8080` stops MySQL for about 30 seconds, then recreates every container. [Result](docs/evidence/recovery-check.txt):

```
readings before:                  59110
MySQL stopped: ready=503 live=200
readings measured during outage:  65 (buffered, then delivered)
readings after recreating stack:  59293
Recovery verified
```

This check found a real defect during development: after an outage, every sensor was reported offline because of AgriSense's own downtime. The monitor now waits 60 seconds before judging silence, and a test covers it.

## Load test

`npm run loadtest` in `backend/`, against the Compose stack started with `INGEST_RATE_LIMIT_PER_MINUTE=10000000` on a disposable database.

- **Path**: `POST /telemetry/readings`: key, validation, transaction, rule evaluation, live event
- **Load**: 50 sensors, always new readings, no abnormal value; 20 seconds per stage
- **Environment**: 2 virtual cores (Xeon 2.3 GHz), 8 GB, Node 22, containers. The client, the API, MySQL and the simulator share these 2 cores

| Connections | Readings per request | Requests/s | Readings/s | p50 ms | p97.5 ms | p99 ms | Errors | Non-2xx |
| --: | --: | --: | --: | --: | --: | --: | --: | --: |
| 10 | 1 | 518 | 518 | 18 | 33 | 38 | 0 | 0 |
| 50 | 1 | 523 | 523 | 96 | 146 | 160 | 0 | 0 |
| 10 | 50 | 264 | 13,206 | 36 | 52 | 58 | 0 | 0 |
| 50 | 50 | 245 | 12,268 | 198 | 263 | 285 | 0 | 0 |

**Reading the results**
- Going from 10 to 50 connections only adds waiting time: the server is saturated. During a run, one sample showed MySQL at 82 % and the API at 60 % of a core ([data](docs/evidence/load-test-cpu.txt)), with the client using part of the rest.
- Grouping 50 readings multiplies the throughput by 25. The cost is per transaction, not per reading, which is why the endpoint accepts batches.
- Each run is short, on one machine, without abnormal readings. A breach costs a few more queries, so throughput would be lower during a widespread alarm. These figures are not a capacity guarantee.

## Responsive and accessibility checks

Browser tests open 11 pages at 360, 768 and 1280 px and fail if any scrolls sideways. axe checks the WCAG 2.1 A and AA rules on the sign-in page, those 11 pages and a form. A test covers the skip link, focus and closing a dialog with the keyboard. These automated checks do not replace a test with screen reader users.

| 360 px | 768 px | 1280 px |
| --- | --- | --- |
| ![Overview on a phone](docs/evidence/mobile-overview.png) | ![Overview on a tablet](docs/evidence/tablet-overview.png) | ![Overview on a desktop](docs/evidence/desktop-overview.png) |

More pages at each size are in [docs/evidence](docs/evidence).

## Where these results come from

All results above were produced on the machine described in the load test. It had no access to Docker Hub, so the containers were built there on equivalent local base images (Ubuntu 24.04 with Node 22, nginx, and MySQL 8.0.46 instead of 8.4). The pipeline uses the official images: the backend tests, the browser tests and the recovery demonstration also pass there ([run 3](https://github.com/imengoob/agrisense/actions/runs/52426841240), 29 December 2026). The load test does not run in the pipeline.
