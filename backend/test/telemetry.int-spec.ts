import { DetectionService } from '../src/modules/incidents/detection.service';
import { RecommendationsService } from '../src/modules/recommendations/recommendations.module';
import { MonitorService } from '../src/modules/telemetry/monitor.service';
import { Client, createHarness, Harness, KEYS, nextTime, reading, startApp } from './harness';

let h: Harness;
let manager: Client, operator: Client;
let monitor: MonitorService;
beforeAll(async () => {
  h = await createHarness();
  [manager, operator] = [await h.as('manager@oasis.demo'), await h.as('operator@oasis.demo')];
  monitor = h.app.get(MonitorService);
});
afterAll(() => h.close());

const SOIL = 'OV-F1Z1-SM1';
const send = async (...readings: object[]) => (await h.ingest(KEYS.oasis, readings).expect(200)).body;
const device = async (serial: string) =>
  (await manager.get('/devices?pageSize=100')).body.data.find((d: { serial: string }) => d.serial === serial);
const activeOn = async (serial: string) =>
  (await manager.get(`/incidents?active=true&deviceId=${(await device(serial)).id}`)).body.data;
/** Moves the clock of the stored incidents back instead of sleeping. */
const age = (id: number, seconds: number) =>
  h.db.query(
    `UPDATE incidents SET opened_at = DATE_SUB(opened_at, INTERVAL ? SECOND), breach_since = DATE_SUB(breach_since, INTERVAL ? SECOND),
       last_notified_at = DATE_SUB(last_notified_at, INTERVAL ? SECOND), resolved_at = DATE_SUB(resolved_at, INTERVAL ? SECOND) WHERE id = ?`,
    [seconds, seconds, seconds, seconds, id],
  );

describe('Ingestion', () => {
  it('judges each reading separately', async () => {
    const res = await send(reading(SOIL, 28), reading(SOIL, 150), reading('GHOST-1', 20), {
      serial: SOIL,
      value: 28,
      recordedAt: 'yesterday',
    });
    expect(res).toMatchObject({ accepted: 1, rejected: 3 });
    expect(res.results.map((r: { reason?: string }) => r.reason)).toEqual([
      undefined,
      'VALUE_OUT_OF_RANGE',
      'UNKNOWN_DEVICE',
      'INVALID_TIMESTAMP',
    ]);
    expect((await manager.get('/telemetry/rejections')).body.meta.total).toBe(3);
  });

  it('stores a duplicate once, inside a batch, across batches and under concurrency', async () => {
    const same = reading(SOIL, 27.5);
    expect(await send(same, same)).toMatchObject({ accepted: 1, duplicates: 1 });
    expect(await send(same)).toMatchObject({ accepted: 0, duplicates: 1 });
    const racing = reading(SOIL, 27.6);
    const results = await Promise.all(Array.from({ length: 8 }, () => send(racing)));
    expect(results.reduce((n, r) => n + r.accepted, 0)).toBe(1);
    const [{ n }] = await h.db.query(
      'SELECT COUNT(*) AS n FROM readings WHERE recorded_at = ? AND device_id = ?',
      [new Date(racing.recordedAt), (await device(SOIL)).id],
    );
    expect(Number(n)).toBe(1);
  });

  it('stores a late reading as history without touching the latest value or raising an alert', async () => {
    await send(reading(SOIL, 29));
    const res = await send(reading(SOIL, 2, new Date(Date.now() - 3_600_000).toISOString()));
    expect(res).toMatchObject({ accepted: 0, late: 1 });
    expect((await device(SOIL)).lastReadingValue).toBe(29);
    expect(await activeOn(SOIL)).toHaveLength(0);
  });

  it('refuses an empty or oversized batch', async () => {
    await h.ingest(KEYS.oasis, []).expect(400);
    await h
      .ingest(
        KEYS.oasis,
        Array.from({ length: 501 }, () => reading(SOIL, 28)),
      )
      .expect(400);
  });
});

describe('Detection', () => {
  it('opens one incident for repeated and concurrent breaches', async () => {
    await send(reading(SOIL, 10));
    for (let i = 0; i < 4; i++) await send(reading(SOIL, 9 - i));
    const [incident, ...others] = await activeOn(SOIL);
    expect(others).toHaveLength(0);
    expect(incident).toMatchObject({
      severity: 'warning',
      status: 'open',
      occurrenceCount: 5,
      triggerValue: 10,
      lastValue: 6,
    });

    const serial = 'OV-F1Z2-SM1';
    await Promise.all(Array.from({ length: 6 }, () => send(reading(serial, 5))));
    expect(await activeOn(serial)).toHaveLength(1);
  });

  it('sends one reminder per cooldown while nobody has acknowledged', async () => {
    const [{ id }] = await activeOn(SOIL);
    const reminders = async () =>
      (await manager.get(`/incidents/${id}`)).body.events.filter(
        (e: { type: string }) => e.type === 'reminder',
      ).length;
    expect(await reminders()).toBe(0);
    await age(id, 301);
    await send(reading(SOIL, 8));
    await send(reading(SOIL, 8));
    expect(await reminders()).toBe(1);
  });

  it('escalates a persistent condition once', async () => {
    const [{ id }] = await activeOn(SOIL);
    await age(id, 901);
    await monitor.tick();
    await monitor.tick();
    const { body } = await manager.get(`/incidents/${id}`);
    expect(body.severity).toBe('critical');
    expect(body.events.filter((e: { type: string }) => e.type === 'escalated')).toHaveLength(1);
  });

  it('suppresses a recurrence during the cooldown and reopens afterwards', async () => {
    const [{ id }] = await activeOn(SOIL);
    await manager.post(`/incidents/${id}/resolve`, { note: 'Dripper unclogged' }).expect(200);
    await send(reading(SOIL, 7));
    expect(await activeOn(SOIL)).toHaveLength(0);
    expect((await manager.get(`/incidents/${id}`)).body.suppressedCount).toBe(1);
    await age(id, 301);
    await send(reading(SOIL, 7));
    const [reopened] = await activeOn(SOIL);
    expect(reopened.id).not.toBe(id);
  });

  it('applies a new threshold to the next reading, without a restart', async () => {
    const serial = 'OV-F2Z1-AT';
    await send(reading(serial, 30));
    expect(await activeOn(serial)).toHaveLength(0);
    const rule = (await manager.get('/rules?metric=air_temperature')).body.data[0];
    await manager.patch(`/rules/${rule.id}`, { thresholdMax: 28 }).expect(200);
    await send(reading(serial, 30));
    expect(await activeOn(serial)).toHaveLength(1);
    await manager.patch(`/rules/${rule.id}`, { condition: 'outside_range' }).expect(422);
  });

  it('marks a silent sensor offline, alerts, and recovers on the next reading', async () => {
    const serial = 'OV-F2Z2-AH';
    await send(reading(serial, 55));
    expect((await device(serial)).status).toBe('online');
    await h.db.query(
      'UPDATE devices SET last_seen_at = DATE_SUB(last_seen_at, INTERVAL 90 SECOND) WHERE serial = ?',
      [serial],
    );
    await monitor.tick();
    await monitor.tick();
    expect((await device(serial)).status).toBe('offline');
    const [incident, ...others] = await activeOn(serial);
    expect(others).toHaveLength(0);
    expect(incident.title).toContain('Missing sensor readings');

    await send(reading(serial, 56));
    expect((await device(serial)).status).toBe('online');
    expect((await manager.get(`/incidents/${incident.id}`)).body).toMatchObject({
      status: 'resolved',
      resolutionNote: expect.stringContaining('automatically'),
    });
  });
});

describe('Incident workflow', () => {
  it('acknowledges, assigns, comments and resolves with a complete history', async () => {
    const [{ id }] = await activeOn('OV-F1Z2-SM1');
    await operator.post(`/incidents/${id}/acknowledge`).expect(200);
    await operator.post(`/incidents/${id}/acknowledge`).expect(409);
    await operator.post(`/incidents/${id}/assign`, { assigneeId: manager.id }).expect(403);
    await operator.post(`/incidents/${id}/assign`, { assigneeId: operator.id }).expect(200);
    await operator.post(`/incidents/${id}/comments`, { message: 'Checking the valve' }).expect(201);
    await operator.post(`/incidents/${id}/resolve`, {}).expect(400);
    const { body } = await operator.post(`/incidents/${id}/resolve`, { note: 'Valve reopened' }).expect(200);
    expect(body).toMatchObject({ status: 'resolved', assigneeName: 'Sami Trabelsi' });
    expect(body.events.map((e: { type: string }) => e.type)).toEqual([
      'opened',
      'acknowledged',
      'assigned',
      'commented',
      'resolved',
    ]);
    await manager.post(`/incidents/${id}/assign`, { assigneeId: operator.id }).expect(409);
  });

  it('lets exactly one of two simultaneous resolutions win', async () => {
    const [{ id }] = await activeOn(SOIL);
    const statuses = await Promise.all(
      [manager, operator].map(
        async (c) => (await c.post(`/incidents/${id}/resolve`, { note: 'done' })).status,
      ),
    );
    expect(statuses.sort()).toEqual([200, 409]);
  });
});

describe('Decision support and reporting', () => {
  it('explains an irrigation recommendation, and does not repeat it after a decision', async () => {
    await send(reading('OV-F2Z2-SM1', 24), reading('OV-F2Z2-SM2', 24));
    const service = h.app.get(RecommendationsService);
    await service.refresh();
    await service.refresh();
    const list = async () =>
      (await operator.get('/recommendations?status=active&pageSize=100')).body.data.filter(
        (r: { type: string; zone: { name: string } }) =>
          r.type === 'irrigate' && r.zone.name === 'Pepper house',
      );
    const [r, ...others] = await list();
    expect(others).toHaveLength(0);
    // Pepper: (34 - 24) / 100 × 250 mm × 750 m² / 0.92, rounded to 10 L
    expect(r.suggestedVolumeL).toBe(20380);
    expect(r.evidence.map((e: { label: string }) => e.label)).toContain('Soil moisture');
    await operator.post(`/recommendations/${r.id}/decision`, { decision: 'accepted' }).expect(200);
    await service.refresh();
    expect(await list()).toHaveLength(0);
  });

  it('integrates flow into litres and caps gaps', async () => {
    const zone = (await manager.get('/zones?search=Tomato')).body.data[0];
    const meter = (
      await manager
        .post('/devices', {
          zoneId: zone.id,
          name: 'Test meter',
          serial: 'TEST-WF',
          metric: 'water_flow',
          reportingIntervalSec: 60,
          offlineAfterSec: 180,
        })
        .expect(201)
    ).body;
    const t0 = Date.now() - 5 * 86_400_000; // Before the seeded day, so that only these readings are in the period.
    const at = (minutes: number) => new Date(t0 + minutes * 60_000).toISOString();
    // 10 min at 6 L/min, 20 min at 3 L/min, then a 5 h gap of which only 30 min count at 2 L/min: 60 + 60 + 60 L.
    await send(
      reading('TEST-WF', 6, at(0)),
      reading('TEST-WF', 3, at(10)),
      reading('TEST-WF', 2, at(30)),
      reading('TEST-WF', 0, at(330)),
    );
    const { body } = await manager
      .get(`/analytics/water?zoneId=${zone.id}&from=${at(-1)}&to=${at(400)}`)
      .expect(200);
    expect(body.zones[0]).toMatchObject({ measuredLitres: 180, observedHours: 1 });
    expect(body.zones[0].baselineLitres).toBe(Math.round((zone.baselineLM2Day * zone.areaM2) / 24));
    expect(body.methodology.assumptions.length).toBeGreaterThan(0);
    await manager.post(`/devices/${meter.id}/archive`).expect(200);
  });

  it('exports the filtered rows to CSV and audits the export', async () => {
    const { id } = await device(SOIL);
    const total = (await manager.get(`/telemetry/readings?deviceId=${id}`)).body.meta.total;
    const res = await manager
      .get(`/analytics/export/readings.csv?deviceId=${id}`)
      .expect(200)
      .expect('content-type', /text\/csv/);
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toContain('recorded_at_utc');
    expect(lines).toHaveLength(total + 1);
    await manager.get('/analytics/export/incidents.csv?severity=warning').expect(200);
    await manager.get('/analytics/export/water.csv').expect(200);
    expect((await manager.get('/audit-logs?action=data.exported')).body.meta.total).toBe(3);
  });

  it('returns bucketed trends and refuses an invalid period', async () => {
    const { body } = await manager.get('/analytics/trends?metric=soil_moisture').expect(200);
    expect(body.points.length).toBeGreaterThan(10);
    expect(body.points.length).toBeLessThanOrEqual(181);
    await manager.get('/analytics/trends?metric=soil_moisture&from=2027-01-02&to=2027-01-01').expect(400);
    await manager.get('/analytics/trends?metric=gravity').expect(400);
  });

  it('summarizes live state per zone', async () => {
    const { body } = await operator.get('/analytics/overview').expect(200);
    expect(body.zones).toHaveLength(4);
    expect(body.zones.find((z: { name: string }) => z.name === 'Pepper house')).toMatchObject({
      soilMoisture: 24,
      activeIncidents: 0,
    });
  });
});

describe('Resilience', () => {
  it('does not blame sensors for an outage of the platform itself', async () => {
    const serial = 'OV-F2Z2-AT';
    await send(reading(serial, 20));
    await h.db.query(
      'UPDATE devices SET last_seen_at = DATE_SUB(last_seen_at, INTERVAL 90 SECOND) WHERE serial = ?',
      [serial],
    );
    await monitor.tick(false); // What the scheduler does during the grace period that follows an outage.
    expect((await device(serial)).status).toBe('online');
    expect(await activeOn(serial)).toHaveLength(0);
  });

  it('answers readiness from MySQL and liveness without it', async () => {
    await h.http().get('/api/health/ready').expect(200);
    const query = jest.spyOn(h.db, 'query').mockRejectedValueOnce(new Error('down'));
    await h.http().get('/api/health/ready').expect(503);
    await h.http().get('/api/health/live').expect(200);
    query.mockRestore();
  });

  it('keeps history after a restart of the application', async () => {
    const before = (await manager.get('/telemetry/readings')).body.meta.total;
    const second = await startApp(); // A new process image on the same database.
    const [{ n }] = await second.db.query('SELECT COUNT(*) AS n FROM readings WHERE organization_id = ?', [
      manager.organizationId,
    ]);
    expect(Number(n)).toBe(before);
    await second.app.close();
  });

  it('keeps the readings when detection fails after the commit', async () => {
    const detection = h.app.get(DetectionService);
    const spy = jest.spyOn(detection, 'evaluateReadings').mockRejectedValueOnce(new Error('boom'));
    const r = reading(SOIL, 28.5, nextTime());
    await h.ingest(KEYS.oasis, [r]).expect(500);
    spy.mockRestore();
    expect(await send(r)).toMatchObject({ duplicates: 1 }); // The retry of the gateway is harmless.
  });
});
