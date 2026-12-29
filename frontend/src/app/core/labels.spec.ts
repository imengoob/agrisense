import { describeRule, duration, headline, moistureState, timeAgo } from './labels';

describe('labels', () => {
  it('judges moisture against the band of the crop, bounds included', () => {
    expect(moistureState(21.9, 22, 34)).toBe('dry');
    expect(moistureState(22, 22, 34)).toBe('optimal');
    expect(moistureState(34.1, 22, 34)).toBe('wet');
    expect(moistureState(null, 22, 34)).toBe('unknown');
    expect(moistureState(25, null, null)).toBe('unknown');
  });

  it('reads rules as sentences', () => {
    const rule = {
      metric: 'soil_moisture',
      condition: 'below',
      thresholdMin: 18,
      thresholdMax: null,
      noDataAfterSec: null,
    } as const;
    expect(describeRule(rule)).toBe('Soil moisture below 18 %');
    expect(describeRule({ ...rule, metric: null, condition: 'no_data', noDataAfterSec: 60 })).toBe(
      'Any sensor silent for 60 s',
    );
  });

  it('sums up the fields in one sentence', () => {
    const zone = (name: string, activeIncidents: number) => ({ name, activeIncidents });
    const devices = { total: 4, offline: 0 };
    expect(headline({ zones: [], devices })).toBe('No zones yet');
    expect(headline({ zones: [zone('A', 0), zone('B', 0)], devices })).toBe('All zones are fine');
    expect(headline({ zones: [zone('A', 0)], devices: { total: 4, offline: 1 } })).toContain('silent');
    expect(headline({ zones: [zone('A', 2), zone('B', 0)], devices })).toBe('A needs attention');
    expect(headline({ zones: [zone('A', 2), zone('B', 1), zone('C', 0)], devices })).toBe(
      '2 of 3 zones need attention',
    );
  });

  it('formats durations and ages', () => {
    expect([90, 300, 7200, null].map(duration)).toEqual(['90 s', '5 min', '2 h', 'Never']);
    expect(timeAgo('2027-01-04T10:00:00Z', Date.parse('2027-01-04T10:20:00Z'))).toBe('20 min ago');
  });
});
