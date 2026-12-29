import { PartialType } from '@nestjs/swagger';
import { IsLatitude, IsLongitude, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { ListQuery } from '../../common/dto/page.dto';

export class CreateFarmDto {
  /** Unique inside the organization. @example "Chenini Palm Grove" */
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  /** @example "Chenini, Gabès" */
  @IsString()
  @MinLength(2)
  @MaxLength(190)
  location: string;

  /** @example 33.8815 */
  @IsOptional()
  @IsLatitude()
  latitude?: number | null;

  /** @example 10.0982 */
  @IsOptional()
  @IsLongitude()
  longitude?: number | null;
}

export class UpdateFarmDto extends PartialType(CreateFarmDto) {}
export class FarmQuery extends ListQuery {}
