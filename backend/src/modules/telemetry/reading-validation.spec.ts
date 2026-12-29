import { Metric } from '../../common/enums';
import { checkReading } from './reading-validation';

const now = new Date('2027-01-04T12:00:00.000Z');
const device = { metric: Metric.SOIL_MOISTURE, isEnabled: true };
const good = { value: 27.4, recordedAt: '2027-01-04T11:59:58.000Z' };

describe('checkReading', () => {
  it('accepts a plausible reading and keeps three decimals', () => {
    expect(checkReading({ ...good, value: 27.45678 }, device, now)).toEqual({
      ok: true,
      value: 27.457,
      recordedAt: new Date(good.recordedAt),
    });
  });
  it('converts any time zone to the same instant', () => {
    expect(checkReading({ ...good, recordedAt: '2027-01-04T12:59:58+01:00' }, device, now)).toMatchObject({
      recordedAt: new Date(good.recordedAt),
    });
  });
  it.each([
    ['UNKNOWN_DEVICE', good, undefined],
    ['DEVICE_DISABLED', good, { ...device, isEnabled: false }],
    ['METRIC_MISMATCH', { ...good, metric: 'water_flow' }, device],
    ['INVALID_VALUE', { ...good, value: '27' }, device],
    ['INVALID_VALUE', { ...good, value: NaN }, device],
    ['VALUE_OUT_OF_RANGE', { ...good, value: 150 }, device],
    ['INVALID_TIMESTAMP', { ...good, recordedAt: '2027-01-04 11:59:58' }, device],
    ['INVALID_TIMESTAMP', { ...good, recordedAt: '2027-13-40T00:00:00Z' }, device],
    ['TIMESTAMP_IN_FUTURE', { ...good, recordedAt: '2027-01-04T12:03:00Z' }, device],
    ['TIMESTAMP_TOO_OLD', { ...good, recordedAt: '2026-12-20T12:00:00Z' }, device],
  ])('refuses with %s', (reason, input, target) => {
    expect(checkReading(input, target, now)).toMatchObject({ ok: false, reason });
  });
});
