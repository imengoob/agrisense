import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { requireOrganization, TenantScope } from '../../common/request-context';
import { TenantCrudService } from '../../common/tenant-crud.service';
import { CropsService } from '../crops/crops.service';
import { FarmsService } from '../farms/farms.service';
import { CreateZoneDto, UpdateZoneDto } from './zone.dto';
import { Zone } from './zone.entity';

@Injectable()
export class ZonesService extends TenantCrudService<Zone> {
  constructor(
    @InjectRepository(Zone) repo: Repository<Zone>,
    private readonly farms: FarmsService,
    private readonly crops: CropsService,
  ) {
    super(repo, 'Zone', ['farm', 'crop']);
  }

  override async create(scope: TenantScope, dto: CreateZoneDto): Promise<Zone> {
    await this.assertReferences(requireOrganization(scope), dto);
    return super.create(scope, dto);
  }

  override async update(scope: TenantScope, id: number, dto: UpdateZoneDto): Promise<Zone> {
    const { organizationId } = await this.get(scope, id);
    await this.assertReferences(organizationId, dto);
    return super.update(scope, id, dto);
  }

  override async setArchived(scope: TenantScope, id: number, archived: boolean): Promise<Zone> {
    const zone = await this.get(scope, id);
    if (archived) {
      const [{ active }] = await this.repo.query(
        'SELECT COUNT(*) AS active FROM devices WHERE organization_id = ? AND zone_id = ? AND archived_at IS NULL',
        [zone.organizationId, id],
      );
      if (Number(active) > 0)
        throw new UnprocessableEntityException(
          `Archive or move the ${active} active device(s) of this zone first`,
        );
    }
    return super.setArchived(scope, id, archived);
  }

  /** The referenced farm and crop must be active and belong to the same organization as the zone. */
  private async assertReferences(organizationId: number, dto: UpdateZoneDto): Promise<void> {
    const scope = { organizationId };
    if (dto.farmId !== undefined && (await this.farms.get(scope, dto.farmId)).archivedAt) {
      throw new UnprocessableEntityException('This farm is archived');
    }
    if (dto.cropId && (await this.crops.get(scope, dto.cropId)).archivedAt) {
      throw new UnprocessableEntityException('This crop is archived');
    }
  }
}
