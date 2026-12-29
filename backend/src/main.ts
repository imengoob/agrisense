import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { Env, validateEnv } from './config/env';
import { connectWithRetry, migrate } from './database/data-source';
import { seedDemoData } from './database/seed';
import { buildOpenApi, configureApp } from './setup';

/** Migrates and seeds before the first request is accepted, so no manual database step is ever needed. */
async function prepareDatabase(env: Env): Promise<string> {
  if (!env.RUN_MIGRATIONS && !env.SEED_DEMO_DATA) return 'Database preparation skipped';
  const ds = await connectWithRetry(env);
  try {
    const applied = env.RUN_MIGRATIONS ? await migrate(ds) : [];
    const seeded = env.SEED_DEMO_DATA && (await seedDemoData(ds, env));
    return `Database ready: ${applied.length} migration(s) applied, demo data ${seeded ? 'created' : 'unchanged'}`;
  } finally {
    await ds.destroy();
  }
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    abortOnError: false,
    bodyParser: false,
  });
  const logger = app.get(Logger);
  app.useLogger(logger);
  configureApp(app);
  SwaggerModule.setup('api/docs', app, buildOpenApi(app), { jsonDocumentUrl: 'api/docs-json' });
  const port = app.get<ConfigService<Env, true>>(ConfigService).get('PORT', { infer: true });
  // No address: Node listens on IPv6 and IPv4, since private networks of some platforms use IPv6.
  await app.listen(port);
  logger.log(`AgriSense API listening on port ${port}`);
}

async function main(): Promise<void> {
  // ConfigModule loads .env files later; process.loadEnvFile covers this earlier step.
  for (const file of ['.env', '../.env']) {
    try {
      process.loadEnvFile(file);
    } catch {
      // The file is optional: containers receive their variables from the environment.
    }
  }
  process.stdout.write(
    `${JSON.stringify({ level: 30, time: Date.now(), msg: await prepareDatabase(validateEnv(process.env)) })}\n`,
  );
  await bootstrap();
}

main().catch((error: Error) => {
  process.stderr.write(
    `${JSON.stringify({ level: 60, time: Date.now(), msg: `Startup failed: ${error.message}` })}\n`,
  );
  process.exit(1);
});
