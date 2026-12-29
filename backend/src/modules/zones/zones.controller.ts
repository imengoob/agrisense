import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiPage } from '../../common/dto/page.dto';
import { Endpoint, MANAGERS } from '../../common/endpoint.decorator';
import { Scope, TenantScope } from '../../common/request-context';
import { Audited } from '../audit/audited.interceptor';
import { CreateZoneDto, ZoneQuery, UpdateZoneDto } from './zone.dto';
import { Zone } from './zone.entity';
import { ZonesService } from './zones.service';

@ApiTags('Zones')
@Controller('zones')
export class ZonesController {
  constructor(private readonly zones: ZonesService) {}

  @Get()
  @Endpoint({ summary: 'List zones', errors: [400] })
  @ApiPage(Zone)
  list(@Scope() scope: TenantScope, @Query() query: ZoneQuery) {
    return this.zones.list(scope, query, { farmId: query.farmId, cropId: query.cropId });
  }

  @Get(':id')
  @Endpoint({ summary: 'Get a zone', errors: [404] })
  get(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Zone> {
    return this.zones.get(scope, id);
  }

  @Post()
  @Audited('zone.created', 'zone')
  @Endpoint({ summary: 'Create a zone', roles: MANAGERS, errors: [400, 409, 422] })
  create(@Scope() scope: TenantScope, @Body() dto: CreateZoneDto): Promise<Zone> {
    return this.zones.create(scope, dto);
  }

  @Patch(':id')
  @Audited('zone.updated', 'zone')
  @Endpoint({ summary: 'Update a zone', roles: MANAGERS, errors: [400, 404, 409, 422] })
  update(
    @Scope() scope: TenantScope,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateZoneDto,
  ): Promise<Zone> {
    return this.zones.update(scope, id, dto);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @Audited('zone.archived', 'zone')
  @Endpoint({
    summary: 'Archive a zone',
    description: 'Refused while the zone still has active devices. History is kept.',
    roles: MANAGERS,
    errors: [404, 422],
  })
  archive(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Zone> {
    return this.zones.setArchived(scope, id, true);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Audited('zone.restored', 'zone')
  @Endpoint({ summary: 'Restore an archived zone', roles: MANAGERS, errors: [404] })
  restore(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Zone> {
    return this.zones.setArchived(scope, id, false);
  }
}
