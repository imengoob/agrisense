import { Metric, METRIC_SPECS, SimulationMode } from '../common/enums';

/**
 * Deterministic environment model, shared by the seed (history) and the simulator (live), so that live
 * values continue the seeded curves. Assumptions: local time is UTC+1 (Tunisia, no daylight saving);
 * two irrigation pulses a day; soil dries roughly linearly between pulses.
 */
export interface SensorContext {
  metric: Metric;
  zoneId: number;
  areaM2: number;
  baselineLM2Day: number;
  moistureMin: number | null;
  moistureMax: number | null;
}

const UTC_OFFSET_H = 1;
const PULSE_MIN = 75;
const PULSES_PER_DAY = 2;
/** The simulated farms use about 72 % of their declared baseline. */
const USAGE_FACTOR = 0.72;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Small seeded generator (mulberry32): reproducible history without a dependency. */
export function createRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Minutes since the last irrigation pulse started; zones are staggered so they do not all irrigate at once. */
function minutesSincePulse(zoneId: number, at: Date): number {
  const local = at.getTime() / 60_000 + UTC_OFFSET_H * 60;
  const period = 1440 / PULSES_PER_DAY;
  const offset = 300 + (zoneId % 8) * 90;
  return (((local - offset) % period) + period) % period;
}

export function nominalFlow(s: SensorContext): number {
  return (s.areaM2 * s.baselineLM2Day * USAGE_FACTOR) / (PULSE_MIN * PULSES_PER_DAY);
}

/** Expected value of a healthy sensor at a given time, before noise. */
export function normalValue(s: SensorContext, at: Date): number {
  const hour = (((at.getTime() / 3_600_000 + UTC_OFFSET_H) % 24) + 24) % 24;
  // Warmest around 15:00, coolest around 03:00 local time.
  const heat = Math.sin(((hour - 9) / 24) * 2 * Math.PI);
  const sincePulse = minutesSincePulse(s.zoneId, at);
  switch (s.metric) {
    case Metric.AIR_TEMPERATURE:
      return 18 + 6 * heat + (s.zoneId % 3);
    case Metric.AIR_HUMIDITY:
      return 58 - 16 * heat;
    case Metric.WATER_FLOW:
      return sincePulse < PULSE_MIN ? nominalFlow(s) : 0;
    case Metric.SOIL_MOISTURE: {
      const min = s.moistureMin ?? 20;
      const band = (s.moistureMax ?? 35) - min;
      const wet = min + band * 0.75;
      const dry = min + band * 0.3;
      const period = 1440 / PULSES_PER_DAY;
      return sincePulse < PULSE_MIN
        ? dry + (wet - dry) * (sincePulse / PULSE_MIN)
        : wet - (wet - dry) * ((sincePulse - PULSE_MIN) / (period - PULSE_MIN));
    }
    case Metric.RESERVOIR_LEVEL:
      return 72 - 14 * Math.sin((hour / 24) * 2 * Math.PI);
  }
}

/** Value towards which an abnormal sensor drifts. */
export function abnormalTarget(s: SensorContext, mode: SimulationMode): number {
  const low = mode === SimulationMode.ABNORMAL_LOW;
  switch (s.metric) {
    case Metric.SOIL_MOISTURE:
      return low ? (s.moistureMin ?? 20) * 0.4 : (s.moistureMax ?? 35) * 1.4;
    case Metric.AIR_TEMPERATURE:
      return low ? -2 : 43;
    case Metric.AIR_HUMIDITY:
      return low ? 8 : 97;
    case Metric.WATER_FLOW:
      return low ? 0 : Math.max(180, nominalFlow(s) * 4);
    case Metric.RESERVOIR_LEVEL:
      return low ? 9 : 99;
  }
}

/**
 * Next reading of a sensor. Abnormal modes move 35 % of the remaining distance per reading instead of
 * jumping, which looks like a real drift and crosses a threshold within a few readings.
 */
export function nextValue(
  s: SensorContext,
  mode: SimulationMode,
  previous: number | null,
  at: Date,
  random: () => number,
): number {
  const { min, max } = METRIC_SPECS[s.metric];
  const healthy = normalValue(s, at);
  let value = healthy;
  if (mode === SimulationMode.ABNORMAL_LOW || mode === SimulationMode.ABNORMAL_HIGH) {
    const from = previous ?? healthy;
    value = from + (abnormalTarget(s, mode) - from) * 0.35;
  } else if (previous !== null && s.metric !== Metric.WATER_FLOW && Math.abs(previous - healthy) > 5) {
    value = previous + (healthy - previous) * 0.35; // Recovers gradually as well.
  }
  // Noise is proportional for flow, so that an idle line reads exactly zero.
  const noise = (random() - 0.5) * (s.metric === Metric.WATER_FLOW ? value * 0.08 : 0.8);
  return Math.round(clamp(value + noise, min, max) * 100) / 100;
}
