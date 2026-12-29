import { PartialType, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PageQuery } from '../../common/dto/page.dto';
import { Role } from '../../common/enums';

export class CreateUserDto {
  /** @example "new.operator@oasis.demo" */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(190)
  email: string;

  /** @example "Sami Trabelsi" */
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName: string;

  /** Farm managers may only create farm managers and operators of their own organization. */
  @IsEnum(Role)
  role: Role;

  /** Initial password, at least 10 characters. @example "a-long-passphrase" */
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password: string;
}

export class UpdateUserDto extends PartialType(
  PickType(CreateUserDto, ['fullName', 'role', 'password'] as const),
) {
  /** False signs the user out everywhere and blocks further sign-in. */
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UserQuery extends PageQuery {
  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  id?: number;
}

/** Minimal view offered to operators, who need names in order to assign incidents. */
export class ColleagueDto {
  /** @example 3 */
  id: number;
  /** @example "Sami Trabelsi" */
  fullName: string;
  role: Role;
}
