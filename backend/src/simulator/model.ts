import { Metric, METRIC_SPECS, SimulationMode } from '../common/enums';

/**
 * Deterministic environment model, shared by the seed (history) and the simulator (live), so that live
 * values continue the seeded curves. Assumptions: local time is UTC+1 (Tunisia, no daylight saving);
 * two irrigation pulses a day; soil dries roughly linearly between pulses. Doses and dry-down vary from pulse
 * to pulse, and some zones are managed more tightly than others, so that zones and days differ in the reports.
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

/** Position in the irrigation cycle; zones are staggered so they do not all irrigate at once. */
function pulseAt(zoneId: number, at: Date): { index: number; minutes: number } {
  const local = at.getTime() / 60_000 + UTC_OFFSET_H * 60;
  const period = 1440 / PULSES_PER_DAY;
  const elapsed = local - (300 + (zoneId % 8) * 90);
  const index = Math.floor(elapsed / period);
  return { index, minutes: elapsed - index * period };
}

/** Repeatable pseudo-random number between 0 and 1 for one pulse of one zone. */
const pulseNoise = (zoneId: number, index: number, salt: number) =>
  createRandom(zoneId * 7919 + index * 104729 + salt)();

/** Flow during a pulse: 62 to 98 % of the declared baseline depending on the zone, give or take 20 % per pulse. */
export function nominalFlow(s: SensorContext, pulse = 0): number {
  const usage = (0.62 + 0.09 * ((s.zoneId * 3) % 5)) * (0.8 + 0.4 * pulseNoise(s.zoneId, pulse, 1));
  return (s.areaM2 * s.baselineLM2Day * usage) / (PULSE_MIN * PULSES_PER_DAY);
}

/** Expected value of a healthy sensor at a given time, before noise. */
export function normalValue(s: SensorContext, at: Date): number {
  const hour = (((at.getTime() / 3_600_000 + UTC_OFFSET_H) % 24) + 24) % 24;
  // Warmest around 15:00, coolest around 03:00 local time.
  const heat = Math.sin(((hour - 9) / 24) * 2 * Math.PI);
  const pulse = pulseAt(s.zoneId, at);
  switch (s.metric) {
    case Metric.AIR_TEMPERATURE:
      return 18 + 6 * heat + (s.zoneId % 3);
    case Metric.AIR_HUMIDITY:
      return 58 - 16 * heat;
    case Metric.WATER_FLOW:
      return pulse.minutes < PULSE_MIN ? nominalFlow(s, pulse.index) : 0;
    case Metric.SOIL_MOISTURE: {
      const min = s.moistureMin ?? 20;
      const band = (s.moistureMax ?? 35) - min;
      const wet = min + band * 0.75;
      // Now and then the soil dries slightly past the optimal band before the next pulse.
      const dryEnd = (index: number) => min + band * (0.4 - 0.5 * pulseNoise(s.zoneId, index, 2));
      const drying = 1440 / PULSES_PER_DAY - PULSE_MIN;
      const from = dryEnd(pulse.index - 1);
      return pulse.minutes < PULSE_MIN
        ? from + (wet - from) * (pulse.minutes / PULSE_MIN)
        : wet - (wet - dryEnd(pulse.index)) * ((pulse.minutes - PULSE_MIN) / drying);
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
