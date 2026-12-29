import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiPage } from '../../common/dto/page.dto';
import { Endpoint } from '../../common/endpoint.decorator';
import { AuthUser, CurrentUser, Scope, TenantScope } from '../../common/request-context';
import { Audited } from '../audit/audited.interceptor';
import {
  AssignIncidentDto,
  CommentDto,
  IncidentDetailDto,
  IncidentQuery,
  ResolveIncidentDto,
} from './incident.dto';
import { Incident } from './incident.entity';
import { IncidentsService } from './incidents.service';

@ApiTags('Incidents')
@Controller('incidents')
export class IncidentsController {
  constructor(private readonly incidents: IncidentsService) {}

  @Get()
  @Endpoint({ summary: 'List incidents', description: 'Newest first.', errors: [400] })
  @ApiPage(Incident)
  list(@Scope() scope: TenantScope, @Query() query: IncidentQuery) {
    return this.incidents.list(scope, query);
  }

  @Get(':id')
  @Endpoint({ summary: 'Get an incident with its full history', errors: [404] })
  get(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<IncidentDetailDto> {
    return this.incidents.get(scope, id);
  }

  @Post(':id/acknowledge')
  @HttpCode(200)
  @Audited('incident.acknowledged', 'incident')
  @Endpoint({
    summary: 'Acknowledge an open incident',
    description: 'Stops reminders. Escalation still applies.',
    errors: [404, 409],
  })
  acknowledge(
    @CurrentUser() user: AuthUser,
    @Scope() scope: TenantScope,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<IncidentDetailDto> {
    return this.incidents.acknowledge(user, scope, id);
  }

  @Post(':id/assign')
  @HttpCode(200)
  @Audited('incident.assigned', 'incident')
  @Endpoint({
    summary: 'Assign an incident',
    description: 'Operators may only assign themselves.',
    errors: [400, 404, 409, 422],
  })
  assign(
    @CurrentUser() user: AuthUser,
    @Scope() scope: TenantScope,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AssignIncidentDto,
  ): Promise<IncidentDetailDto> {
    return this.incidents.assign(user, scope, id, dto.assigneeId);
  }

  @Post(':id/comments')
  @Endpoint({ summary: 'Add a note to the history', errors: [400, 404] })
  comment(
    @CurrentUser() user: AuthUser,
    @Scope() scope: TenantScope,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CommentDto,
  ): Promise<IncidentDetailDto> {
    return this.incidents.comment(user, scope, id, dto.message);
  }

  @Post(':id/resolve')
  @HttpCode(200)
  @Audited('incident.resolved', 'incident')
  @Endpoint({
    summary: 'Resolve an incident',
    description: 'Final. A recurrence after the cooldown opens a new incident.',
    errors: [400, 404, 409],
  })
  resolve(
    @CurrentUser() user: AuthUser,
    @Scope() scope: TenantScope,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolveIncidentDto,
  ): Promise<IncidentDetailDto> {
    return this.incidents.resolve(user, scope, id, dto.note);
  }
}
