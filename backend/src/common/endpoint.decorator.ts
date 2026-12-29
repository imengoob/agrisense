import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiSecurity } from '@nestjs/swagger';
import { Role } from './enums';
import { ErrorResponse } from './dto/error.dto';
import { ORGANIZATION_HEADER } from './request-context';

export const ACCESS_KEY = 'access';
export type Access = { kind: 'public' } | { kind: 'ingestion' } | { kind: 'roles'; roles: Role[] };

const ALL = Object.values(Role);
export const MANAGERS = [Role.PLATFORM_ADMIN, Role.FARM_MANAGER];
export const ADMIN_ONLY = [Role.PLATFORM_ADMIN];

const ERRORS: Record<number, string> = {
  400: 'Malformed request or invalid fields',
  401: 'Missing, invalid or expired credentials',
  403: 'Authenticated, but the role or organization does not allow this action',
  404: 'Not found, or it belongs to another organization',
  409: 'Conflicts with the current state or an existing resource',
  422: 'Well-formed, but breaks a business or integrity rule',
  429: 'Rate limit exceeded',
  503: 'A dependency is unavailable',
};

interface EndpointOptions {
  summary: string;
  description?: string;
  /** Roles allowed to call the endpoint. Defaults to every authenticated user. */
  roles?: Role[];
  /** `public` skips authentication, `ingestion` expects an X-Ingestion-Key instead of a user token. */
  access?: 'public' | 'ingestion';
  /** Error statuses specific to the endpoint; 401, 403 and 429 are added when they apply. */
  errors?: number[];
}

/**
 * Declares an endpoint once: the same options drive both the authorization guard and the OpenAPI
 * document, so the published access rules cannot drift from the enforced ones.
 */
export function Endpoint(o: EndpointOptions) {
  const access: Access = o.access ? { kind: o.access } : { kind: 'roles', roles: o.roles ?? ALL };
  const who =
    access.kind === 'public'
      ? 'Public'
      : access.kind === 'ingestion'
        ? 'Ingestion key'
        : access.roles.join(', ');
  const statuses = new Set([...(o.errors ?? []), 429]);
  if (access.kind !== 'public') statuses.add(401);
  if (access.kind === 'roles') statuses.add(403);
  return applyDecorators(
    SetMetadata(ACCESS_KEY, access),
    ApiOperation({
      summary: o.summary,
      description: `${o.description ? `${o.description}\n\n` : ''}**Access:** ${who}`,
    }),
    ...(access.kind === 'roles'
      ? [
          ApiBearerAuth(),
          ApiHeader({
            name: ORGANIZATION_HEADER,
            required: false,
            description: 'Platform administrators only: organization to act on',
          }),
        ]
      : []),
    ...(access.kind === 'ingestion' ? [ApiSecurity('ingestion-key')] : []),
    ...[...statuses]
      .sort()
      .map((status) => ApiResponse({ status, description: ERRORS[status], type: ErrorResponse })),
  );
}
