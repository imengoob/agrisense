import { Column, Entity } from 'typeorm';
import { BaseEntity } from '../../database/base.entity';

/** Tenant boundary: every business row belongs to exactly one organization. */
@Entity('organizations')
export class Organization extends BaseEntity {
  /** @example "Oasis Verte Cooperative" */
  @Column({ length: 120 })
  name: string;

  /** Set when the organization is archived; its users can no longer sign in. */
  @Column({ name: 'archived_at', type: 'datetime', precision: 3, nullable: true })
  archivedAt: Date | null;
}
