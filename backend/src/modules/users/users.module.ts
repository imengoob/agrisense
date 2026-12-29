import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { FindOptionsWhere, Repository } from 'typeorm';
import { ApiPage, skipTake, toPage } from '../../common/dto/page.dto';
import { Endpoint, MANAGERS } from '../../common/endpoint.decorator';
import { Role } from '../../common/enums';
import { AuthUser, CurrentUser, requireOrganization, Scope, TenantScope } from '../../common/request-context';
import { Audited } from '../audit/audited.interceptor';
import { AuthService, hashPassword } from '../auth/auth.service';
import { ColleagueDto, CreateUserDto, UpdateUserDto, UserQuery } from './user.dto';
import { User } from './user.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly repo: Repository<User>,
    private readonly auth: AuthService,
  ) {}

  private where(scope: TenantScope, extra: FindOptionsWhere<User> = {}): FindOptionsWhere<User> {
    return scope.organizationId === null ? extra : { ...extra, organizationId: scope.organizationId };
  }

  async list(scope: TenantScope, q: UserQuery) {
    const where = this.where(scope, { ...(q.role ? { role: q.role } : {}), ...(q.id ? { id: q.id } : {}) });
    return toPage(await this.repo.findAndCount({ where, order: { fullName: 'ASC' }, ...skipTake(q) }), q);
  }

  async colleagues(scope: TenantScope): Promise<ColleagueDto[]> {
    const rows = await this.repo.find({
      where: { organizationId: requireOrganization(scope), isActive: true },
      order: { fullName: 'ASC' },
    });
    return rows.map(({ id, fullName, role }) => ({ id, fullName, role }));
  }

  async get(scope: TenantScope, id: number): Promise<User> {
    const user = await this.repo.findOneBy(this.where(scope, { id }));
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async create(actor: AuthUser, scope: TenantScope, dto: CreateUserDto): Promise<User> {
    this.assertMayGrant(actor, dto.role);
    // A platform administrator belongs to no organization; everyone else belongs to exactly one.
    const organizationId = dto.role === Role.PLATFORM_ADMIN ? null : requireOrganization(scope);
    const { password, ...fields } = dto;
    const { id } = await this.repo.save(
      this.repo.create({ ...fields, organizationId, passwordHash: await hashPassword(password) }),
    );
    return this.repo.findOneByOrFail({ id });
  }

  async update(actor: AuthUser, scope: TenantScope, id: number, dto: UpdateUserDto): Promise<User> {
    const target = await this.get(scope, id);
    if (actor.id === id && (dto.isActive === false || (dto.role && dto.role !== actor.role))) {
      throw new UnprocessableEntityException('You cannot deactivate yourself or change your own role');
    }
    if (dto.role) {
      this.assertMayGrant(actor, dto.role);
      if ((dto.role === Role.PLATFORM_ADMIN) !== (target.role === Role.PLATFORM_ADMIN)) {
        throw new UnprocessableEntityException(
          'Platform and organization accounts cannot be converted into each other',
        );
      }
    }
    const { password, ...fields } = dto;
    const changes: Partial<User> = Object.fromEntries(
      Object.entries(fields).filter(([, v]) => v !== undefined),
    );
    if (password) {
      // A reset by a manager also lifts the lock left by failed sign-ins.
      Object.assign(changes, {
        passwordHash: await hashPassword(password),
        failedLogins: 0,
        lockedUntil: null,
      });
    }
    if (Object.keys(changes).length > 0) await this.repo.update(id, changes);
    if (password || dto.isActive === false) await this.auth.revokeAll(id);
    return this.get(scope, id);
  }

  private assertMayGrant(actor: AuthUser, role: Role): void {
    if (role === Role.PLATFORM_ADMIN && actor.role !== Role.PLATFORM_ADMIN) {
      throw new ForbiddenException('Only a platform administrator can grant this role');
    }
  }
}

@ApiTags('Users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @Endpoint({ summary: 'List users', roles: MANAGERS, errors: [400] })
  @ApiPage(User)
  list(@Scope() scope: TenantScope, @Query() query: UserQuery) {
    return this.users.list(scope, query);
  }

  @Get('colleagues')
  @Endpoint({
    summary: 'List active colleagues',
    description: 'Names only, used to assign incidents.',
    errors: [400],
  })
  colleagues(@Scope() scope: TenantScope): Promise<ColleagueDto[]> {
    return this.users.colleagues(scope);
  }

  @Get(':id')
  @Endpoint({ summary: 'Get a user', roles: MANAGERS, errors: [404] })
  get(@Scope() scope: TenantScope, @Param('id', ParseIntPipe) id: number): Promise<User> {
    return this.users.get(scope, id);
  }

  @Post()
  @Audited('user.created', 'user')
  @Endpoint({ summary: 'Create a user', roles: MANAGERS, errors: [400, 409] })
  create(
    @CurrentUser() actor: AuthUser,
    @Scope() scope: TenantScope,
    @Body() dto: CreateUserDto,
  ): Promise<User> {
    return this.users.create(actor, scope, dto);
  }

  @Patch(':id')
  @Audited('user.updated', 'user')
  @Endpoint({ summary: 'Update, deactivate or reset a user', roles: MANAGERS, errors: [400, 404, 422] })
  update(
    @CurrentUser() actor: AuthUser,
    @Scope() scope: TenantScope,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserDto,
  ): Promise<User> {
    return this.users.update(actor, scope, id, dto);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([User])],
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
