import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { RuleCondition } from '../../common/enums';
import { requireOrganization, TenantScope } from '../../common/request-context';
import { TenantCrudService } from '../../common/tenant-crud.service';
import { FarmsService } from '../farms/farms.service';
import { ZonesService } from '../zones/zones.service';
import { findRuleProblem } from './rule-engine';
import { CreateRuleDto, UpdateRuleDto } from './rule.dto';
import { Rule } from './rule.entity';

@Injectable()
export class RulesService extends TenantCrudService<Rule> {
  constructor(
    @InjectRepository(Rule) repo: Repository<Rule>,
    private readonly farms: FarmsService,
    private readonly zones: ZonesService,
  ) {
    super(repo, 'Rule');
  }

  /** Rules currently detecting something; read on every batch so that edits apply immediately. */
  findActive(filter: { organizationId?: number; condition?: RuleCondition } = {}): Promise<Rule[]> {
    return this.repo.findBy({ ...filter, isEnabled: true, archivedAt: IsNull() });
  }

  override async create(scope: TenantScope, dto: CreateRuleDto): Promise<Rule> {
    return super.create(scope, await this.normalize(requireOrganization(scope), dto));
  }

  override async update(scope: TenantScope, id: number, dto: UpdateRuleDto): Promise<Rule> {
    const current = await this.get(scope, id);
    const changes = Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined));
    // Checked as a whole: a partial change can make an otherwise valid rule incoherent.
    const merged = await this.normalize(current.organizationId, { ...current, ...changes });
    const { farmId, zoneId, metric, thresholdMin, thresholdMax, noDataAfterSec } = merged;
    return super.update(scope, id, {
      ...changes,
      farmId,
      zoneId,
      metric,
      thresholdMin,
      thresholdMax,
      noDataAfterSec,
    });
  }

  /** Validates the rule and clears the parameters its condition does not use. */
  private async normalize<T extends UpdateRuleDto>(organizationId: number, input: T): Promise<T> {
    const c = input.condition!;
    const rule = {
      ...input,
      metric: input.metric ?? null,
      thresholdMin:
        c === RuleCondition.BELOW || c === RuleCondition.OUTSIDE_RANGE ? (input.thresholdMin ?? null) : null,
      thresholdMax:
        c === RuleCondition.ABOVE || c === RuleCondition.OUTSIDE_RANGE ? (input.thresholdMax ?? null) : null,
      noDataAfterSec: c === RuleCondition.NO_DATA ? (input.noDataAfterSec ?? null) : null,
      zoneId: input.zoneId ?? null,
      farmId: input.zoneId ? null : (input.farmId ?? null),
    };
    const problem = findRuleProblem(rule);
    if (problem) throw new UnprocessableEntityException(problem);
    if (rule.zoneId) await this.zones.get({ organizationId }, rule.zoneId);
    if (rule.farmId) await this.farms.get({ organizationId }, rule.farmId);
    return rule;
  }
}
