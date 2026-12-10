import fs from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';

/** Directory that holds the numbered .sql files (works from src/ with tsx and from dist/ after the build). */
export const MIGRATIONS_DIR = process.env.MIGRATIONS_DIR ?? path.resolve(__dirname, '..', '..', 'sql', 'migrations');

/**
 * Minimal, safe migration runner:
 *  - versioned files (001_*.sql, 002_*.sql …) applied in order, each inside its own transaction
 *  - recorded in schema_migrations, so a file never runs twice
 *  - a Postgres advisory lock serialises concurrent boots (several API instances starting together)
 */
export async function runMigrations(pool: Pool, log: (m: string) => void = () => undefined): Promise<string[]> {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d+.*\.sql$/.test(f)).sort();
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock(727274)');
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
    );
    const done = new Set((await client.query('SELECT version FROM schema_migrations')).rows.map((r) => r.version as string));
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [f]);
        await client.query('COMMIT');
        applied.push(f);
        log(`applied ${f}`);
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw new Error(`Migration ${f} failed: ${(e as Error).message}`);
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(727274)').catch(() => undefined);
    client.release();
  }
  return applied;
}
