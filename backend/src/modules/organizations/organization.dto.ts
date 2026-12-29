import { IsString, MaxLength, MinLength } from 'class-validator';

export class OrganizationDto {
  /** Unique name. @example "Oasis Verte Cooperative" */
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;
}
