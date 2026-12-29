import { Metric, METRIC_SPECS, RuleCondition, Severity } from '../../common/enums';
import type { Rule } from './rule.entity';

/** Pure decision functions: no database, no clock. Unit tests cover them exhaustively. */

export type RuleShape = Pick<
  Rule,
  'condition' | 'metric' | 'thresholdMin' | 'thresholdMax' | 'noDataAfterSec'
>;

/** Returns a problem description when a rule cannot be evaluated, or null when it is coherent. */
export function findRuleProblem(rule: Partial<RuleShape>): string | null {
  const { condition, metric, thresholdMin: min, thresholdMax: max } = rule;
  if (condition === RuleCondition.NO_DATA) {
    return rule.noDataAfterSec ? null : 'noDataAfterSec is required for a no_data rule';
  }
  if (!metric) return `metric is required for a ${condition} rule`;
  if (condition !== RuleCondition.ABOVE && min == null)
    return `thresholdMin is required for a ${condition} rule`;
  if (condition !== RuleCondition.BELOW && max == null)
    return `thresholdMax is required for a ${condition} rule`;
  if (condition === RuleCondition.OUTSIDE_RANGE && min! >= max!)
    return 'thresholdMin must be lower than thresholdMax';
  const spec = METRIC_SPECS[metric];
  const used =
    condition === RuleCondition.BELOW ? [min!] : condition === RuleCondition.ABOVE ? [max!] : [min!, max!];
  if (used.some((t) => t < spec.min || t > spec.max)) {
    return `Thresholds for ${spec.label.toLowerCase()} must stay between ${spec.min} and ${spec.max} ${spec.unit}`;
  }
  return null;
}

/** Bounds are exclusive: a value equal to the threshold is still normal. */
export function isBreached(rule: RuleShape, value: number): boolean {
  switch (rule.condition) {
    case RuleCondition.BELOW:
      return value < rule.thresholdMin!;
    case RuleCondition.ABOVE:
      return value > rule.thresholdMax!;
    case RuleCondition.OUTSIDE_RANGE:
      return value < rule.thresholdMin! || value > rule.thresholdMax!;
    case RuleCondition.NO_DATA:
      return false; // Evaluated by the monitor from the silence of the device, not from a value.
  }
}

export function appliesTo(
  rule: Pick<Rule, 'organizationId' | 'farmId' | 'zoneId' | 'metric'>,
  target: { organizationId: number; farmId: number; zoneId: number; metric: Metric },
): boolean {
  return (
    rule.organizationId === target.organizationId &&
    (rule.metric === null || rule.metric === target.metric) &&
    (rule.zoneId === null || rule.zoneId === target.zoneId) &&
    (rule.farmId === null || rule.farmId === target.farmId)
  );
}

export function describeBreach(rule: RuleShape, metric: Metric, value: number | null): string {
  if (rule.condition === RuleCondition.NO_DATA)
    return `No reading received for more than ${rule.noDataAfterSec} s`;
  const { label, unit } = METRIC_SPECS[metric];
  const limit =
    rule.condition === RuleCondition.BELOW
      ? `below the ${rule.thresholdMin} ${unit} minimum`
      : rule.condition === RuleCondition.ABOVE
        ? `above the ${rule.thresholdMax} ${unit} maximum`
        : `outside the ${rule.thresholdMin}-${rule.thresholdMax} ${unit} range`;
  return `${label} is ${value} ${unit}, ${limit}`;
}

/** What to do with a breach, given the incident history of the same rule and device. */
export type BreachDecision = 'open' | 'suppress' | 'aggregate' | 'aggregate_and_notify';

export function decideBreach(
  now: Date,
  cooldownSec: number,
  active: { lastNotifiedAt: Date } | null,
  lastResolvedAt: Date | null,
): BreachDecision {
  const elapsed = (since: Date) => (now.getTime() - since.getTime()) / 1000;
  if (active) return elapsed(active.lastNotifiedAt) >= cooldownSec ? 'aggregate_and_notify' : 'aggregate';
  if (lastResolvedAt && elapsed(lastResolvedAt) < cooldownSec) return 'suppress';
  return 'open';
}

export function escalate(severity: Severity): Severity {
  return severity === Severity.INFO ? Severity.WARNING : Severity.CRITICAL;
}
