import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { z } from 'zod';
import { notFound } from '../common/errors';
import { likeTerm } from '../common/utils/schemas';
import { DatabaseService } from '../database/database.service';

/** A session with no GPS for this long is closed by the sweeper ("timeout"), same as DTMTS. */
export const SESSION_TIMEOUT_MIN = 30;

const devStr = z.string().trim().max(80).nullish();
export const startSchema = z.object({
  device: z.object({ name: devStr, brand: devStr, model: devStr, osName: devStr, osVersion: devStr, appVersion: devStr }).partial().optional(),
  /** true = keep the session that is already open (app restart, offline retry); false = the salesman tapped Start */
  resume: z.boolean().default(false),
});
export type StartBody = z.infer<typeof startSchema>;
export const stopSchema = z.object({ reason: z.enum(['driver', 'logout']).default('driver') });

export const historyQuery = z.object({ userId: z.string().uuid(), hours: z.coerce.number().int().min(1).max(48).default(6) });

export const sessionsQuery = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum(['all', 'live', 'ended']).default('all'),
  days: z.coerce.number().int().min(0).max(365).default(7), // 0 = all time
  userId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  format: z.enum(['json', 'csv']).default('json'),
});
export type SessionsQuery = z.infer<typeof sessionsQuery>;

const clean = (v: string | null | undefined) => (v ? v : null);

/** Per-session stats come from the GPS pings recorded during the session (pings are kept PINGS_RETENTION_DAYS). */
const SESSION_SQL = `
  SELECT s.id, s.user_id, a.name AS salesman, a.email, a.phone,
         v.van_number, v.plate_number, v.route, v.driver_name,
         s.started_at, s.ended_at, s.end_reason,
         s.device_name, s.device_brand, s.device_model, s.os_name, s.os_version, s.app_version, s.ip_address,
         extract(epoch FROM (COALESCE(s.ended_at, now()) - s.started_at))::float8 AS duration_sec,
         st.points, st.distance_km, st.max_speed, l.recorded_at AS last_seen_at
    FROM tracking_sessions s
    JOIN accounts a ON a.id = s.user_id
    LEFT JOIN van_profiles v ON v.account_id = s.user_id
    LEFT JOIN van_locations l ON l.user_id = s.user_id
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS points, max(speed_mps)::float8 AS max_speed,
             COALESCE(sum(d_km) FILTER (WHERE d_km >= 0.015 AND NOT (hrs > 0 AND d_km / hrs > 150)), 0)::float8 AS distance_km
        FROM (
          SELECT speed_mps,
                 CASE WHEN plat IS NULL THEN 0 ELSE 2*6371*asin(sqrt(LEAST(1, power(sin(radians(lat-plat)/2),2) + cos(radians(plat))*cos(radians(lat))*power(sin(radians(lng-plng)/2),2)))) END AS d_km,
                 extract(epoch FROM (recorded_at - pt))/3600.0 AS hrs
            FROM (
              SELECT lat, lng, speed_mps, recorded_at, lag(lat) OVER w AS plat, lag(lng) OVER w AS plng, lag(recorded_at) OVER w AS pt
                FROM location_pings
               WHERE user_id = s.user_id AND recorded_at >= s.started_at AND recorded_at <= COALESCE(s.ended_at, now())
              WINDOW w AS (ORDER BY recorded_at)
            ) p
        ) x
    ) st ON true`;

/** Van tracking sessions: Start / Stop sharing, timeout sweeper, session logs and trail history. */
@Injectable()
export class TrackingSessionsService {
  private readonly log = new Logger('Tracking');
  constructor(private readonly db: DatabaseService) {}

  // ───────────── mobile ─────────────

  /** Opens a session (closing any left open as "replaced"), or keeps the open one when resume=true. */
  async start(userId: string, b: StartBody, ip: string | null) {
    const d = b.device ?? {};
    const addr = (ip ?? '').replace(/^::ffff:/, '').slice(0, 45) || null;
    return this.db.tx(async (c) => {
      // serialise concurrent starts for the same van (double tap, offline retry racing the button)
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`track:${userId}`]);
      if (b.resume) {
        const open = (await c.query(`SELECT id, started_at FROM tracking_sessions WHERE user_id=$1 AND ended_at IS NULL`, [userId])).rows[0];
        if (open) return { sessionId: open.id as string, startedAt: open.started_at as Date, resumed: true };
      }
      await c.query(`UPDATE tracking_sessions SET ended_at=now(), end_reason='replaced' WHERE user_id=$1 AND ended_at IS NULL`, [userId]);
      const row = (await c.query(
        `INSERT INTO tracking_sessions (user_id, device_name, device_brand, device_model, os_name, os_version, app_version, ip_address)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, started_at`,
        [userId, clean(d.name), clean(d.brand), clean(d.model), clean(d.osName), clean(d.osVersion), clean(d.appVersion), addr])).rows[0];
      return { sessionId: row.id as string, startedAt: row.started_at as Date, resumed: false };
    });
  }

  async stop(userId: string, reason: 'driver' | 'logout') {
    const r = await this.db.query(`UPDATE tracking_sessions SET ended_at=now(), end_reason=$2 WHERE user_id=$1 AND ended_at IS NULL`, [userId, reason]);
    return { ok: true, closed: (r.rowCount ?? 0) > 0 };
  }

  async status(userId: string) {
    const r = await this.db.one(
      `SELECT s.id, s.started_at, l.recorded_at FROM accounts a
         LEFT JOIN tracking_sessions s ON s.user_id=a.id AND s.ended_at IS NULL
         LEFT JOIN van_locations l ON l.user_id=a.id WHERE a.id=$1`, [userId]);
    return { sharing: !!r?.id, sessionId: r?.id ?? null, startedAt: r?.started_at ?? null, lastFixAt: r?.recorded_at ?? null };
  }

  // ───────────── housekeeping ─────────────

  /** Close sessions whose van went silent (phone died, app killed, no signal) — every 5 minutes. */
  @Cron('*/5 * * * *')
  async sweep() {
    try {
      const r = await this.db.query(
        `UPDATE tracking_sessions s
            SET ended_at = GREATEST(s.started_at, COALESCE(l.recorded_at, s.started_at)), end_reason = 'timeout'
           FROM accounts a LEFT JOIN van_locations l ON l.user_id = a.id
          WHERE a.id = s.user_id AND s.ended_at IS NULL
            AND now() - GREATEST(s.started_at, COALESCE(l.recorded_at, s.started_at)) > make_interval(mins => $1)`, [SESSION_TIMEOUT_MIN]);
      if (r.rowCount) this.log.log(`Closed ${r.rowCount} silent tracking session(s)`);
      return r.rowCount ?? 0;
    } catch (e) {
      this.log.error(`Session sweep failed: ${(e as Error).message}`);
      return 0;
    }
  }

  // ───────────── sub-admin ─────────────

  /** Breadcrumb trail for the last N hours, thinned to ~1500 points (one per time bucket). */
  async history(ownerId: string, userId: string, hours: number) {
    const own = await this.db.one(`SELECT 1 FROM accounts WHERE id=$1 AND role='USER' AND parent_id=$2`, [userId, ownerId]);
    if (!own) throw notFound('User');
    const bucket = Math.max(5, (hours * 3600) / 1500);
    const { rows } = await this.db.query(
      `SELECT DISTINCT ON (bucket) lat, lng, speed_mps, recorded_at FROM (
         SELECT lat, lng, speed_mps, recorded_at, floor(extract(epoch FROM recorded_at) / $2::float8)::bigint AS bucket
           FROM location_pings WHERE user_id=$1 AND recorded_at > now() - make_interval(hours => $3::int)
       ) s ORDER BY bucket, recorded_at DESC`, [userId, bucket, hours]);
    return { userId, hours, points: rows.map((p) => ({ lat: p.lat, lng: p.lng, speedMps: p.speed_mps, at: p.recorded_at })) };
  }

  private filter(ownerId: string, f: Pick<SessionsQuery, 'q' | 'status' | 'days' | 'userId'>) {
    const where = [`a.parent_id = $1`];
    const params: unknown[] = [ownerId];
    if (f.userId) { params.push(f.userId); where.push(`s.user_id = $${params.length}`); }
    if (f.q) {
      params.push(likeTerm(f.q));
      const n = `$${params.length}`;
      where.push(`(a.name ILIKE ${n} OR v.van_number ILIKE ${n} OR v.plate_number ILIKE ${n} OR a.phone ILIKE ${n}
        OR s.device_name ILIKE ${n} OR s.device_brand ILIKE ${n} OR s.device_model ILIKE ${n} OR s.ip_address ILIKE ${n})`);
    }
    if (f.status === 'live') where.push('s.ended_at IS NULL');
    if (f.status === 'ended') where.push('s.ended_at IS NOT NULL');
    if (f.days > 0) { params.push(f.days); where.push(`s.started_at > now() - make_interval(days => $${params.length}::int)`); }
    return { where: where.join(' AND '), params };
  }

  async sessions(ownerId: string, f: SessionsQuery, limitOverride?: number) {
    const { where, params } = this.filter(ownerId, f);
    const limit = limitOverride ?? f.pageSize;
    const offset = limitOverride ? 0 : (f.page - 1) * f.pageSize;
    const [list, sum] = await Promise.all([
      this.db.query(`${SESSION_SQL} WHERE ${where} ORDER BY s.started_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, offset]),
      this.db.query(
        `SELECT count(*)::int AS total, (count(*) FILTER (WHERE s.ended_at IS NULL))::int AS live, count(DISTINCT s.user_id)::int AS vans,
                COALESCE(avg(extract(epoch FROM (s.ended_at - s.started_at))) FILTER (WHERE s.ended_at IS NOT NULL), 0)::float8 AS avg_sec
           FROM tracking_sessions s JOIN accounts a ON a.id = s.user_id LEFT JOIN van_profiles v ON v.account_id = s.user_id WHERE ${where}`, params),
    ]);
    const s = sum.rows[0];
    return {
      items: list.rows.map((r) => ({
        id: r.id, userId: r.user_id, salesman: r.salesman, email: r.email, phone: r.phone,
        vanNumber: r.van_number, plateNumber: r.plate_number, route: r.route, driverName: r.driver_name,
        startedAt: r.started_at, endedAt: r.ended_at, endReason: r.end_reason, live: r.ended_at == null,
        device: { name: r.device_name, brand: r.device_brand, model: r.device_model, osName: r.os_name, osVersion: r.os_version, appVersion: r.app_version },
        ipAddress: r.ip_address, durationSec: Math.round(r.duration_sec), points: r.points ?? 0,
        distanceKm: Math.round((r.distance_km ?? 0) * 100) / 100, maxSpeedMps: r.max_speed, lastSeenAt: r.last_seen_at,
      })),
      page: f.page, pageSize: limit, total: s.total, totalPages: Math.max(1, Math.ceil(s.total / f.pageSize)),
      summary: { total: s.total, live: s.live, vans: s.vans, avgSec: Math.round(s.avg_sec) },
    };
  }
}
