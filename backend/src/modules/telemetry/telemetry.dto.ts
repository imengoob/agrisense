import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDate,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PageQuery } from '../../common/dto/page.dto';
import { DeviceStatus, Metric, SimulationMode } from '../../common/enums';
import { IngestionKey } from './ingestion-key.entity';
import { Reading } from './reading.entity';

export class ReadingInput {
  /** @example "OV-NP-SM-01" */
  serial: string;
  /** Optional cross-check: refused when it differs from the metric of the device. */
  metric?: Metric;
  /** In the unit of the metric. @example 27.4 */
  value: number;
  /** Measurement time, ISO 8601 with a time zone. @example "2027-01-04T08:30:00.000Z" */
  recordedAt: string;
}

export class IngestDto {
  /** 1 to 500 readings. Each one is judged separately. */
  @ApiProperty({ type: [ReadingInput] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsObject({ each: true })
  readings: ReadingInput[];
}

export enum Outcome {
  ACCEPTED = 'accepted',
  LATE = 'late',
  DUPLICATE = 'duplicate',
  REJECTED = 'rejected',
}

export class IngestResultItem {
  /** Position in the submitted array. @example 0 */
  index: number;
  /** @example "OV-NP-SM-01" */
  serial: string;
  outcome: Outcome;
  /** Set for rejected readings. @example "VALUE_OUT_OF_RANGE" */
  reason?: string;
  /** @example "150 is outside 0 to 100 %" */
  detail?: string;
}

export class IngestResultDto {
  /** Stored and evaluated against the rules. @example 23 */
  accepted: number;
  /** Stored for history, but older than the latest reading: does not raise or clear alerts. @example 1 */
  late: number;
  /** Already stored for the same device and time: ignored. @example 0 */
  duplicates: number;
  /** Refused; see the reason of each item. @example 0 */
  rejected: number;
  results: IngestResultItem[];
}

export class GatewayDeviceDto {
  serial: string;
  metric: Metric;
  /** @example "%" */
  unit: string;
  reportingIntervalSec: number;
  simulationMode: SimulationMode;
  status: DeviceStatus;
  zoneId: number;
  areaM2: number;
  /** Optimal moisture band of the crop, used to simulate plausible values. */
  moistureMin: number | null;
  moistureMax: number | null;
  baselineLM2Day: number;
  lastValue: number | null;
}

export class ReadingQuery extends PageQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  deviceId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  zoneId?: number;

  @IsOptional()
  @IsEnum(Metric)
  metric?: Metric;

  /** Recorded at or after, ISO 8601. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  /** Recorded at or before, ISO 8601. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}

export class ReadingDto extends Reading {
  /** @example "Soil probe A1" */
  deviceName: string;
  /** @example "%" */
  unit: string;
}

export class CreateIngestionKeyDto {
  /** @example "Field gateway 1" */
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;
}

export class CreatedIngestionKeyDto extends IngestionKey {
  /** The full key. Shown once, never retrievable afterwards. */
  key: string;
}
