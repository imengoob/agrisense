import { INestApplication, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { createValidationPipe } from './common/validation';
import { Env } from './config/env';
import { REFRESH_COOKIE } from './modules/auth/auth.controller';

/** HTTP configuration shared by the server, the integration tests and the OpenAPI export. */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  app.set('trust proxy', config.get('TRUST_PROXY_HOPS', { infer: true }));
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  // Helmet's default policy, minus the forced HTTPS upgrade that would break plain-HTTP local use.
  app.use(helmet({ contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': null } } }));
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '256kb' });
  app.useGlobalPipes(createValidationPipe());
  const origins = config
    .get('CORS_ORIGINS', { infer: true })
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (origins.length > 0) app.enableCors({ origin: origins, credentials: true });
  app.enableShutdownHooks();
}

export function buildOpenApi(app: INestApplication): OpenAPIObject {
  const options = new DocumentBuilder()
    .setTitle('AgriSense API')
    .setDescription(
      'Multi-tenant irrigation monitoring. Sign in with `POST /api/v1/auth/login`, then send the access token as `Authorization: Bearer`. ' +
        'Gateways authenticate with `X-Ingestion-Key`. Every error follows the `ErrorResponse` schema. Timestamps are ISO 8601 in UTC.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .addCookieAuth(REFRESH_COOKIE, undefined, REFRESH_COOKIE)
    .addApiKey({ type: 'apiKey', in: 'header', name: 'X-Ingestion-Key' }, 'ingestion-key')
    .build();
  return SwaggerModule.createDocument(app, options);
}
