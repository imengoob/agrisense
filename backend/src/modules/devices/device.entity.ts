import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../database/base.entity';
import { DeviceStatus, Metric, SimulationMode } from '../../common/enums';
import { Zone } from '../zones/zone.entity';

/** A virtual sensor. One device measures exactly one metric. */
@Entity('devices')
export class Device extends BaseEntity {
  @Column({ name: 'organization_id', type: 'int', unsigned: true })
  organizationId: number;

  @Column({ name: 'zone_id', type: 'int', unsigned: true })
  zoneId: number;

  /** @example "Soil probe A1" */
  @Column({ length: 120 })
  name: string;

  /** Unique inside an organization. @example "OV-NP-SM-01" */
  @Column({ length: 64 })
  serial: string;

  @Column({ type: 'enum', enum: Metric })
  metric: Metric;

  /** Expected seconds between two readings. */
  @Column({ name: 'reporting_interval_sec', type: 'int', unsigned: true })
  reportingIntervalSec: number;

  /** Silence, in seconds, after which the device is considered offline. */
  @Column({ name: 'offline_after_sec', type: 'int', unsigned: true })
  offlineAfterSec: number;

  /** Disabled devices have their readings rejected and never raise incidents. */
  @Column({ name: 'is_enabled', default: true })
  isEnabled: boolean;

  @Column({ name: 'simulation_mode', type: 'enum', enum: SimulationMode, default: SimulationMode.NORMAL })
  simulationMode: SimulationMode;

  @Column({ type: 'enum', enum: DeviceStatus, default: DeviceStatus.UNKNOWN })
  status: DeviceStatus;

  /** Server time of the last accepted contact, late readings included. */
  @Column({ name: 'last_seen_at', type: 'datetime', precision: 3, nullable: true })
  lastSeenAt: Date | null;

  @Column({ name: 'last_reading_value', type: 'decimal', precision: 10, scale: 3, nullable: true })
  lastReadingValue: number | null;

  /** Measurement time of the newest reading; late readings never move it backwards. */
  @Column({ name: 'last_reading_at', type: 'datetime', precision: 3, nullable: true })
  lastReadingAt: Date | null;

  @Column({ name: 'archived_at', type: 'datetime', precision: 3, nullable: true })
  archivedAt: Date | null;

  @ManyToOne(() => Zone)
  @JoinColumn({ name: 'zone_id' })
  zone?: Zone;
}
