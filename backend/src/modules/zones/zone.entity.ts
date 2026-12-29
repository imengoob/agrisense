import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../database/base.entity';
import { Crop } from '../crops/crop.entity';
import { Farm } from '../farms/farm.entity';

export enum SoilType {
  SANDY = 'sandy',
  LOAMY = 'loamy',
  CLAY = 'clay',
  SILTY = 'silty',
}

@Entity('zones')
export class Zone extends BaseEntity {
  @Column({ name: 'organization_id', type: 'int', unsigned: true })
  organizationId: number;

  @Column({ name: 'farm_id', type: 'int', unsigned: true })
  farmId: number;

  @Column({ name: 'crop_id', type: 'int', unsigned: true, nullable: true })
  cropId: number | null;

  /** @example "North parcel" */
  @Column({ length: 120 })
  name: string;

  @Column({ name: 'area_m2', type: 'decimal', precision: 10, scale: 2 })
  areaM2: number;

  @Column({ name: 'soil_type', type: 'enum', enum: SoilType })
  soilType: SoilType;

  /** Fraction of delivered water that reaches the root zone, 0.3 to 1 (drip is about 0.9). */
  @Column({ name: 'irrigation_efficiency', type: 'decimal', precision: 3, scale: 2 })
  irrigationEfficiency: number;

  /** Water the zone used before AgriSense, L/m²/day. Declared by the manager; baseline for savings estimates. */
  @Column({ name: 'baseline_l_m2_day', type: 'decimal', precision: 6, scale: 2 })
  baselineLM2Day: number;

  @Column({ name: 'archived_at', type: 'datetime', precision: 3, nullable: true })
  archivedAt: Date | null;

  @ManyToOne(() => Farm)
  @JoinColumn({ name: 'farm_id' })
  farm?: Farm;

  @ManyToOne(() => Crop)
  @JoinColumn({ name: 'crop_id' })
  crop?: Crop | null;
}
