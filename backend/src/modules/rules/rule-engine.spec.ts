import { Metric, RuleCondition as C, Severity } from '../../common/enums';
import {
  appliesTo,
  decideBreach,
  describeBreach,
  escalate,
  findRuleProblem,
  isBreached,
  RuleShape,
} from './rule-engine';

const rule = (over: Partial<RuleShape>): RuleShape => ({
  condition: C.BELOW,
  metric: Metric.SOIL_MOISTURE,
  thresholdMin: 20,
  thresholdMax: null,
  noDataAfterSec: null,
  ...over,
});
const at = (seconds: number) => new Date(1_800_000_000_000 + seconds * 1000);

describe('isBreached', () => {
  it.each([
    [C.BELOW, 19.99, true],
    [C.BELOW, 20, false],
    [C.ABOVE, 30.01, true],
    [C.ABOVE, 30, false],
    [C.OUTSIDE_RANGE, 19, true],
    [C.OUTSIDE_RANGE, 31, true],
    [C.OUTSIDE_RANGE, 25, false],
    [C.NO_DATA, 0, false],
  ])('%s with value %d gives %s', (condition, value, expected) => {
    expect(isBreached(rule({ condition, thresholdMax: 30 }), value)).toBe(expected);
  });
});

describe('decideBreach', () => {
  const COOLDOWN = 300;
  it('opens an incident when nothing is active and nothing was resolved recently', () => {
    expect(decideBreach(at(0), COOLDOWN, null, null)).toBe('open');
  });
  it('aggregates silently while an incident is active and the cooldown runs', () => {
    expect(decideBreach(at(299), COOLDOWN, { lastNotifiedAt: at(0) }, null)).toBe('aggregate');
  });
  it('notifies again once the cooldown has elapsed', () => {
    expect(decideBreach(at(300), COOLDOWN, { lastNotifiedAt: at(0) }, null)).toBe('aggregate_and_notify');
  });
  it('suppresses a recurrence right after a resolution, then reopens after the cooldown', () => {
    expect(decideBreach(at(299), COOLDOWN, null, at(0))).toBe('suppress');
    expect(decideBreach(at(300), COOLDOWN, null, at(0))).toBe('open');
  });
  it('never suppresses when the cooldown is zero', () => {
    expect(decideBreach(at(0), 0, null, at(0))).toBe('open');
  });
});

describe('findRuleProblem', () => {
  it('accepts coherent rules', () => {
    expect(findRuleProblem(rule({}))).toBeNull();
    expect(findRuleProblem(rule({ condition: C.NO_DATA, metric: null, noDataAfterSec: 60 }))).toBeNull();
  });
  it.each([
    [{ thresholdMin: null }, /thresholdMin is required/],
    [{ metric: null }, /metric is required/],
    [{ condition: C.ABOVE }, /thresholdMax is required/],
    [{ condition: C.OUTSIDE_RANGE, thresholdMin: 40, thresholdMax: 30 }, /lower than/],
    [{ condition: C.NO_DATA }, /noDataAfterSec is required/],
    [{ thresholdMin: 140 }, /between 0 and 100 %/],
  ])('explains what is wrong with %j', (over, message) => {
    expect(findRuleProblem(rule(over))).toMatch(message);
  });
});

describe('appliesTo', () => {
  const target = { organizationId: 1, farmId: 10, zoneId: 100, metric: Metric.SOIL_MOISTURE };
  const scope = { organizationId: 1, farmId: null, zoneId: null, metric: Metric.SOIL_MOISTURE };
  it('matches organization, farm and zone scopes', () => {
    expect(appliesTo(scope, target)).toBe(true);
    expect(appliesTo({ ...scope, farmId: 10 }, target)).toBe(true);
    expect(appliesTo({ ...scope, zoneId: 101 }, target)).toBe(false);
    expect(appliesTo({ ...scope, metric: null }, target)).toBe(true);
  });
  it('never crosses organizations', () => {
    expect(appliesTo({ ...scope, organizationId: 2 }, target)).toBe(false);
  });
});

it('describes a breach with its value, unit and limit', () => {
  expect(describeBreach(rule({}), Metric.SOIL_MOISTURE, 12.4)).toBe(
    'Soil moisture is 12.4 %, below the 20 % minimum',
  );
});

it('escalates one level and stops at critical', () => {
  expect([Severity.INFO, Severity.WARNING, Severity.CRITICAL].map(escalate)).toEqual([
    'warning',
    'critical',
    'critical',
  ]);
});
