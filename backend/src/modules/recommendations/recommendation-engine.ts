import {
  Metric,
  METRIC_SPECS,
  RecommendationPriority as Priority,
  RecommendationType as Type,
} from '../../common/enums';
import { isBreached, RuleShape } from '../rules/rule-engine';
import type { Evidence } from './recommendation.entity';

/** Air temperature from which daytime irrigation loses a noticeable share of water to evaporation, °C. */
export const HOT_AIR_C = 30;
/** Flow below this value is treated as "not irrigating", L/min. */
export const IDLE_FLOW_L_MIN = 0.5;

export interface ZoneSnapshot {
  areaM2: number;
  irrigationEfficiency: number;
  crop: { name: string; moistureMin: number; moistureMax: number; rootDepthCm: number } | null;
  /** Mean of the fresh readings per metric; a metric without a fresh reading is absent. */
  current: Partial<Record<Metric, number>>;
  /** Threshold rules that apply to the zone. */
  rules: (RuleShape & { name: string })[];
  silentSensors: string[];
}

export interface Draft {
  type: Type;
  priority: Priority;
  title: string;
  reason: string;
  suggestedAction: string;
  suggestedVolumeL: number | null;
  evidence: Evidence[];
}

const round = (v: number, digits = 1) => Math.round(v * 10 ** digits) / 10 ** digits;

/**
 * Water needed to bring the root zone from `current` to `target` moisture, in litres.
 *
 *   net depth (mm)  = (target - current) / 100 × root depth (mm)
 *   volume (L)      = net depth (mm) × area (m²) / irrigation efficiency      [1 mm over 1 m² = 1 L]
 */
export function irrigationVolumeL(
  current: number,
  target: number,
  rootDepthCm: number,
  areaM2: number,
  efficiency: number,
): number {
  const depthMm = (Math.max(0, target - current) / 100) * rootDepthCm * 10;
  // Rounded to 10 L: more digits would suggest a precision that soil measurements do not have.
  return Math.round((depthMm * areaM2) / efficiency / 10) * 10;
}

/**
 * Derives advice from measurements, configured rules and the crop profile. Pure function: the same
 * snapshot always gives the same advice, and every figure used is returned as evidence.
 */
export function recommend(zone: ZoneSnapshot): Draft[] {
  const drafts: Draft[] = [];
  const { crop, current } = zone;
  const moisture = current[Metric.SOIL_MOISTURE];
  const temperature = current[Metric.AIR_TEMPERATURE];
  const flow = current[Metric.WATER_FLOW];
  const reservoir = current[Metric.RESERVOIR_LEVEL];
  const measured = (metric: Metric): Evidence => ({
    label: METRIC_SPECS[metric].label,
    value: round(current[metric]!),
    unit: METRIC_SPECS[metric].unit,
    source: 'measurement',
  });
  const profile = (label: string, value: number | string, unit = ''): Evidence => ({
    label,
    value,
    unit,
    source: 'profile',
  });
  const breachedRule = (metric: Metric) =>
    current[metric] === undefined
      ? undefined
      : zone.rules.find((r) => r.metric === metric && isBreached(r, current[metric]!));
  const ruleEvidence = (rule: RuleShape & { name: string }): Evidence => {
    const unit = METRIC_SPECS[rule.metric!].unit;
    const limits = [
      rule.thresholdMin != null ? `min ${rule.thresholdMin}` : '',
      rule.thresholdMax != null ? `max ${rule.thresholdMax}` : '',
    ];
    return { label: `Rule "${rule.name}"`, value: limits.filter(Boolean).join(', '), unit, source: 'rule' };
  };

  if (zone.silentSensors.length > 0) {
    drafts.push({
      type: Type.RESTORE_SENSOR,
      priority: moisture === undefined ? Priority.HIGH : Priority.LOW,
      title: `Restore ${zone.silentSensors.length} silent sensor${zone.silentSensors.length > 1 ? 's' : ''}`,
      reason:
        moisture === undefined
          ? 'No recent soil moisture reading: irrigation cannot be advised safely for this zone.'
          : 'Part of the zone is no longer measured, which makes the other recommendations less reliable.',
      suggestedAction: `Check power and connectivity of: ${zone.silentSensors.slice(0, 5).join(', ')}. Inspect the soil by hand before irrigating.`,
      suggestedVolumeL: null,
      evidence: [
        { label: 'Silent sensors', value: zone.silentSensors.length, unit: '', source: 'measurement' },
      ],
    });
  }

  if (crop && moisture !== undefined) {
    const rule = breachedRule(Metric.SOIL_MOISTURE);
    const tooDryByRule = rule !== undefined && moisture < (crop.moistureMin + crop.moistureMax) / 2;
    const band = profile(
      `Optimal band for ${crop.name.toLowerCase()}`,
      `${crop.moistureMin}-${crop.moistureMax}`,
      '%',
    );
    if (moisture < crop.moistureMin || tooDryByRule) {
      const target = round((crop.moistureMin + crop.moistureMax) / 2);
      const volume = irrigationVolumeL(
        moisture,
        target,
        crop.rootDepthCm,
        zone.areaM2,
        zone.irrigationEfficiency,
      );
      const priority = tooDryByRule ? Priority.HIGH : Priority.MEDIUM;
      const hot = temperature !== undefined && temperature >= HOT_AIR_C;
      const timing = !hot
        ? 'Irrigate at the next opportunity.'
        : priority === Priority.HIGH
          ? 'Start now despite the heat: water stress is the greater risk.'
          : 'Wait for the evening or early morning, when less water evaporates.';
      const supply = breachedRule(Metric.RESERVOIR_LEVEL)
        ? ' The reservoir is low: check that it can supply this volume.'
        : '';
      drafts.push({
        type: Type.IRRIGATE,
        priority,
        title: `Irrigate: soil moisture is ${round(moisture)} %`,
        reason: `Soil moisture is ${round(moisture)} %, below the ${tooDryByRule ? `limit set by the rule "${rule.name}"` : `${crop.moistureMin} % minimum for ${crop.name.toLowerCase()}`}.`,
        suggestedAction: `Apply about ${volume.toLocaleString('en-US')} L to reach ${target} %. ${timing}${supply}`,
        suggestedVolumeL: volume,
        evidence: [
          measured(Metric.SOIL_MOISTURE),
          band,
          ...(tooDryByRule ? [ruleEvidence(rule)] : []),
          ...(temperature !== undefined ? [measured(Metric.AIR_TEMPERATURE)] : []),
          ...(reservoir !== undefined ? [measured(Metric.RESERVOIR_LEVEL)] : []),
          profile('Root depth', crop.rootDepthCm, 'cm'),
          profile('Area', zone.areaM2, 'm²'),
          profile('Irrigation efficiency', round(zone.irrigationEfficiency * 100), '%'),
        ],
      });
    } else if (moisture > crop.moistureMax) {
      const irrigating = flow !== undefined && flow > IDLE_FLOW_L_MIN;
      drafts.push({
        type: Type.HOLD_IRRIGATION,
        priority: irrigating ? Priority.HIGH : Priority.LOW,
        title: irrigating ? 'Stop irrigating: the soil is already wet' : 'Skip the next irrigation',
        reason: `Soil moisture is ${round(moisture)} %, above the ${crop.moistureMax} % maximum for ${crop.name.toLowerCase()}. More water would drain below the roots.`,
        suggestedAction: `Pause irrigation until moisture is back under ${crop.moistureMax} %.`,
        suggestedVolumeL: null,
        evidence: [
          measured(Metric.SOIL_MOISTURE),
          band,
          ...(flow !== undefined ? [measured(Metric.WATER_FLOW)] : []),
        ],
      });
    } else if (
      flow !== undefined &&
      flow > IDLE_FLOW_L_MIN &&
      temperature !== undefined &&
      temperature >= HOT_AIR_C
    ) {
      drafts.push({
        type: Type.SHIFT_IRRIGATION,
        priority: Priority.MEDIUM,
        title: 'Move irrigation to a cooler hour',
        reason: `Water is flowing at ${round(flow)} L/min while the air is at ${round(temperature)} °C, and the soil is not short of water.`,
        suggestedAction:
          'Pause now and resume in the evening or early morning to lose less water to evaporation.',
        suggestedVolumeL: null,
        evidence: [
          measured(Metric.WATER_FLOW),
          measured(Metric.AIR_TEMPERATURE),
          measured(Metric.SOIL_MOISTURE),
          band,
        ],
      });
    }
  }

  const reservoirRule = breachedRule(Metric.RESERVOIR_LEVEL);
  if (reservoirRule) {
    drafts.push({
      type: Type.REFILL_RESERVOIR,
      priority: Priority.HIGH,
      title: `Refill the reservoir: ${round(reservoir!)} % left`,
      reason: `The reservoir is at ${round(reservoir!)} %, past the limit set by the rule "${reservoirRule.name}".`,
      suggestedAction: 'Schedule a refill, and serve the driest zones first until then.',
      suggestedVolumeL: null,
      evidence: [measured(Metric.RESERVOIR_LEVEL), ruleEvidence(reservoirRule)],
    });
  }

  const flowRule = breachedRule(Metric.WATER_FLOW);
  if (flowRule) {
    drafts.push({
      type: Type.INSPECT_FLOW,
      priority: Priority.HIGH,
      title: `Inspect the water line: ${round(flow!)} L/min`,
      reason: `Flow is ${round(flow!)} L/min, outside the limits set by the rule "${flowRule.name}". A leak, a burst line or a blockage is possible.`,
      suggestedAction: 'Walk the line, check valves and filters, and close the supply if a leak is found.',
      suggestedVolumeL: null,
      evidence: [measured(Metric.WATER_FLOW), ruleEvidence(flowRule)],
    });
  }
  return drafts;
}
