import { Column, Entity } from 'typeorm';
import { BaseEntity } from '../../database/base.entity';
import { Metric, RuleCondition, Severity } from '../../common/enums';

/** Detection rule, stored as data so thresholds change without a deployment. */
@Entity('rules')
export class Rule extends BaseEntity {
  @Column({ name: 'organization_id', type: 'int', unsigned: true })
  organizationId: number;

  /** Limits the rule to one farm; null applies it to the whole organization. */
  @Column({ name: 'farm_id', type: 'int', unsigned: true, nullable: true })
  farmId: number | null;

  /** Limits the rule to one zone; null applies it to every zone of the farm or organization. */
  @Column({ name: 'zone_id', type: 'int', unsigned: true, nullable: true })
  zoneId: number | null;

  /** @example "Low soil moisture" */
  @Column({ length: 120 })
  name: string;

  /** Null only for no_data rules, which then watch every metric. */
  @Column({ type: 'enum', enum: Metric, nullable: true })
  metric: Metric | null;

  @Column({ name: 'rule_condition', type: 'enum', enum: RuleCondition })
  condition: RuleCondition;

  /** Used by below and outside_range. */
  @Column({ name: 'threshold_min', type: 'decimal', precision: 10, scale: 3, nullable: true })
  thresholdMin: number | null;

  /** Used by above and outside_range. */
  @Column({ name: 'threshold_max', type: 'decimal', precision: 10, scale: 3, nullable: true })
  thresholdMax: number | null;

  /** Used by no_data: tolerated silence in seconds. */
  @Column({ name: 'no_data_after_sec', type: 'int', unsigned: true, nullable: true })
  noDataAfterSec: number | null;

  @Column({ type: 'enum', enum: Severity })
  severity: Severity;

  /** Minimum seconds between two notifications, and before a resolved incident may reopen. */
  @Column({ name: 'cooldown_sec', type: 'int', unsigned: true })
  cooldownSec: number;

  /** Raise the severity one level when the condition persists this long; null disables escalation. */
  @Column({ name: 'escalate_after_sec', type: 'int', unsigned: true, nullable: true })
  escalateAfterSec: number | null;

  /** Resolve the incident automatically once readings are back to normal. */
  @Column({ name: 'auto_resolve', default: false })
  autoResolve: boolean;

  @Column({ name: 'is_enabled', default: true })
  isEnabled: boolean;

  @Column({ name: 'archived_at', type: 'datetime', precision: 3, nullable: true })
  archivedAt: Date | null;
}
