import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { Role } from '../../common/enums';

export class LoginDto {
  /** @example "manager@oasis.demo" */
  @IsEmail()
  @MaxLength(190)
  email: string;

  /** @example "your-demo-password" */
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password: string;
}

export class ChangePasswordDto {
  @IsString()
  @MaxLength(128)
  currentPassword: string;

  /** At least 10 characters. @example "a-long-passphrase" */
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  newPassword: string;
}

export class ProfileDto {
  /** @example 2 */
  id: number;
  /** @example "manager@oasis.demo" */
  email: string;
  /** @example "Leila Mansouri" */
  fullName: string;
  role: Role;
  /** Null for platform administrators. @example 1 */
  organizationId: number | null;
  /** @example "Oasis Verte Cooperative" */
  organizationName: string | null;
}

export class SessionDto {
  /** Short-lived JWT to send as `Authorization: Bearer`. The refresh token travels in an HttpOnly cookie. */
  accessToken: string;
  /** Lifetime of the access token in seconds. @example 900 */
  expiresIn: number;
  user: ProfileDto;
}
