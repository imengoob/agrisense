import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { IncomingMessage } from 'http';
import { LoggerModule } from 'nestjs-pino';
import { AllExceptionsFilter } from './common/exception.filter';
import { Env, validateEnv } from './config/env';
import { dataSourceOptions, openDataSource } from './database/data-source';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuditedInterceptor } from './modules/audit/audited.interceptor';
import { AuthModule } from './modules/auth/auth.module';
import { CropsModule } from './modules/crops/crops.module';
import { DevicesModule } from './modules/devices/devices.module';
import { FarmsModule } from './modules/farms/farms.module';
import { HealthModule } from './modules/health/health.module';
import { IncidentsModule } from './modules/incidents/incidents.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { RecommendationsModule } from './modules/recommendations/recommendations.module';
import { RulesModule } from './modules/rules/rules.module';
import { TelemetryModule } from './modules/telemetry/telemetry.module';
import { UsersModule } from './modules/users/users.module';
import { ZonesModule } from './modules/zones/zones.module';

type Config = ConfigService<Env, true>;

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv, envFilePath: ['.env', '../.env'] }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: Config) => ({
        pinoHttp: {
          level: config.get('LOG_LEVEL', { infer: true }),
          genReqId: (req: IncomingMessage) =>
            (req.headers['x-request-id'] as string | undefined)?.slice(0, 64) || randomUUID(),
          // Headers and bodies are not logged at all: they hold tokens, passwords and personal data.
          serializers: {
            req: (req: { id: string; method: string; url: string }) => ({
              id: req.id,
              method: req.method,
              path: req.url.split('?')[0],
            }),
            res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
          },
          autoLogging: { ignore: (req: IncomingMessage) => !!req.url?.startsWith('/api/health') },
        },
      }),
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: Config) => ({
        ...dataSourceOptions({
          DB_HOST: config.get('DB_HOST', { infer: true }),
          DB_PORT: config.get('DB_PORT', { infer: true }),
          DB_USER: config.get('DB_USER', { infer: true }),
          DB_PASSWORD: config.get('DB_PASSWORD', { infer: true }),
          DB_NAME: config.get('DB_NAME', { infer: true }),
          DB_POOL_SIZE: config.get('DB_POOL_SIZE', { infer: true }),
          DB_SSL: config.get('DB_SSL', { infer: true }),
        }),
        retryAttempts: 30,
        retryDelay: 2000,
      }),
      dataSourceFactory: (options) => openDataSource(options!),
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: Config) => [
        { ttl: 60_000, limit: config.get('RATE_LIMIT_PER_MINUTE', { infer: true }) },
      ],
    }),
    ScheduleModule.forRoot(),
    AuditModule,
    AuthModule,
    RealtimeModule,
    OrganizationsModule,
    UsersModule,
    FarmsModule,
    CropsModule,
    ZonesModule,
    DevicesModule,
    RulesModule,
    IncidentsModule,
    TelemetryModule,
    RecommendationsModule,
    AnalyticsModule,
    HealthModule,
  ],
  providers: [
    // Registered before AuthGuard runs, so that brute force is throttled ahead of any database work.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: AuditedInterceptor },
  ],
})
export class AppModule {}
