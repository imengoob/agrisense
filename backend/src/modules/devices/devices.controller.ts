import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiPage } from '../../common/dto/page.dto';
import { Endpoint, MANAGERS } from '../../common/endpoint.decorator';
import { Scope, TenantScope } from '../../common/request-context';
import { Audited } from '../audit/audited.interceptor';
import { CreateDeviceDto, DeviceQuery, UpdateDeviceDto } from './device.dto';
import { Device } from './device.entity';
import { DevicesService } from './devices.service';

@ApiTags('Devices')
@Controller('devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get()
  @Endpoint({ summary: 'List devices', errors: [400] })
  @ApiPage(Device)
  list(@Scope() scope: TenantScope, @Query() query: DeviceQuery) {
    return this.devices.list(scope, query, DevicesService.filters(query));
  }

  @Get(':id')
  @Endpoint({ summary: 'Get a device', errors: [404] })
  get(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Device> {
    return this.devices.get(scope, id);
  }

  @Post()
  @Audited('device.created', 'device')
  @Endpoint({ summary: 'Create a device', roles: MANAGERS, errors: [400, 409, 422] })
  create(@Scope() scope: TenantScope, @Body() dto: CreateDeviceDto): Promise<Device> {
    return this.devices.create(scope, dto);
  }

  @Patch(':id')
  @Audited('device.updated', 'device')
  @Endpoint({ summary: 'Update a device', roles: MANAGERS, errors: [400, 404, 409, 422] })
  update(
    @Scope() scope: TenantScope,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateDeviceDto,
  ): Promise<Device> {
    return this.devices.update(scope, id, dto);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @Audited('device.archived', 'device')
  @Endpoint({
    summary: 'Archive a device',
    description: 'Stops monitoring the device. Its readings are kept.',
    roles: MANAGERS,
    errors: [404, 422],
  })
  archive(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Device> {
    return this.devices.setArchived(scope, id, true);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Audited('device.restored', 'device')
  @Endpoint({ summary: 'Restore an archived device', roles: MANAGERS, errors: [404] })
  restore(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Device> {
    return this.devices.setArchived(scope, id, false);
  }
}
