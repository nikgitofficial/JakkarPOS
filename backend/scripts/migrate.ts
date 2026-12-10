import 'dotenv/config';
import { Pool } from 'pg';
import { runMigrations } from '../src/database/migrator';

(async () => {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false' } : undefined,
  });
  const applied = await runMigrations(pool, (m) => console.log(m));
  console.log(applied.length ? `Applied ${applied.length} migration(s).` : 'Schema is up to date.');
  await pool.end();
})().catch((e) => { console.error(e.message ?? e); process.exit(1); });
