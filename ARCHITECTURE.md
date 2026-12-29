# Architecture

## Overview

AgriSense is a **modular monolith**: one NestJS application split into modules with explicit dependencies, one MySQL database, one Angular application. The simulator is a separate process that only uses the public HTTP API, exactly as a real field gateway would.

```mermaid
flowchart LR
  subgraph Field
    SIM["Simulator<br/>one gateway per organization"]
  end
  subgraph Browser
    SPA["Angular application"]
  end
  subgraph Server
    PROXY["Caddy (HTTPS, production)<br/>nginx (static files, /api proxy)"]
    API["NestJS API"]
    DB[("MySQL 8.4<br/>private network")]
  end
  SIM -- "readings in batches<br/>ingestion key" --> API
  SPA -- "REST, access token" --> PROXY
  SPA <-- "live events, Socket.IO" --> PROXY
  PROXY --> API
  API --> DB
```

The browser only talks to one origin. This removes CORS, and lets the refresh cookie stay `SameSite=Strict`.

## Components

```mermaid
flowchart TB
  subgraph API["NestJS API"]
    direction TB
    subgraph Edge["Every request"]
      G["Rate limit → AuthGuard<br/>role + tenant scope"] --> V["Validation"] --> C["Controllers"] --> A["Audit interceptor"]
    end
    CAT["Catalogue<br/>organizations, users, farms,<br/>zones, crops, devices"]
    TEL["Telemetry<br/>ingestion, gateway keys"]
    MON["Monitor<br/>silence, escalation, purge"]
    RUL["Rules<br/>pure rule engine"]
    INC["Incidents<br/>detection + workflow"]
    REC["Recommendations<br/>pure advice engine"]
    ANA["Analytics<br/>reports, CSV"]
    RT["Realtime gateway"]
  end
  C --> CAT & TEL & INC & REC & ANA
  TEL --> INC
  MON --> INC
  INC --> RUL
  REC --> RUL
  TEL & INC & REC --> RT
```

| Module | Responsibility | Boundary |
| --- | --- | --- |
| `auth` | Sign-in, session rotation, global guard | The only place that turns a token into a user and a tenant |
| `audit` | Append-only trail, `@Audited` interceptor | Called by the framework, not by business code |
| catalogue modules | Create, read, update, archive | Share `TenantCrudService`, where the tenant filter lives |
| `telemetry` | Validates and stores readings; watches for silence | Knows nothing about thresholds |
| `rules` | Stores rules; `rule-engine.ts` decides | Pure functions, no I/O |
| `incidents` | `DetectionService` (machine side), `IncidentsService` (human side) | Sole writer of incidents |
| `recommendations` | Builds a snapshot per zone; `recommendation-engine.ts` decides | Pure function, returns its evidence |
| `analytics` | Read-only SQL | Writes nothing |
| `realtime` | Pushes events to the room of an organization | Transport only |

Decisions (is this a breach? open, group or ignore it? how much water?) are pure functions, separate from the services that store their result. They are tested exhaustively without a database, and the services stay short.

`@Endpoint({ roles, errors, ... })` declares access once. It feeds both the guard and the OpenAPI document, so the published access rules cannot drift from the enforced ones. A handler without it is refused.

## Data flows

### A reading becomes an incident

```mermaid
sequenceDiagram
  participant G as Gateway
  participant T as TelemetryService
  participant DB as MySQL
  participant D as DetectionService
  participant B as Browsers
  G->>T: POST /telemetry/readings (1 to 500)
  T->>T: judge each reading separately
  rect rgb(240,247,240)
    Note over T,DB: one transaction
    T->>DB: lock the devices, in id order
    T->>DB: INSERT IGNORE readings (unique device + time)
    T->>DB: read back this batch: stored or duplicate?
    T->>DB: update latest value and status
  end
  T-->>B: readings, device status
  T->>D: fresh readings only, oldest first
  D->>DB: open, group or suppress
  D-->>B: incident opened
  T-->>G: outcome of each reading
```

### Repeated and late readings

| Reading | Stored | Changes the latest value | Evaluated by rules |
| --- | --- | --- | --- |
| New, in order | Yes | Yes | Yes |
| Late: older than the latest of that device, up to 7 days | Yes, flagged | No | No. It describes the past, so it neither raises nor clears an alert. It does count in trends and water reports |
| Duplicate: same device and time | No, the first value wins | No | No |
| Invalid | No, but the reason is recorded | No | No |

"Late" is decided against what was stored before the batch, so a batch sent after an outage is evaluated in the order it happened.

### Incident lifecycle

```mermaid
stateDiagram-v2
  [*] --> Open: breach, no active incident,<br/>cooldown over
  Open --> Open: more breaches are grouped,<br/>one reminder per cooldown
  Open --> Acknowledged
  Open --> Resolved
  Acknowledged --> Resolved
  Resolved --> [*]
  note right of Resolved: Final. Breaches within the cooldown<br/>are only counted.
```

- **No duplicates.** One active incident per rule and device, guaranteed by a unique generated column in MySQL, not by application code.
- **Cooldown.** Limits reminders while an incident is open, and prevents reopening right after a resolution.
- **Escalation.** If the abnormal period lasts longer than the rule allows, the severity rises one level, once. Acknowledging does not stop it: the field is still in trouble.
- **Recovery.** A normal reading marks the condition as cleared. The incident then resolves by itself or waits for a person, depending on the rule.
- **Silence.** The monitor checks every 10 seconds. Each device has a delay before it is *offline*; each `no_data` rule has its own delay before it raises an incident.

## Decisions and rejected alternatives

| Decision | Why | Rejected |
| --- | --- | --- |
| Modular monolith | One team, one deployment, and transactions across modules. Modules already have the seams needed to split later | Microservices: network failures and distributed transactions without any benefit at this size |
| Detection inside the ingestion request | An alert appears within the same request; nothing else to operate | A message broker: worthwhile when ingestion must absorb peaks beyond what MySQL accepts, see [Evolution](#evolution) |
| Socket.IO for live data, REST for everything else | Handles reconnection and proxies, authenticates in the handshake, has rooms, and has a Redis adapter for later | Polling: slower and heavier. Server-Sent Events: `EventSource` cannot send the access token in a header |
| One sensor, one metric | Simple rules and history; matches the brief's "virtual sensors" | Multi-metric devices: needs a channel table for no functional gain here |
| Rules as columns | Validated, indexable, understandable by a farm manager | A free expression language: harder to validate, explain and secure |
| Shared schema with `organization_id` | Simple to operate; composite foreign keys enforce the tenant | One database per tenant: heavy migrations and connections |
| Hand-written SQL migration | Composite keys, CHECK constraints and generated columns cannot be expressed with decorators | Schema synchronization: unsafe on real data |
| Access token in memory, refresh token in an HttpOnly cookie | A script injected in the page cannot steal a lasting session | `localStorage` |
| Own components on native HTML, no UI library | The palette and the soil column are the identity of the product; 81 kB transferred at first load | Angular Material: heavier, and harder to give its own look |

## Frontend

```
core/     session, API client, live connection, loading state, wording
shared/   icons, badges, dialogs, forms, chart, soil column
pages/    one lazily loaded file per screen
```

- State lives in signals. There is no global store: each page owns a `Loader`, which keeps old data visible during a refresh and ignores slow responses that a newer one replaced.
- Live events either patch the page (*Live*) or trigger one grouped refresh (other pages). When the connection returns after a cut, pages reload, because events sent in between were missed.
- Every form is described as data and rendered by one component, so validation, server errors, labels and keyboard behaviour are the same everywhere.

## Concurrency

| Risk | Protection |
| --- | --- |
| The same reading sent twice at once | Unique key and `INSERT IGNORE` |
| Two batches for the same sensors | Row locks taken in id order; retried after a deadlock |
| Two requests opening the same incident | Unique `active_key`; the loser adds to the winner's incident |
| Two people resolving at once | The `UPDATE` states the expected status; the second person gets a 409 |
| Several API instances running the same job | MySQL named locks for migrations, seed, monitoring, advice and purge. MySQL releases them if the process dies |
| Two browser tabs renewing the session | One request per tab; a replay within 10 seconds is accepted between tabs |

## Failure handling

| Failure | Behaviour |
| --- | --- |
| MySQL is down | `/health/ready` answers 503 and requests get a clear 503. The process stays up and reconnects by itself |
| The API is down | The gateway buffers up to 5,000 readings, retries with growing delays, then sends them. Resending is harmless |
| AgriSense itself was down | Silence is not judged for 60 seconds afterwards, so sensors are not blamed for the platform's own outage |
| A sensor is silent | Offline, incident, removed from current averages, and mentioned in the advice |
| Detection fails after the readings are stored | The gateway gets a 500 and retries; the readings are then duplicates and are not evaluated again. The next reading of the sensor is, a few seconds later |
| An audit entry cannot be written | The action stands and the failure is logged as an error |

`scripts/recovery-check.sh` demonstrates the first two on the running stack. [Recorded result](docs/evidence/recovery-check.txt): 65 readings taken during a MySQL outage were delivered afterwards, and no data was lost when every container was recreated.

## Observability

One JSON log line per request with an id, also returned in every error as `requestId`. Headers, bodies and query strings are never logged. `GET /api/health/live` tells whether the process runs, `GET /api/health/ready` whether it can serve requests and which version it is.

## Simulated environment

| Measurement | Unit | Accepted range | Normal behaviour |
| --- | --- | --- | --- |
| Soil moisture | % (volumetric) | 0 to 100 | Rises during irrigation, dries linearly, stays in or near the band of the crop |
| Air temperature | °C | -30 to 65 | Daily cycle, warmest at 15:00 |
| Air humidity | % | 0 to 100 | Opposite of temperature |
| Water flow | L/min | 0 to 2000 | Two pulses of 75 minutes a day, zero otherwise |
| Reservoir level | % | 0 to 100 | Daily cycle between 58 and 86 |
| Connectivity | online, offline, unknown | | Derived by the server from the last contact |

- Timestamps are measured by the sensor, sent as ISO 8601 with a time zone, and stored in UTC with milliseconds.
- Local time is UTC+1 (Tunisia, no daylight saving).
- Abnormal sensors drift by 35 % of the remaining distance per reading instead of jumping.
- History and live data come from the same model, so curves are continuous.
- By default, a sensor has a 0.3 % chance per minute of a two-minute fault, and 2 % of batches include a duplicate, a late and an invalid reading.

## Irrigation advice

Volume (L) = (target − current) / 100 × root depth (mm) × area (m²) ÷ irrigation efficiency, where the target is the middle of the optimal band. One millimetre over one square metre is one litre. The result is rounded to 10 L.

Moisture is the average of the online probes of the zone, from readings less than 30 minutes old. It assumes that they represent the zone, that moisture is uniform over the root depth, and that no rain is expected. There is no weather forecast and no measured evapotranspiration.

## Scalability

Measured on 2 cores shared by the client, the API and MySQL: about 13,000 readings per second in batches of 50, 520 per second one by one ([details](TESTING.md#load-test)). One sensor every 10 seconds is 0.1 reading per second, so a single small server leaves a wide margin for thousands of sensors. Storage is the first limit: 1,000 sensors at 10 seconds produce 8.6 million rows a day.

The API keeps no state, so several instances can run behind a proxy once Socket.IO has its Redis adapter.

## Evolution

1. **More sensors**: partition `readings` by month and keep hourly aggregates, so that long reports stop reading raw data.
2. **More instances**: Redis adapter for Socket.IO and shared rate-limit counters.
3. **Peaks**: put a queue between ingestion and detection. `DetectionService.evaluateReadings` is already the seam.
4. **Real hardware**: an MQTT bridge that calls the same ingestion endpoint.
5. **Better advice**: weather forecast and evapotranspiration as extra inputs of the pure engine.
