import { NotFoundException } from '@nestjs/common';
import { DeepPartial, FindOptionsWhere, IsNull, Raw, Repository } from 'typeorm';
import { likeContains, ListQuery, Page, skipTake, toPage } from './dto/page.dto';
import { requireOrganization, TenantScope } from './request-context';

interface TenantResource {
  id: number;
  organizationId: number;
  name: string;
  archivedAt: Date | null;
}

/**
 * CRUD shared by the tenant-owned catalogue (farms, crops, zones, devices, rules).
 * Every query goes through `tenantWhere`: a row of another organization behaves exactly like a missing one.
 */
export abstract class TenantCrudService<T extends TenantResource> {
  protected constructor(
    protected readonly repo: Repository<T>,
    private readonly label: string,
    private readonly relations: string[] = [],
  ) {}

  protected tenantWhere(scope: TenantScope, extra: object = {}): FindOptionsWhere<T> {
    const tenant = scope.organizationId === null ? {} : { organizationId: scope.organizationId };
    return { ...extra, ...tenant } as unknown as FindOptionsWhere<T>;
  }

  async list(scope: TenantScope, q: ListQuery, filters: object = {}): Promise<Page<T>> {
    const where = this.tenantWhere(scope, {
      ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined)),
      ...(q.includeArchived ? {} : { archivedAt: IsNull() }),
      ...(q.search ? { name: Raw((alias) => `${alias} LIKE :term`, { term: likeContains(q.search) }) } : {}),
    });
    const order = { name: 'ASC', id: 'ASC' } as never;
    return toPage(
      await this.repo.findAndCount({ where, order, relations: this.relations, ...skipTake(q) }),
      q,
    );
  }

  async get(scope: TenantScope, id: number): Promise<T> {
    const row = await this.repo.findOne({
      where: this.tenantWhere(scope, { id }),
      relations: this.relations,
    });
    if (!row) throw new NotFoundException(`${this.label} not found`);
    return row;
  }

  async create(scope: TenantScope, input: DeepPartial<T>): Promise<T> {
    const organizationId = requireOrganization(scope);
    const saved = await this.repo.save(this.repo.create({ ...input, organizationId } as DeepPartial<T>));
    return this.get(scope, saved.id);
  }

  async update(scope: TenantScope, id: number, input: DeepPartial<T>): Promise<T> {
    await this.get(scope, id);
    const changes = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
    if (Object.keys(changes).length > 0)
      await this.repo.update(this.tenantWhere(scope, { id }), changes as never);
    return this.get(scope, id);
  }

  /** Archives instead of deleting, so that history and reports stay complete. */
  async setArchived(scope: TenantScope, id: number, archived: boolean): Promise<T> {
    await this.get(scope, id);
    await this.repo.update(this.tenantWhere(scope, { id }), {
      archivedAt: archived ? new Date() : null,
    } as never);
    return this.get(scope, id);
  }
}
