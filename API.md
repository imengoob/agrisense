# API

- Interactive documentation: `/api/docs` on any running instance (http://localhost:3000/api/docs or http://localhost:8080/api/docs)
- OpenAPI document: [docs/openapi.json](docs/openapi.json), or `/api/docs-json`
- Base path: `/api/v1`. A breaking change would be published as `/api/v2`

Regenerate the document with `npm run openapi` in `backend/` (needs MySQL).

## Authentication

**People** sign in and receive an access token valid for 15 minutes. The refresh token is set as an HttpOnly cookie.

```bash
API=http://localhost:3000/api/v1
TOKEN=$(curl -s -c cookies.txt $API/auth/login -H 'content-type: application/json' \
  -d '{"email":"manager@oasis.demo","password":"dev-only-Demo-2027"}' | jq -r .accessToken)

curl -s "$API/farms" -H "Authorization: Bearer $TOKEN"
curl -s -b cookies.txt -c cookies.txt -X POST $API/auth/refresh      # new pair of tokens
```

**Gateways** send an ingestion key in `X-Ingestion-Key`. The key determines the organization.

**Platform administrators** see all organizations. To write, they name one in `X-Organization-Id`. For anyone else, that header is refused unless it is their own organization.

## Conventions

- JSON, camelCase. Dates are ISO 8601 in UTC.
- Unknown properties are refused.
- Lists accept `page` (from 1) and `pageSize` (100 at most) and answer `{ "data": [], "meta": { "page", "pageSize", "total", "totalPages" } }`.
- Nothing is deleted: `POST /{resource}/{id}/archive` and `/restore`. Lists hide archived rows unless `includeArchived=true`.
- A resource of another organization answers 404, exactly like one that does not exist.

## Errors

Every error has the same shape:

```json
{
  "statusCode": 400,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "The request contains invalid fields",
    "details": [{ "field": "moistureMax", "message": "moistureMax must not be greater than 100" }]
  },
  "requestId": "6f0c1c9e-9f0a-4c55-8a8a-1f8f4d6c9a01",
  "timestamp": "2027-01-04T08:30:00.000Z",
  "path": "/api/v1/crops"
}
```

| Status | Codes | Meaning |
| --- | --- | --- |
| 400 | `VALIDATION_FAILED`, `BAD_REQUEST` | Malformed or invalid input |
| 401 | `UNAUTHENTICATED` | Missing, expired or revoked credentials |
| 403 | `FORBIDDEN` | The role or the organization does not allow it |
| 404 | `NOT_FOUND` | Unknown, or belongs to another organization |
| 409 | `CONFLICT`, `ALREADY_EXISTS` | Someone acted first, or the name is taken |
| 422 | `UNPROCESSABLE`, `REFERENCE_NOT_FOUND`, `CONSTRAINT_VIOLATED` | Valid input that breaks a business rule |
| 429 | `RATE_LIMITED` | Too many requests |
| 500 | `INTERNAL_ERROR` | Unexpected: quote the `requestId` |
| 503 | `SERVICE_UNAVAILABLE` | MySQL is unavailable, retry shortly |

## Examples

### Send readings

```bash
curl -s $API/telemetry/readings -H 'content-type: application/json' \
  -H 'X-Ingestion-Key: dev-only-oasis-gateway-key' \
  -d "{\"readings\":[
        {\"serial\":\"OV-F1Z1-SM1\",\"value\":27.4,\"recordedAt\":\"$(date -u +%FT%TZ)\"},
        {\"serial\":\"OV-F1Z1-SM1\",\"value\":150,\"recordedAt\":\"$(date -u +%FT%TZ)\"}]}"
```

```json
{
  "accepted": 1, "late": 0, "duplicates": 0, "rejected": 1,
  "results": [
    { "index": 0, "serial": "OV-F1Z1-SM1", "outcome": "accepted" },
    { "index": 1, "serial": "OV-F1Z1-SM1", "outcome": "rejected", "reason": "VALUE_OUT_OF_RANGE", "detail": "150 is outside 0 to 100 %" }
  ]
}
```

A batch holds 1 to 500 readings. The answer is 200 as soon as the batch itself is well formed; check the outcome of each reading. Sending a batch again is safe.

Rejection reasons: `UNKNOWN_DEVICE`, `DEVICE_DISABLED`, `METRIC_MISMATCH`, `INVALID_VALUE`, `VALUE_OUT_OF_RANGE`, `INVALID_TIMESTAMP`, `TIMESTAMP_IN_FUTURE` (more than 2 minutes), `TIMESTAMP_TOO_OLD` (more than 7 days).

### Create a rule

```bash
curl -s $API/rules -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{
  "name": "Greenhouse too hot", "metric": "air_temperature", "condition": "above", "thresholdMax": 38,
  "severity": "warning", "cooldownSec": 300, "escalateAfterSec": 900 }'
```

### Follow events live

Socket.IO on path `/api/realtime`, with the access token in the handshake:

```js
const socket = io('http://localhost:3000', { path: '/api/realtime', auth: { token } });
socket.on('incident', (event) => console.log(event.type, event.title));
```

| Event | Content |
| --- | --- |
| `ready`, `unauthorized` | Result of the handshake |
| `readings` | List of `{ deviceId, zoneId, metric, value, recordedAt }` |
| `device.status` | `{ deviceId, zoneId, name, status, at }` |
| `incident` | `{ id, type, title, severity, status, zoneId }`, where `type` is the kind of change |
| `recommendations` | `{ zoneId }` |

The server closes the connection when the token expires; reconnect with a new one.

## Endpoints

"Any user" means any signed-in role, always limited to its own organization. Parameters, schemas, examples and error statuses are in the OpenAPI document.

| Method | Path | Purpose | Access |
| --- | --- | --- | --- |
| GET | `/api/v1/audit-logs` | List audit records | administrator, manager |
| POST | `/api/v1/auth/login` | Sign in | Public |
| POST | `/api/v1/auth/refresh` | Renew the session | Public |
| POST | `/api/v1/auth/logout` | Sign out | Public |
| GET | `/api/v1/auth/me` | Get the signed-in user | any user |
| POST | `/api/v1/auth/change-password` | Change your password | any user |
| GET | `/api/v1/organizations` | List organizations | administrator |
| POST | `/api/v1/organizations` | Create an organization | administrator |
| GET | `/api/v1/organizations/{id}` | Get an organization | administrator |
| PATCH | `/api/v1/organizations/{id}` | Rename an organization | administrator |
| POST | `/api/v1/organizations/{id}/archive` | Archive an organization | administrator |
| POST | `/api/v1/organizations/{id}/restore` | Restore an archived organization | administrator |
| GET | `/api/v1/users` | List users | administrator, manager |
| POST | `/api/v1/users` | Create a user | administrator, manager |
| GET | `/api/v1/users/colleagues` | List active colleagues | any user |
| GET | `/api/v1/users/{id}` | Get a user | administrator, manager |
| PATCH | `/api/v1/users/{id}` | Update, deactivate or reset a user | administrator, manager |
| GET | `/api/v1/farms` | List farms | any user |
| POST | `/api/v1/farms` | Create a farm | administrator, manager |
| GET | `/api/v1/farms/{id}` | Get a farm | any user |
| PATCH | `/api/v1/farms/{id}` | Update a farm | administrator, manager |
| POST | `/api/v1/farms/{id}/archive` | Archive a farm | administrator, manager |
| POST | `/api/v1/farms/{id}/restore` | Restore an archived farm | administrator, manager |
| GET | `/api/v1/crops` | List crops | any user |
| POST | `/api/v1/crops` | Create a crop | administrator, manager |
| GET | `/api/v1/crops/{id}` | Get a crop | any user |
| PATCH | `/api/v1/crops/{id}` | Update a crop | administrator, manager |
| POST | `/api/v1/crops/{id}/archive` | Archive a crop | administrator, manager |
| POST | `/api/v1/crops/{id}/restore` | Restore an archived crop | administrator, manager |
| GET | `/api/v1/zones` | List zones | any user |
| POST | `/api/v1/zones` | Create a zone | administrator, manager |
| GET | `/api/v1/zones/{id}` | Get a zone | any user |
| PATCH | `/api/v1/zones/{id}` | Update a zone | administrator, manager |
| POST | `/api/v1/zones/{id}/archive` | Archive a zone | administrator, manager |
| POST | `/api/v1/zones/{id}/restore` | Restore an archived zone | administrator, manager |
| GET | `/api/v1/devices` | List devices | any user |
| POST | `/api/v1/devices` | Create a device | administrator, manager |
| GET | `/api/v1/devices/{id}` | Get a device | any user |
| PATCH | `/api/v1/devices/{id}` | Update a device | administrator, manager |
| POST | `/api/v1/devices/{id}/archive` | Archive a device | administrator, manager |
| POST | `/api/v1/devices/{id}/restore` | Restore an archived device | administrator, manager |
| GET | `/api/v1/rules` | List rules | any user |
| POST | `/api/v1/rules` | Create a rule | administrator, manager |
| GET | `/api/v1/rules/{id}` | Get a rule | any user |
| PATCH | `/api/v1/rules/{id}` | Update a rule | administrator, manager |
| POST | `/api/v1/rules/{id}/archive` | Archive a rule | administrator, manager |
| POST | `/api/v1/rules/{id}/restore` | Restore an archived rule | administrator, manager |
| GET | `/api/v1/incidents` | List incidents | any user |
| GET | `/api/v1/incidents/{id}` | Get an incident with its full history | any user |
| POST | `/api/v1/incidents/{id}/acknowledge` | Acknowledge an open incident | any user |
| POST | `/api/v1/incidents/{id}/assign` | Assign an incident | any user |
| POST | `/api/v1/incidents/{id}/comments` | Add a note to the history | any user |
| POST | `/api/v1/incidents/{id}/resolve` | Resolve an incident | any user |
| POST | `/api/v1/telemetry/readings` | Submit a batch of readings | Ingestion key |
| GET | `/api/v1/telemetry/readings` | Search stored readings | any user |
| GET | `/api/v1/telemetry/gateway/devices` | List the devices a gateway serves | Ingestion key |
| GET | `/api/v1/telemetry/rejections` | List refused readings | administrator, manager |
| GET | `/api/v1/ingestion-keys` | List ingestion keys | administrator, manager |
| POST | `/api/v1/ingestion-keys` | Create an ingestion key | administrator, manager |
| POST | `/api/v1/ingestion-keys/{id}/revoke` | Revoke an ingestion key | administrator, manager |
| GET | `/api/v1/recommendations` | List irrigation recommendations | any user |
| POST | `/api/v1/recommendations/refresh` | Recompute recommendations now | any user |
| POST | `/api/v1/recommendations/{id}/decision` | Accept or dismiss a recommendation | any user |
| GET | `/api/v1/analytics/overview` | Current state of the organization | any user |
| GET | `/api/v1/analytics/trends` | Historical trend of a metric | any user |
| GET | `/api/v1/analytics/water` | Water consumption and efficiency | any user |
| GET | `/api/v1/analytics/export/readings.csv` | Export readings as CSV | any user |
| GET | `/api/v1/analytics/export/incidents.csv` | Export incidents as CSV | any user |
| GET | `/api/v1/analytics/export/water.csv` | Export the water report as CSV | any user |
| GET | `/api/health/live` | Is the process running? | Public |
| GET | `/api/health/ready` | Can the API serve requests? | Public |
