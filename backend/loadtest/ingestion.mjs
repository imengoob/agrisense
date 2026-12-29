/**
 * Load test of telemetry ingestion, the critical path: authentication, validation, storage, detection, broadcast.
 *
 *   npm run loadtest                                     (API on http://localhost:3000)
 *   API_URL=... DURATION=20 npm run loadtest
 *
 * Use a disposable database: the readings stay. Start the API with INGEST_RATE_LIMIT_PER_MINUTE=10000000,
 * otherwise the test measures the rate limiter.
 */
import autocannon from 'autocannon';
import os from 'node:os';

const API = process.env.API_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.DEMO_PASSWORD ?? 'dev-only-Demo-2027';
const DURATION = Number(process.env.DURATION ?? 20);
const DEVICES = 50;
const STAGES = [
  { connections: 10, batch: 1 },
  { connections: 50, batch: 1 },
  { connections: 10, batch: 50 },
  { connections: 50, batch: 50 },
];

async function call(method, path, body, token) {
  const response = await fetch(`${API}/api/v1${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

const { accessToken } = await call('POST', '/auth/login', {
  email: 'manager@oasis.demo',
  password: PASSWORD,
});
const zone = (await call('GET', '/zones?pageSize=1', undefined, accessToken)).data[0];
const run = Date.now().toString(36).toUpperCase();
const devices = [];
for (let i = 0; i < DEVICES; i++) {
  devices.push(
    await call(
      'POST',
      '/devices',
      {
        zoneId: zone.id,
        name: `Load ${run} ${i}`,
        serial: `LOAD-${run}-${i}`,
        metric: 'air_humidity',
        reportingIntervalSec: 60,
        offlineAfterSec: 3600,
      },
      accessToken,
    ),
  );
}
const { key } = await call('POST', '/ingestion-keys', { name: `Load test ${run}` }, accessToken);

// One millisecond per request and device: every reading is new, in order, and therefore evaluated by the rules.
let clock = Date.now() - 60_000;
let next = 0;
const buildBody = (batch) => {
  if (next % DEVICES === 0) clock++;
  const readings = [];
  for (let i = 0; i < batch; i++) {
    readings.push({
      serial: devices[(next + i) % DEVICES].serial,
      value: 50 + Math.random() * 10,
      recordedAt: new Date(clock).toISOString(),
    });
  }
  next += batch;
  return JSON.stringify({ readings });
};

console.log(
  `Host: ${os.cpus().length} × ${os.cpus()[0].model}, ${Math.round(os.totalmem() / 2 ** 30)} GB, Node ${process.version}, ${new Date().toISOString()}`,
);
console.log(`Each stage lasts ${DURATION} s. Client, API and MySQL share the host.\n`);
console.log(
  '| Connections | Readings per request | Requests/s | Readings/s | p50 ms | p97.5 ms | p99 ms | Errors | Non-2xx |',
);
console.log('| --: | --: | --: | --: | --: | --: | --: | --: | --: |');
for (const { connections, batch } of STAGES) {
  const result = await autocannon({
    url: `${API}/api/v1/telemetry/readings`,
    method: 'POST',
    connections,
    duration: DURATION,
    headers: { 'content-type': 'application/json', 'x-ingestion-key': key },
    requests: [{ setupRequest: (request) => ({ ...request, body: buildBody(batch) }) }],
  });
  const { requests, latency, errors, non2xx } = result;
  console.log(
    `| ${connections} | ${batch} | ${Math.round(requests.average)} | ${Math.round(requests.average * batch)} | ${latency.p50} | ${latency.p97_5} | ${latency.p99} | ${errors} | ${non2xx} |`,
  );
}
for (const device of devices) await call('POST', `/devices/${device.id}/archive`, {}, accessToken);
