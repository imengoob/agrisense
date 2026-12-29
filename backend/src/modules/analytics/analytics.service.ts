import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Metric, METRIC_SPECS } from '../../common/enums';
import { TenantScope } from '../../common/request-context';
import { IncidentQuery } from '../incidents/incident.dto';
import { readingFilter } from '../telemetry/telemetry.service';
import {
  ExportReadingsQuery,
  OverviewDto,
  PeriodQuery,
  TrendDto,
  TrendQuery,
  WaterReportDto,
  ZoneOverview,
  ZoneWaterDto,
} from './analytics.dto';
import { csvRow } from './csv';
import { chooseBucketSec, compareWithBaseline, MAX_HOLD_SEC } from './water-metrics';

const DAY_MS = 86_400_000;
const MAX_PERIOD_DAYS = 92;
const EXPORT_PAGE = 2000;
export const EXPORT_MAX_ROWS = 100_000;

interface Period {
  from: Date;
  to: Date;
}

export function resolvePeriod(q: PeriodQuery, now = new Date()): Period {
  const to = q.to ?? now;
  const from = q.from ?? new Date(to.getTime() - 7 * DAY_MS);
  if (from >= to) throw new BadRequestException('from must be before to');
  if (to.getTime() - from.getTime() > MAX_PERIOD_DAYS * DAY_MS) {
    throw new BadRequestException(`The period cannot exceed ${MAX_PERIOD_DAYS} days`);
  }
  return { from, to };
}

/** Read-only reporting. SQL is used directly: window functions and conditional aggregates have no ORM equivalent. */
@Injectable()
export class AnalyticsService {
  constructor(private readonly dataSource: DataSource) {}

  async overview(scope: TenantScope): Promise<OverviewDto> {
    const org = scope.organizationId;
    const tenant = (alias: string) => (org === null ? '1 = 1' : `${alias}.organization_id = ?`);
    const p = org === null ? [] : [org];
    const now = new Date();
    const [[farms], [devices], [incidents], [recommendations], water, zones] = await Promise.all([
      this.dataSource.query(
        `SELECT COUNT(*) AS n FROM farms f WHERE ${tenant('f')} AND f.archived_at IS NULL`,
        p,
      ),
      this.dataSource.query(
        `SELECT COUNT(*) AS total, SUM(status = 'online') AS online, SUM(status = 'offline') AS offline, SUM(status = 'unknown') AS unknown_
         FROM devices d WHERE ${tenant('d')} AND d.archived_at IS NULL AND d.is_enabled = 1`,
        p,
      ),
      this.dataSource.query(
        `SELECT SUM(status = 'open') AS open, SUM(status = 'acknowledged') AS acknowledged, SUM(severity = 'critical') AS critical
         FROM incidents i WHERE ${tenant('i')} AND i.status IN ('open','acknowledged')`,
        p,
      ),
      this.dataSource.query(
        `SELECT COUNT(*) AS n FROM recommendations r WHERE ${tenant('r')} AND r.status = 'active'`,
        p,
      ),
      this.integrateFlow(scope, { from: new Date(now.getTime() - DAY_MS), to: now }, {}),
      this.zoneOverview(org),
    ]);
    const n = (v: unknown) => Number(v ?? 0);
    return {
      farms: n(farms.n),
      devices: {
        total: n(devices.total),
        online: n(devices.online),
        offline: n(devices.offline),
        unknown: n(devices.unknown_),
      },
      incidents: {
        open: n(incidents.open),
        acknowledged: n(incidents.acknowledged),
        critical: n(incidents.critical),
      },
      activeRecommendations: n(recommendations.n),
      waterLast24hLitres: Math.round(water.reduce((sum, r) => sum + r.litres, 0)),
      zones,
    };
  }

  async trend(scope: TenantScope, q: TrendQuery): Promise<TrendDto> {
    const period = resolvePeriod(q);
    const bucketSec = chooseBucketSec(period.from, period.to);
    const { sql, params } = this.filter(scope, q, period);
    // TIMESTAMPDIFF from the epoch, unlike UNIX_TIMESTAMP(), does not depend on the session time zone.
    const rows: { b: number; avg: number; min: number; max: number; count: number }[] =
      await this.dataSource.query(
        `SELECT TIMESTAMPDIFF(SECOND, '1970-01-01', r.recorded_at) DIV ? AS b,
              ROUND(AVG(r.value), 2) AS avg, MIN(r.value) AS min, MAX(r.value) AS max, COUNT(*) AS count
       FROM readings r WHERE ${sql} GROUP BY b ORDER BY b`,
        [bucketSec, ...params],
      );
    return {
      metric: q.metric,
      unit: METRIC_SPECS[q.metric].unit,
      bucketSec,
      points: rows.map(({ b, ...r }) => ({
        at: new Date(Number(b) * bucketSec * 1000).toISOString(),
        ...r,
        count: Number(r.count),
      })),
    };
  }

  async water(scope: TenantScope, q: PeriodQuery): Promise<WaterReportDto> {
    const period = resolvePeriod(q);
    const [zones, flows, bands] = await Promise.all([
      this.zonesInScope(scope, q),
      this.integrateFlow(scope, period, q),
      this.timeInBand(scope, period, q),
    ]);
    const rows: ZoneWaterDto[] = zones
      .map((z) => {
        const own = flows.filter((f) => f.zoneId === z.zoneId);
        const measuredLitres = own.reduce((s, f) => s + f.litres, 0);
        // Several meters on one zone add up in volume, but they observe the same hours.
        const hours = new Map<number, number>();
        for (const f of own) hours.set(f.deviceId, (hours.get(f.deviceId) ?? 0) + f.hours);
        const observedHours = Math.max(0, ...hours.values());
        return {
          ...z,
          measuredLitres: Math.round(measuredLitres),
          observedHours: Math.round(observedHours * 10) / 10,
          ...compareWithBaseline({
            areaM2: z.areaM2,
            baselineLM2Day: z.baselineLM2Day,
            measuredLitres,
            observedHours,
          }),
          timeInOptimalBandPct: bands.get(z.zoneId) ?? null,
        };
      })
      .map(({ baselineLM2Day: _, ...z }: ZoneWaterDto & { baselineLM2Day?: number }) => z);

    const daily = new Map<string, number>();
    for (const f of flows) daily.set(f.day, (daily.get(f.day) ?? 0) + f.litres);
    const measured = rows.reduce((s, z) => s + z.measuredLitres, 0);
    const baseline = rows.reduce((s, z) => s + z.baselineLitres, 0);
    return {
      from: period.from.toISOString(),
      to: period.to.toISOString(),
      totals: {
        measuredLitres: measured,
        baselineLitres: baseline,
        estimatedSavingLitres: baseline - measured,
        estimatedSavingPct: baseline > 0 ? Math.round(((baseline - measured) / baseline) * 1000) / 10 : null,
      },
      zones: rows,
      daily: [...daily]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, litres]) => ({ day, litres: Math.round(litres) })),
      methodology: {
        baseline:
          'Water use before AgriSense, declared per zone by the farm manager in L/m²/day. It is not measured by AgriSense.',
        formula:
          'Estimated saving (L) = baseline (L/m²/day) × area (m²) × observed hours / 24 − measured volume (L)',
        units: 'Volumes in litres, area in m², flow in L/min, days in UTC',
        assumptions: [
          `Each flow reading holds until the next one, for ${MAX_HOLD_SEC / 60} minutes at most; longer gaps count as unobserved time.`,
          'The baseline only covers observed hours, so a sensor outage is never reported as a saving.',
          'Weather, season and crop stage are not corrected for: the figure is an estimate, not a measured saving.',
        ],
      },
    };
  }

  /** Streams readings page by page (keyset on id), so an export never holds the whole result in memory. */
  async *exportReadings(scope: TenantScope, q: ExportReadingsQuery): AsyncGenerator<string> {
    const { sql, params } = this.filter(scope, q, resolvePeriod(q));
    yield csvRow([
      'reading_id',
      'farm',
      'zone',
      'device',
      'serial',
      'metric',
      'value',
      'unit',
      'recorded_at_utc',
      'received_at_utc',
      'late',
    ]);
    let after = 0;
    for (let exported = 0; exported < EXPORT_MAX_ROWS; exported += EXPORT_PAGE) {
      const rows = await this.dataSource.query(
        `SELECT r.id, f.name AS farm, z.name AS zone, d.name AS device, d.serial, r.metric, r.value, r.recorded_at, r.received_at, r.is_late
         FROM readings r JOIN devices d ON d.id = r.device_id JOIN zones z ON z.id = r.zone_id JOIN farms f ON f.id = z.farm_id
         WHERE ${sql} AND r.id > ? ORDER BY r.id LIMIT ${EXPORT_PAGE}`,
        [...params, after],
      );
      let page = '';
      for (const r of rows) {
        page += csvRow([
          Number(r.id),
          r.farm,
          r.zone,
          r.device,
          r.serial,
          r.metric,
          r.value,
          METRIC_SPECS[r.metric as Metric].unit,
          r.recorded_at,
          r.received_at,
          r.is_late ? 'yes' : 'no',
        ]);
      }
      if (page) yield page;
      if (rows.length < EXPORT_PAGE) return;
      after = Number(rows[rows.length - 1].id);
    }
  }

  async *exportIncidents(scope: TenantScope, q: IncidentQuery): AsyncGenerator<string> {
    const clauses = ['1 = 1'];
    const params: unknown[] = [];
    const add = (clause: string, value: unknown) => {
      if (value === undefined || value === null) return;
      clauses.push(clause);
      params.push(value);
    };
    add('i.organization_id = ?', scope.organizationId);
    add('i.status = ?', q.status);
    add('i.severity = ?', q.severity);
    add('i.metric = ?', q.metric);
    add('i.zone_id = ?', q.zoneId);
    add('i.device_id = ?', q.deviceId);
    add('i.assignee_id = ?', q.assigneeId);
    add('i.opened_at >= ?', q.from);
    add('i.opened_at <= ?', q.to);
    if (q.active) clauses.push(`i.status <> 'resolved'`);
    const rows = await this.dataSource.query(
      `SELECT i.*, d.name AS device, z.name AS zone, f.name AS farm, u.full_name AS assignee
       FROM incidents i JOIN devices d ON d.id = i.device_id JOIN zones z ON z.id = i.zone_id JOIN farms f ON f.id = z.farm_id
       LEFT JOIN users u ON u.id = i.assignee_id
       WHERE ${clauses.join(' AND ')} ORDER BY i.opened_at DESC LIMIT 10000`,
      params,
    );
    yield csvRow([
      'incident_id',
      'title',
      'farm',
      'zone',
      'device',
      'metric',
      'severity',
      'status',
      'trigger_value',
      'latest_value',
      'occurrences',
      'suppressed',
      'opened_at_utc',
      'acknowledged_at_utc',
      'escalated_at_utc',
      'resolved_at_utc',
      'assignee',
      'resolution_note',
    ]);
    for (const r of rows) {
      yield csvRow([
        r.id,
        r.title,
        r.farm,
        r.zone,
        r.device,
        r.metric,
        r.severity,
        r.status,
        r.trigger_value,
        r.latest_value,
        r.occurrence_count,
        r.suppressed_count,
        r.opened_at,
        r.acknowledged_at,
        r.escalated_at,
        r.resolved_at,
        r.assignee,
        r.resolution_note,
      ]);
    }
  }

  async *exportWater(scope: TenantScope, q: PeriodQuery): AsyncGenerator<string> {
    const report = await this.water(scope, q);
    yield csvRow([
      'farm',
      'zone',
      'area_m2',
      'measured_litres',
      'observed_hours',
      'litres_per_m2_per_day',
      'declared_baseline_litres',
      'ESTIMATED_saving_litres',
      'ESTIMATED_saving_pct',
      'time_in_optimal_band_pct',
      'from_utc',
      'to_utc',
    ]);
    for (const z of report.zones) {
      yield csvRow([
        z.farmName,
        z.zoneName,
        z.areaM2,
        z.measuredLitres,
        z.observedHours,
        z.litresPerM2PerDay,
        z.baselineLitres,
        z.estimatedSavingLitres,
        z.estimatedSavingPct,
        z.timeInOptimalBandPct,
        report.from,
        report.to,
      ]);
    }
  }

  private filter(scope: TenantScope, q: ExportReadingsQuery, period: Period) {
    const base = readingFilter(scope, {
      zoneId: q.zoneId,
      deviceId: q.deviceId,
      metric: q.metric,
      ...period,
    });
    if (!q.farmId) return base;
    return {
      sql: `${base.sql} AND r.zone_id IN (SELECT id FROM zones WHERE farm_id = ?)`,
      params: [...base.params, q.farmId],
    };
  }

  /**
   * Volume = Σ flow (L/min) × minutes until the next reading of the same meter. LEAD() pairs each reading with
   * its successor; the hold time is capped by MAX_HOLD_SEC.
   */
  private async integrateFlow(scope: TenantScope, period: Period, q: PeriodQuery) {
    const { sql, params } = this.filter(
      scope,
      { ...q, metric: Metric.WATER_FLOW } as ExportReadingsQuery,
      period,
    );
    const rows: { zoneId: number; deviceId: number; day: string; litres: number; hours: number }[] =
      await this.dataSource.query(
        `WITH flow AS (
         SELECT r.zone_id, r.device_id, r.value, r.recorded_at,
                LEAST(TIMESTAMPDIFF(MICROSECOND, r.recorded_at,
                  LEAD(r.recorded_at) OVER (PARTITION BY r.device_id ORDER BY r.recorded_at)) / 1000000, ${MAX_HOLD_SEC}) AS hold_sec
         FROM readings r WHERE ${sql})
       SELECT zone_id AS zoneId, device_id AS deviceId, DATE_FORMAT(recorded_at, '%Y-%m-%d') AS day,
              SUM(value * hold_sec / 60) AS litres, SUM(hold_sec) / 3600 AS hours
       FROM flow WHERE hold_sec IS NOT NULL GROUP BY zone_id, device_id, day`,
        params,
      );
    return rows.map((r) => ({ ...r, litres: Number(r.litres), hours: Number(r.hours) }));
  }

  private async timeInBand(scope: TenantScope, period: Period, q: PeriodQuery): Promise<Map<number, number>> {
    const { sql, params } = this.filter(
      scope,
      { ...q, metric: Metric.SOIL_MOISTURE } as ExportReadingsQuery,
      period,
    );
    const rows: { zoneId: number; pct: number }[] = await this.dataSource.query(
      `SELECT r.zone_id AS zoneId, ROUND(AVG(r.value BETWEEN c.moisture_min AND c.moisture_max) * 100, 1) AS pct
       FROM readings r JOIN zones z ON z.id = r.zone_id JOIN crops c ON c.id = z.crop_id WHERE ${sql} GROUP BY r.zone_id`,
      params,
    );
    return new Map(rows.map((r) => [r.zoneId, Number(r.pct)]));
  }

  private zonesInScope(
    scope: TenantScope,
    q: PeriodQuery,
  ): Promise<
    { zoneId: number; zoneName: string; farmName: string; areaM2: number; baselineLM2Day: number }[]
  > {
    const clauses = ['z.archived_at IS NULL'];
    const params: unknown[] = [];
    for (const [clause, value] of [
      ['z.organization_id = ?', scope.organizationId],
      ['z.farm_id = ?', q.farmId],
      ['z.id = ?', q.zoneId],
    ] as const) {
      if (value === undefined || value === null) continue;
      clauses.push(clause);
      params.push(value);
    }
    return this.dataSource.query(
      `SELECT z.id AS zoneId, z.name AS zoneName, f.name AS farmName, z.area_m2 AS areaM2, z.baseline_l_m2_day AS baselineLM2Day
       FROM zones z JOIN farms f ON f.id = z.farm_id WHERE ${clauses.join(' AND ')} ORDER BY f.name, z.name`,
      params,
    );
  }

  private async zoneOverview(org: number | null): Promise<ZoneOverview[]> {
    // Only online sensors count: a stale value shown as current would mislead the operator.
    const latest = (metric: Metric) =>
      `ROUND(AVG(IF(d.metric = '${metric}' AND d.status = 'online', d.last_reading_value, NULL)), 1)`;
    const rows = await this.dataSource.query(
      `SELECT z.id, z.name, z.farm_id AS farmId, f.name AS farmName, c.name AS cropName, c.moisture_min AS moistureMin, c.moisture_max AS moistureMax,
              ${latest(Metric.SOIL_MOISTURE)} AS soilMoisture, ${latest(Metric.AIR_TEMPERATURE)} AS airTemperature,
              ${latest(Metric.AIR_HUMIDITY)} AS airHumidity, ${latest(Metric.WATER_FLOW)} AS waterFlow, ${latest(Metric.RESERVOIR_LEVEL)} AS reservoirLevel,
              COUNT(d.id) AS devices, COALESCE(SUM(d.status = 'offline'), 0) AS offlineDevices,
              (SELECT COUNT(*) FROM incidents i WHERE i.organization_id = z.organization_id AND i.zone_id = z.id AND i.status <> 'resolved') AS activeIncidents,
              (SELECT MAX(i.severity + 0) FROM incidents i WHERE i.organization_id = z.organization_id AND i.zone_id = z.id AND i.status <> 'resolved') AS worst
       FROM zones z JOIN farms f ON f.id = z.farm_id LEFT JOIN crops c ON c.id = z.crop_id
       LEFT JOIN devices d ON d.zone_id = z.id AND d.archived_at IS NULL AND d.is_enabled = 1
       WHERE z.archived_at IS NULL ${org === null ? '' : 'AND z.organization_id = ?'}
       GROUP BY z.id ORDER BY f.name, z.name`,
      org === null ? [] : [org],
    );
    const severities = [null, 'info', 'warning', 'critical'];
    return rows.map(({ worst, ...r }: Record<string, unknown>) => ({
      ...r,
      devices: Number(r.devices),
      offlineDevices: Number(r.offlineDevices),
      activeIncidents: Number(r.activeIncidents),
      worstSeverity: severities[Number(worst ?? 0)],
    })) as ZoneOverview[];
  }
}
