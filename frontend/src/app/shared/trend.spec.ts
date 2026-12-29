import { trendChart } from './trend';

it('draws an outage as a gap, not as a line', () => {
  const point = (at: string, avg: number) => ({ at, avg, min: avg - 1, max: avg + 1, count: 3 });
  const chart = trendChart({
    metric: 'soil_moisture',
    unit: '%',
    bucketSec: 3600,
    points: [
      point('2027-01-04T08:00:00Z', 30),
      point('2027-01-04T09:00:00Z', 29),
      point('2027-01-04T15:00:00Z', 25),
    ],
  });
  expect(chart.values).toEqual([30, 29, null, 25]);
  expect(chart.labels).toHaveLength(4);
});
