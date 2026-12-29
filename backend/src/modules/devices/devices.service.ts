import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { requireOrganization, TenantScope } from '../../common/request-context';
import { TenantCrudService } from '../../common/tenant-crud.service';
import { ZonesService } from '../zones/zones.service';
import { CreateDeviceDto, DeviceQuery, UpdateDeviceDto } from './device.dto';
import { Device } from './device.entity';

@Injectable()
export class DevicesService extends TenantCrudService<Device> {
  constructor(
    @InjectRepository(Device) repo: Repository<Device>,
    private readonly zones: ZonesService,
  ) {
    super(repo, 'Device', ['zone', 'zone.farm']);
  }

  static filters(q: DeviceQuery): object {
    return {
      zoneId: q.zoneId,
      metric: q.metric,
      status: q.status,
      ...(q.farmId ? { zone: { farmId: q.farmId } } : {}),
    };
  }

  override async create(scope: TenantScope, dto: CreateDeviceDto): Promise<Device> {
    this.assertLiveness(dto.reportingIntervalSec, dto.offlineAfterSec);
    await this.assertZone(requireOrganization(scope), dto.zoneId);
    return super.create(scope, dto);
  }

  override async update(scope: TenantScope, id: number, dto: UpdateDeviceDto): Promise<Device> {
    const current = await this.get(scope, id);
    this.assertLiveness(
      dto.reportingIntervalSec ?? current.reportingIntervalSec,
      dto.offlineAfterSec ?? current.offlineAfterSec,
    );
    if (dto.zoneId !== undefined) await this.assertZone(current.organizationId, dto.zoneId);
    return super.update(scope, id, dto);
  }

  private assertLiveness(interval: number, offlineAfter: number): void {
    if (offlineAfter <= interval) {
      throw new UnprocessableEntityException('offlineAfterSec must be greater than reportingIntervalSec');
    }
  }

  private async assertZone(organizationId: number, zoneId: number): Promise<void> {
    if ((await this.zones.get({ organizationId }, zoneId)).archivedAt) {
      throw new UnprocessableEntityException('This zone is archived');
    }
  }
}
