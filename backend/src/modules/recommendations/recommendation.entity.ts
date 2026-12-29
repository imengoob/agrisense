import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../database/base.entity';
import { RecommendationPriority, RecommendationStatus, RecommendationType } from '../../common/enums';
import { Zone } from '../zones/zone.entity';

export interface Evidence {
  label: string;
  value: number | string;
  unit: string;
  /** Where the figure comes from: a measurement, a configured rule, or the crop/zone profile. */
  source: 'measurement' | 'rule' | 'profile';
}

/** Advisory only: AgriSense never actuates irrigation. */
@Entity('recommendations')
export class Recommendation extends BaseEntity {
  @Column({ name: 'organization_id', type: 'int', unsigned: true })
  organizationId: number;

  @Column({ name: 'zone_id', type: 'int', unsigned: true })
  zoneId: number;

  @Column({ type: 'enum', enum: RecommendationType })
  type: RecommendationType;

  @Column({ type: 'enum', enum: RecommendationPriority })
  priority: RecommendationPriority;

  @Column({ length: 190 })
  title: string;

  @Column({ length: 1000 })
  reason: string;

  @Column({ name: 'suggested_action', length: 1000 })
  suggestedAction: string;

  /** Suggested water volume in litres, for irrigate recommendations. This is an estimate. */
  @Column({ name: 'suggested_volume_l', type: 'decimal', precision: 12, scale: 1, nullable: true })
  suggestedVolumeL: number | null;

  /** Measurements, rules and profile values the recommendation was derived from. */
  @Column({ type: 'json' })
  evidence: Evidence[];

  @Column({ type: 'enum', enum: RecommendationStatus, default: RecommendationStatus.ACTIVE })
  status: RecommendationStatus;

  @Column({ name: 'decided_by', type: 'int', unsigned: true, nullable: true })
  decidedBy: number | null;

  @Column({ name: 'decided_at', type: 'datetime', precision: 3, nullable: true })
  decidedAt: Date | null;

  @ManyToOne(() => Zone)
  @JoinColumn({ name: 'zone_id' })
  zone?: Zone;
}
