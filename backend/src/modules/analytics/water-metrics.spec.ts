import { csvField, csvRow } from './csv';
import { chooseBucketSec, compareWithBaseline } from './water-metrics';

describe('compareWithBaseline', () => {
  it('compares over the observed time only', () => {
    // Baseline: 5 L/m²/day × 1000 m² × 12 h / 24 = 2,500 L
    expect(
      compareWithBaseline({ areaM2: 1000, baselineLM2Day: 5, measuredLitres: 1800, observedHours: 12 }),
    ).toEqual({
      litresPerM2PerDay: 3.6,
      baselineLitres: 2500,
      estimatedSavingLitres: 700,
      estimatedSavingPct: 28,
    });
  });
  it('reports over-consumption as a negative saving', () => {
    expect(
      compareWithBaseline({ areaM2: 100, baselineLM2Day: 5, measuredLitres: 600, observedHours: 24 })
        .estimatedSavingLitres,
    ).toBe(-100);
  });
  it('claims nothing when no flow was observed', () => {
    expect(
      compareWithBaseline({ areaM2: 100, baselineLM2Day: 5, measuredLitres: 0, observedHours: 0 }),
    ).toMatchObject({
      estimatedSavingLitres: null,
      estimatedSavingPct: null,
    });
  });
});

it('keeps charts readable by widening buckets with the period', () => {
  const to = new Date('2027-01-31T00:00:00Z');
  const from = (days: number) => new Date(to.getTime() - days * 86_400_000);
  expect(chooseBucketSec(from(1 / 24), to)).toBe(60);
  expect(chooseBucketSec(from(7), to)).toBe(3600);
  expect(chooseBucketSec(from(90), to)).toBe(43200);
});

describe('CSV', () => {
  it('quotes separators, quotes and line breaks', () => {
    expect(csvRow(['a,b', 'say "hi"', 3, null])).toBe('"a,b","say ""hi""",3,\r\n');
  });
  it('neutralizes spreadsheet formulas but keeps negative numbers', () => {
    expect(csvField('=HYPERLINK("http://evil")')).toBe(`"'=HYPERLINK(""http://evil"")"`);
    expect(csvField(-4.5)).toBe('-4.5');
  });
});
