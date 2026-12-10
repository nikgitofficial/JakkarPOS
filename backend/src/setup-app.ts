import { ConsoleLogger, INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import type { RequestHandler } from 'express';
import helmet from 'helmet';
import { APP_CONFIG, type AppConfig } from './config/config.module';

export const API_PREFIX = 'api/v1';

/** Everything that is HTTP-level (shared by main.ts and the e2e tests, so tests exercise the real pipeline). */
export function setupApp(app: NestExpressApplication) {
  const cfg = app.get<AppConfig>(APP_CONFIG);

  app.disable('x-powered-by');
  app.set('trust proxy', cfg.trustProxy);
  app.setGlobalPrefix(API_PREFIX, { exclude: ['health', 'health/ready'] });
  app.useBodyParser('json', { limit: '512kb' });
  app.enableShutdownHooks();

  const strict = helmet(); // JSON API: default-src 'self', no framing, HSTS, nosniff …
  const docs = helmet({ contentSecurityPolicy: false }); // Swagger UI needs inline scripts
  const handlers: RequestHandler[] = [(req, res, next) => (req.path.startsWith('/docs') ? docs(req, res, next) : strict(req, res, next))];
  handlers.forEach((h) => app.use(h));
  app.use(compression());

  app.enableCors({
    origin: cfg.corsOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id'],
    exposedHeaders: ['Content-Disposition', 'X-Request-Id'],
    maxAge: 600,
  });

  if (cfg.swaggerEnabled) {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('RouteVan POS API').setDescription('Super admin, sub-admin and mobile van POS').setVersion('2.0').addBearerAuth().build(),
    );
    SwaggerModule.setup('docs', app, doc, { swaggerOptions: { persistAuthorization: true } });
  }
}

export const buildLogger = (cfg: Pick<AppConfig, 'NODE_ENV' | 'LOG_LEVEL'>) => {
  const levels = ['error', 'warn', 'log', 'debug', 'verbose'] as const;
  return new ConsoleLogger({ json: cfg.NODE_ENV === 'production', logLevels: [...levels.slice(0, levels.indexOf(cfg.LOG_LEVEL) + 1)] });
};

export type { INestApplication };
