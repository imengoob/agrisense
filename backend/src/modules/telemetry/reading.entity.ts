import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { Metric } from '../../common/enums';

/** Immutable measurement. (device_id, recorded_at) is unique: that constraint is the duplicate filter. */
@Entity('readings')
export class Reading {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id: string;

  @Column({ name: 'organization_id', type: 'int', unsigned: true })
  organizationId: number;

  @Column({ name: 'device_id', type: 'int', unsigned: true })
  deviceId: number;

  /** Zone of the device when the reading was taken: moving a device does not rewrite history. */
  @Column({ name: 'zone_id', type: 'int', unsigned: true })
  zoneId: number;

  @Column({ type: 'enum', enum: Metric })
  metric: Metric;

  @Column({ type: 'decimal', precision: 10, scale: 3 })
  value: number;

  @Column({ name: 'recorded_at', type: 'datetime', precision: 3 })
  recordedAt: Date;

  @Column({ name: 'received_at', type: 'datetime', precision: 3 })
  receivedAt: Date;

  /** True when a newer reading of the same device was already stored. */
  @Column({ name: 'is_late', default: false })
  isLate: boolean;
}
