import bcrypt from 'bcrypt';
import 'dotenv/config';
import { Pool } from 'pg';

(async () => {
  const email = (process.env.SUPERADMIN_EMAIL ?? '').trim().toLowerCase();
  const password = process.env.SUPERADMIN_PASSWORD ?? '';
  const name = process.env.SUPERADMIN_NAME?.trim() || 'Platform Owner';
  if (!email.includes('@')) throw new Error('Set SUPERADMIN_EMAIL');
  if (password.length < 12) throw new Error('SUPERADMIN_PASSWORD must be at least 12 characters');
  if (Buffer.byteLength(password) > 72) throw new Error('SUPERADMIN_PASSWORD must be at most 72 bytes (bcrypt limit)');
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false' } : undefined,
  });
  const hash = await bcrypt.hash(password, Number(process.env.BCRYPT_COST ?? 12));
  await pool.query(
    `INSERT INTO accounts (role,email,password_hash,name,approval_status,approved_at)
     VALUES ('SUPER_ADMIN',$1,$2,$3,'APPROVED',now())
     ON CONFLICT (lower(email)) DO UPDATE SET password_hash=$2, name=$3, failed_login_count=0, locked_until=NULL, tokens_valid_after=now()`,
    [email, hash, name],
  );
  console.log(`Super admin ready: ${email}`);
  await pool.end();
})().catch((e) => { console.error(e.message ?? e); process.exit(1); });
