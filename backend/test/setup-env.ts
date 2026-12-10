// Runs before every test file: a throwaway database + fast, deterministic settings.
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5433/routevan_test',
  JWT_SECRET: 'test-secret-test-secret-test-secret-123456',
  BCRYPT_COST: '4',
  THROTTLE_ENABLED: 'false',
  AUTH_CACHE_TTL_MS: '0',
  AUTO_MIGRATE: 'true',
  SWAGGER_ENABLED: 'false',
  LOGIN_MAX_ATTEMPTS: '5',
  REFRESH_REUSE_GRACE_SECONDS: '20',
  LOG_LEVEL: 'error',
});
