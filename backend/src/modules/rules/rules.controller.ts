import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiPage } from '../../common/dto/page.dto';
import { Endpoint, MANAGERS } from '../../common/endpoint.decorator';
import { Scope, TenantScope } from '../../common/request-context';
import { Audited } from '../audit/audited.interceptor';
import { CreateRuleDto, RuleQuery, UpdateRuleDto } from './rule.dto';
import { Rule } from './rule.entity';
import { RulesService } from './rules.service';

@ApiTags('Rules')
@Controller('rules')
export class RulesController {
  constructor(private readonly rules: RulesService) {}

  @Get()
  @Endpoint({ summary: 'List rules', errors: [400] })
  @ApiPage(Rule)
  list(@Scope() scope: TenantScope, @Query() query: RuleQuery) {
    return this.rules.list(scope, query, { metric: query.metric, isEnabled: query.isEnabled });
  }

  @Get(':id')
  @Endpoint({ summary: 'Get a rule', errors: [404] })
  get(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Rule> {
    return this.rules.get(scope, id);
  }

  @Post()
  @Audited('rule.created', 'rule')
  @Endpoint({ summary: 'Create a rule', roles: MANAGERS, errors: [400, 409, 422] })
  create(@Scope() scope: TenantScope, @Body() dto: CreateRuleDto): Promise<Rule> {
    return this.rules.create(scope, dto);
  }

  @Patch(':id')
  @Audited('rule.updated', 'rule')
  @Endpoint({ summary: 'Update a rule', roles: MANAGERS, errors: [400, 404, 409, 422] })
  update(
    @Scope() scope: TenantScope,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateRuleDto,
  ): Promise<Rule> {
    return this.rules.update(scope, id, dto);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @Audited('rule.archived', 'rule')
  @Endpoint({
    summary: 'Archive a rule',
    description: 'Stops detection. Incidents it raised are kept.',
    roles: MANAGERS,
    errors: [404, 422],
  })
  archive(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Rule> {
    return this.rules.setArchived(scope, id, true);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Audited('rule.restored', 'rule')
  @Endpoint({ summary: 'Restore an archived rule', roles: MANAGERS, errors: [404] })
  restore(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<Rule> {
    return this.rules.setArchived(scope, id, false);
  }
}
