import { Type } from 'class-transformer';
import { IsDate, IsEnum, IsInt, IsOptional } from 'class-validator';
import { Metric, Severity } from '../../common/enums';

export class PeriodQuery {
  /** Start, ISO 8601. Defaults to 7 days before the end. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  /** End, ISO 8601. Defaults to now. A period covers 92 days at most. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  farmId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  zoneId?: number;
}

export class TrendQuery extends PeriodQuery {
  @IsEnum(Metric)
  metric: Metric;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  deviceId?: number;
}

export class ExportReadingsQuery extends PeriodQuery {
  @IsOptional()
  @IsEnum(Metric)
  metric?: Metric;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  deviceId?: number;
}

export class TrendPoint {
  /** Start of the bucket. @example "2027-01-04T08:00:00.000Z" */
  at: string;
  /** @example 27.4 */
  avg: number;
  /** @example 25.1 */
  min: number;
  /** @example 29.8 */
  max: number;
  /** Readings in the bucket. @example 12 */
  count: number;
}

export class TrendDto {
  metric: Metric;
  /** @example "%" */
  unit: string;
  /** @example 3600 */
  bucketSec: number;
  points: TrendPoint[];
}

export class ZoneOverview {
  id: number;
  name: string;
  farmId: number;
  farmName: string;
  cropName: string | null;
  moistureMin: number | null;
  moistureMax: number | null;
  soilMoisture: number | null;
  airTemperature: number | null;
  airHumidity: number | null;
  waterFlow: number | null;
  reservoirLevel: number | null;
  devices: number;
  offlineDevices: number;
  activeIncidents: number;
  worstSeverity: Severity | null;
}

export class OverviewDto {
  farms: number;
  devices: { total: number; online: number; offline: number; unknown: number };
  incidents: { open: number; acknowledged: number; critical: number };
  activeRecommendations: number;
  /** Measured by the flow sensors over the last 24 hours. */
  waterLast24hLitres: number;
  zones: ZoneOverview[];
}

export class ZoneWaterDto {
  zoneId: number;
  zoneName: string;
  farmName: string;
  areaM2: number;
  /** Integrated from flow readings. @example 18420 */
  measuredLitres: number;
  /** Hours covered by flow readings. @example 167.5 */
  observedHours: number;
  /** @example 2.2 */
  litresPerM2PerDay: number | null;
  /** Declared baseline applied to the observed hours. @example 54000 */
  baselineLitres: number;
  /** ESTIMATE, not a measurement: baseline minus measured. Negative when more water was used. @example 35580 */
  estimatedSavingLitres: number | null;
  /** ESTIMATE. @example 65.9 */
  estimatedSavingPct: number | null;
  /** Share of moisture readings inside the optimal band of the crop. @example 91.3 */
  timeInOptimalBandPct: number | null;
}

export class DailyWater {
  /** UTC day. @example "2027-01-04" */
  day: string;
  /** @example 2630 */
  litres: number;
}

export class WaterMethodology {
  baseline: string;
  formula: string;
  units: string;
  assumptions: string[];
}

export class WaterReportDto {
  from: string;
  to: string;
  totals: {
    measuredLitres: number;
    baselineLitres: number;
    estimatedSavingLitres: number;
    estimatedSavingPct: number | null;
  };
  zones: ZoneWaterDto[];
  daily: DailyWater[];
  methodology: WaterMethodology;
}
