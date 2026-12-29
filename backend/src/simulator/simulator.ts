import { Metric, SimulationMode } from '../common/enums';
import type { GatewayDeviceDto, IngestResultDto } from '../modules/telemetry/telemetry.dto';
import { nextValue } from './model';

export const SCENARIOS = [
  'live',
  'normal',
  'drought',
  'heatwave',
  'leak',
  'low-reservoir',
  'outage',
] as const;
export type Scenario = (typeof SCENARIOS)[number];

export interface SimulatorOptions {
  apiUrl: string;
  /** Overrides the reporting interval of every device; 0 keeps the configured ones. */
  intervalSec: number;
  scenario: Scenario;
  /** Probability per device and minute of a spontaneous fault lasting about two minutes. */
  anomalyRate: number;
  /** Probability per batch of adding a duplicate, a late and an invalid reading. */
  noiseRate: number;
  random?: () => number;
  log?: (message: string, data?: object) => void;
}

interface Pending {
  serial: string;
  metric: Metric;
  value: number;
  recordedAt: string;
}
interface SensorState {
  nextAt: number;
  previous: number | null;
  fault: { mode: SimulationMode; until: number } | null;
}

const CONFIG_REFRESH_MS = 5000;
const FAULT_MS = 120_000;
/** Readings kept while the API is unreachable: about 25 minutes for 33 sensors at 10 s. */
const MAX_BUFFER = 5000;
const MAX_BATCH = 200;
const FAULTS = [SimulationMode.ABNORMAL_LOW, SimulationMode.ABNORMAL_HIGH, SimulationMode.DISCONNECTED];

/** Behaviour imposed by a scenario; `live` follows the mode chosen for each device in the UI. */
export function scenarioMode(scenario: Scenario, device: GatewayDeviceDto, index: number): SimulationMode {
  switch (scenario) {
    case 'live':
      return device.simulationMode;
    case 'drought':
      return device.metric === Metric.SOIL_MOISTURE ? SimulationMode.ABNORMAL_LOW : SimulationMode.NORMAL;
    case 'heatwave':
      return device.metric === Metric.AIR_TEMPERATURE ? SimulationMode.ABNORMAL_HIGH : SimulationMode.NORMAL;
    case 'leak':
      return device.metric === Metric.WATER_FLOW ? SimulationMode.ABNORMAL_HIGH : SimulationMode.NORMAL;
    case 'low-reservoir':
      return device.metric === Metric.RESERVOIR_LEVEL ? SimulationMode.ABNORMAL_LOW : SimulationMode.NORMAL;
    case 'outage':
      return index % 3 === 0 ? SimulationMode.DISCONNECTED : SimulationMode.NORMAL;
    case 'normal':
      return SimulationMode.NORMAL;
  }
}

/**
 * Plays the role of one field gateway: it discovers the virtual sensors of one organization, produces their
 * readings and submits them over the public HTTP API, exactly as real hardware would.
 */
export class Simulator {
  private devices: GatewayDeviceDto[] = [];
  private readonly states = new Map<string, SensorState>();
  private buffer: Pending[] = [];
  private lastSent: Pending | null = null;
  private refreshAt = 0;
  private retryAt = 0;
  private failures = 0;
  private readonly random: () => number;
  private readonly log: (message: string, data?: object) => void;

  constructor(
    private readonly key: string,
    private readonly o: SimulatorOptions,
  ) {
    this.random = o.random ?? Math.random;
    this.log = o.log ?? (() => undefined);
  }

  /** One pass: refresh the configuration when due, sample the sensors that are due, then send. */
  async step(now = Date.now()): Promise<void> {
    if (now >= this.refreshAt && now >= this.retryAt) await this.refresh(now);
    this.sample(now);
    if (this.buffer.length > 0 && now >= this.retryAt) await this.flush(now);
  }

  get buffered(): number {
    return this.buffer.length;
  }

  private async refresh(now: number): Promise<void> {
    try {
      this.devices = await this.call<GatewayDeviceDto[]>('GET', 'gateway/devices');
      this.refreshAt = now + CONFIG_REFRESH_MS;
    } catch (error) {
      this.backOff(now, error as Error);
    }
  }

  private sample(now: number): void {
    this.devices.forEach((device, index) => {
      const interval = (this.o.intervalSec || device.reportingIntervalSec) * 1000;
      let state = this.states.get(device.serial);
      if (!state) {
        // A random phase spreads the sensors over the interval instead of sending them all at once.
        state = { nextAt: now + this.random() * interval, previous: device.lastValue, fault: null };
        this.states.set(device.serial, state);
      }
      if (now < state.nextAt) return;
      state.nextAt = now + interval;

      const mode = this.effectiveMode(device, index, state, now, interval);
      if (mode === SimulationMode.DISCONNECTED) return; // A disconnected sensor is silent; the server must notice.
      const at = new Date(now);
      state.previous = nextValue(device, mode, state.previous, at, this.random);
      this.buffer.push({
        serial: device.serial,
        metric: device.metric,
        value: state.previous,
        recordedAt: at.toISOString(),
      });
    });
    if (this.buffer.length > MAX_BUFFER) {
      this.log('Buffer full, dropping the oldest readings', { dropped: this.buffer.length - MAX_BUFFER });
      this.buffer = this.buffer.slice(-MAX_BUFFER);
    }
  }

  private effectiveMode(
    device: GatewayDeviceDto,
    index: number,
    state: SensorState,
    now: number,
    interval: number,
  ): SimulationMode {
    const imposed = scenarioMode(this.o.scenario, device, index);
    if (imposed !== SimulationMode.NORMAL) return imposed;
    if (state.fault && now < state.fault.until) return state.fault.mode;
    state.fault = null;
    if (this.random() < this.o.anomalyRate * (interval / 60_000)) {
      state.fault = { mode: FAULTS[Math.floor(this.random() * FAULTS.length)], until: now + FAULT_MS };
      this.log('Spontaneous fault', { serial: device.serial, mode: state.fault.mode });
      return state.fault.mode;
    }
    return SimulationMode.NORMAL;
  }

  /** Sends oldest first. On failure the readings stay buffered; resending is safe because ingestion is idempotent. */
  private async flush(now: number): Promise<void> {
    while (this.buffer.length > 0) {
      const batch = this.buffer.slice(0, MAX_BATCH);
      try {
        const result = await this.call<IngestResultDto>('POST', 'readings', {
          readings: [...batch, ...this.noise(now)],
        });
        if (this.failures > 0) this.log('Connection restored', { buffered: this.buffer.length });
        this.failures = 0;
        this.buffer = this.buffer.slice(batch.length);
        this.lastSent = batch[batch.length - 1];
        const { accepted, late, duplicates, rejected } = result;
        this.log('Batch sent', { accepted, late, duplicates, rejected });
      } catch (error) {
        this.backOff(now, error as Error);
        return;
      }
    }
  }

  /** Occasionally misbehaves on purpose: one duplicate, one late and one out-of-range reading. */
  private noise(now: number): Pending[] {
    if (!this.lastSent || this.random() >= this.o.noiseRate) return [];
    return [
      this.lastSent,
      {
        ...this.lastSent,
        recordedAt: new Date(now - 90_000 - Math.floor(this.random() * 1000)).toISOString(),
      },
      { ...this.lastSent, value: 99_999, recordedAt: new Date(now).toISOString() },
    ];
  }

  private backOff(now: number, error: Error): void {
    this.failures++;
    const delay = Math.min(30_000, 1000 * 2 ** Math.min(this.failures, 5));
    this.retryAt = now + delay;
    this.log('API unreachable, readings are buffered', {
      error: error.message,
      retryInMs: delay,
      buffered: this.buffer.length,
    });
  }

  private async call<T>(method: string, path: string, body?: object): Promise<T> {
    const response = await fetch(`${this.o.apiUrl}/api/v1/telemetry/${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-ingestion-key': this.key },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as T;
  }
}
