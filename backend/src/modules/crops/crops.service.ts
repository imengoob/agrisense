import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantScope } from '../../common/request-context';
import { TenantCrudService } from '../../common/tenant-crud.service';
import { CreateCropDto, UpdateCropDto } from './crop.dto';
import { Crop } from './crop.entity';

@Injectable()
export class CropsService extends TenantCrudService<Crop> {
  constructor(@InjectRepository(Crop) repo: Repository<Crop>) {
    super(repo, 'Crop');
  }

  override async create(scope: TenantScope, dto: CreateCropDto): Promise<Crop> {
    this.assertBand(dto.moistureMin, dto.moistureMax);
    return super.create(scope, dto);
  }

  override async update(scope: TenantScope, id: number, dto: UpdateCropDto): Promise<Crop> {
    const current = await this.get(scope, id);
    this.assertBand(dto.moistureMin ?? current.moistureMin, dto.moistureMax ?? current.moistureMax);
    return super.update(scope, id, dto);
  }

  private assertBand(min: number, max: number): void {
    if (min >= max) throw new UnprocessableEntityException('moistureMin must be lower than moistureMax');
  }
}
