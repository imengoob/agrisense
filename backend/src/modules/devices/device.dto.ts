import { OmitType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ListQuery } from '../../common/dto/page.dto';
import { DeviceStatus, Metric, SimulationMode } from '../../common/enums';

export class CreateDeviceDto {
  /** @example 1 */
  @IsInt()
  zoneId: number;

  /** @example "Soil probe A1" */
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  /** Letters, digits and dashes; unique inside the organization. @example "OV-NP-SM-01" */
  @IsString()
  @Matches(/^[A-Za-z0-9-]{3,64}$/, { message: 'serial must be 3 to 64 letters, digits or dashes' })
  serial: string;

  /** What the sensor measures. Cannot be changed afterwards: history would become meaningless. */
  @IsEnum(Metric)
  metric: Metric;

  /** Expected seconds between readings. @example 10 */
  @IsInt()
  @Min(1)
  @Max(86400)
  reportingIntervalSec: number;

  /** Silence after which the device is offline; must exceed the reporting interval. @example 45 */
  @IsInt()
  @Min(5)
  @Max(604800)
  offlineAfterSec: number;

  /** Behaviour the simulator applies to this virtual sensor. */
  @IsOptional()
  @IsEnum(SimulationMode)
  simulationMode?: SimulationMode;

  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;
}

export class UpdateDeviceDto extends PartialType(OmitType(CreateDeviceDto, ['metric', 'serial'] as const)) {}

export class DeviceQuery extends ListQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  farmId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  zoneId?: number;

  @IsOptional()
  @IsEnum(Metric)
  metric?: Metric;

  @IsOptional()
  @IsEnum(DeviceStatus)
  status?: DeviceStatus;
}
