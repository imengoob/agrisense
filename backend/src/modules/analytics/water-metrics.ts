/** Longest time a flow reading stands for. Beyond it the interval counts as unobserved, not as zero. */
export const MAX_HOLD_SEC = 1800;

export interface ZoneWaterInput {
  areaM2: number;
  baselineLM2Day: number;
  /** Integrated from flow readings. */
  measuredLitres: number;
  /** Hours actually covered by flow readings. */
  observedHours: number;
}

export interface ZoneWaterResult {
  litresPerM2PerDay: number | null;
  baselineLitres: number;
  estimatedSavingLitres: number | null;
  estimatedSavingPct: number | null;
}

/**
 * Compares measured consumption with the declared baseline over the same observed time.
 *
 *   baseline (L)          = baseline (L/m²/day) × area (m²) × observed hours / 24
 *   estimated saving (L)  = baseline (L) - measured (L)          [negative = more water than the baseline]
 */
export function compareWithBaseline(z: ZoneWaterInput): ZoneWaterResult {
  const days = z.observedHours / 24;
  const baselineLitres = z.baselineLM2Day * z.areaM2 * days;
  if (days === 0)
    return {
      litresPerM2PerDay: null,
      baselineLitres: 0,
      estimatedSavingLitres: null,
      estimatedSavingPct: null,
    };
  const saving = baselineLitres - z.measuredLitres;
  const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
  return {
    litresPerM2PerDay: round(z.measuredLitres / z.areaM2 / days, 2),
    baselineLitres: round(baselineLitres, 0),
    estimatedSavingLitres: round(saving, 0),
    estimatedSavingPct: baselineLitres > 0 ? round((saving / baselineLitres) * 100, 1) : null,
  };
}

const NICE_BUCKETS_SEC = [60, 300, 900, 1800, 3600, 7200, 21600, 43200, 86400];

/** Smallest round bucket that keeps a chart at or under `maxPoints`. */
export function chooseBucketSec(from: Date, to: Date, maxPoints = 180): number {
  const span = (to.getTime() - from.getTime()) / 1000;
  return NICE_BUCKETS_SEC.find((b) => span / b <= maxPoints) ?? NICE_BUCKETS_SEC[NICE_BUCKETS_SEC.length - 1];
}
