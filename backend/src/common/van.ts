import type { DatabaseService } from '../database/database.service';

/** Which van a stock screen or printout is about. */
export async function vanInfo(db: DatabaseService, userId: string) {
  const r = await db.one(
    `SELECT a.name, v.van_number, v.plate_number, v.salesman_name, v.route
       FROM accounts a LEFT JOIN van_profiles v ON v.account_id=a.id WHERE a.id=$1`, [userId]);
  return {
    userId, vanNumber: (r?.van_number ?? null) as string | null, plateNumber: (r?.plate_number ?? null) as string | null,
    salesman: (r?.salesman_name ?? r?.name ?? null) as string | null, route: (r?.route ?? null) as string | null,
  };
}
