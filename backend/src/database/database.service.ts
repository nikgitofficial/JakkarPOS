import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool, types, type PoolClient, type QueryResultRow } from 'pg';

// DATE columns (e.g. ATP / PTI dates) stay 'YYYY-MM-DD' strings — no timezone-shifted JS Date objects
types.setTypeParser(1082, (v: string) => v);
import { APP_CONFIG, type AppConfig } from '../config/config.module';
import { runMigrations } from './migrator';

/** Anything that can run a query: the pool or a transaction client. */
export interface Db {
  query<R extends QueryResultRow = any>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }>;
}

/** First row or null. */
export const one = async <R extends QueryResultRow = any>(d: Db, text: string, params?: unknown[]): Promise<R | null> =>
  (await d.query<R>(text, params)).rows[0] ?? null;

const RETRYABLE = new Set(['40001', '40P01']); // serialization failure, deadlock

@Injectable()
export class DatabaseService implements Db, OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Database');
  readonly pool: Pool;

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {
    this.pool = new Pool({
      connectionString: cfg.DATABASE_URL,
      ssl: cfg.DATABASE_SSL ? { rejectUnauthorized: cfg.DATABASE_SSL_REJECT_UNAUTHORIZED } : undefined,
      max: cfg.DB_POOL_MAX,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: cfg.DB_STATEMENT_TIMEOUT_MS,
      idle_in_transaction_session_timeout: 30_000,
      application_name: 'routevan-api',
    });
    // an idle client dying (DB restart) must not crash the process
    this.pool.on('error', (e) => this.log.error(`Idle client error: ${e.message}`));
  }

  async onModuleInit() {
    if (this.cfg.AUTO_MIGRATE) {
      const applied = await runMigrations(this.pool, (m) => this.log.log(m));
      if (applied.length) this.log.log(`Applied ${applied.length} migration(s)`);
    }
    await this.pool.query('SELECT 1'); // fail fast when the database is unreachable
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  query<R extends QueryResultRow = any>(text: string, params?: unknown[]) {
    return this.pool.query<R>(text, params as any[]);
  }

  one<R extends QueryResultRow = any>(text: string, params?: unknown[]) {
    return one<R>(this.pool, text, params);
  }

  /**
   * Runs `fn` in a transaction. Retries (max 2×) on deadlock / serialization failures, which are
   * transient by definition; every other error rolls back and propagates.
   */
  async tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const c = await this.pool.connect();
      try {
        await c.query('BEGIN');
        const out = await fn(c);
        await c.query('COMMIT');
        return out;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => undefined);
        if (attempt < 2 && RETRYABLE.has((e as { code?: string }).code ?? '')) continue;
        throw e;
      } finally {
        c.release();
      }
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
}
