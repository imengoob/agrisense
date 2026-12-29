import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiPage } from '../../common/dto/page.dto';
import { Endpoint, MANAGERS } from '../../common/endpoint.decorator';
import { Scope, TenantScope } from '../../common/request-context';
import { Audited } from '../audit/audited.interceptor';
import { CreateFarmDto, FarmQuery, UpdateFarmDto } from './farm.dto';
import { Farm } from './farm.entity';
import { FarmsService } from './farms.service';

@ApiTags('Farms')
@Controller('farms')
export class FarmsController {
  constructor(private readonly farms: FarmsService) {}

  @Get()
  @Endpoint({ summary: 'List farms', errors: [400] })
  @ApiPage(Farm)
  list(@Scope() scope: TenantScope, @Query() query: FarmQuery) {
    return this.farms.list(scope, query);
  }

  @Get(':id')
  @Endpoint({ summary: 'Get a farm', errors: [404] })
  get(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Farm> {
    return this.farms.get(scope, id);
  }

  @Post()
  @Audited('farm.created', 'farm')
  @Endpoint({ summary: 'Create a farm', roles: MANAGERS, errors: [400, 409, 422] })
  create(@Scope() scope: TenantScope, @Body() dto: CreateFarmDto): Promise<Farm> {
    return this.farms.create(scope, dto);
  }

  @Patch(':id')
  @Audited('farm.updated', 'farm')
  @Endpoint({ summary: 'Update a farm', roles: MANAGERS, errors: [400, 404, 409, 422] })
  update(
    @Scope() scope: TenantScope,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateFarmDto,
  ): Promise<Farm> {
    return this.farms.update(scope, id, dto);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @Audited('farm.archived', 'farm')
  @Endpoint({
    summary: 'Archive a farm',
    description: 'Refused while the farm still has active zones. History is kept.',
    roles: MANAGERS,
    errors: [404, 422],
  })
  archive(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Farm> {
    return this.farms.setArchived(scope, id, true);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Audited('farm.restored', 'farm')
  @Endpoint({ summary: 'Restore an archived farm', roles: MANAGERS, errors: [404] })
  restore(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Farm> {
    return this.farms.setArchived(scope, id, false);
  }
}
