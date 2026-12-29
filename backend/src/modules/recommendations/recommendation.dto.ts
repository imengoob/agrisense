import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional } from 'class-validator';
import { PageQuery } from '../../common/dto/page.dto';
import { RecommendationPriority, RecommendationStatus } from '../../common/enums';

export class RecommendationQuery extends PageQuery {
  @IsOptional()
  @IsEnum(RecommendationStatus)
  status?: RecommendationStatus;

  @IsOptional()
  @IsEnum(RecommendationPriority)
  priority?: RecommendationPriority;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  zoneId?: number;
}

export class DecideRecommendationDto {
  /** @example "accepted" */
  @IsIn([RecommendationStatus.ACCEPTED, RecommendationStatus.DISMISSED])
  decision: RecommendationStatus.ACCEPTED | RecommendationStatus.DISMISSED;
}
