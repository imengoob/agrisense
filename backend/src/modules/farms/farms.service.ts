import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantScope } from '../../common/request-context';
import { TenantCrudService } from '../../common/tenant-crud.service';
import { Farm } from './farm.entity';

@Injectable()
export class FarmsService extends TenantCrudService<Farm> {
  constructor(@InjectRepository(Farm) repo: Repository<Farm>) {
    super(repo, 'Farm');
  }

  override async setArchived(scope: TenantScope, id: number, archived: boolean): Promise<Farm> {
    const farm = await this.get(scope, id);
    if (archived) {
      const [{ active }] = await this.repo.query(
        'SELECT COUNT(*) AS active FROM zones WHERE organization_id = ? AND farm_id = ? AND archived_at IS NULL',
        [farm.organizationId, id],
      );
      if (Number(active) > 0)
        throw new UnprocessableEntityException(`Archive the ${active} active zone(s) of this farm first`);
    }
    return super.setArchived(scope, id, archived);
  }
}
