import { Controller, Get, Module, ServiceUnavailableException, VERSION_NEUTRAL } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { Endpoint } from '../../common/endpoint.decorator';
import { Env } from '../../config/env';
import { HealthDto } from './health.dto';

const DB_TIMEOUT_MS = 2000;

@ApiTags('Health')
@SkipThrottle()
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Get('live')
  @Endpoint({
    summary: 'Is the process running?',
    description:
      'Does not touch the database, so a MySQL outage never makes an orchestrator restart the API.',
    access: 'public',
  })
  live(): HealthDto {
    return this.report();
  }

  @Get('ready')
  @Endpoint({
    summary: 'Can the API serve requests?',
    description: 'Checks MySQL. Used by Compose, the deployment smoke test and rollback.',
    access: 'public',
    errors: [503],
  })
  async ready(): Promise<HealthDto> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.dataSource.query('SELECT 1'),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), DB_TIMEOUT_MS);
        }),
      ]);
    } catch {
      throw new ServiceUnavailableException('MySQL is not reachable');
    } finally {
      clearTimeout(timer);
    }
    return { ...this.report(), database: 'up' };
  }

  private report(): HealthDto {
    return {
      status: 'ok',
      version: this.config.get('APP_VERSION', { infer: true }),
      uptimeSec: Math.round(process.uptime()),
    };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
