import { Global, Module } from '@nestjs/common';
import { loadEnv, type Env } from './env';

export const APP_CONFIG = Symbol('APP_CONFIG');
export type AppConfig = Env;

/** Validates the environment once at boot (fail fast) and exposes the typed result for injection. */
@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: () => loadEnv() }],
  exports: [APP_CONFIG],
})
export class ConfigModule {}
