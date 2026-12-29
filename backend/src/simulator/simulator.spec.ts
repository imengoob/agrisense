import { Metric, SimulationMode as M } from '../common/enums';
import { createRandom, nextValue, SensorContext } from './model';
import { Simulator } from './simulator';

const context: SensorContext = {
  metric: Metric.SOIL_MOISTURE,
  zoneId: 1,
  areaM2: 1000,
  baselineLM2Day: 4,
  moistureMin: 22,
  moistureMax: 34,
};
const device = {
  ...context,
  serial: 'X-1',
  unit: '%',
  reportingIntervalSec: 1,
  simulationMode: M.NORMAL,
  status: 'online',
  lastValue: null,
};

describe('environment model', () => {
  it('keeps a healthy sensor in or very near the band of its crop', () => {
    const random = createRandom(1);
    for (let h = 0; h < 48; h++) {
      const v = nextValue(context, M.NORMAL, null, new Date(Date.UTC(2027, 0, 4, 0, h * 30)), random);
      expect(v).toBeGreaterThan(20);
      expect(v).toBeLessThan(34);
    }
  });
  it('drifts below the minimum within a few abnormal readings', () => {
    let v = 28;
    for (let i = 0; i < 8; i++) v = nextValue(context, M.ABNORMAL_LOW, v, new Date(), () => 0.5);
    expect(v).toBeLessThan(12);
  });
});

describe('Simulator', () => {
  const realFetch = global.fetch;
  afterEach(() => (global.fetch = realFetch));

  /** Fake API: `online` toggles an outage, `posted` collects what reached the server. */
  function fakeApi(mode = M.NORMAL) {
    const api = { online: true, posted: [] as { recordedAt: string }[] };
    global.fetch = (async (url: string, init: { method: string; body?: string }) => {
      if (!api.online) throw new Error('ECONNREFUSED');
      if (init.method === 'POST') api.posted.push(...JSON.parse(init.body!).readings);
      const body =
        init.method === 'GET'
          ? [{ ...device, simulationMode: mode }]
          : { accepted: 1, late: 0, duplicates: 0, rejected: 0 };
      return { ok: true, status: 200, json: async () => body };
    }) as unknown as typeof fetch;
    return api;
  }
  const options = {
    apiUrl: 'http://api',
    intervalSec: 1,
    scenario: 'live' as const,
    anomalyRate: 0,
    noiseRate: 0,
    random: () => 0.5,
  };

  it('buffers readings during an outage and delivers all of them, in order, afterwards', async () => {
    const api = fakeApi();
    const sim = new Simulator('key', options);
    let now = Date.UTC(2027, 0, 4);
    const run = async (seconds: number) => {
      for (let i = 0; i < seconds; i++) await sim.step((now += 1000));
    };
    await run(3);
    const before = api.posted.length;
    api.online = false;
    await run(10);
    expect(sim.buffered).toBeGreaterThan(5);
    api.online = true;
    await run(35);
    expect(sim.buffered).toBe(0);
    expect(api.posted.length).toBeGreaterThan(before + 40);
    const times = api.posted.map((r) => r.recordedAt);
    expect(times).toEqual([...times].sort());
  });

  it('stays silent for a disconnected sensor', async () => {
    const api = fakeApi(M.DISCONNECTED);
    const sim = new Simulator('key', options);
    for (let i = 1; i < 10; i++) await sim.step(i * 1000);
    expect(api.posted).toHaveLength(0);
  });
});
