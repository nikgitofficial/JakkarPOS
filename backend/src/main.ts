import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { loadEnv } from './config/env';
import { buildLogger, setupApp } from './setup-app';

async function bootstrap() {
  const env = loadEnv(); // fails fast with a readable message
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: buildLogger(env), bufferLogs: true });
  setupApp(app);
  await app.listen(env.PORT, env.HOST);

  const server = app.getHttpServer();
  server.keepAliveTimeout = 65_000; // above typical load-balancer idle timeouts (60 s)
  server.headersTimeout = 66_000;
  server.requestTimeout = 30_000;
  new Logger('Bootstrap').log(`RouteVan API listening on ${env.HOST}:${env.PORT} (${env.NODE_ENV})${env.swaggerEnabled ? ' — docs at /docs' : ''}`);
}

bootstrap().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
