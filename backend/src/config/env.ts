import { z } from 'zod';

const bool = (def: 'true' | 'false') => z.enum(['true', 'false']).default(def).transform((v) => v === 'true');

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(0).max(65535).default(4000),
    HOST: z.string().default('0.0.0.0'),
    LOG_LEVEL: z.enum(['error', 'warn', 'log', 'debug', 'verbose']).default('log'),

    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    DATABASE_SSL: bool('false'),
    DATABASE_SSL_REJECT_UNAUTHORIZED: bool('true'),
    DB_POOL_MAX: z.coerce.number().int().min(2).max(200).default(20),
    DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(1000).default(15_000),
    AUTO_MIGRATE: bool('false'),

    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    ACCESS_TOKEN_TTL: z.string().default('15m'),
    WEB_TOKEN_TTL: z.string().default('8h'),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    REFRESH_REUSE_GRACE_SECONDS: z.coerce.number().int().min(0).max(120).default(20),
    BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
    LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(50).default(8),
    LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    AUTH_CACHE_TTL_MS: z.coerce.number().int().min(0).max(60_000).default(5000),

    CORS_ORIGINS: z.string().default('*'),
    TRUST_PROXY: z.string().default('0'),
    THROTTLE_ENABLED: bool('true'),
    THROTTLE_LIMIT: z.coerce.number().int().min(10).default(1000),
    SWAGGER_ENABLED: z.enum(['true', 'false']).optional(),

    PLAN_MONTHLY_PRICE_CENTS: z.coerce.number().int().min(0).default(29_900),
    PLAN_YEARLY_PRICE_CENTS: z.coerce.number().int().min(0).default(299_900),
    PAYMENT_INSTRUCTIONS: z.string().default('Pay via GCash or Maya, then send the reference number to your administrator.'),
    SUPPORT_CONTACT: z.string().optional().transform((v) => (v ? v : undefined)),
    PINGS_RETENTION_DAYS: z.coerce.number().int().min(1).default(90),
  })
  .superRefine((e, ctx) => {
    if (e.NODE_ENV !== 'production') return;
    if (e.CORS_ORIGINS.trim() === '*') ctx.addIssue({ code: 'custom', path: ['CORS_ORIGINS'], message: "'*' is not allowed in production — list your site origins" });
    if (/change-me|secret|password/i.test(e.JWT_SECRET)) ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'Looks like a placeholder — generate a random value' });
    if (e.BCRYPT_COST < 10) ctx.addIssue({ code: 'custom', path: ['BCRYPT_COST'], message: 'Use at least 10 in production' });
  });

export type Env = z.infer<typeof envSchema> & { swaggerEnabled: boolean; corsOrigins: string[] | true; trustProxy: boolean | number | string };

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  • ${i.path.join('.') || 'env'}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  const tp = e.TRUST_PROXY.trim().toLowerCase();
  return {
    ...e,
    swaggerEnabled: e.SWAGGER_ENABLED ? e.SWAGGER_ENABLED === 'true' : e.NODE_ENV !== 'production',
    corsOrigins: e.CORS_ORIGINS.trim() === '*' ? true : e.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    trustProxy: tp === 'false' || tp === '0' || tp === '' ? false : tp === 'true' ? true : /^\d+$/.test(tp) ? Number(tp) : e.TRUST_PROXY,
  };
}
