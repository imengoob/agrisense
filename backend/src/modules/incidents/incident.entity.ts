import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { BaseEntity } from '../../database/base.entity';
import { IncidentEventType, IncidentStatus, Metric, Severity } from '../../common/enums';
import { Device } from '../devices/device.entity';
import { Zone } from '../zones/zone.entity';

/**
 * Aggregates every alert raised by one rule on one device until it is resolved.
 * The generated column `active_key` is unique, so MySQL itself refuses a second active incident.
 */
@Entity('incidents')
export class Incident extends BaseEntity {
  @Column({ name: 'organization_id', type: 'int', unsigned: true })
  organizationId: number;

  @Column({ name: 'rule_id', type: 'int', unsigned: true })
  ruleId: number;

  @Column({ name: 'device_id', type: 'int', unsigned: true })
  deviceId: number;

  @Column({ name: 'zone_id', type: 'int', unsigned: true })
  zoneId: number;

  /** @example "Low soil moisture on Soil probe A1" */
  @Column({ length: 255 })
  title: string;

  /** Human-readable cause captured when the incident opened. */
  @Column({ length: 500 })
  description: string;

  @Column({ type: 'enum', enum: Metric })
  metric: Metric;

  @Column({ type: 'enum', enum: Severity })
  severity: Severity;

  @Column({ type: 'enum', enum: IncidentStatus, default: IncidentStatus.OPEN })
  status: IncidentStatus;

  @Column({ name: 'trigger_value', type: 'decimal', precision: 10, scale: 3, nullable: true })
  triggerValue: number | null;

  @Column({ name: 'latest_value', type: 'decimal', precision: 10, scale: 3, nullable: true })
  lastValue: number | null;

  /** Number of abnormal readings folded into this incident. */
  @Column({ name: 'occurrence_count', type: 'int', unsigned: true, default: 1 })
  occurrenceCount: number;

  /** Abnormal readings ignored after resolution because the cooldown was still running. */
  @Column({ name: 'suppressed_count', type: 'int', unsigned: true, default: 0 })
  suppressedCount: number;

  @Column({ name: 'opened_at', type: 'datetime', precision: 3 })
  openedAt: Date;

  /** Start of the current uninterrupted abnormal period; escalation is measured from here. */
  @Column({ name: 'breach_since', type: 'datetime', precision: 3 })
  breachSince: Date;

  @Column({ name: 'last_breach_at', type: 'datetime', precision: 3 })
  lastBreachAt: Date;

  @Column({ name: 'last_notified_at', type: 'datetime', precision: 3 })
  lastNotifiedAt: Date;

  /** Set while readings are back to normal but nobody resolved the incident yet. */
  @Column({ name: 'condition_cleared_at', type: 'datetime', precision: 3, nullable: true })
  conditionClearedAt: Date | null;

  @Column({ name: 'escalated_at', type: 'datetime', precision: 3, nullable: true })
  escalatedAt: Date | null;

  @Column({ name: 'acknowledged_at', type: 'datetime', precision: 3, nullable: true })
  acknowledgedAt: Date | null;

  @Column({ name: 'assignee_id', type: 'int', unsigned: true, nullable: true })
  assigneeId: number | null;

  @Column({ name: 'resolved_at', type: 'datetime', precision: 3, nullable: true })
  resolvedAt: Date | null;

  @Column({ name: 'resolution_note', type: 'varchar', length: 1000, nullable: true })
  resolutionNote: string | null;

  @ManyToOne(() => Device)
  @JoinColumn({ name: 'device_id' })
  device?: Device;

  @ManyToOne(() => Zone)
  @JoinColumn({ name: 'zone_id' })
  zone?: Zone;
}

/** Append-only history of an incident. A null actor means the system acted. */
@Entity('incident_events')
export class IncidentEvent {
  @PrimaryGeneratedColumn({ unsigned: true })
  id: number;

  @Column({ name: 'incident_id', type: 'int', unsigned: true })
  incidentId: number;

  @Column({ type: 'enum', enum: IncidentEventType })
  type: IncidentEventType;

  @Column({ name: 'actor_id', type: 'int', unsigned: true, nullable: true })
  actorId: number | null;

  @Column({ length: 1000 })
  message: string;

  @Column({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;
}
