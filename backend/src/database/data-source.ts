import { DataSource, DataSourceOptions } from 'typeorm';
import { Env } from '../config/env';
import { AuditLog } from '../modules/audit/audit-log.entity';
import { Session } from '../modules/auth/session.entity';
import { Crop } from '../modules/crops/crop.entity';
import { Device } from '../modules/devices/device.entity';
import { Farm } from '../modules/farms/farm.entity';
import { Incident, IncidentEvent } from '../modules/incidents/incident.entity';
import { Organization } from '../modules/organizations/organization.entity';
import { Recommendation } from '../modules/recommendations/recommendation.entity';
import { Rule } from '../modules/rules/rule.entity';
import { IngestionKey } from '../modules/telemetry/ingestion-key.entity';
import { Reading } from '../modules/telemetry/reading.entity';
import { IngestionRejection } from '../modules/telemetry/rejection.entity';
import { User } from '../modules/users/user.entity';
import { Zone } from '../modules/zones/zone.entity';
import { InitialSchema1766966400000 } from './migrations/1766966400000-InitialSchema';

export const ENTITIES = [
  Organization,
  User,
  Session,
  Farm,
  Crop,
  Zone,
  Device,
  IngestionKey,
  Reading,
  IngestionRejection,
  Rule,
  Incident,
  IncidentEvent,
  Recommendation,
  AuditLog,
];

type DatabaseEnv = Pick<
  Env,
  'DB_HOST' | 'DB_PORT' | 'DB_USER' | 'DB_PASSWORD' | 'DB_NAME' | 'DB_POOL_SIZE' | 'DB_SSL'
>;

export function dataSourceOptions(env: DatabaseEnv): DataSourceOptions {
  return {
    type: 'mysql',
    host: env.DB_HOST,
    port: env.DB_PORT,
    username: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    entities: ENTITIES,
    migrations: [InitialSchema1766966400000],
    migrationsTableName: 'schema_migrations',
    // The schema only ever changes through migrations.
    synchronize: false,
    // Every timestamp is stored and read as UTC, whatever the server or container time zone.
    timezone: 'Z',
    charset: 'utf8mb4',
    poolSize: env.DB_POOL_SIZE,
    ssl: env.DB_SSL ? { rejectUnauthorized: false } : undefined,
    extra: { decimalNumbers: true, connectTimeout: 10_000, enableKeepAlive: true },
  };
}

/**
 * Opens the pool and pins every connection to UTC, because CURRENT_TIMESTAMP defaults follow the
 * session time zone and a managed MySQL server may not run in UTC.
 */
export async function openDataSource(options: DataSourceOptions): Promise<DataSource> {
  const ds = await new DataSource(options).initialize();
  const { pool } = ds.driver as unknown as {
    pool: { on(event: 'connection', cb: (c: { query(sql: string): void }) => void): void };
  };
  pool.on('connection', (connection) => connection.query(`SET time_zone = '+00:00'`));
  await ds.query(`SET time_zone = '+00:00'`); // The connection opened by initialize() predates the hook.
  return ds;
}

/** Connects with retries: in Compose and in the cloud, MySQL may still be starting. */
export async function connectWithRetry(env: Env, attempts = 30, delayMs = 2000): Promise<DataSource> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await openDataSource(dataSourceOptions(env));
    } catch (error) {
      if (attempt >= attempts) throw error;
      const code = (error as { code?: string }).code ?? 'UNKNOWN';
      process.stdout.write(
        `${JSON.stringify({ level: 40, time: Date.now(), msg: `MySQL not ready (${code}), attempt ${attempt}/${attempts}` })}\n`,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

/**
 * Applies pending migrations under a MySQL advisory lock, so that several API replicas
 * starting together do not run the same migration twice.
 */
export async function migrate(ds: DataSource): Promise<string[]> {
  const runner = ds.createQueryRunner();
  try {
    await runner.query(`SELECT GET_LOCK('agrisense:migrate', 120)`);
    const applied = await ds.runMigrations({ transaction: 'none' });
    return applied.map((m) => m.name);
  } finally {
    await runner.query(`SELECT RELEASE_LOCK('agrisense:migrate')`);
    await runner.release();
  }
}
