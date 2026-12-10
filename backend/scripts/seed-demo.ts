/**
 * Demo data for local development: one approved sub-admin ("Demo Distribution"), items (box/pcs), a price list,
 * one approved van user with a subscription and a loaded van. NEVER run against production.
 *   npm run seed:demo        → logins are printed at the end
 */
import bcrypt from 'bcrypt';
import 'dotenv/config';
import { Pool } from 'pg';

const PASSWORD = 'Demo12345!';

(async () => {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed demo data in production');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const hash = await bcrypt.hash(PASSWORD, 10);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const sub = (await c.query(
      `INSERT INTO accounts (role,email,password_hash,name,business_name,invite_code,approval_status,approved_at)
       VALUES ('SUB_ADMIN','demo.subadmin@routevan.test',$1,'Demo Owner','Demo Distribution','DEMO22','APPROVED',now())
       ON CONFLICT (lower(email)) DO UPDATE SET password_hash=$1 RETURNING id`, [hash])).rows[0].id;
    await c.query(`INSERT INTO tax_profiles (owner_id, registered_name, tax_type) VALUES ($1,'Demo Distribution','NON_VAT') ON CONFLICT DO NOTHING`, [sub]);
    await c.query(`INSERT INTO price_lists (owner_id, name, is_default) VALUES ($1,'Standard',true) ON CONFLICT DO NOTHING`, [sub]);
    const items: [string, number, number, number][] = [['Lucky Me Pancit Canton', 24, 1000, 800], ['Coke 1.5L', 12, 7500, 6200], ['Eden Cheese 165g', 1, 4500, 3600]];
    const ids: string[] = [];
    for (const [name, box, price, cost] of items) {
      const r = await c.query(
        `INSERT INTO items (owner_id,name,pcs_per_box,price_cents,cost_cents) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT DO NOTHING RETURNING id`, [sub, name, box, price, cost]);
      ids.push(r.rows[0]?.id ?? (await c.query(`SELECT id FROM items WHERE owner_id=$1 AND name=$2 LIMIT 1`, [sub, name])).rows[0].id);
    }
    const user = (await c.query(
      `INSERT INTO accounts (role,email,password_hash,name,parent_id,created_by,approval_status,approved_at,plan,subscription_started_at,subscription_ends_at)
       VALUES ('USER','demo.van@routevan.test',$1,'Juan Dela Cruz',$2,$2,'APPROVED',now(),'MONTHLY',now(),now() + interval '30 days')
       ON CONFLICT (lower(email)) DO UPDATE SET password_hash=$1 RETURNING id`, [hash, sub])).rows[0].id;
    await c.query(
      `INSERT INTO van_profiles (account_id,van_number,plate_number,salesman_name,driver_name,helper_name,route)
       VALUES ($1,'VAN-01','ABC 1234','Juan Dela Cruz','Pedro Santos','Jose Reyes','Quezon City North') ON CONFLICT DO NOTHING`, [user]);
    const have = (await c.query(`SELECT count(*)::int n FROM van_inventory WHERE user_id=$1`, [user])).rows[0].n;
    if (!have) {
      for (const [i, id] of ids.entries()) {
        const pcs = [120, 60, 40][i]!;
        await c.query(`INSERT INTO van_inventory (user_id,item_id,qty_pcs) VALUES ($1,$2,$3)`, [user, id, pcs]);
        await c.query(`INSERT INTO stock_movements (user_id,item_id,delta_pcs,reason,note) VALUES ($1,$2,$3,'PICKLIST','demo seed')`, [user, id, pcs]);
      }
    }
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); await pool.end(); }
  console.log(`Demo ready.\n  sub-admin site : demo.subadmin@routevan.test / ${PASSWORD}\n  mobile app     : demo.van@routevan.test / ${PASSWORD}\n  (create the super admin with: npm run seed:superadmin)`);
})().catch((e) => { console.error(e.message ?? e); process.exit(1); });
