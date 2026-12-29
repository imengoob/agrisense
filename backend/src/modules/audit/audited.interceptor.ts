import { CallHandler, ExecutionContext, Injectable, NestInterceptor, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { mergeMap, Observable } from 'rxjs';
import { AppRequest } from '../../common/request-context';
import { AuditService, redact } from './audit.service';

const AUDITED = 'audited';

/** Records the call in the audit trail once it has succeeded. */
export const Audited = (action: string, resourceType: string) =>
  SetMetadata(AUDITED, { action, resourceType });

@Injectable()
export class AuditedInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const meta = this.reflector.get<{ action: string; resourceType: string }>(AUDITED, ctx.getHandler());
    if (!meta) return next.handle();
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    return next.handle().pipe(
      mergeMap(async (result: unknown) => {
        const r = (result ?? {}) as { id?: number; organizationId?: number | null };
        await this.audit.record({
          ...meta,
          organizationId: r.organizationId ?? req.scope?.organizationId ?? null,
          actorId: req.user?.id ?? null,
          actorLabel: req.user?.email ?? 'system',
          resourceId: String(r.id ?? req.params.id ?? '') || null,
          details: redact(req.body),
          requestId: String(req.id),
        });
        return result;
      }),
    );
  }
}
