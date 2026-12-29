import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Why a submitted reading was refused; lets a manager diagnose a faulty sensor. */
@Entity('ingestion_rejections')
export class IngestionRejection {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id: string;

  @Column({ name: 'organization_id', type: 'int', unsigned: true })
  organizationId: number;

  @Column({ length: 64 })
  serial: string;

  /** Machine-readable reason. @example "VALUE_OUT_OF_RANGE" */
  @Column({ length: 40 })
  reason: string;

  /** @example "150 is outside 0-100 %" */
  @Column({ length: 255 })
  detail: string;

  @Column({ name: 'received_at', type: 'datetime', precision: 3 })
  receivedAt: Date;
}
