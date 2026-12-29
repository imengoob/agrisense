import { Injectable, Logger, UnauthorizedException, UnprocessableEntityException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as argon2 from 'argon2';
import { randomUUID } from 'crypto';
import { IsNull, LessThan, Repository } from 'typeorm';
import { randomToken, sha256 } from '../../common/crypto';
import { AuthUser } from '../../common/request-context';
import { Env } from '../../config/env';
import { AuditService } from '../audit/audit.service';
import { Organization } from '../organizations/organization.entity';
import { User } from '../users/user.entity';
import { ProfileDto, SessionDto } from './auth.dto';
import { Session } from './session.entity';

const MAX_FAILED_LOGINS = 5;
const LOCK_MS = 15 * 60_000;
/** Two browser tabs may refresh at the same moment; a replay inside this window is not treated as theft. */
const ROTATION_GRACE_MS = 10_000;

export interface IssuedSession {
  body: SessionDto;
  refreshToken: string;
}

export const hashPassword = (password: string) => argon2.hash(password, { type: argon2.argon2id });

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  /** Verified when the account does not exist, so both cases take the same time. */
  private readonly decoyHash = hashPassword(randomToken());

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    @InjectRepository(Organization) private readonly organizations: Repository<Organization>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
    private readonly audit: AuditService,
  ) {}

  async login(email: string, password: string, requestId: string): Promise<IssuedSession> {
    const user = await this.users
      .createQueryBuilder('u')
      .addSelect(['u.passwordHash', 'u.failedLogins', 'u.lockedUntil'])
      .where('u.email = :email', { email: email.trim().toLowerCase() })
      .getOne();
    const valid = await argon2.verify(user?.passwordHash ?? (await this.decoyHash), password);
    const locked = !!user?.lockedUntil && user.lockedUntil > new Date();

    if (
      !user ||
      !valid ||
      locked ||
      !user.isActive ||
      !(await this.organizationIsOpen(user.organizationId))
    ) {
      if (user) await this.registerFailure(user, valid, requestId);
      // One message for every cause: revealing which accounts exist or are locked would help an attacker.
      throw new UnauthorizedException('Invalid credentials or temporarily locked account');
    }
    await this.users.update(user.id, { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() });
    await this.record(user, 'auth.login', requestId);
    return this.issue(user, randomUUID());
  }

  /** Exchanges a refresh token for a new pair. Replaying a rotated token revokes the whole session family. */
  async refresh(token: string | undefined): Promise<IssuedSession> {
    const session = token ? await this.sessions.findOneBy({ tokenHash: sha256(token) }) : null;
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      throw new UnauthorizedException('Session expired, sign in again');
    }
    const rotated = await this.sessions.update(
      { id: session.id, rotatedAt: IsNull() },
      { rotatedAt: new Date() },
    );
    if (rotated.affected === 0) {
      const previous = session.rotatedAt ?? new Date();
      if (Date.now() - previous.getTime() > ROTATION_GRACE_MS) {
        await this.revokeFamily(session.familyId);
        this.logger.warn({ userId: session.userId }, 'Refresh token reuse detected, session family revoked');
        throw new UnauthorizedException('Session expired, sign in again');
      }
    }
    const user = await this.loadActiveUser(session.userId);
    if (!user) throw new UnauthorizedException('Session expired, sign in again');
    return this.issue(user, session.familyId);
  }

  async logout(token: string | undefined): Promise<void> {
    if (!token) return;
    const session = await this.sessions.findOneBy({ tokenHash: sha256(token) });
    if (session) await this.revokeFamily(session.familyId);
  }

  async changePassword(actor: AuthUser, current: string, next: string): Promise<void> {
    const user = await this.users.findOneOrFail({
      where: { id: actor.id },
      select: { id: true, passwordHash: true },
    });
    if (!(await argon2.verify(user.passwordHash, current))) {
      throw new UnprocessableEntityException('The current password is incorrect');
    }
    await this.users.update(actor.id, { passwordHash: await hashPassword(next) });
    await this.revokeAll(actor.id);
  }

  /** Signs every device of a user out, for instance after deactivation or a password change. */
  async revokeAll(userId: number): Promise<void> {
    await this.sessions.update({ userId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  /**
   * Verifies an access token, then reloads the account: a role change, a deactivation or an archived
   * organization takes effect on the next request instead of when the token expires.
   */
  async authenticate(token: string): Promise<{ user: AuthUser; expiresAt: number }> {
    let payload: { sub: number; exp: number };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
    const user = await this.loadActiveUser(payload.sub);
    if (!user) throw new UnauthorizedException('This account is disabled');
    const { id, email, fullName, role, organizationId } = user;
    return { user: { id, email, fullName, role, organizationId }, expiresAt: payload.exp * 1000 };
  }

  async profile(user: AuthUser): Promise<ProfileDto> {
    const organization = user.organizationId
      ? await this.organizations.findOneBy({ id: user.organizationId })
      : null;
    const { id, email, fullName, role, organizationId } = user;
    return { id, email, fullName, role, organizationId, organizationName: organization?.name ?? null };
  }

  async purgeExpired(): Promise<void> {
    await this.sessions.delete({ expiresAt: LessThan(new Date()) });
  }

  private async issue(user: User, familyId: string): Promise<IssuedSession> {
    const refreshToken = randomToken(48);
    const now = Date.now();
    await this.sessions.insert({
      id: randomUUID(),
      familyId,
      userId: user.id,
      tokenHash: sha256(refreshToken),
      createdAt: new Date(now),
      expiresAt: new Date(now + this.config.get('REFRESH_TOKEN_TTL_SEC', { infer: true }) * 1000),
    });
    const expiresIn = this.config.get('ACCESS_TOKEN_TTL_SEC', { infer: true });
    const accessToken = await this.jwt.signAsync({ sub: user.id, jti: randomUUID() }, { expiresIn });
    return { refreshToken, body: { accessToken, expiresIn, user: await this.profile(user) } };
  }

  private async registerFailure(user: User, passwordWasValid: boolean, requestId: string): Promise<void> {
    if (!passwordWasValid) {
      // Atomic increment, so that parallel guesses are all counted.
      await this.users.increment({ id: user.id }, 'failedLogins', 1);
      if (user.failedLogins + 1 >= MAX_FAILED_LOGINS) {
        await this.users.update(user.id, { lockedUntil: new Date(Date.now() + LOCK_MS), failedLogins: 0 });
      }
    }
    await this.record(user, 'auth.login_failed', requestId);
  }

  private record(user: User, action: string, requestId: string) {
    return this.audit.record({
      organizationId: user.organizationId,
      actorId: user.id,
      actorLabel: user.email,
      action,
      resourceType: 'user',
      resourceId: String(user.id),
      details: null,
      requestId,
    });
  }

  private async loadActiveUser(id: number): Promise<User | null> {
    const user = await this.users.findOneBy({ id, isActive: true });
    return user && (await this.organizationIsOpen(user.organizationId)) ? user : null;
  }

  private async organizationIsOpen(id: number | null): Promise<boolean> {
    return id === null || this.organizations.existsBy({ id, archivedAt: IsNull() });
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.sessions.update({ familyId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }
}
