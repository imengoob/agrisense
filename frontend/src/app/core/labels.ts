import type { Metric, Role, Rule, RuleCondition, SimulationMode } from './models';

export const METRICS: Record<Metric, { label: string; unit: string }> = {
  soil_moisture: { label: 'Soil moisture', unit: '%' },
  air_temperature: { label: 'Air temperature', unit: '°C' },
  air_humidity: { label: 'Air humidity', unit: '%' },
  water_flow: { label: 'Water flow', unit: 'L/min' },
  reservoir_level: { label: 'Reservoir level', unit: '%' },
};
export const METRIC_OPTIONS = Object.entries(METRICS).map(([value, m]) => ({
  value: value as Metric,
  label: m.label,
}));

export const ROLES: Record<Role, string> = {
  platform_admin: 'Platform administrator',
  farm_manager: 'Farm manager',
  operator: 'Operator',
};
export const CONDITIONS: Record<RuleCondition, string> = {
  below: 'Falls below a minimum',
  above: 'Rises above a maximum',
  outside_range: 'Leaves a range',
  no_data: 'Stops sending readings',
};
export const SIMULATION_MODES: Record<SimulationMode, string> = {
  normal: 'Normal readings',
  abnormal_low: 'Abnormally low',
  abnormal_high: 'Abnormally high',
  disconnected: 'Disconnected',
};

export function duration(seconds: number | null): string {
  if (seconds === null) return 'Never';
  if (seconds < 120) return `${seconds} s`;
  if (seconds < 7200) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
}

/** Reads a rule as a sentence: "Soil moisture below 18 %". */
export function describeRule(
  r: Pick<Rule, 'metric' | 'condition' | 'thresholdMin' | 'thresholdMax' | 'noDataAfterSec'>,
): string {
  const m = r.metric ? METRICS[r.metric] : null;
  switch (r.condition) {
    case 'below':
      return `${m?.label} below ${r.thresholdMin} ${m?.unit}`;
    case 'above':
      return `${m?.label} above ${r.thresholdMax} ${m?.unit}`;
    case 'outside_range':
      return `${m?.label} outside ${r.thresholdMin} to ${r.thresholdMax} ${m?.unit}`;
    case 'no_data':
      return `${m?.label ?? 'Any sensor'} silent for ${duration(r.noDataAfterSec)}`;
  }
}

const DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
export const formatDate = (iso: string | null | undefined) => (iso ? DATE.format(new Date(iso)) : 'Never');
export const formatNumber = (v: number | null | undefined, digits = 0) =>
  v === null || v === undefined ? 'No data' : v.toLocaleString('en-US', { maximumFractionDigits: digits });

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 10) return 'just now';
  if (s < 90) return `${s} s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

export type MoistureState = 'dry' | 'optimal' | 'wet' | 'unknown';
export function moistureState(value: number | null, min: number | null, max: number | null): MoistureState {
  if (value === null || min === null || max === null) return 'unknown';
  return value < min ? 'dry' : value > max ? 'wet' : 'optimal';
}

/** One sentence that tells an operator whether anything needs doing. */
export function headline(o: {
  zones: { name: string; activeIncidents: number }[];
  devices: { total: number; offline: number };
}): string {
  if (o.zones.length === 0) return 'No zones yet';
  const zones = o.zones.filter((z) => z.activeIncidents > 0);
  if (zones.length === 0)
    return o.devices.offline > 0 ? 'Fields are fine, some sensors are silent' : 'All zones are fine';
  if (zones.length === 1) return `${zones[0].name} needs attention`;
  return zones.length === o.zones.length
    ? `All ${zones.length} zones need attention`
    : `${zones.length} of ${o.zones.length} zones need attention`;
}
