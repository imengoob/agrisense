import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, FindOptionsWhere, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { Page, skipTake, toPage } from '../../common/dto/page.dto';
import { TenantScope } from '../../common/request-context';
import { AuditLog } from './audit-log.entity';
import { AuditQuery } from './audit.dto';

const SECRET = /password|token|secret|key/i;

/** Removes credentials from a submitted body before it is persisted. */
export function redact(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== 'object') return null;
  return Object.fromEntries(Object.entries(input).map(([k, v]) => [k, SECRET.test(k) ? '[redacted]' : v]));
}

export type AuditEntry = Omit<AuditLog, 'id' | 'createdAt'>;

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(@InjectRepository(AuditLog) private readonly repo: Repository<AuditLog>) {}

  /** Never throws: the action already happened, so a failure is logged loudly rather than reported as an error. */
  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.repo.insert({ ...entry, createdAt: new Date() } as never);
    } catch (error) {
      this.logger.error({ action: entry.action, requestId: entry.requestId }, (error as Error).message);
    }
  }

  async list(scope: TenantScope, q: AuditQuery): Promise<Page<AuditLog>> {
    const where: FindOptionsWhere<AuditLog> = {};
    if (scope.organizationId !== null) where.organizationId = scope.organizationId;
    if (q.action) where.action = q.action;
    if (q.resourceType) where.resourceType = q.resourceType;
    if (q.actorId) where.actorId = q.actorId;
    if (q.from && q.to) where.createdAt = Between(q.from, q.to);
    else if (q.from) where.createdAt = MoreThanOrEqual(q.from);
    else if (q.to) where.createdAt = LessThanOrEqual(q.to);
    return toPage(await this.repo.findAndCount({ where, order: { id: 'DESC' }, ...skipTake(q) }), q);
  }
}
