import { PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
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
import { ListQuery, QueryBoolean } from '../../common/dto/page.dto';
import { Metric, RuleCondition, Severity } from '../../common/enums';

export class CreateRuleDto {
  /** @example "Low soil moisture" */
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  /** Restrict to one farm. Ignored when zoneId is set. */
  @IsOptional()
  @IsInt()
  farmId?: number | null;

  /** Restrict to one zone. */
  @IsOptional()
  @IsInt()
  zoneId?: number | null;

  /** Required except for no_data, where null watches every sensor. */
  @IsOptional()
  @IsEnum(Metric)
  metric?: Metric | null;

  @IsEnum(RuleCondition)
  condition: RuleCondition;

  /** Required by below and outside_range, in the unit of the metric. @example 20 */
  @IsOptional()
  @IsNumber()
  thresholdMin?: number | null;

  /** Required by above and outside_range, in the unit of the metric. */
  @IsOptional()
  @IsNumber()
  thresholdMax?: number | null;

  /** Required by no_data: tolerated silence in seconds. */
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(604800)
  noDataAfterSec?: number | null;

  @IsEnum(Severity)
  severity: Severity;

  /** @example 300 */
  @IsInt()
  @Min(0)
  @Max(604800)
  cooldownSec: number;

  /** @example 900 */
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(604800)
  escalateAfterSec?: number | null;

  @IsOptional()
  @IsBoolean()
  autoResolve?: boolean;

  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;
}

export class UpdateRuleDto extends PartialType(CreateRuleDto) {}

export class RuleQuery extends ListQuery {
  @IsOptional()
  @IsEnum(Metric)
  metric?: Metric;

  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  isEnabled?: boolean;
}
