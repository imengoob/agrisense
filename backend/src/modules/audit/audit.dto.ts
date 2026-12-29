import { Type } from 'class-transformer';
import { IsDate, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import { PageQuery } from '../../common/dto/page.dto';

export class AuditQuery extends PageQuery {
  /** @example "rule.updated" */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  action?: string;

  /** @example "rule" */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  resourceType?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  actorId?: number;

  /** Inclusive start, ISO 8601. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  /** Inclusive end, ISO 8601. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}
