import { Column, Entity } from 'typeorm';
import { BaseEntity } from '../../database/base.entity';

/** Agronomic profile used by the recommendation engine. */
@Entity('crops')
export class Crop extends BaseEntity {
  @Column({ name: 'organization_id', type: 'int', unsigned: true })
  organizationId: number;

  /** @example "Date palm" */
  @Column({ length: 80 })
  name: string;

  /** @example "Deglet Nour" */
  @Column({ type: 'varchar', length: 80, nullable: true })
  variety: string | null;

  /** Lower bound of the optimal volumetric soil moisture band, in %. */
  @Column({ name: 'moisture_min', type: 'decimal', precision: 5, scale: 2 })
  moistureMin: number;

  /** Upper bound of the optimal volumetric soil moisture band, in %. */
  @Column({ name: 'moisture_max', type: 'decimal', precision: 5, scale: 2 })
  moistureMax: number;

  /** Effective root depth in cm: how deep an irrigation has to wet the soil. */
  @Column({ name: 'root_depth_cm', type: 'smallint', unsigned: true })
  rootDepthCm: number;

  @Column({ name: 'archived_at', type: 'datetime', precision: 3, nullable: true })
  archivedAt: Date | null;
}
