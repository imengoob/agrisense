/** Shapes returned by the API. The full contract is in docs/openapi.json. */
export type Role = 'platform_admin' | 'farm_manager' | 'operator';
export type Metric = 'soil_moisture' | 'air_temperature' | 'air_humidity' | 'water_flow' | 'reservoir_level';
export type Severity = 'info' | 'warning' | 'critical';
export type DeviceStatus = 'unknown' | 'online' | 'offline';
export type SimulationMode = 'normal' | 'abnormal_low' | 'abnormal_high' | 'disconnected';
export type IncidentStatus = 'open' | 'acknowledged' | 'resolved';
export type RuleCondition = 'below' | 'above' | 'outside_range' | 'no_data';

export interface Page<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}
export interface Profile {
  id: number;
  email: string;
  fullName: string;
  role: Role;
  organizationId: number | null;
  organizationName: string | null;
}
export interface Session {
  accessToken: string;
  expiresIn: number;
  user: Profile;
}
interface Row {
  id: number;
  createdAt: string;
  updatedAt: string;
}
interface Archivable extends Row {
  organizationId: number;
  name: string;
  archivedAt: string | null;
}
export interface Organization extends Row {
  name: string;
  archivedAt: string | null;
}
export interface User extends Row {
  organizationId: number | null;
  email: string;
  fullName: string;
  role: Role;
  isActive: boolean;
  lastLoginAt: string | null;
}
export interface Colleague {
  id: number;
  fullName: string;
  role: Role;
}
export interface Farm extends Archivable {
  location: string;
  latitude: number | null;
  longitude: number | null;
}
export interface Crop extends Archivable {
  variety: string | null;
  moistureMin: number;
  moistureMax: number;
  rootDepthCm: number;
}
export interface Zone extends Archivable {
  farmId: number;
  cropId: number | null;
  areaM2: number;
  soilType: string;
  irrigationEfficiency: number;
  baselineLM2Day: number;
  farm?: Farm;
  crop?: Crop | null;
}
export interface Device extends Archivable {
  zoneId: number;
  serial: string;
  metric: Metric;
  reportingIntervalSec: number;
  offlineAfterSec: number;
  isEnabled: boolean;
  simulationMode: SimulationMode;
  status: DeviceStatus;
  lastSeenAt: string | null;
  lastReadingValue: number | null;
  lastReadingAt: string | null;
  zone?: Zone;
}
export interface Rule extends Archivable {
  farmId: number | null;
  zoneId: number | null;
  metric: Metric | null;
  condition: RuleCondition;
  thresholdMin: number | null;
  thresholdMax: number | null;
  noDataAfterSec: number | null;
  severity: Severity;
  cooldownSec: number;
  escalateAfterSec: number | null;
  autoResolve: boolean;
  isEnabled: boolean;
}
export interface Incident extends Row {
  organizationId: number;
  ruleId: number;
  deviceId: number;
  zoneId: number;
  title: string;
  description: string;
  metric: Metric;
  severity: Severity;
  status: IncidentStatus;
  triggerValue: number | null;
  lastValue: number | null;
  occurrenceCount: number;
  suppressedCount: number;
  openedAt: string;
  lastBreachAt: string;
  conditionClearedAt: string | null;
  escalatedAt: string | null;
  acknowledgedAt: string | null;
  assigneeId: number | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  device?: Device;
  zone?: Zone;
}
export interface IncidentEvent {
  id: number;
  type: string;
  message: string;
  createdAt: string;
  actorId: number | null;
  actorName: string | null;
}
export interface IncidentDetail extends Incident {
  assigneeName: string | null;
  events: IncidentEvent[];
}
export interface Evidence {
  label: string;
  value: number | string;
  unit: string;
  source: 'measurement' | 'rule' | 'profile';
}
export interface Recommendation extends Row {
  organizationId: number;
  zoneId: number;
  type: string;
  priority: 'low' | 'medium' | 'high';
  title: string;
  reason: string;
  suggestedAction: string;
  suggestedVolumeL: number | null;
  evidence: Evidence[];
  status: 'active' | 'accepted' | 'dismissed' | 'expired';
  zone?: Zone;
}
export interface ZoneOverview {
  id: number;
  name: string;
  farmId: number;
  farmName: string;
  cropName: string | null;
  moistureMin: number | null;
  moistureMax: number | null;
  soilMoisture: number | null;
  airTemperature: number | null;
  airHumidity: number | null;
  waterFlow: number | null;
  reservoirLevel: number | null;
  devices: number;
  offlineDevices: number;
  activeIncidents: number;
  worstSeverity: Severity | null;
}
export interface Overview {
  farms: number;
  devices: { total: number; online: number; offline: number; unknown: number };
  incidents: { open: number; acknowledged: number; critical: number };
  activeRecommendations: number;
  waterLast24hLitres: number;
  zones: ZoneOverview[];
}
export interface Trend {
  metric: Metric;
  unit: string;
  bucketSec: number;
  points: { at: string; avg: number; min: number; max: number; count: number }[];
}
export interface ZoneWater {
  zoneId: number;
  zoneName: string;
  farmName: string;
  areaM2: number;
  measuredLitres: number;
  observedHours: number;
  litresPerM2PerDay: number | null;
  baselineLitres: number;
  estimatedSavingLitres: number | null;
  estimatedSavingPct: number | null;
  timeInOptimalBandPct: number | null;
}
export interface WaterReport {
  from: string;
  to: string;
  totals: {
    measuredLitres: number;
    baselineLitres: number;
    estimatedSavingLitres: number;
    estimatedSavingPct: number | null;
  };
  zones: ZoneWater[];
  daily: { day: string; litres: number }[];
  methodology: { baseline: string; formula: string; units: string; assumptions: string[] };
}
export interface Reading {
  id: string;
  deviceId: number;
  deviceName: string;
  metric: Metric;
  value: number;
  unit: string;
  recordedAt: string;
  receivedAt: string;
  isLate: boolean;
}
export interface Rejection {
  id: string;
  serial: string;
  reason: string;
  detail: string;
  receivedAt: string;
}
export interface IngestionKey extends Row {
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  key?: string;
}
export interface AuditLog {
  id: string;
  actorLabel: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  details: Record<string, unknown> | null;
  requestId: string | null;
  createdAt: string;
}

export interface LiveReading {
  deviceId: number;
  zoneId: number;
  metric: Metric;
  value: number;
  recordedAt: string;
}
export interface LiveDeviceStatus {
  deviceId: number;
  zoneId: number;
  name: string;
  status: DeviceStatus;
  at: string;
}
export interface LiveIncident {
  id: number;
  type: string;
  title: string;
  severity: Severity;
  status: IncidentStatus;
  zoneId: number;
}
