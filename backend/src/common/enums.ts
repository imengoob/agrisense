/** Domain vocabulary shared by entities, DTOs, the rule engine and the simulator. */
export enum Role {
  PLATFORM_ADMIN = 'platform_admin',
  FARM_MANAGER = 'farm_manager',
  OPERATOR = 'operator',
}

export enum Metric {
  SOIL_MOISTURE = 'soil_moisture',
  AIR_TEMPERATURE = 'air_temperature',
  AIR_HUMIDITY = 'air_humidity',
  WATER_FLOW = 'water_flow',
  RESERVOIR_LEVEL = 'reservoir_level',
}

/** Unit and physically plausible range per metric. Values outside the range are rejected at ingestion. */
export const METRIC_SPECS: Record<Metric, { unit: string; label: string; min: number; max: number }> = {
  [Metric.SOIL_MOISTURE]: { unit: '%', label: 'Soil moisture', min: 0, max: 100 },
  [Metric.AIR_TEMPERATURE]: { unit: '°C', label: 'Air temperature', min: -30, max: 65 },
  [Metric.AIR_HUMIDITY]: { unit: '%', label: 'Air humidity', min: 0, max: 100 },
  [Metric.WATER_FLOW]: { unit: 'L/min', label: 'Water flow', min: 0, max: 2000 },
  [Metric.RESERVOIR_LEVEL]: { unit: '%', label: 'Reservoir level', min: 0, max: 100 },
};

export enum DeviceStatus {
  /** Registered but has never reported. */
  UNKNOWN = 'unknown',
  ONLINE = 'online',
  OFFLINE = 'offline',
}

/** Behaviour the simulator applies to a virtual sensor; changed from the device page to stage a scenario. */
export enum SimulationMode {
  NORMAL = 'normal',
  ABNORMAL_LOW = 'abnormal_low',
  ABNORMAL_HIGH = 'abnormal_high',
  DISCONNECTED = 'disconnected',
}

export enum RuleCondition {
  BELOW = 'below',
  ABOVE = 'above',
  OUTSIDE_RANGE = 'outside_range',
  NO_DATA = 'no_data',
}

export enum Severity {
  INFO = 'info',
  WARNING = 'warning',
  CRITICAL = 'critical',
}

export enum IncidentStatus {
  OPEN = 'open',
  ACKNOWLEDGED = 'acknowledged',
  RESOLVED = 'resolved',
}

export enum IncidentEventType {
  OPENED = 'opened',
  REMINDER = 'reminder',
  ESCALATED = 'escalated',
  ACKNOWLEDGED = 'acknowledged',
  ASSIGNED = 'assigned',
  COMMENTED = 'commented',
  CONDITION_CLEARED = 'condition_cleared',
  RESOLVED = 'resolved',
}

export enum RecommendationType {
  IRRIGATE = 'irrigate',
  HOLD_IRRIGATION = 'hold_irrigation',
  SHIFT_IRRIGATION = 'shift_irrigation',
  REFILL_RESERVOIR = 'refill_reservoir',
  INSPECT_FLOW = 'inspect_flow',
  RESTORE_SENSOR = 'restore_sensor',
}

export enum RecommendationPriority {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
}

export enum RecommendationStatus {
  ACTIVE = 'active',
  ACCEPTED = 'accepted',
  DISMISSED = 'dismissed',
  EXPIRED = 'expired',
}
