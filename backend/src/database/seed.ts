import { DataSource, EntityManager } from 'typeorm';
import { sha256 } from '../common/crypto';
import {
  DeviceStatus,
  IncidentEventType as Ev,
  IncidentStatus,
  Metric,
  Role,
  RuleCondition as C,
  Severity,
} from '../common/enums';
import { Env } from '../config/env';
import { hashPassword } from '../modules/auth/auth.service';
import { Crop } from '../modules/crops/crop.entity';
import { Device } from '../modules/devices/device.entity';
import { Farm } from '../modules/farms/farm.entity';
import { Incident, IncidentEvent } from '../modules/incidents/incident.entity';
import { Organization } from '../modules/organizations/organization.entity';
import { Rule } from '../modules/rules/rule.entity';
import { IngestionKey } from '../modules/telemetry/ingestion-key.entity';
import { User } from '../modules/users/user.entity';
import { SoilType, Zone } from '../modules/zones/zone.entity';
import { createRandom, nextValue } from '../simulator/model';
import { SimulationMode } from '../common/enums';

const HISTORY_DAYS = 14;
const STEP_MS = 15 * 60_000;
const INSERT_CHUNK = 2000;

interface ZoneSeed {
  name: string;
  crop: string;
  areaM2: number;
  soil: SoilType;
  efficiency: number;
  baseline: number;
}
interface OrgSeed {
  name: string;
  code: string;
  domain: string;
  manager: string;
  operator: string;
  dryBelow: number;
  crops: [name: string, variety: string | null, min: number, max: number, rootCm: number][];
  farms: { name: string; location: string; lat: number; lng: number; zones: ZoneSeed[] }[];
}

/** Synthetic organizations. Places are real, everything else is invented. */
const ORGANIZATIONS: OrgSeed[] = [
  {
    name: 'Oasis Verte Cooperative',
    code: 'OV',
    domain: 'oasis.demo',
    manager: 'Leila Mansouri',
    operator: 'Sami Trabelsi',
    dryBelow: 18,
    crops: [
      ['Date palm', 'Deglet Nour', 22, 34, 60],
      ['Pomegranate', 'Gabsi', 20, 32, 45],
      ['Tomato', 'Cherry', 26, 38, 30],
      ['Pepper', 'Baklouti', 28, 40, 25],
    ],
    farms: [
      {
        name: 'Chenini Palm Grove',
        location: 'Chenini, Gabès',
        lat: 33.8815,
        lng: 10.0633,
        zones: [
          {
            name: 'North palms',
            crop: 'Date palm',
            areaM2: 2400,
            soil: SoilType.SANDY,
            efficiency: 0.8,
            baseline: 4.2,
          },
          {
            name: 'Pomegranate terrace',
            crop: 'Pomegranate',
            areaM2: 1600,
            soil: SoilType.LOAMY,
            efficiency: 0.85,
            baseline: 3.6,
          },
        ],
      },
      {
        name: 'Métouia Greenhouses',
        location: 'Métouia, Gabès',
        lat: 33.9626,
        lng: 9.9996,
        zones: [
          {
            name: 'Tomato house',
            crop: 'Tomato',
            areaM2: 900,
            soil: SoilType.LOAMY,
            efficiency: 0.92,
            baseline: 5.4,
          },
          {
            name: 'Pepper house',
            crop: 'Pepper',
            areaM2: 750,
            soil: SoilType.LOAMY,
            efficiency: 0.92,
            baseline: 5.0,
          },
        ],
      },
    ],
  },
  {
    name: 'Sahel Agro',
    code: 'SA',
    domain: 'sahel.demo',
    manager: 'Karim Jaziri',
    operator: 'Nour Ben Ali',
    dryBelow: 11,
    crops: [
      ['Olive', 'Chemlali', 14, 26, 50],
      ['Almond', 'Achaak', 16, 28, 50],
    ],
    farms: [
      {
        name: 'Zarzis Olive Estate',
        location: 'Zarzis, Médenine',
        lat: 33.504,
        lng: 11.1122,
        zones: [
          {
            name: 'Old olives',
            crop: 'Olive',
            areaM2: 3200,
            soil: SoilType.SANDY,
            efficiency: 0.8,
            baseline: 2.4,
          },
          {
            name: 'Almond rows',
            crop: 'Almond',
            areaM2: 1800,
            soil: SoilType.SILTY,
            efficiency: 0.85,
            baseline: 3.0,
          },
        ],
      },
    ],
  },
];

const SENSORS: [Metric, code: string, label: string][] = [
  [Metric.SOIL_MOISTURE, 'SM1', 'Soil probe A'],
  [Metric.SOIL_MOISTURE, 'SM2', 'Soil probe B'],
  [Metric.AIR_TEMPERATURE, 'AT', 'Air temperature'],
  [Metric.AIR_HUMIDITY, 'AH', 'Air humidity'],
  [Metric.WATER_FLOW, 'WF', 'Flow meter'],
  [Metric.RESERVOIR_LEVEL, 'RL', 'Reservoir gauge'],
];

/**
 * Creates the demo data once. Everything happens in a single transaction guarded by a MySQL lock: a crash
 * leaves no half-seeded database, and two replicas cannot seed twice. Returns false when data already exists.
 */
export async function seedDemoData(
  ds: DataSource,
  env: Pick<Env, 'DEMO_PASSWORD' | 'SIMULATOR_KEYS'>,
  historyDays = HISTORY_DAYS,
): Promise<boolean> {
  const passwordHash = await hashPassword(env.DEMO_PASSWORD);
  const keys = env.SIMULATOR_KEYS.split(',').map((k) => k.trim());
  return ds.transaction(async (tx) => {
    await tx.query(`SELECT GET_LOCK('agrisense:seed', 120)`);
    try {
      if (await tx.existsBy(User, {})) return false;
      const person = (organizationId: number | null, email: string, fullName: string, role: Role) =>
        tx.save(tx.create(User, { organizationId, email, fullName, role, passwordHash }));
      await person(null, 'admin@agrisense.demo', 'Amel Gharbi', Role.PLATFORM_ADMIN);

      for (const [index, seed] of ORGANIZATIONS.entries()) {
        const org = await tx.save(tx.create(Organization, { name: seed.name }));
        await person(org.id, `manager@${seed.domain}`, seed.manager, Role.FARM_MANAGER);
        const operator = await person(org.id, `operator@${seed.domain}`, seed.operator, Role.OPERATOR);
        if (keys[index]) {
          await tx.save(
            tx.create(IngestionKey, {
              organizationId: org.id,
              name: 'Demo gateway',
              prefix: `${keys[index].slice(0, 6)}…`,
              keyHash: sha256(keys[index]),
            }),
          );
        }
        const crops = new Map<string, Crop>();
        for (const [name, variety, moistureMin, moistureMax, rootDepthCm] of seed.crops) {
          crops.set(
            name,
            await tx.save(
              tx.create(Crop, {
                organizationId: org.id,
                name,
                variety,
                moistureMin,
                moistureMax,
                rootDepthCm,
              }),
            ),
          );
        }
        const rules = await seedRules(tx, org.id, seed.dryBelow);
        const devices = await seedFarms(tx, org.id, seed, crops, historyDays);
        await seedPastIncidents(tx, devices, rules, operator, historyDays);
      }
      return true;
    } finally {
      await tx.query(`SELECT RELEASE_LOCK('agrisense:seed')`);
    }
  });
}

async function seedFarms(
  tx: EntityManager,
  organizationId: number,
  seed: OrgSeed,
  crops: Map<string, Crop>,
  days: number,
): Promise<Device[]> {
  const devices: Device[] = [];
  for (const [f, farmSeed] of seed.farms.entries()) {
    const { name, location, lat: latitude, lng: longitude } = farmSeed;
    const farm = await tx.save(tx.create(Farm, { organizationId, name, location, latitude, longitude }));
    for (const [z, zs] of farmSeed.zones.entries()) {
      const crop = crops.get(zs.crop)!;
      const zone = await tx.save(
        tx.create(Zone, {
          organizationId,
          farmId: farm.id,
          cropId: crop.id,
          name: zs.name,
          areaM2: zs.areaM2,
          soilType: zs.soil,
          irrigationEfficiency: zs.efficiency,
          baselineLM2Day: zs.baseline,
        }),
      );
      for (const [metric, code, label] of SENSORS) {
        if (metric === Metric.RESERVOIR_LEVEL && z > 0) continue; // One reservoir per farm.
        const device = await tx.save(
          tx.create(Device, {
            organizationId,
            zoneId: zone.id,
            name: `${label} · ${zs.name}`,
            serial: `${seed.code}-F${f + 1}Z${z + 1}-${code}`,
            metric,
            reportingIntervalSec: 10,
            offlineAfterSec: 45,
          }),
        );
        await seedReadings(tx, device, zone, crop, days);
        devices.push(device);
      }
    }
  }
  return devices;
}

/** One reading every 15 minutes, from the same model as the live simulator. */
async function seedReadings(
  tx: EntityManager,
  device: Device,
  zone: Zone,
  crop: Crop,
  days: number,
): Promise<void> {
  const context = { ...zone, ...crop, metric: device.metric, zoneId: zone.id };
  const random = createRandom(device.id);
  const end = Math.floor((Date.now() - STEP_MS) / STEP_MS) * STEP_MS;
  const rows: unknown[][] = [];
  let value: number | null = null;
  for (let t = end - days * 86_400_000; t <= end; t += STEP_MS) {
    const at = new Date(t);
    value = nextValue(context, SimulationMode.NORMAL, null, at, random);
    rows.push([device.organizationId, device.id, zone.id, device.metric, value, at, at]);
  }
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
    await tx.query(
      'INSERT INTO readings (organization_id, device_id, zone_id, metric, value, recorded_at, received_at) VALUES ?',
      [rows.slice(i, i + INSERT_CHUNK)],
    );
  }
  // Status stays `unknown`: no sensor has contacted this installation yet, and history must not trigger offline alerts.
  await tx.update(Device, device.id, {
    lastReadingValue: value,
    lastReadingAt: new Date(end),
    status: DeviceStatus.UNKNOWN,
  });
}

async function seedRules(tx: EntityManager, organizationId: number, dryBelow: number): Promise<Rule[]> {
  const base = { organizationId, cooldownSec: 300, escalateAfterSec: 900 };
  return tx.save(
    tx.create(Rule, [
      {
        ...base,
        name: 'Low soil moisture',
        metric: Metric.SOIL_MOISTURE,
        condition: C.BELOW,
        thresholdMin: dryBelow,
        severity: Severity.WARNING,
      },
      {
        ...base,
        name: 'Excessive temperature',
        metric: Metric.AIR_TEMPERATURE,
        condition: C.ABOVE,
        thresholdMax: 35,
        severity: Severity.WARNING,
      },
      {
        ...base,
        name: 'Abnormal water flow',
        metric: Metric.WATER_FLOW,
        condition: C.ABOVE,
        thresholdMax: 120,
        severity: Severity.CRITICAL,
        cooldownSec: 180,
        escalateAfterSec: 600,
      },
      {
        ...base,
        name: 'Low reservoir level',
        metric: Metric.RESERVOIR_LEVEL,
        condition: C.BELOW,
        thresholdMin: 25,
        severity: Severity.WARNING,
      },
      {
        ...base,
        name: 'Missing sensor readings',
        metric: null,
        condition: C.NO_DATA,
        noDataAfterSec: 60,
        severity: Severity.WARNING,
        autoResolve: true,
        cooldownSec: 120,
      },
    ]),
  );
}

/** A few closed incidents, so that history, filters and exports have content from the first start. */
async function seedPastIncidents(
  tx: EntityManager,
  devices: Device[],
  rules: Rule[],
  operator: User,
  days: number,
): Promise<void> {
  const samples: [Metric, rule: number, value: number | null, description: string, note: string][] = [
    [
      Metric.SOIL_MOISTURE,
      0,
      12.4,
      'Soil moisture is 12.4 %, below the configured minimum',
      'Clogged dripper line flushed; moisture recovered overnight.',
    ],
    [
      Metric.WATER_FLOW,
      2,
      164.2,
      'Water flow is 164.2 L/min, above the 120 L/min maximum',
      'Burst connector replaced and line pressure tested.',
    ],
    [
      Metric.AIR_TEMPERATURE,
      1,
      37.8,
      'Air temperature is 37.8 °C, above the 35 °C maximum',
      'Sensor had moved into direct sunlight; shield refitted.',
    ],
    [Metric.AIR_HUMIDITY, 4, null, 'No reading received for more than 60 s', 'Battery replaced.'],
  ];
  for (const [i, [metric, ruleIndex, value, description, note]] of samples.entries()) {
    const device = devices.filter((d) => d.metric === metric).at(-1)!;
    const rule = rules[ruleIndex];
    const opened = new Date(Date.now() - Math.max(1, days - 1 - i * 3) * 86_400_000);
    const at = (minutes: number) => new Date(opened.getTime() + minutes * 60_000);
    const incident = await tx.save(
      tx.create(Incident, {
        organizationId: device.organizationId,
        ruleId: rule.id,
        deviceId: device.id,
        zoneId: device.zoneId,
        title: `${rule.name} on ${device.name}`,
        description,
        metric,
        severity: rule.severity,
        status: IncidentStatus.RESOLVED,
        triggerValue: value,
        lastValue: value,
        occurrenceCount: 6 + i * 3,
        openedAt: opened,
        breachSince: opened,
        lastBreachAt: at(12),
        lastNotifiedAt: at(10),
        acknowledgedAt: at(8),
        assigneeId: operator.id,
        resolvedAt: at(55 + i * 20),
        resolutionNote: note,
      }),
    );
    const event = (type: Ev, minutes: number, actorId: number | null, message: string) => ({
      incidentId: incident.id,
      type,
      actorId,
      message,
      createdAt: at(minutes),
    });
    await tx.insert(IncidentEvent, [
      event(Ev.OPENED, 0, null, description),
      event(Ev.ACKNOWLEDGED, 8, operator.id, `Acknowledged by ${operator.fullName}`),
      event(Ev.ASSIGNED, 9, operator.id, `Assigned to ${operator.fullName}`),
      event(Ev.RESOLVED, 55 + i * 20, operator.id, note),
    ]);
  }
}
