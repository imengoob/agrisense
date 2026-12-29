import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { mkdirSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { AppModule } from './app.module';
import { buildOpenApi, configureApp } from './setup';

/** Exports the OpenAPI document. Needs the usual environment and a reachable MySQL. */
async function run(target: string): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
  configureApp(app);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(buildOpenApi(app), null, 2)}\n`);
  await app.close();
}

run(process.argv[2] ?? 'openapi.json').then(
  () => process.exit(0),
  (error: Error) => {
    process.stderr.write(`${error.stack}\n`);
    process.exit(1);
  },
);
