import 'reflect-metadata';
import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

const toBool = ({ value }: { value: unknown }) => value === true || value === 'true' || value === '1';

/** Environment contract. The process refuses to start when a value is missing or malformed. */
export class Env {
  @IsIn(['development', 'test', 'production']) NODE_ENV: string = 'development';
  @IsInt() @Min(1) @Max(65535) PORT: number = 3000;

  @IsString() @IsNotEmpty() DB_HOST: string;
  @IsInt() DB_PORT: number = 3306;
  @IsString() @IsNotEmpty() DB_USER: string;
  @IsString() @IsNotEmpty() DB_PASSWORD: string;
  @IsString() @IsNotEmpty() DB_NAME: string;
  @IsInt() @Min(1) DB_POOL_SIZE: number = 15;
  /** Encrypts the connection to MySQL. MySQL signs its own certificate, so the identity is not verified. */
  @Transform(toBool) @IsBoolean() DB_SSL: boolean = false;

  @IsString() @MinLength(32) JWT_SECRET: string;
  @IsInt() @Min(60) ACCESS_TOKEN_TTL_SEC: number = 900;
  @IsInt() @Min(3600) REFRESH_TOKEN_TTL_SEC: number = 604800;
  @Transform(toBool) @IsBoolean() COOKIE_SECURE: boolean = false;

  /** Comma-separated origins allowed by CORS; empty when the SPA is served from the same origin. */
  @IsOptional() @IsString() CORS_ORIGINS: string = '';
  /** Number of reverse proxies in front of the API, needed for correct client IPs in rate limiting. */
  @IsInt() @Min(0) TRUST_PROXY_HOPS: number = 1;

  @Transform(toBool) @IsBoolean() RUN_MIGRATIONS: boolean = true;
  @Transform(toBool) @IsBoolean() SEED_DEMO_DATA: boolean = false;
  @IsOptional() @IsString() DEMO_PASSWORD: string = '';
  /** Ingestion keys given to the two seeded organizations, comma separated. */
  @IsOptional() @IsString() SIMULATOR_KEYS: string = '';

  @IsInt() @Min(1) MONITOR_INTERVAL_SEC: number = 10;
  @IsInt() @Min(10) RECOMMENDATION_INTERVAL_SEC: number = 60;
  @IsInt() @Min(1) READINGS_RETENTION_DAYS: number = 365;
  @IsInt() @Min(1) RATE_LIMIT_PER_MINUTE: number = 300;
  @IsInt() @Min(1) LOGIN_RATE_LIMIT_PER_MINUTE: number = 10;
  @IsInt() @Min(1) INGEST_RATE_LIMIT_PER_MINUTE: number = 1200;
  @IsString() LOG_LEVEL: string = 'info';
  @IsOptional() @IsString() APP_VERSION: string = 'dev';
}

export function validateEnv(raw: Record<string, unknown>): Env {
  // Compose passes unset variables as empty strings: treat those as absent so defaults apply.
  const present = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== ''));
  const env = plainToInstance(Env, present, { enableImplicitConversion: true, exposeDefaultValues: true });
  // Implicit conversion turns the string "false" into true, so booleans are re-read explicitly.
  for (const key of ['DB_SSL', 'COOKIE_SECURE', 'RUN_MIGRATIONS', 'SEED_DEMO_DATA'] as const) {
    if (present[key] !== undefined) env[key] = toBool({ value: present[key] });
  }
  const errors = validateSync(env, { skipMissingProperties: false });
  if (errors.length > 0) {
    // Only names and constraints are printed, never the offending value: it may be a secret.
    const details = errors.map((e) => `  - ${Object.values(e.constraints ?? {}).join(', ')}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  if (
    env.NODE_ENV === 'production' &&
    [env.JWT_SECRET, env.DB_PASSWORD, env.DEMO_PASSWORD, env.SIMULATOR_KEYS].some((v) =>
      v.includes('dev-only'),
    )
  ) {
    throw new Error(
      'Invalid environment configuration:\n  - development secrets from .env.example cannot be used in production',
    );
  }
  if (env.SEED_DEMO_DATA && env.DEMO_PASSWORD.length < 10) {
    throw new Error(
      'Invalid environment configuration:\n  - DEMO_PASSWORD must have at least 10 characters when SEED_DEMO_DATA is true',
    );
  }
  return env;
}
