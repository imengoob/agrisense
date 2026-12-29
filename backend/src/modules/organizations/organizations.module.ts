import {
  Body,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { FindOptionsWhere, IsNull, Raw, Repository } from 'typeorm';
import { ApiPage, likeContains, ListQuery, skipTake, toPage } from '../../common/dto/page.dto';
import { ADMIN_ONLY, Endpoint } from '../../common/endpoint.decorator';
import { Audited } from '../audit/audited.interceptor';
import { Organization } from './organization.entity';
import { OrganizationDto } from './organization.dto';

@Injectable()
export class OrganizationsService {
  constructor(@InjectRepository(Organization) private readonly repo: Repository<Organization>) {}

  async list(q: ListQuery) {
    const where: FindOptionsWhere<Organization> = {
      ...(q.includeArchived ? {} : { archivedAt: IsNull() }),
      ...(q.search ? { name: Raw((a) => `${a} LIKE :term`, { term: likeContains(q.search) }) } : {}),
    };
    return toPage(await this.repo.findAndCount({ where, order: { name: 'ASC' }, ...skipTake(q) }), q);
  }

  async get(id: number): Promise<Organization> {
    const row = await this.repo.findOneBy({ id });
    if (!row) throw new NotFoundException('Organization not found');
    return row;
  }

  async create(dto: OrganizationDto): Promise<Organization> {
    return this.get((await this.repo.save(this.repo.create({ name: dto.name }))).id);
  }

  async update(id: number, changes: Partial<Organization>): Promise<Organization> {
    await this.get(id);
    await this.repo.update(id, changes);
    return this.get(id);
  }
}

@ApiTags('Organizations')
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Get()
  @Endpoint({ summary: 'List organizations', roles: ADMIN_ONLY, errors: [400] })
  @ApiPage(Organization)
  list(@Query() query: ListQuery) {
    return this.organizations.list(query);
  }

  @Get(':id')
  @Endpoint({ summary: 'Get an organization', roles: ADMIN_ONLY, errors: [404] })
  get(@Param('id', ParseIntPipe) id: number): Promise<Organization> {
    return this.organizations.get(id);
  }

  @Post()
  @Audited('organization.created', 'organization')
  @Endpoint({ summary: 'Create an organization', roles: ADMIN_ONLY, errors: [400, 409] })
  create(@Body() dto: OrganizationDto): Promise<Organization> {
    return this.organizations.create(dto);
  }

  @Patch(':id')
  @Audited('organization.updated', 'organization')
  @Endpoint({ summary: 'Rename an organization', roles: ADMIN_ONLY, errors: [400, 404, 409] })
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: OrganizationDto): Promise<Organization> {
    return this.organizations.update(id, { name: dto.name });
  }

  @Post(':id/archive')
  @HttpCode(200)
  @Audited('organization.archived', 'organization')
  @Endpoint({
    summary: 'Archive an organization',
    description: 'Its users are locked out immediately; its data is kept.',
    roles: ADMIN_ONLY,
    errors: [404],
  })
  archive(@Param('id', ParseIntPipe) id: number): Promise<Organization> {
    return this.organizations.update(id, { archivedAt: new Date() });
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Audited('organization.restored', 'organization')
  @Endpoint({ summary: 'Restore an archived organization', roles: ADMIN_ONLY, errors: [404] })
  restore(@Param('id', ParseIntPipe) id: number): Promise<Organization> {
    return this.organizations.update(id, { archivedAt: null });
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Organization])],
  controllers: [OrganizationsController],
  providers: [OrganizationsService],
})
export class OrganizationsModule {}
