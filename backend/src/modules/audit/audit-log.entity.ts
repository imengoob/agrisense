import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Append-only: the API exposes no way to change or delete an entry. */
@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id: string;

  /** Null for platform-level actions, visible to platform administrators only. */
  @Column({ name: 'organization_id', type: 'int', unsigned: true, nullable: true })
  organizationId: number | null;

  @Column({ name: 'actor_id', type: 'int', unsigned: true, nullable: true })
  actorId: number | null;

  /** Copied at write time so the entry stays readable if the account changes. */
  @Column({ name: 'actor_label', length: 190 })
  actorLabel: string;

  /** @example "rule.updated" */
  @Column({ length: 60 })
  action: string;

  /** @example "rule" */
  @Column({ name: 'resource_type', length: 40 })
  resourceType: string;

  @Column({ name: 'resource_id', type: 'varchar', length: 40, nullable: true })
  resourceId: string | null;

  /** Submitted fields with secrets removed. */
  @Column({ type: 'json', nullable: true })
  details: Record<string, unknown> | null;

  @Column({ name: 'request_id', type: 'varchar', length: 64, nullable: true })
  requestId: string | null;

  @Column({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;
}
