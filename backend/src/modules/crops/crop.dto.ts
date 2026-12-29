import { PartialType } from '@nestjs/swagger';
import { IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { ListQuery } from '../../common/dto/page.dto';

export class CreateCropDto {
  /** @example "Date palm" */
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;

  /** @example "Deglet Nour" */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  variety?: string | null;

  /** Lower bound of the optimal soil moisture band, %. @example 22 */
  @IsNumber()
  @Min(0)
  @Max(100)
  moistureMin: number;

  /** Upper bound of the optimal soil moisture band, %. Must be above moistureMin. @example 34 */
  @IsNumber()
  @Min(0)
  @Max(100)
  moistureMax: number;

  /** Effective root depth, cm. @example 90 */
  @IsInt()
  @Min(5)
  @Max(300)
  rootDepthCm: number;
}

export class UpdateCropDto extends PartialType(CreateCropDto) {}
export class CropQuery extends ListQuery {}
