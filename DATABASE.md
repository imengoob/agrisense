# Database

MySQL 8.4, InnoDB, `utf8mb4`. All dates are `DATETIME(3)` in UTC; every connection sets its time zone, so a server configured otherwise changes nothing.

## Entity-relationship diagram

```mermaid
erDiagram
  organizations ||--o{ users : employs
  organizations ||--o{ farms : owns
  organizations ||--o{ crops : defines
  organizations ||--o{ rules : configures
  organizations ||--o{ ingestion_keys : issues
  organizations ||--o{ ingestion_rejections : receives
  users ||--o{ sessions : opens
  farms ||--o{ zones : contains
  crops |o--o{ zones : "grows in"
  zones ||--o{ devices : hosts
  devices ||--o{ readings : measures
  zones ||--o{ readings : "located in"
  farms |o--o{ rules : limits
  zones |o--o{ rules : limits
  rules ||--o{ incidents : triggers
  devices ||--o{ incidents : "concerned by"
  zones ||--o{ incidents : "located in"
  users |o--o{ incidents : "assigned to"
  incidents ||--|{ incident_events : records
  users |o--o{ incident_events : "acts in"
  zones ||--o{ recommendations : receives
  users |o--o{ recommendations : decides

  organizations { int id PK
    varchar name UK
    datetime archived_at }
  users { int id PK
    int organization_id FK "null for platform admins"
    varchar email UK
    enum role
    varchar password_hash "Argon2id"
    bool is_active
    datetime locked_until }
  sessions { char id PK
    char family_id
    int user_id FK
    char token_hash UK "SHA-256"
    datetime expires_at
    datetime rotated_at
    datetime revoked_at }
  farms { int id PK
    int organization_id FK
    varchar name "unique per organization"
    varchar location
    decimal latitude
    decimal longitude }
  crops { int id PK
    int organization_id FK
    varchar name
    decimal moisture_min "%"
    decimal moisture_max "%"
    smallint root_depth_cm }
  zones { int id PK
    int organization_id FK
    int farm_id FK
    int crop_id FK
    varchar name "unique per farm"
    decimal area_m2
    enum soil_type
    decimal irrigation_efficiency
    decimal baseline_l_m2_day }
  devices { int id PK
    int organization_id FK
    int zone_id FK
    varchar serial "unique per organization"
    enum metric
    int reporting_interval_sec
    int offline_after_sec
    enum status
    enum simulation_mode
    datetime last_seen_at
    decimal last_reading_value
    datetime last_reading_at }
  ingestion_keys { int id PK
    int organization_id FK
    varchar prefix
    char key_hash UK "SHA-256"
    datetime revoked_at }
  readings { bigint id PK
    int organization_id FK
    int device_id FK
    int zone_id FK "zone at measurement time"
    enum metric
    decimal value
    datetime recorded_at "unique with device_id"
    datetime received_at
    bool is_late }
  ingestion_rejections { bigint id PK
    int organization_id FK
    varchar serial
    varchar reason
    datetime received_at }
  rules { int id PK
    int organization_id FK
    int farm_id FK
    int zone_id FK
    enum metric
    enum rule_condition
    decimal threshold_min
    decimal threshold_max
    int no_data_after_sec
    enum severity
    int cooldown_sec
    int escalate_after_sec
    bool auto_resolve }
  incidents { int id PK
    int organization_id FK
    int rule_id FK
    int device_id FK
    int zone_id FK
    int assignee_id FK
    enum severity
    enum status
    int occurrence_count
    int suppressed_count
    datetime opened_at
    datetime breach_since
    datetime resolved_at
    varchar active_key UK "generated" }
  incident_events { int id PK
    int incident_id FK
    int actor_id FK "null for the system"
    enum type
    varchar message
    datetime created_at }
  recommendations { int id PK
    int organization_id FK
    int zone_id FK
    int decided_by FK
    enum type
    enum priority
    enum status
    decimal suggested_volume_l
    json evidence
    varchar active_key UK "generated" }
  audit_logs { bigint id PK
    int organization_id "no foreign key"
    int actor_id "no foreign key"
    varchar actor_label
    varchar action
    varchar resource_type
    json details
    datetime created_at }
```

`audit_logs` has no foreign key on purpose: an entry must never block, or disappear with, what it describes.

## Tenant isolation in the schema

Tenant tables have a unique key on `(organization_id, id)`, and children refer to both columns:

```sql
FOREIGN KEY (organization_id, farm_id) REFERENCES farms (organization_id, id)
```

A zone therefore cannot point to the farm of another organization, even if every check in the code were forgotten. An integration test inserts such a row directly in SQL and expects MySQL to refuse it.

## Constraints that carry business rules

| Constraint | Guarantees |
| --- | --- |
| `readings (device_id, recorded_at)` unique | A measurement is stored once |
| `incidents.active_key` unique, generated as `rule:device` unless resolved | One active incident per rule and device. NULL once resolved, and unique keys accept any number of NULLs |
| `recommendations.active_key` unique | One active recommendation of each type per zone |
| `ck_users_role_org` | Platform administrators have no organization, everyone else has one |
| `ck_rules_shape` | A rule has the parameters its condition needs |
| `ck_incidents_resolved` | Resolved if and only if it has a resolution date |
| `ck_crops_band`, `ck_devices_offline`, `ck_zones_area`, `ck_zones_efficiency`, coordinates | Values make sense |

## Indexes and query performance

| Index | Serves |
| --- | --- |
| `readings (zone_id, metric, recorded_at, value)` | Zone trends and water reports, without touching the table |
| `readings (device_id, recorded_at)` | Duplicate filter, device history, flow integration |
| `readings (organization_id, recorded_at)` | Latest readings, organization reports, exports |
| `incidents (organization_id, status, opened_at)` | Incident list |
| `incidents (rule_id, device_id, resolved_at)` | Cooldown check |
| `devices (status, last_seen_at)` | Silent sensors, every 10 seconds |
| `rules (organization_id, is_enabled, metric)` | Rules, on every batch |
| `audit_logs (organization_id, created_at)` | Audit trail |

`EXPLAIN ANALYZE` of one week of one zone, on the seeded database (44,000 readings):

```
-> Covering index range scan on readings using ix_readings_zone_metric_time
   (cost=270 rows=1342) (actual time=0.0494..0.273 rows=1342 loops=1)
```

The latest value is copied to `devices`, so that dashboards read one row per sensor instead of searching the history. It is updated in the same transaction as the readings.

Water volume is computed in SQL with `LEAD()`: each flow reading lasts until the next one of the same meter, 30 minutes at most.

## Transactions

| Operation | In one transaction | Why |
| --- | --- | --- |
| Ingesting a batch | Device locks, readings, latest values | The latest value always matches the history |
| Opening, clearing, escalating, or acting on an incident | The change and its history entry | No change without a trace |
| Seeding | Everything | A crash never leaves half a demo |

Detection runs after the readings are committed: a problem with a rule must not lose data. Live events are sent after the commit too, so a screen never shows something that was rolled back.

## Migrations

`backend/src/database/migrations`, applied in order and recorded in `schema_migrations`. They run when the API starts, under a MySQL lock, so several instances can start together. MySQL cannot roll back `CREATE TABLE`; the statements use `IF NOT EXISTS`, so an interrupted migration can simply run again.

```bash
cd backend
npm run migration:run
npm run migration:revert     # drops every table: development only
```

## Seed data

Created once, when `SEED_DEMO_DATA=true` and the database has no user. All of it is synthetic.

- 2 organizations, 3 farms, 6 zones, 6 crops, 5 users
- 33 sensors with 14 days of readings every 15 minutes, from a fixed random seed per sensor
- 5 rules per organization, covering every condition required by the brief
- 4 resolved incidents per organization, with their history

## Retention

| Data | Kept |
| --- | --- |
| Readings, refused readings | `READINGS_RETENTION_DAYS`, 365 by default, purged nightly in batches of 5,000 |
| Sessions | Until they expire |
| Incidents, recommendations, audit trail | Forever |

Farms, zones, devices, crops and rules are archived, never deleted, so reports stay complete.

Data lives in the `mysql-data` volume. It survives restarts, new versions and `docker compose down`; only `down -v` erases it.
