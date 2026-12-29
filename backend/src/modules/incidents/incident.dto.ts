import { PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PageQuery, QueryBoolean } from '../../common/dto/page.dto';
import { IncidentStatus, Metric, Severity } from '../../common/enums';
import { Incident, IncidentEvent } from './incident.entity';

export class IncidentQuery extends PageQuery {
  @IsOptional()
  @IsEnum(IncidentStatus)
  status?: IncidentStatus;

  /** Only open and acknowledged incidents. */
  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsEnum(Severity)
  severity?: Severity;

  @IsOptional()
  @IsEnum(Metric)
  metric?: Metric;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  zoneId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  deviceId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  assigneeId?: number;

  /** Opened at or after, ISO 8601. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  /** Opened at or before, ISO 8601. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}

export class AssignIncidentDto {
  /** Active user of the same organization. Operators may only assign themselves. @example 3 */
  @IsInt()
  assigneeId: number;
}

export class CommentDto {
  /** @example "Valve checked, pressure is normal." */
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  message: string;
}

export class ResolveIncidentDto {
  /** What was found and done; kept in the history. @example "Drip line unclogged, moisture is rising again." */
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  note: string;
}

export class IncidentEventDto extends PickType(IncidentEvent, [
  'id',
  'type',
  'message',
  'createdAt',
  'actorId',
] as const) {
  /** Null when the system acted. @example "Sami Trabelsi" */
  actorName: string | null;
}

export class IncidentDetailDto extends Incident {
  assigneeName: string | null;
  events: IncidentEventDto[];
}
