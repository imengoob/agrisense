import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  DataSource,
  FindOptionsWhere,
  In,
  LessThanOrEqual,
  MoreThanOrEqual,
  Not,
  Repository,
} from 'typeorm';
import { skipTake, toPage } from '../../common/dto/page.dto';
import { IncidentEventType, IncidentStatus, Role } from '../../common/enums';
import { AuthUser, TenantScope } from '../../common/request-context';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { User } from '../users/user.entity';
import { IncidentDetailDto, IncidentQuery } from './incident.dto';
import { Incident, IncidentEvent } from './incident.entity';
import { sourcesOf } from './incident-workflow';

/** Human side of the incident lifecycle. Every change and its history entry commit in one transaction. */
@Injectable()
export class IncidentsService {
  constructor(
    @InjectRepository(Incident) private readonly incidents: Repository<Incident>,
    @InjectRepository(IncidentEvent) private readonly events: Repository<IncidentEvent>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly realtime: RealtimeGateway,
  ) {}

  where(scope: TenantScope, q: Partial<IncidentQuery>): FindOptionsWhere<Incident> {
    const where: FindOptionsWhere<Incident> = {};
    if (scope.organizationId !== null) where.organizationId = scope.organizationId;
    if (q.status) where.status = q.status;
    else if (q.active) where.status = Not(IncidentStatus.RESOLVED);
    if (q.severity) where.severity = q.severity;
    if (q.metric) where.metric = q.metric;
    if (q.zoneId) where.zoneId = q.zoneId;
    if (q.deviceId) where.deviceId = q.deviceId;
    if (q.assigneeId) where.assigneeId = q.assigneeId;
    if (q.from && q.to) where.openedAt = Between(q.from, q.to);
    else if (q.from) where.openedAt = MoreThanOrEqual(q.from);
    else if (q.to) where.openedAt = LessThanOrEqual(q.to);
    return where;
  }

  async list(scope: TenantScope, q: IncidentQuery) {
    const found = await this.incidents.findAndCount({
      where: this.where(scope, q),
      relations: { device: true, zone: { farm: true } },
      order: { openedAt: 'DESC', id: 'DESC' },
      ...skipTake(q),
    });
    return toPage(found, q);
  }

  async get(scope: TenantScope, id: number): Promise<IncidentDetailDto> {
    const incident = await this.incidents.findOne({
      where: { ...this.where(scope, {}), id },
      relations: { device: true, zone: { farm: true } },
    });
    if (!incident) throw new NotFoundException('Incident not found');
    const events = await this.events.find({ where: { incidentId: id }, order: { id: 'ASC' } });
    const ids = [
      ...new Set(
        [...events.map((e) => e.actorId), incident.assigneeId].filter((v): v is number => v !== null),
      ),
    ];
    const names = new Map(
      (ids.length ? await this.users.findBy({ id: In(ids) }) : []).map((u) => [u.id, u.fullName]),
    );
    return {
      ...incident,
      assigneeName: incident.assigneeId ? (names.get(incident.assigneeId) ?? null) : null,
      events: events.map(({ incidentId: _, ...e }) => ({
        ...e,
        actorName: e.actorId ? (names.get(e.actorId) ?? null) : null,
      })),
    };
  }

  acknowledge(actor: AuthUser, scope: TenantScope, id: number): Promise<IncidentDetailDto> {
    return this.change(
      scope,
      id,
      sourcesOf(IncidentStatus.ACKNOWLEDGED),
      'Only an open incident can be acknowledged',
      {
        set: { status: IncidentStatus.ACKNOWLEDGED, acknowledgedAt: new Date() },
        event: {
          type: IncidentEventType.ACKNOWLEDGED,
          actorId: actor.id,
          message: `Acknowledged by ${actor.fullName}`,
        },
      },
    );
  }

  async assign(
    actor: AuthUser,
    scope: TenantScope,
    id: number,
    assigneeId: number,
  ): Promise<IncidentDetailDto> {
    if (actor.role === Role.OPERATOR && assigneeId !== actor.id) {
      throw new ForbiddenException('Operators can only assign incidents to themselves');
    }
    const { organizationId } = await this.get(scope, id);
    const assignee = await this.users.findOneBy({ id: assigneeId, organizationId, isActive: true });
    if (!assignee)
      throw new UnprocessableEntityException('The assignee must be an active user of this organization');
    return this.change(
      scope,
      id,
      sourcesOf(IncidentStatus.RESOLVED),
      'A resolved incident can no longer be assigned',
      {
        set: { assigneeId },
        event: {
          type: IncidentEventType.ASSIGNED,
          actorId: actor.id,
          message: `Assigned to ${assignee.fullName}`,
        },
      },
    );
  }

  resolve(actor: AuthUser, scope: TenantScope, id: number, note: string): Promise<IncidentDetailDto> {
    return this.change(scope, id, sourcesOf(IncidentStatus.RESOLVED), 'This incident is already resolved', {
      set: { status: IncidentStatus.RESOLVED, resolvedAt: new Date(), resolutionNote: note },
      event: { type: IncidentEventType.RESOLVED, actorId: actor.id, message: note },
    });
  }

  async comment(
    actor: AuthUser,
    scope: TenantScope,
    id: number,
    message: string,
  ): Promise<IncidentDetailDto> {
    await this.get(scope, id);
    await this.events.insert({
      incidentId: id,
      type: IncidentEventType.COMMENTED,
      actorId: actor.id,
      message,
      createdAt: new Date(),
    });
    return this.get(scope, id);
  }

  /**
   * Compare-and-set: the UPDATE carries the expected source states, so when two people act at the same
   * time exactly one succeeds and the other receives a 409.
   */
  private async change(
    scope: TenantScope,
    id: number,
    from: IncidentStatus[],
    conflict: string,
    change: { set: Partial<Incident>; event: Pick<IncidentEvent, 'type' | 'actorId' | 'message'> },
  ): Promise<IncidentDetailDto> {
    await this.get(scope, id);
    await this.dataSource.transaction(async (tx) => {
      const result = await tx.update(Incident, { id, status: In(from) }, change.set);
      if (!result.affected) throw new ConflictException(conflict);
      await tx.insert(IncidentEvent, { ...change.event, incidentId: id, createdAt: new Date() });
    });
    const incident = await this.get(scope, id);
    const { title, severity, status, zoneId, organizationId } = incident;
    this.realtime.emit(organizationId, 'incident', {
      id,
      type: change.event.type,
      title,
      severity,
      status,
      zoneId,
    });
    return incident;
  }
}
