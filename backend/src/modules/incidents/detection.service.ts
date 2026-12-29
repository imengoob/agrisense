import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { IncidentEventType, IncidentStatus, Metric, Severity } from '../../common/enums';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { appliesTo, decideBreach, describeBreach, escalate, isBreached } from '../rules/rule-engine';
import { Rule } from '../rules/rule.entity';
import { RulesService } from '../rules/rules.service';
import { Incident, IncidentEvent } from './incident.entity';

/** What detection needs to know about a sensor and, for threshold rules, its reading. */
export interface Observation {
  organizationId: number;
  farmId: number;
  zoneId: number;
  deviceId: number;
  deviceName: string;
  metric: Metric;
  value: number | null;
}

interface ActiveRow {
  id: number;
  status: IncidentStatus;
  lastNotifiedAt: Date;
  title: string;
  severity: Severity;
}

const isDuplicateKey = (e: unknown) => (e as { code?: string }).code === 'ER_DUP_ENTRY';

/**
 * Turns readings and silences into incidents.
 *
 * Guarantees: one active incident per (rule, device), enforced by the unique `active_key` column; at most
 * one notification per cooldown; no reopening inside the cooldown that follows a resolution.
 */
@Injectable()
export class DetectionService {
  private readonly logger = new Logger(DetectionService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly rules: RulesService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /** Evaluates threshold rules on fresh readings, oldest first. Late readings must not be passed in. */
  async evaluateReadings(organizationId: number, observations: Observation[]): Promise<void> {
    if (observations.length === 0) return;
    const rules = await this.rules.findActive({ organizationId });
    if (rules.length === 0) return;
    // Loaded once: most readings are normal and need no further query.
    const active = await this.loadActiveKeys(rules, observations);

    for (const o of observations) {
      for (const rule of rules) {
        if (!appliesTo(rule, o)) continue;
        const key = `${rule.id}:${o.deviceId}`;
        if (isBreached(rule, o.value!)) {
          if (await this.raise(rule, o)) active.add(key);
        } else if (active.has(key)) {
          // A reading also ends a no_data condition: isBreached() is always false for those rules.
          await this.clear(rule, o);
          active.delete(key);
        }
      }
    }
  }

  /**
   * Records an abnormal condition. Returns true when an incident is active afterwards.
   * `countSuppressed` is false for periodic checks, which would otherwise inflate the counter.
   */
  async raise(rule: Rule, o: Observation, countSuppressed = true, retry = true): Promise<boolean> {
    const now = new Date();
    const active = await this.findActive(rule.id, o.deviceId);
    const previous = active ? null : await this.findLastResolved(rule.id, o.deviceId);
    switch (decideBreach(now, rule.cooldownSec, active, previous?.resolvedAt ?? null)) {
      case 'suppress':
        if (countSuppressed) {
          await this.dataSource.query(
            'UPDATE incidents SET suppressed_count = suppressed_count + 1 WHERE id = ?',
            [previous!.id],
          );
        }
        return false;
      case 'open':
        try {
          await this.open(rule, o, now);
          return true;
        } catch (error) {
          // Another request opened the same incident first: fold this breach into it.
          if (isDuplicateKey(error) && retry) return this.raise(rule, o, countSuppressed, false);
          throw error;
        }
      case 'aggregate':
        await this.aggregate(active!, o, now);
        return true;
      case 'aggregate_and_notify':
        await this.aggregate(active!, o, now);
        await this.remind(active!, rule, o, now);
        return true;
    }
  }

  /** Marks the condition as over, and resolves the incident when the rule asks for it. */
  async clear(rule: Rule, o: Observation): Promise<void> {
    const active = await this.findActive(rule.id, o.deviceId);
    if (!active) return;
    const now = new Date();
    const resolved = rule.autoResolve;
    const note = 'Readings are back to normal; resolved automatically';
    const type = resolved ? IncidentEventType.RESOLVED : IncidentEventType.CONDITION_CLEARED;
    const changed = await this.dataSource.transaction(async (tx) => {
      const result = await tx.query(
        `UPDATE incidents SET condition_cleared_at = ?, latest_value = COALESCE(?, latest_value)
         ${resolved ? `, status = 'resolved', resolved_at = ?, resolution_note = ?` : ''}
         WHERE id = ? AND status <> 'resolved' AND condition_cleared_at IS NULL`,
        [now, o.value, ...(resolved ? [now, note] : []), active.id],
      );
      if (result.affectedRows === 0) return false;
      await tx.insert(IncidentEvent, {
        incidentId: active.id,
        actorId: null,
        createdAt: now,
        type,
        message: resolved ? note : 'Readings are back to normal; waiting for someone to resolve the incident',
      });
      return true;
    });
    if (changed) {
      const status = resolved ? IncidentStatus.RESOLVED : active.status;
      this.notify(o.organizationId, o.zoneId, { ...active, status }, type);
    }
  }

  /** Raises the severity of incidents whose condition has persisted longer than their rule allows. */
  async escalatePersistent(): Promise<number> {
    const rows: (ActiveRow & { organizationId: number; zoneId: number; after: number })[] =
      await this.dataSource.query(
        `SELECT i.id, i.status, i.title, i.severity, i.organization_id AS organizationId, i.zone_id AS zoneId,
              r.escalate_after_sec AS after
       FROM incidents i JOIN rules r ON r.id = i.rule_id
       WHERE i.status <> 'resolved' AND i.escalated_at IS NULL AND i.condition_cleared_at IS NULL
         AND r.is_enabled = 1 AND r.escalate_after_sec IS NOT NULL
         AND i.breach_since <= DATE_SUB(?, INTERVAL r.escalate_after_sec SECOND)`,
        [new Date()],
      );
    for (const row of rows) {
      const severity = escalate(row.severity);
      const changed = await this.dataSource.transaction(async (tx) => {
        const result = await tx.query(
          `UPDATE incidents SET severity = ?, escalated_at = ? WHERE id = ? AND escalated_at IS NULL AND status <> 'resolved'`,
          [severity, new Date(), row.id],
        );
        if (result.affectedRows === 0) return false;
        await tx.insert(IncidentEvent, {
          incidentId: row.id,
          type: IncidentEventType.ESCALATED,
          actorId: null,
          createdAt: new Date(),
          message: `Condition persisted for more than ${row.after} s; severity ${row.severity} → ${severity}`,
        });
        return true;
      });
      if (changed)
        this.notify(row.organizationId, row.zoneId, { ...row, severity }, IncidentEventType.ESCALATED);
    }
    return rows.length;
  }

  private async open(rule: Rule, o: Observation, now: Date): Promise<void> {
    const title = `${rule.name} on ${o.deviceName}`.slice(0, 255);
    const description = describeBreach(rule, o.metric, o.value);
    const id = await this.dataSource.transaction(async (tx) => {
      const inserted = await tx.insert(Incident, {
        organizationId: o.organizationId,
        ruleId: rule.id,
        deviceId: o.deviceId,
        zoneId: o.zoneId,
        title,
        description,
        metric: o.metric,
        severity: rule.severity,
        status: IncidentStatus.OPEN,
        triggerValue: o.value,
        lastValue: o.value,
        openedAt: now,
        breachSince: now,
        lastBreachAt: now,
        lastNotifiedAt: now,
      });
      const incidentId = inserted.identifiers[0].id as number;
      await tx.insert(IncidentEvent, {
        incidentId,
        type: IncidentEventType.OPENED,
        actorId: null,
        message: description,
        createdAt: now,
      });
      return incidentId;
    });
    this.logger.log({ incidentId: id, ruleId: rule.id, deviceId: o.deviceId }, 'Incident opened');
    this.notify(
      o.organizationId,
      o.zoneId,
      { id, status: IncidentStatus.OPEN, title, severity: rule.severity },
      IncidentEventType.OPENED,
    );
  }

  private async aggregate(active: ActiveRow, o: Observation, now: Date): Promise<void> {
    // MySQL evaluates assignments left to right: breach_since must read condition_cleared_at before its reset.
    await this.dataSource.query(
      `UPDATE incidents SET occurrence_count = occurrence_count + 1, latest_value = COALESCE(?, latest_value), last_breach_at = ?,
         breach_since = IF(condition_cleared_at IS NULL, breach_since, ?), condition_cleared_at = NULL
       WHERE id = ? AND status <> 'resolved'`,
      [o.value, now, now, active.id],
    );
  }

  /** One reminder per cooldown while nobody has acknowledged the incident. */
  private async remind(active: ActiveRow, rule: Rule, o: Observation, now: Date): Promise<void> {
    if (active.status !== IncidentStatus.OPEN) return;
    const result = await this.dataSource.query(
      'UPDATE incidents SET last_notified_at = ? WHERE id = ? AND last_notified_at = ?',
      [now, active.id, active.lastNotifiedAt],
    );
    if (result.affectedRows === 0) return;
    await this.dataSource.manager.insert(IncidentEvent, {
      incidentId: active.id,
      type: IncidentEventType.REMINDER,
      actorId: null,
      createdAt: now,
      message: `Still abnormal: ${describeBreach(rule, o.metric, o.value)}`,
    });
    this.notify(o.organizationId, o.zoneId, active, IncidentEventType.REMINDER);
  }

  private notify(
    organizationId: number,
    zoneId: number,
    incident: Pick<ActiveRow, 'id' | 'status' | 'title' | 'severity'>,
    type: IncidentEventType,
  ): void {
    const { id, title, severity, status } = incident;
    this.realtime.emit(organizationId, 'incident', { id, type, title, severity, status, zoneId });
  }

  private async loadActiveKeys(rules: Rule[], observations: Observation[]): Promise<Set<string>> {
    const devices = [...new Set(observations.map((o) => o.deviceId))];
    const keys = rules.flatMap((rule) => devices.map((deviceId) => `${rule.id}:${deviceId}`));
    const rows: { k: string }[] = await this.dataSource.query(
      'SELECT active_key AS k FROM incidents WHERE active_key IN (?)',
      [keys],
    );
    return new Set(rows.map((r) => r.k));
  }

  private async findActive(ruleId: number, deviceId: number): Promise<ActiveRow | null> {
    const [row] = await this.dataSource.query(
      'SELECT id, status, title, severity, last_notified_at AS lastNotifiedAt FROM incidents WHERE active_key = ?',
      [`${ruleId}:${deviceId}`],
    );
    return row ?? null;
  }

  private async findLastResolved(
    ruleId: number,
    deviceId: number,
  ): Promise<{ id: number; resolvedAt: Date } | null> {
    const [row] = await this.dataSource.query(
      `SELECT id, resolved_at AS resolvedAt FROM incidents
       WHERE rule_id = ? AND device_id = ? AND resolved_at IS NOT NULL ORDER BY resolved_at DESC LIMIT 1`,
      [ruleId, deviceId],
    );
    return row ?? null;
  }
}
