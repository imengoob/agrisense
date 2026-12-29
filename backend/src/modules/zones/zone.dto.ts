import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ListQuery } from '../../common/dto/page.dto';
import { SoilType } from './zone.entity';

export class CreateZoneDto {
  /** @example 1 */
  @IsInt()
  farmId: number;

  /** Without a crop, no moisture-based recommendation is produced. @example 1 */
  @IsOptional()
  @IsInt()
  cropId?: number | null;

  /** Unique inside the farm. @example "North parcel" */
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  /** @example 1200 */
  @IsNumber()
  @Min(1)
  @Max(10_000_000)
  areaM2: number;

  @IsEnum(SoilType)
  soilType: SoilType;

  /** Share of delivered water reaching the roots. @example 0.9 */
  @IsNumber()
  @Min(0.3)
  @Max(1)
  irrigationEfficiency: number;

  /** Water used before AgriSense, L/m²/day. Baseline for savings estimates. @example 6.5 */
  @IsNumber()
  @Min(0)
  @Max(100)
  baselineLM2Day: number;
}

export class UpdateZoneDto extends PartialType(CreateZoneDto) {}

export class ZoneQuery extends ListQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  farmId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  cropId?: number;
}
