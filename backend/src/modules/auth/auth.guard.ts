import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Access, ACCESS_KEY } from '../../common/endpoint.decorator';
import { AppRequest, ORGANIZATION_HEADER, resolveScope } from '../../common/request-context';
import { AuditService } from '../audit/audit.service';
import { AuthService } from './auth.service';

/**
 * Global guard: authenticates, checks the role, then fixes the tenant scope of the request.
 * It fails closed: a handler without an @Endpoint declaration is refused.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true; // The WebSocket gateway authenticates its own handshake.
    const access = this.reflector.get<Access | undefined>(ACCESS_KEY, ctx.getHandler());
    if (!access) throw new ForbiddenException('This endpoint declares no access rule');
    // Ingestion endpoints are protected by IngestionKeyGuard on their controller.
    if (access.kind !== 'roles') return true;

    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException('Authentication required');
    const { user } = await this.auth.authenticate(token);
    req.user = user;

    try {
      if (!access.roles.includes(user.role))
        throw new ForbiddenException('Your role does not allow this action');
      req.scope = resolveScope(user, req.headers[ORGANIZATION_HEADER] as string | undefined);
    } catch (error) {
      if (error instanceof ForbiddenException) {
        await this.audit.record({
          organizationId: user.organizationId,
          actorId: user.id,
          actorLabel: user.email,
          action: 'access.denied',
          resourceType: 'endpoint',
          resourceId: null,
          requestId: String(req.id),
          details: { method: req.method, path: req.originalUrl.split('?')[0] },
        });
      }
      throw error;
    }
    return true;
  }
}
