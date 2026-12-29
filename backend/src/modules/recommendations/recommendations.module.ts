import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  OnApplicationBootstrap,
  OnApplicationShutdown,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, FindOptionsWhere, IsNull, Repository } from 'typeorm';
import { withAdvisoryLock } from '../../common/advisory-lock';
import { ApiPage, skipTake, toPage } from '../../common/dto/page.dto';
import { Endpoint } from '../../common/endpoint.decorator';
import { DeviceStatus, Metric, RecommendationStatus } from '../../common/enums';
import { AuthUser, CurrentUser, requireOrganization, Scope, TenantScope } from '../../common/request-context';
import { Env } from '../../config/env';
import { Audited } from '../audit/audited.interceptor';
import { Device } from '../devices/device.entity';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { appliesTo } from '../rules/rule-engine';
import { Rule } from '../rules/rule.entity';
import { RulesModule } from '../rules/rules.module';
import { RulesService } from '../rules/rules.service';
import { Zone } from '../zones/zone.entity';
import { DecideRecommendationDto, RecommendationQuery } from './recommendation.dto';
import { Recommendation } from './recommendation.entity';
import { recommend, ZoneSnapshot } from './recommendation-engine';

/** Readings older than this do not describe the current state of a zone. */
const FRESH_MS = 30 * 60_000;
/** After a decision, the same advice is not repeated for this long. */
const SNOOZE_MS = 60 * 60_000;

/** Assembles the engine input from stored state. */
export function buildSnapshot(zone: Zone, devices: Device[], rules: Rule[], now: Date): ZoneSnapshot {
  const fresh = devices.filter(
    (d) =>
      d.status === DeviceStatus.ONLINE &&
      d.lastReadingAt &&
      now.getTime() - d.lastReadingAt.getTime() <= FRESH_MS,
  );
  const current: ZoneSnapshot['current'] = {};
  for (const metric of Object.values(Metric)) {
    const values = fresh.filter((d) => d.metric === metric).map((d) => d.lastReadingValue!);
    if (values.length > 0) current[metric] = values.reduce((a, b) => a + b, 0) / values.length;
  }
  return {
    areaM2: zone.areaM2,
    irrigationEfficiency: zone.irrigationEfficiency,
    crop: zone.crop ?? null,
    current,
    rules: rules.filter(
      (r) =>
        r.metric !== null &&
        appliesTo(r, {
          organizationId: zone.organizationId,
          farmId: zone.farmId,
          zoneId: zone.id,
          metric: r.metric,
        }),
    ),
    silentSensors: devices.filter((d) => d.status === DeviceStatus.OFFLINE).map((d) => d.name),
  };
}

@Injectable()
export class RecommendationsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RecommendationsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectRepository(Recommendation) private readonly repo: Repository<Recommendation>,
    @InjectRepository(Zone) private readonly zones: Repository<Zone>,
    @InjectRepository(Device) private readonly devices: Repository<Device>,
    private readonly rules: RulesService,
    private readonly dataSource: DataSource,
    private readonly realtime: RealtimeGateway,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    const run = () =>
      this.refresh().catch((e: Error) => this.logger.error(`Recommendation pass failed: ${e.message}`));
    this.timer = setInterval(
      () => void run(),
      this.config.get('RECOMMENDATION_INTERVAL_SEC', { infer: true }) * 1000,
    );
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** Recomputes the advice of every zone (or of one organization) and reconciles it with the active rows. */
  async refresh(organizationId?: number): Promise<void> {
    await withAdvisoryLock(this.dataSource, 'recommendations', async () => {
      const filter = organizationId ? { organizationId } : {};
      const [zones, devices, rules] = await Promise.all([
        this.zones.find({ where: { ...filter, archivedAt: IsNull() }, relations: { crop: true } }),
        this.devices.findBy({ ...filter, archivedAt: IsNull(), isEnabled: true }),
        this.rules.findActive(filter),
      ]);
      const now = new Date();
      for (const zone of zones) {
        const snapshot = buildSnapshot(
          zone,
          devices.filter((d) => d.zoneId === zone.id),
          rules,
          now,
        );
        if (await this.reconcile(zone, snapshot, now))
          this.realtime.emit(zone.organizationId, 'recommendations', { zoneId: zone.id });
      }
    });
  }

  async list(scope: TenantScope, q: RecommendationQuery) {
    const where: FindOptionsWhere<Recommendation> = {};
    if (scope.organizationId !== null) where.organizationId = scope.organizationId;
    if (q.status) where.status = q.status;
    if (q.priority) where.priority = q.priority;
    if (q.zoneId) where.zoneId = q.zoneId;
    const found = await this.repo.findAndCount({
      where,
      relations: { zone: { farm: true } },
      // The enum is declared low, medium, high: descending order puts the most urgent advice first.
      order: { priority: 'DESC', createdAt: 'DESC', id: 'DESC' },
      ...skipTake(q),
    });
    return toPage(found, q);
  }

  async decide(
    actor: AuthUser,
    scope: TenantScope,
    id: number,
    dto: DecideRecommendationDto,
  ): Promise<Recommendation> {
    const where: FindOptionsWhere<Recommendation> = { id };
    if (scope.organizationId !== null) where.organizationId = scope.organizationId;
    if (!(await this.repo.existsBy(where))) throw new NotFoundException('Recommendation not found');
    const result = await this.repo.update(
      { ...where, status: RecommendationStatus.ACTIVE },
      { status: dto.decision, decidedBy: actor.id, decidedAt: new Date() },
    );
    if (!result.affected) throw new ConflictException('This recommendation is no longer active');
    return this.repo.findOneOrFail({ where, relations: { zone: { farm: true } } });
  }

  private async reconcile(zone: Zone, snapshot: ZoneSnapshot, now: Date): Promise<boolean> {
    const drafts = recommend(snapshot);
    const active = await this.repo.findBy({ zoneId: zone.id, status: RecommendationStatus.ACTIVE });
    let changed = false;
    for (const row of active) {
      const draft = drafts.find((d) => d.type === row.type);
      if (!draft) {
        await this.repo.update(
          { id: row.id, status: RecommendationStatus.ACTIVE },
          { status: RecommendationStatus.EXPIRED },
        );
        changed = true;
      } else if (draft.reason !== row.reason || draft.priority !== row.priority) {
        await this.repo.update({ id: row.id, status: RecommendationStatus.ACTIVE }, draft as never);
        changed = true;
      }
    }
    for (const draft of drafts) {
      if (active.some((row) => row.type === draft.type)) continue;
      const last = await this.repo.findOne({
        where: { zoneId: zone.id, type: draft.type },
        order: { decidedAt: 'DESC' },
      });
      if (last?.decidedAt && now.getTime() - last.decidedAt.getTime() < SNOOZE_MS) continue;
      await this.repo.insert({ ...draft, organizationId: zone.organizationId, zoneId: zone.id } as never);
      changed = true;
    }
    return changed;
  }
}

@ApiTags('Recommendations')
@Controller('recommendations')
export class RecommendationsController {
  constructor(private readonly recommendations: RecommendationsService) {}

  @Get()
  @Endpoint({
    summary: 'List irrigation recommendations',
    description: 'Most urgent first. Advisory only: AgriSense never controls irrigation.',
    errors: [400],
  })
  @ApiPage(Recommendation)
  list(@Scope() scope: TenantScope, @Query() query: RecommendationQuery) {
    return this.recommendations.list(scope, query);
  }

  @Post('refresh')
  @HttpCode(204)
  @Endpoint({
    summary: 'Recompute recommendations now',
    description: 'They are also recomputed periodically.',
    errors: [400],
  })
  refresh(@Scope() scope: TenantScope): Promise<void> {
    return this.recommendations.refresh(requireOrganization(scope));
  }

  @Post(':id/decision')
  @HttpCode(200)
  @Audited('recommendation.decided', 'recommendation')
  @Endpoint({
    summary: 'Accept or dismiss a recommendation',
    description: 'The same advice is then silenced for one hour in that zone.',
    errors: [400, 404, 409],
  })
  decide(
    @CurrentUser() user: AuthUser,
    @Scope() scope: TenantScope,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: DecideRecommendationDto,
  ): Promise<Recommendation> {
    return this.recommendations.decide(user, scope, id, dto);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Recommendation, Zone, Device]), RulesModule],
  controllers: [RecommendationsController],
  providers: [RecommendationsService],
})
export class RecommendationsModule {}
