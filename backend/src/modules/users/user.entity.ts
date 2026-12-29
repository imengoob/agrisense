import { ApiHideProperty } from '@nestjs/swagger';
import { Column, Entity } from 'typeorm';
import { BaseEntity } from '../../database/base.entity';
import { Role } from '../../common/enums';

@Entity('users')
export class User extends BaseEntity {
  /** Null only for platform administrators (enforced by a CHECK constraint). */
  @Column({ name: 'organization_id', type: 'int', unsigned: true, nullable: true })
  organizationId: number | null;

  @Column({ length: 190 })
  email: string;

  @Column({ name: 'full_name', length: 120 })
  fullName: string;

  @Column({ type: 'enum', enum: Role })
  role: Role;

  @ApiHideProperty()
  @Column({ name: 'password_hash', length: 255, select: false })
  passwordHash: string;

  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  @ApiHideProperty()
  @Column({ name: 'failed_logins', default: 0, select: false })
  failedLogins: number;

  @ApiHideProperty()
  @Column({ name: 'locked_until', type: 'datetime', precision: 3, nullable: true, select: false })
  lockedUntil: Date | null;

  @Column({ name: 'last_login_at', type: 'datetime', precision: 3, nullable: true })
  lastLoginAt: Date | null;
}
