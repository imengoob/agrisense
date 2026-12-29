import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { Throttle } from '@nestjs/throttler';
import { Repository } from 'typeorm';
import { ApiPage, PageQuery, skipTake, toPage } from '../../common/dto/page.dto';
import { Endpoint, MANAGERS } from '../../common/endpoint.decorator';
import { Scope, TenantScope } from '../../common/request-context';
import { Audited } from '../audit/audited.interceptor';
import { IngestionKey } from './ingestion-key.entity';
import { IngestionKeyGuard, IngestionKeysService } from './ingestion-keys.service';
import { IngestionRejection } from './rejection.entity';
import {
  CreatedIngestionKeyDto,
  CreateIngestionKeyDto,
  GatewayDeviceDto,
  IngestDto,
  IngestResultDto,
  ReadingDto,
  ReadingQuery,
} from './telemetry.dto';
import { TelemetryService } from './telemetry.service';

const ingestLimit = () => Number(process.env.INGEST_RATE_LIMIT_PER_MINUTE || 1200);

@ApiTags('Telemetry')
@Controller('telemetry')
export class TelemetryController {
  constructor(
    private readonly telemetry: TelemetryService,
    @InjectRepository(IngestionRejection) private readonly rejections: Repository<IngestionRejection>,
  ) {}

  @Post('readings')
  @HttpCode(200)
  @UseGuards(IngestionKeyGuard)
  @Throttle({ default: { limit: ingestLimit, ttl: 60_000 } })
  @Endpoint({
    summary: 'Submit a batch of readings',
    description:
      'Always answers 200 when the batch itself is well-formed; the outcome of each reading is in `results`. Duplicates (same device and time) are ignored, out-of-order readings are stored as late and never raise or clear alerts, invalid ones are refused with a reason. Retrying a batch is safe.',
    access: 'ingestion',
    errors: [400, 503],
  })
  ingest(@Scope() scope: TenantScope, @Body() dto: IngestDto): Promise<IngestResultDto> {
    return this.telemetry.ingest(scope.organizationId!, dto.readings);
  }

  @Get('gateway/devices')
  @UseGuards(IngestionKeyGuard)
  @Throttle({ default: { limit: ingestLimit, ttl: 60_000 } })
  @Endpoint({
    summary: 'List the devices a gateway serves',
    description: 'Used by the simulator to discover sensors and their simulated behaviour.',
    access: 'ingestion',
  })
  gatewayDevices(@Scope() scope: TenantScope): Promise<GatewayDeviceDto[]> {
    return this.telemetry.gatewayDevices(scope.organizationId!);
  }

  @Get('readings')
  @Endpoint({ summary: 'Search stored readings', description: 'Newest first.', errors: [400] })
  @ApiPage(ReadingDto)
  list(@Scope() scope: TenantScope, @Query() query: ReadingQuery) {
    return this.telemetry.list(scope, query);
  }

  @Get('rejections')
  @Endpoint({
    summary: 'List refused readings',
    description: 'Newest first; helps diagnose a faulty sensor.',
    roles: MANAGERS,
    errors: [400],
  })
  @ApiPage(IngestionRejection)
  async listRejections(@Scope() scope: TenantScope, @Query() query: PageQuery) {
    const where = scope.organizationId === null ? {} : { organizationId: scope.organizationId };
    return toPage(
      await this.rejections.findAndCount({ where, order: { id: 'DESC' }, ...skipTake(query) }),
      query,
    );
  }
}

@ApiTags('Ingestion keys')
@Controller('ingestion-keys')
export class IngestionKeysController {
  constructor(private readonly keys: IngestionKeysService) {}

  @Get()
  @Endpoint({
    summary: 'List ingestion keys',
    description: 'Only the prefix of each key is ever returned.',
    roles: MANAGERS,
    errors: [400],
  })
  list(@Scope() scope: TenantScope): Promise<IngestionKey[]> {
    return this.keys.list(scope);
  }

  @Post()
  @Audited('ingestion_key.created', 'ingestion_key')
  @Endpoint({
    summary: 'Create an ingestion key',
    description: 'The full key is returned once.',
    roles: MANAGERS,
    errors: [400],
  })
  create(@Scope() scope: TenantScope, @Body() dto: CreateIngestionKeyDto): Promise<CreatedIngestionKeyDto> {
    return this.keys.create(scope, dto.name);
  }

  @Post(':id/revoke')
  @HttpCode(200)
  @Audited('ingestion_key.revoked', 'ingestion_key')
  @Endpoint({
    summary: 'Revoke an ingestion key',
    description: 'Takes effect on the next request.',
    roles: MANAGERS,
    errors: [400, 404],
  })
  revoke(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<IngestionKey> {
    return this.keys.revoke(scope, id);
  }
}
