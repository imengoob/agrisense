import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';

/**
 * Integration tests run against a real MySQL: constraints, locks and window functions are part of what is
 * tested. The database named by TEST_DB_NAME is dropped and recreated for every suite.
 */
export const PASSWORD = 'integration-password';
export const KEYS = { oasis: 'test-oasis-key', sahel: 'test-sahel-key' };

Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DB_HOST: process.env.TEST_DB_HOST ?? '127.0.0.1',
  DB_PORT: process.env.TEST_DB_PORT ?? '3306',
  DB_USER: process.env.TEST_DB_USER ?? 'root',
  DB_PASSWORD: process.env.TEST_DB_PASSWORD ?? 'root',
  DB_NAME: process.env.TEST_DB_NAME ?? 'agrisense_test',
  JWT_SECRET: 'integration-test-secret-0123456789abcdef',
  DEMO_PASSWORD: PASSWORD,
  SIMULATOR_KEYS: `${KEYS.oasis},${KEYS.sahel}`,
  RATE_LIMIT_PER_MINUTE: '100000',
  LOGIN_RATE_LIMIT_PER_MINUTE: '1000',
  INGEST_RATE_LIMIT_PER_MINUTE: '100000',
  SEED_DEMO_DATA: 'false',
  RUN_MIGRATIONS: 'false',
});

export interface Harness {
  app: NestExpressApplication;
  db: DataSource;
  http: () => ReturnType<typeof request>;
  /** Signs in and returns helpers bound to that user. */
  as: (email: string) => Promise<Client>;
  ingest: (key: string, readings: object[]) => request.Test;
  close: () => Promise<void>;
}

export interface Client {
  id: number;
  organizationId: number;
  get: (path: string) => request.Test;
  post: (path: string, body?: object) => request.Test;
  patch: (path: string, body: object) => request.Test;
}

export async function startApp(): Promise<{ app: NestExpressApplication; db: DataSource }> {
  // Imported late, once the environment above is in place.
  const { AppModule } = await import('../src/app.module');
  const { configureApp } = await import('../src/setup');
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = module.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app);
  await app.init();
  return { app, db: app.get(DataSource) };
}

export async function createHarness(): Promise<Harness> {
  const { createConnection } = await import('mysql2/promise');
  const { connectWithRetry, migrate } = await import('../src/database/data-source');
  const { seedDemoData } = await import('../src/database/seed');
  const { validateEnv } = await import('../src/config/env');
  const env = validateEnv(process.env);

  const admin = await createConnection({
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
  });
  await admin.query(`DROP DATABASE IF EXISTS \`${env.DB_NAME}\``);
  await admin.query(`CREATE DATABASE \`${env.DB_NAME}\``);
  await admin.end();
  const ds = await connectWithRetry(env, 3);
  await migrate(ds);
  await seedDemoData(ds, env, 1);
  await ds.destroy();

  const { app, db } = await startApp();
  const http = () => request(app.getHttpServer());
  return {
    app,
    db,
    http,
    as: async (email) => {
      const { body } = await http()
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD })
        .expect(200);
      const auth = `Bearer ${body.accessToken}`;
      const { id, organizationId } = body.user;
      return {
        id,
        organizationId,
        get: (path) => http().get(`/api/v1${path}`).set('Authorization', auth),
        post: (path, payload = {}) => http().post(`/api/v1${path}`).set('Authorization', auth).send(payload),
        patch: (path, payload) => http().patch(`/api/v1${path}`).set('Authorization', auth).send(payload),
      };
    },
    ingest: (key, readings) =>
      http().post('/api/v1/telemetry/readings').set('X-Ingestion-Key', key).send({ readings }),
    close: () => app.close(),
  };
}

let tick = Date.now() - 60_000;
/** Strictly increasing timestamps, so that consecutive test readings are never late or duplicated by accident. */
export const nextTime = () => new Date((tick += 25)).toISOString();
export const reading = (serial: string, value: number, recordedAt = nextTime()) => ({
  serial,
  value,
  recordedAt,
});
