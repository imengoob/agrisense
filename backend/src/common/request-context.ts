import {
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { Request } from 'express';
import { Role } from './enums';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  role: Role;
  organizationId: number | null;
}

/** Organization a request may touch. `null` means "all", and is only ever given to platform administrators. */
export interface TenantScope {
  organizationId: number | null;
}

export interface AppRequest extends Request {
  id: string;
  user?: AuthUser;
  scope?: TenantScope;
}

export const ORGANIZATION_HEADER = 'x-organization-id';

/**
 * Derives the tenant scope from the verified user, never from the request body.
 * Platform administrators may narrow their scope with the X-Organization-Id header; for anyone else the
 * header must match their own organization.
 */
export function resolveScope(user: AuthUser, header: string | undefined): TenantScope {
  const requested = header === undefined || header === '' ? null : Number(header);
  if (requested !== null && (!Number.isInteger(requested) || requested <= 0)) {
    throw new BadRequestException(`${ORGANIZATION_HEADER} must be a positive integer`);
  }
  if (user.role === Role.PLATFORM_ADMIN) return { organizationId: requested };
  if (requested !== null && requested !== user.organizationId) {
    throw new ForbiddenException('You do not have access to this organization');
  }
  return { organizationId: user.organizationId };
}

/** Writes need one precise tenant: a platform administrator has to select it first. */
export function requireOrganization(scope: TenantScope): number {
  if (scope.organizationId === null) {
    throw new BadRequestException(`Select an organization with the ${ORGANIZATION_HEADER} header`);
  }
  return scope.organizationId;
}

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AppRequest>().user,
);
export const Scope = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AppRequest>().scope,
);
