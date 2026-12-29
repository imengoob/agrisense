import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { withAdvisoryLock } from '../../common/advisory-lock';
import { DeviceStatus, RuleCondition } from '../../common/enums';
import { Env } from '../../config/env';
import { AuthService } from '../auth/auth.service';
import { DetectionService, Observation } from '../incidents/detection.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { appliesTo } from '../rules/rule-engine';
import { RulesService } from '../rules/rules.service';

const PURGE_BATCH = 5000;
/** After a restart or an outage of AgriSense itself, time given to gateways to deliver what they buffered. */
const RECOVERY_GRACE_MS = 60_000;

/** Notices what no request can report: silent sensors, persistent incidents and expired data. */
@Injectable()
export class MonitorService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(MonitorService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private silenceCheckedFrom = Date.now() + RECOVERY_GRACE_MS;

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService<Env, true>,
    private readonly rules: RulesService,
    private readonly detection: DetectionService,
    private readonly realtime: RealtimeGateway,
    private readonly auth: AuthService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return; // Tests call tick() themselves.
    this.timer = setInterval(
      () => void this.safeTick(),
      this.config.get('MONITOR_INTERVAL_SEC', { infer: true }) * 1000,
    );
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** One pass, run by a single replica at a time. */
  async tick(checkSilence = true): Promise<void> {
    await withAdvisoryLock(this.dataSource, 'monitor', async () => {
      if (checkSilence) {
        await this.markSilentDevices();
        await this.raiseMissingData();
      }
      await this.detection.escalatePersistent();
    });
  }

  /** A failed pass is logged and retried at the next interval; a database outage must not stop monitoring for good. */
  private async safeTick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      // Silence observed while the platform itself was down says nothing about the sensors.
      await this.tick(Date.now() >= this.silenceCheckedFrom);
    } catch (error) {
      this.silenceCheckedFrom = Date.now() + RECOVERY_GRACE_MS;
      this.logger.error(
        { errorCode: (error as { code?: string }).code },
        `Monitor pass failed: ${(error as Error).message}`,
      );
    } finally {
      this.running = false;
    }
  }

  private async markSilentDevices(): Promise<void> {
    const now = new Date();
    const silent: { id: number; zoneId: number; name: string; organizationId: number }[] =
      await this.dataSource.query(
        `SELECT id, zone_id AS zoneId, name, organization_id AS organizationId FROM devices
       WHERE status = 'online' AND archived_at IS NULL AND is_enabled = 1
         AND last_seen_at < DATE_SUB(?, INTERVAL offline_after_sec SECOND)`,
        [now],
      );
    for (const device of silent) {
      // Rechecks the silence: a reading may have arrived since the SELECT.
      const result = await this.dataSource.query(
        `UPDATE devices SET status = 'offline' WHERE id = ? AND status = 'online'
           AND last_seen_at < DATE_SUB(?, INTERVAL offline_after_sec SECOND)`,
        [device.id, now],
      );
      if (result.affectedRows === 0) continue;
      this.realtime.emit(device.organizationId, 'device.status', {
        deviceId: device.id,
        zoneId: device.zoneId,
        name: device.name,
        status: DeviceStatus.OFFLINE,
        at: now.toISOString(),
      });
    }
  }

  /** Opens an incident for each silent sensor watched by a no_data rule and not covered by one already. */
  private async raiseMissingData(): Promise<void> {
    const rules = await this.rules.findActive({ condition: RuleCondition.NO_DATA });
    for (const rule of rules) {
      const silent: Observation[] = await this.dataSource.query(
        `SELECT d.organization_id AS organizationId, z.farm_id AS farmId, d.zone_id AS zoneId, d.id AS deviceId,
                d.name AS deviceName, d.metric, NULL AS value
         FROM devices d
         JOIN zones z ON z.id = d.zone_id
         LEFT JOIN incidents i ON i.active_key = CONCAT(?, ':', d.id)
         WHERE d.organization_id = ? AND d.archived_at IS NULL AND d.is_enabled = 1 AND i.id IS NULL
           AND d.last_seen_at < DATE_SUB(?, INTERVAL ? SECOND)`,
        [rule.id, rule.organizationId, new Date(), rule.noDataAfterSec],
      );
      for (const o of silent) if (appliesTo(rule, o)) await this.detection.raise(rule, o, false);
    }
  }

  /** Applies the retention policy in small batches, to keep locks short. */
  @Cron('17 3 * * *')
  async purge(): Promise<void> {
    const days = this.config.get('READINGS_RETENTION_DAYS', { infer: true });
    await withAdvisoryLock(this.dataSource, 'purge', async () => {
      for (const [table, column] of [
        ['readings', 'recorded_at'],
        ['ingestion_rejections', 'received_at'],
      ]) {
        let affected: number;
        do {
          ({ affectedRows: affected } = await this.dataSource.query(
            `DELETE FROM ${table} WHERE ${column} < DATE_SUB(?, INTERVAL ? DAY) ORDER BY ${column} LIMIT ${PURGE_BATCH}`,
            [new Date(), days],
          ));
        } while (affected === PURGE_BATCH);
      }
      await this.auth.purgeExpired();
    });
  }
}
