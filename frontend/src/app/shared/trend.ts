import { METRICS } from '../core/labels';
import type { Trend } from '../core/models';
import type { ChartData } from './chart';

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const HOUR = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** Adapts an API trend to the chart. Missing intervals become gaps, so that an outage is not drawn as a straight line. */
export function trendChart(t: Trend): ChartData {
  const labels: string[] = [];
  const values: (number | null)[] = [];
  const low: (number | null)[] = [];
  const high: (number | null)[] = [];
  const step = t.bucketSec * 1000;
  const format = t.bucketSec >= 86_400 ? DAY : HOUR;
  let expected: number | null = null;
  for (const p of t.points) {
    const at = new Date(p.at).getTime();
    if (expected !== null && at > expected) {
      labels.push(format.format(expected));
      for (const series of [values, low, high]) series.push(null);
    }
    labels.push(format.format(at));
    values.push(p.avg);
    low.push(p.min);
    high.push(p.max);
    expected = at + step;
  }
  return { labels, values, low, high, unit: t.unit, name: METRICS[t.metric].label };
}
