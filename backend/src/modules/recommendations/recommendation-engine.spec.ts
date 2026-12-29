import {
  Metric,
  RecommendationPriority as P,
  RecommendationType as T,
  RuleCondition,
} from '../../common/enums';
import { irrigationVolumeL, recommend, ZoneSnapshot } from './recommendation-engine';

const zone = (current: ZoneSnapshot['current'], over: Partial<ZoneSnapshot> = {}): ZoneSnapshot => ({
  areaM2: 1000,
  irrigationEfficiency: 0.8,
  silentSensors: [],
  rules: [],
  crop: { name: 'Tomato', moistureMin: 26, moistureMax: 38, rootDepthCm: 40 },
  current,
  ...over,
});
const moistureRule = {
  name: 'Low soil moisture',
  condition: RuleCondition.BELOW,
  metric: Metric.SOIL_MOISTURE,
  thresholdMin: 18,
  thresholdMax: null,
  noDataAfterSec: null,
};

describe('irrigationVolumeL', () => {
  it('follows the documented formula', () => {
    // (32 - 22) / 100 × 400 mm = 40 mm; 40 mm × 1000 m² / 0.8 = 50,000 L
    expect(irrigationVolumeL(22, 32, 40, 1000, 0.8)).toBe(50_000);
  });
  it('is zero when the target is already reached', () => {
    expect(irrigationVolumeL(35, 32, 40, 1000, 0.8)).toBe(0);
  });
});

describe('recommend', () => {
  it('stays silent for a healthy zone', () => {
    expect(recommend(zone({ soil_moisture: 31, air_temperature: 22, water_flow: 0 }))).toEqual([]);
  });
  it('advises irrigation with a volume, a reason and evidence when the crop is too dry', () => {
    const [r] = recommend(zone({ soil_moisture: 22 }));
    expect(r).toMatchObject({ type: T.IRRIGATE, priority: P.MEDIUM, suggestedVolumeL: 50_000 });
    expect(r.reason).toContain('26 % minimum for tomato');
    expect(r.evidence).toContainEqual({
      label: 'Soil moisture',
      value: 22,
      unit: '%',
      source: 'measurement',
    });
  });
  it('raises the priority when a configured rule is broken, and cites the rule', () => {
    const [r] = recommend(zone({ soil_moisture: 12, air_temperature: 36 }, { rules: [moistureRule] }));
    expect(r.priority).toBe(P.HIGH);
    expect(r.evidence.some((e) => e.source === 'rule' && e.label.includes('Low soil moisture'))).toBe(true);
    expect(r.suggestedAction).toContain('Start now despite the heat');
  });
  it('delays a non-urgent irrigation when the air is hot', () => {
    expect(recommend(zone({ soil_moisture: 24, air_temperature: 33 }))[0].suggestedAction).toContain(
      'evening or early morning',
    );
  });
  it('asks to stop watering a soil that is already wet', () => {
    expect(recommend(zone({ soil_moisture: 44, water_flow: 20 }))[0]).toMatchObject({
      type: T.HOLD_IRRIGATION,
      priority: P.HIGH,
    });
  });
  it('refuses to advise on moisture when no sensor reports it', () => {
    const drafts = recommend(zone({ air_temperature: 25 }, { silentSensors: ['Soil probe A'] }));
    expect(drafts.map((d) => d.type)).toEqual([T.RESTORE_SENSOR]);
    expect(drafts[0].priority).toBe(P.HIGH);
  });
});
