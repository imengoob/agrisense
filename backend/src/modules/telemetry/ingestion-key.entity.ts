import { ApiHideProperty } from '@nestjs/swagger';
import { Column, Entity } from 'typeorm';
import { BaseEntity } from '../../database/base.entity';

/** Credential of a field gateway (here: the simulator). Only a SHA-256 digest is stored. */
@Entity('ingestion_keys')
export class IngestionKey extends BaseEntity {
  @Column({ name: 'organization_id', type: 'int', unsigned: true })
  organizationId: number;

  /** @example "Field gateway 1" */
  @Column({ length: 80 })
  name: string;

  /** First characters of the key, to recognize it in the UI. */
  @Column({ length: 16 })
  prefix: string;

  @ApiHideProperty()
  @Column({ name: 'key_hash', type: 'char', length: 64, select: false })
  keyHash: string;

  @Column({ name: 'last_used_at', type: 'datetime', precision: 3, nullable: true })
  lastUsedAt: Date | null;

  @Column({ name: 'revoked_at', type: 'datetime', precision: 3, nullable: true })
  revokedAt: Date | null;
}
