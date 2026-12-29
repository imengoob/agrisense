import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { randomToken, sha256 } from '../../common/crypto';
import { AppRequest, requireOrganization, TenantScope } from '../../common/request-context';
import { CreatedIngestionKeyDto } from './telemetry.dto';
import { IngestionKey } from './ingestion-key.entity';

const USAGE_RESOLUTION_MS = 60_000;

@Injectable()
export class IngestionKeysService {
  constructor(@InjectRepository(IngestionKey) private readonly repo: Repository<IngestionKey>) {}

  list(scope: TenantScope): Promise<IngestionKey[]> {
    return this.repo.find({
      where: { organizationId: requireOrganization(scope) },
      order: { id: 'DESC' },
      take: 100,
    });
  }

  async create(scope: TenantScope, name: string): Promise<CreatedIngestionKeyDto> {
    const key = `ags_${randomToken(30)}`;
    const { id } = await this.repo.save(
      this.repo.create({
        organizationId: requireOrganization(scope),
        name,
        prefix: key.slice(0, 10),
        keyHash: sha256(key),
      }),
    );
    return { ...(await this.repo.findOneByOrFail({ id })), key };
  }

  async revoke(scope: TenantScope, id: number): Promise<IngestionKey> {
    const where = { id, organizationId: requireOrganization(scope) };
    if (!(await this.repo.existsBy(where))) throw new NotFoundException('Ingestion key not found');
    await this.repo.update({ ...where, revokedAt: IsNull() }, { revokedAt: new Date() });
    return this.repo.findOneByOrFail(where);
  }

  /** Resolves the organization that owns a key, or null when the key is unknown, revoked or its tenant archived. */
  async authenticate(key: string): Promise<number | null> {
    const found = await this.repo
      .createQueryBuilder('k')
      .innerJoin('organizations', 'o', 'o.id = k.organization_id AND o.archived_at IS NULL')
      .where('k.key_hash = :hash AND k.revoked_at IS NULL', { hash: sha256(key) })
      .getOne();
    if (!found) return null;
    // Written at most once a minute: exact usage times are not worth one write per batch.
    if (!found.lastUsedAt || Date.now() - found.lastUsedAt.getTime() > USAGE_RESOLUTION_MS) {
      await this.repo.update(found.id, { lastUsedAt: new Date() });
    }
    return found.organizationId;
  }
}

/** Authenticates machines. The key alone determines the tenant, so a gateway can only write to its own. */
@Injectable()
export class IngestionKeyGuard implements CanActivate {
  constructor(private readonly keys: IngestionKeysService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const key = req.headers['x-ingestion-key'];
    const organizationId = typeof key === 'string' && key ? await this.keys.authenticate(key) : null;
    if (organizationId === null) throw new UnauthorizedException('Missing, unknown or revoked ingestion key');
    req.scope = { organizationId };
    return true;
  }
}
