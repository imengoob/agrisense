import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { Page, toPage } from '../../common/dto/page.dto';
import { DeviceStatus, Metric, METRIC_SPECS, SimulationMode } from '../../common/enums';
import { TenantScope } from '../../common/request-context';
import { DetectionService, Observation } from '../incidents/detection.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { checkReading } from './reading-validation';
import {
  GatewayDeviceDto,
  IngestResultDto,
  IngestResultItem,
  Outcome,
  ReadingDto,
  ReadingInput,
  ReadingQuery,
} from './telemetry.dto';

interface DeviceRow {
  id: number;
  name: string;
  serial: string;
  metric: Metric;
  isEnabled: number;
  zoneId: number;
  farmId: number;
  status: DeviceStatus;
  lastReadingAt: Date | null;
}
interface Candidate {
  index: number;
  device: DeviceRow;
  value: number;
  recordedAt: Date;
  isLate: boolean;
}

const MAX_DEADLOCK_RETRIES = 3;

@Injectable()
export class TelemetryService {
  private readonly logger = new Logger(TelemetryService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly detection: DetectionService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /**
   * Ingests one batch: validate, store in one transaction, then detect and broadcast after the commit.
   * Resubmitting a batch is safe: rows already stored are reported as duplicates.
   */
  async ingest(organizationId: number, readings: ReadingInput[]): Promise<IngestResultDto> {
    const now = new Date();
    const results: IngestResultItem[] = readings.map((r, index) => ({
      index,
      serial: String(r.serial ?? '').slice(0, 64),
      outcome: Outcome.REJECTED,
    }));
    const devices = await this.loadDevices(organizationId, [...new Set(results.map((r) => r.serial))]);

    const candidates: Candidate[] = [];
    readings.forEach((reading, index) => {
      const device = devices.get(results[index].serial.toLowerCase());
      const checked = checkReading(reading, device && { ...device, isEnabled: !!device.isEnabled }, now);
      if (checked.ok)
        candidates.push({
          index,
          device: device!,
          value: checked.value,
          recordedAt: checked.recordedAt,
          isLate: false,
        });
      else Object.assign(results[index], { reason: checked.reason, detail: checked.detail });
    });
    // Chronological order lets a batch that spans an outage be evaluated the way it happened.
    candidates.sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());

    const { stored, backOnline } = await this.store(organizationId, candidates, now);
    for (const c of candidates) {
      results[c.index].outcome = !stored.has(c)
        ? Outcome.DUPLICATE
        : c.isLate
          ? Outcome.LATE
          : Outcome.ACCEPTED;
    }
    await this.recordRejections(
      organizationId,
      results.filter((r) => r.outcome === Outcome.REJECTED),
      now,
    );

    const fresh = candidates.filter((c) => stored.has(c) && !c.isLate);
    this.broadcast(organizationId, fresh, backOnline, now);
    await this.detection.evaluateReadings(
      organizationId,
      fresh.map((c): Observation => ({
        organizationId,
        farmId: c.device.farmId,
        zoneId: c.device.zoneId,
        deviceId: c.device.id,
        deviceName: c.device.name,
        metric: c.device.metric,
        value: c.value,
      })),
    );

    const count = (outcome: Outcome) => results.filter((r) => r.outcome === outcome).length;
    return {
      accepted: count(Outcome.ACCEPTED),
      late: count(Outcome.LATE),
      duplicates: count(Outcome.DUPLICATE),
      rejected: count(Outcome.REJECTED),
      results,
    };
  }

  /** Configuration served to gateways; the simulator uses it to discover sensors created in the UI. */
  async gatewayDevices(organizationId: number): Promise<GatewayDeviceDto[]> {
    const rows = await this.dataSource.query(
      `SELECT d.serial, d.metric, d.reporting_interval_sec AS reportingIntervalSec, d.simulation_mode AS simulationMode, d.status,
              d.zone_id AS zoneId, z.area_m2 AS areaM2, z.baseline_l_m2_day AS baselineLM2Day,
              c.moisture_min AS moistureMin, c.moisture_max AS moistureMax, d.last_reading_value AS lastValue
       FROM devices d JOIN zones z ON z.id = d.zone_id LEFT JOIN crops c ON c.id = z.crop_id
       WHERE d.organization_id = ? AND d.archived_at IS NULL AND d.is_enabled = 1 ORDER BY d.id`,
      [organizationId],
    );
    return rows.map((r: GatewayDeviceDto & { simulationMode: SimulationMode }) => ({
      ...r,
      unit: METRIC_SPECS[r.metric].unit,
    }));
  }

  async list(scope: TenantScope, q: ReadingQuery): Promise<Page<ReadingDto>> {
    const { sql, params } = readingFilter(scope, q);
    const [{ total }] = await this.dataSource.query(
      `SELECT COUNT(*) AS total FROM readings r WHERE ${sql}`,
      params,
    );
    const rows: ReadingDto[] = await this.dataSource.query(
      `SELECT r.id, r.organization_id AS organizationId, r.device_id AS deviceId, r.zone_id AS zoneId, r.metric, r.value,
              r.recorded_at AS recordedAt, r.received_at AS receivedAt, r.is_late AS isLate, d.name AS deviceName
       FROM readings r JOIN devices d ON d.id = r.device_id
       WHERE ${sql} ORDER BY r.recorded_at DESC, r.id DESC LIMIT ? OFFSET ?`,
      [...params, q.pageSize, (q.page - 1) * q.pageSize],
    );
    const data = rows.map((r) => ({
      ...r,
      id: String(r.id),
      isLate: !!r.isLate,
      unit: METRIC_SPECS[r.metric].unit,
    }));
    return toPage([data, Number(total)], q);
  }

  private async loadDevices(organizationId: number, serials: string[]): Promise<Map<string, DeviceRow>> {
    const rows: DeviceRow[] = await this.dataSource.query(
      `SELECT d.id, d.name, d.serial, d.metric, d.is_enabled AS isEnabled, d.zone_id AS zoneId, z.farm_id AS farmId,
              d.status, d.last_reading_at AS lastReadingAt
       FROM devices d JOIN zones z ON z.id = d.zone_id
       WHERE d.organization_id = ? AND d.serial IN (?) AND d.archived_at IS NULL`,
      [organizationId, serials],
    );
    return new Map(rows.map((row) => [row.serial.toLowerCase(), row]));
  }

  private async store(organizationId: number, candidates: Candidate[], now: Date) {
    if (candidates.length === 0) return { stored: new Set<Candidate>(), backOnline: [] as DeviceRow[] };
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.dataSource.transaction((tx) => this.storeOnce(tx, organizationId, candidates, now));
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (
          (code !== 'ER_LOCK_DEADLOCK' && code !== 'ER_LOCK_WAIT_TIMEOUT') ||
          attempt >= MAX_DEADLOCK_RETRIES
        )
          throw error;
        this.logger.warn({ attempt, code }, 'Retrying a batch after a lock conflict');
      }
    }
  }

  private async storeOnce(tx: EntityManager, organizationId: number, candidates: Candidate[], now: Date) {
    // Row locks taken in id order: two batches touching the same sensors wait for each other instead of deadlocking.
    const ids = [...new Set(candidates.map((c) => c.device.id))].sort((a, b) => a - b);
    const locked: { id: number; lastReadingAt: Date | null; status: DeviceStatus }[] = await tx.query(
      'SELECT id, last_reading_at AS lastReadingAt, status FROM devices WHERE id IN (?) ORDER BY id FOR UPDATE',
      [ids],
    );
    const newest = new Map(locked.map((d) => [d.id, d.lastReadingAt?.getTime() ?? 0]));
    const before = new Map(newest);
    for (const c of candidates) c.isLate = c.recordedAt.getTime() < before.get(c.device.id)!;

    // INSERT IGNORE plus the unique (device_id, recorded_at) key is the duplicate filter. The batch id read back
    // afterwards tells which rows this very call inserted.
    const batchId = randomUUID();
    await tx.query(
      `INSERT IGNORE INTO readings
         (organization_id, device_id, zone_id, metric, value, recorded_at, received_at, is_late, batch_id) VALUES ?`,
      [
        candidates.map((c) => [
          organizationId,
          c.device.id,
          c.device.zoneId,
          c.device.metric,
          c.value,
          c.recordedAt,
          now,
          c.isLate,
          batchId,
        ]),
      ],
    );
    const inserted: { deviceId: number; recordedAt: Date }[] = await tx.query(
      `SELECT device_id AS deviceId, recorded_at AS recordedAt FROM readings
       WHERE (device_id, recorded_at) IN (?) AND batch_id = ?`,
      [candidates.map((c) => [c.device.id, c.recordedAt]), batchId],
    );
    const pending = new Set(inserted.map((r) => `${r.deviceId}|${r.recordedAt.getTime()}`));
    const stored = new Set<Candidate>();
    // delete() returns false the second time, so a pair repeated inside one batch counts once.
    for (const c of candidates) if (pending.delete(`${c.device.id}|${c.recordedAt.getTime()}`)) stored.add(c);

    const latest = new Map<number, Candidate>();
    for (const c of stored) if (!c.isLate) latest.set(c.device.id, c);
    const seen = new Set([...stored].map((c) => c.device.id));
    for (const id of ids) {
      if (!seen.has(id)) continue;
      const c = latest.get(id);
      await tx.query(
        `UPDATE devices SET status = 'online', last_seen_at = ?, updated_at = updated_at
           ${c ? ', last_reading_value = ?, last_reading_at = ?' : ''} WHERE id = ?`,
        [now, ...(c ? [c.value, c.recordedAt] : []), id],
      );
    }
    const wasOnline = new Set(locked.filter((d) => d.status === DeviceStatus.ONLINE).map((d) => d.id));
    const backOnline = [...new Map([...stored].map((c) => [c.device.id, c.device])).values()].filter(
      (d) => !wasOnline.has(d.id),
    );
    return { stored, backOnline };
  }

  private broadcast(organizationId: number, fresh: Candidate[], backOnline: DeviceRow[], now: Date): void {
    for (const d of backOnline) {
      this.realtime.emit(organizationId, 'device.status', {
        deviceId: d.id,
        zoneId: d.zoneId,
        name: d.name,
        status: DeviceStatus.ONLINE,
        at: now.toISOString(),
      });
    }
    if (fresh.length > 0) {
      this.realtime.emit(
        organizationId,
        'readings',
        fresh.map((c) => ({
          deviceId: c.device.id,
          zoneId: c.device.zoneId,
          metric: c.device.metric,
          value: c.value,
          recordedAt: c.recordedAt.toISOString(),
        })),
      );
    }
  }

  private async recordRejections(
    organizationId: number,
    rejected: IngestResultItem[],
    now: Date,
  ): Promise<void> {
    if (rejected.length === 0) return;
    await this.dataSource.query(
      'INSERT INTO ingestion_rejections (organization_id, serial, reason, detail, received_at) VALUES ?',
      [rejected.map((r) => [organizationId, r.serial, r.reason, (r.detail ?? '').slice(0, 255), now])],
    );
  }
}

/** Shared by the readings list and the CSV export, so that both always return the same rows. */
export function readingFilter(
  scope: TenantScope,
  q: Partial<ReadingQuery>,
): { sql: string; params: unknown[] } {
  const clauses = ['1 = 1'];
  const params: unknown[] = [];
  const add = (clause: string, value: unknown) => {
    if (value === undefined || value === null) return;
    clauses.push(clause);
    params.push(value);
  };
  add('r.organization_id = ?', scope.organizationId);
  add('r.device_id = ?', q.deviceId);
  add('r.zone_id = ?', q.zoneId);
  add('r.metric = ?', q.metric);
  add('r.recorded_at >= ?', q.from);
  add('r.recorded_at <= ?', q.to);
  return { sql: clauses.join(' AND '), params };
}
