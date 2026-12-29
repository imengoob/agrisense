import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiPage } from '../../common/dto/page.dto';
import { Endpoint, MANAGERS } from '../../common/endpoint.decorator';
import { Scope, TenantScope } from '../../common/request-context';
import { Audited } from '../audit/audited.interceptor';
import { CreateCropDto, CropQuery, UpdateCropDto } from './crop.dto';
import { Crop } from './crop.entity';
import { CropsService } from './crops.service';

@ApiTags('Crops')
@Controller('crops')
export class CropsController {
  constructor(private readonly crops: CropsService) {}

  @Get()
  @Endpoint({ summary: 'List crops', errors: [400] })
  @ApiPage(Crop)
  list(@Scope() scope: TenantScope, @Query() query: CropQuery) {
    return this.crops.list(scope, query);
  }

  @Get(':id')
  @Endpoint({ summary: 'Get a crop', errors: [404] })
  get(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Crop> {
    return this.crops.get(scope, id);
  }

  @Post()
  @Audited('crop.created', 'crop')
  @Endpoint({ summary: 'Create a crop', roles: MANAGERS, errors: [400, 409, 422] })
  create(@Scope() scope: TenantScope, @Body() dto: CreateCropDto): Promise<Crop> {
    return this.crops.create(scope, dto);
  }

  @Patch(':id')
  @Audited('crop.updated', 'crop')
  @Endpoint({ summary: 'Update a crop', roles: MANAGERS, errors: [400, 404, 409, 422] })
  update(
    @Scope() scope: TenantScope,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCropDto,
  ): Promise<Crop> {
    return this.crops.update(scope, id, dto);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @Audited('crop.archived', 'crop')
  @Endpoint({
    summary: 'Archive a crop',
    description: 'Zones already using the crop keep it.',
    roles: MANAGERS,
    errors: [404, 422],
  })
  archive(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Crop> {
    return this.crops.setArchived(scope, id, true);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Audited('crop.restored', 'crop')
  @Endpoint({ summary: 'Restore an archived crop', roles: MANAGERS, errors: [404] })
  restore(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Crop> {
    return this.crops.setArchived(scope, id, false);
  }
}
