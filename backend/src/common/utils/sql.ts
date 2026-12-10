import type { Db } from '../../database/database.service';

/** Builds one multi-row INSERT (a single round trip instead of N). Table / column names are code constants, never user input. */
export async function insertMany(d: Db, table: string, columns: string[], rows: unknown[][], suffix = '') {
  if (!rows.length) return 0;
  const vals: unknown[] = [];
  const tuples = rows.map((r, i) => {
    vals.push(...r);
    return `(${columns.map((_, k) => `$${i * columns.length + k + 1}`).join(',')})`;
  });
  const res = await d.query(`INSERT INTO ${table} (${columns.join(',')}) VALUES ${tuples.join(',')} ${suffix}`, vals);
  return res.rowCount ?? 0;
}
