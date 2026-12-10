import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { notFound } from '../common/errors';
import { dateStr, dayEndExcl, dayStart, todayManila } from '../common/utils/dates';
import { insertMany } from '../common/utils/sql';
import { DatabaseService } from '../database/database.service';
import { ReportsService } from '../reports/reports.service';

export const ONLINE_MS = 5 * 60_000;
export const MOVING_MPS = 1;
/** Sharing, but no fix for this long → "signal lost" (the app sends a fix every ~15 s). */
export const STALE_SEC = 120;
/** An open session with no GPS for this long no longer counts as sharing (the sweeper closes it). */
export const SESSION_IDLE_MS = 30 * 60_000;

export type VanState = 'moving' | 'idle' | 'stale' | 'offline';
/**
 * Same states as the DTMTS dashboard. `sharing` = an open session that is still alive, or (older app builds that
 * never open a session) a fix in the last 5 minutes.
 */
export function vanState(p: { sessionStartedAt: Date | null; recordedAt: Date | null; speedMps: number | null }, now = Date.now()) {
  const ageSec = p.recordedAt ? Math.max(0, (now - p.recordedAt.getTime()) / 1000) : null;
  const lastActivity = Math.max(p.sessionStartedAt?.getTime() ?? 0, p.recordedAt?.getTime() ?? 0);
  const sharing = (!!p.sessionStartedAt && now - lastActivity < SESSION_IDLE_MS) || (ageSec != null && ageSec * 1000 < ONLINE_MS);
  const state: VanState = !sharing ? 'offline' : ageSec == null || ageSec > STALE_SEC ? 'stale' : (p.speedMps ?? 0) >= MOVING_MPS ? 'moving' : 'idle';
  return { sharing, state, ageSec: ageSec == null ? null : Math.round(ageSec) };
}

export const haversineKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const R = 6371, rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
/** Path length, ignoring GPS jitter (< 15 m hops) and impossible jumps (> 150 km/h between pings). */
export function pathKm(pts: { lat: number; lng: number; t: number }[]) {
  let km = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = haversineKm(pts[i - 1]!, pts[i]!);
    const hrs = (pts[i]!.t - pts[i - 1]!.t) / 3_600_000;
    if (d < 0.015) continue;
    if (hrs > 0 && d / hrs > 150) continue;
    km += d;
  }
  return km;
}

export const pingSchema = z.object({
  pings: z.array(z.object({
    lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
    accuracyM: z.number().min(0).optional(), speedMps: z.number().min(0).optional(), heading: z.number().min(0).max(360).optional(),
    batteryPct: z.number().int().min(0).max(100).optional(), recordedAt: z.string().datetime(),
  })).min(1).max(500),
});
export const dayQuery = z.object({ userId: z.string().uuid(), date: dateStr.default(() => todayManila()) });
export const dmrQuery = z.object({ date: dateStr.default(() => todayManila()), userId: z.string().uuid().optional() });

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Map tracking + Daily Monitoring Report (DMR) — sub-admin only. */
@Injectable()
export class TrackingService {
  constructor(private readonly db: DatabaseService, private readonly reports: ReportsService) {}

  async savePings(userId: string, pings: z.infer<typeof pingSchema>['pings']) {
    const now = Date.now();
    const ok = pings.filter((p) => { const t = Date.parse(p.recordedAt); return t <= now + 5 * 60_000 && t > now - 3 * 86_400_000; }); // drop clock-skewed / ancient pings
    const open = () => this.db.one(`SELECT 1 FROM tracking_sessions WHERE user_id=$1 AND ended_at IS NULL`, [userId]).then((r) => !!r);
    if (!ok.length) return { saved: 0, sharing: await open() };
    const saved = await insertMany(this.db, 'location_pings', ['user_id', 'lat', 'lng', 'accuracy_m', 'speed_mps', 'heading', 'battery_pct', 'recorded_at'],
      ok.map((p) => [userId, p.lat, p.lng, p.accuracyM ?? null, p.speedMps ?? null, p.heading ?? null, p.batteryPct ?? null, new Date(p.recordedAt)]),
      'ON CONFLICT (user_id, recorded_at) DO NOTHING');
    // latest position only moves forward in time (an offline backlog arriving late must not move the van backwards)
    const last = ok.reduce((a, b) => (Date.parse(b.recordedAt) > Date.parse(a.recordedAt) ? b : a));
    await this.db.query(
      `INSERT INTO van_locations (user_id, lat, lng, accuracy_m, speed_mps, heading, battery_pct, recorded_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (user_id) DO UPDATE SET lat=EXCLUDED.lat, lng=EXCLUDED.lng, accuracy_m=EXCLUDED.accuracy_m, speed_mps=EXCLUDED.speed_mps,
         heading=EXCLUDED.heading, battery_pct=EXCLUDED.battery_pct, recorded_at=EXCLUDED.recorded_at, updated_at=now()
       WHERE van_locations.recorded_at < EXCLUDED.recorded_at`,
      [userId, last.lat, last.lng, last.accuracyM ?? null, last.speedMps ?? null, last.heading ?? null, last.batteryPct ?? null, new Date(last.recordedAt)]);
    // `sharing` tells the app whether its session is still open (the sweeper may have closed it after a long dead zone)
    return { saved, sharing: await open() };
  }

  async live(ownerId: string) {
    const { rows } = await this.db.query(
      `WITH today AS (
         SELECT user_id, count(*)::int AS n, COALESCE(sum(total_cents),0)::bigint AS total
           FROM sales WHERE owner_id=$1 AND status='COMPLETED' AND sold_at >= $2 GROUP BY user_id)
       SELECT a.id, a.name, v.van_number, v.plate_number, v.route, v.driver_name,
              lp.lat, lp.lng, lp.accuracy_m, lp.speed_mps, lp.heading, lp.battery_pct, lp.recorded_at,
              os.id AS session_id, os.started_at AS session_started_at, os.device_brand, os.device_model,
              COALESCE(t.n,0) AS sales_today, COALESCE(t.total,0) AS total_today
         FROM accounts a LEFT JOIN van_profiles v ON v.account_id=a.id
         LEFT JOIN van_locations lp ON lp.user_id=a.id
         LEFT JOIN tracking_sessions os ON os.user_id=a.id AND os.ended_at IS NULL
         LEFT JOIN today t ON t.user_id=a.id
        WHERE a.parent_id=$1 AND a.role='USER' AND a.approval_status='APPROVED' ORDER BY v.van_number`, [ownerId, dayStart(todayManila())]);
    const now = Date.now();
    return rows.map((r) => {
      const fresh = r.recorded_at ? now - new Date(r.recorded_at).getTime() < ONLINE_MS : false;
      const st = vanState({ sessionStartedAt: r.session_started_at, recordedAt: r.recorded_at, speedMps: r.speed_mps }, now);
      return {
        userId: r.id, salesman: r.name, vanNumber: r.van_number, plateNumber: r.plate_number, route: r.route, driverName: r.driver_name,
        position: r.lat == null ? null : { lat: r.lat, lng: r.lng, accuracyM: r.accuracy_m, speedMps: r.speed_mps, heading: r.heading, batteryPct: r.battery_pct, recordedAt: r.recorded_at },
        online: fresh, moving: fresh && (r.speed_mps ?? 0) > MOVING_MPS,
        salesToday: r.sales_today, totalTodayCents: Number(r.total_today),
        // DTMTS-style fields (added; the fields above are unchanged for existing screens)
        sharing: st.sharing, state: st.state, ageSec: st.ageSec,
        session: r.session_id ? { id: r.session_id, startedAt: r.session_started_at, device: [r.device_brand, r.device_model].filter(Boolean).join(' ') || null } : null,
      };
    });
  }

  async route(ownerId: string, userId: string, date: string) {
    const a = await this.db.one(`SELECT a.name, v.van_number FROM accounts a LEFT JOIN van_profiles v ON v.account_id=a.id WHERE a.id=$1 AND a.role='USER' AND a.parent_id=$2`, [userId, ownerId]);
    if (!a) throw notFound('User');
    const s = dayStart(date), e = dayEndExcl(date);
    const [pings, sales] = await Promise.all([
      this.db.query(`SELECT lat, lng, speed_mps, recorded_at FROM location_pings WHERE user_id=$1 AND recorded_at >= $2 AND recorded_at < $3 ORDER BY recorded_at`, [userId, s, e]),
      this.db.query(`SELECT id, invoice_label, customer_name, total_cents, lat, lng, sold_at, status FROM sales WHERE user_id=$1 AND sold_at >= $2 AND sold_at < $3 ORDER BY sold_at`, [userId, s, e]),
    ]);
    const pts = pings.rows.map((p) => ({ lat: p.lat, lng: p.lng, t: new Date(p.recorded_at).getTime() }));
    return {
      date, salesman: a.name, vanNumber: a.van_number, distanceKm: r2(pathKm(pts)),
      points: pings.rows.map((p) => ({ lat: p.lat, lng: p.lng, speedMps: p.speed_mps, at: p.recorded_at })),
      stops: sales.rows.map((x) => ({ saleId: x.id, invoice: x.invoice_label, customer: x.customer_name, totalCents: x.total_cents, lat: x.lat, lng: x.lng, at: x.sold_at, status: x.status })),
    };
  }

  /**
   * DMR — one row per van for a Manila day: time on the road, distance, invoices & sales by payment type, inventory movement.
   * Four set-based queries for ALL vans (distance is computed in SQL with window functions) instead of ~5 queries per van.
   */
  async dmr(ownerId: string, date: string, onlyUser?: string) {
    const { rows: vans } = await this.db.query(
      `SELECT a.id, a.name, v.van_number, v.plate_number, v.driver_name, v.helper_name, v.route FROM accounts a LEFT JOIN van_profiles v ON v.account_id=a.id
        WHERE a.parent_id=$1 AND a.role='USER' AND a.approval_status='APPROVED' ${onlyUser ? 'AND a.id=$2' : ''} ORDER BY v.van_number`,
      onlyUser ? [ownerId, onlyUser] : [ownerId]);
    if (!vans.length) return { date, vans: [] };
    const ids = vans.map((v) => v.id as string);
    const s = dayStart(date), e = dayEndExcl(date);
    const range = { from: date, to: date };

    const [pings, sales, pay, recon] = await Promise.all([
      this.db.query(
        `WITH p AS (
           SELECT user_id, lat, lng, recorded_at,
                  lag(lat) OVER w AS plat, lag(lng) OVER w AS plng, lag(recorded_at) OVER w AS pt
             FROM location_pings WHERE user_id = ANY($1::uuid[]) AND recorded_at >= $2 AND recorded_at < $3
           WINDOW w AS (PARTITION BY user_id ORDER BY recorded_at)
         ), seg AS (
           SELECT user_id, recorded_at,
                  CASE WHEN plat IS NULL THEN 0 ELSE 2*6371*asin(sqrt(LEAST(1, power(sin(radians(lat-plat)/2),2) + cos(radians(plat))*cos(radians(lat))*power(sin(radians(lng-plng)/2),2)))) END AS d_km,
                  extract(epoch FROM (recorded_at - pt))/3600.0 AS hrs
             FROM p
         )
         SELECT user_id, count(*)::int AS ping_count, min(recorded_at) AS first_ping, max(recorded_at) AS last_ping,
                COALESCE(sum(d_km) FILTER (WHERE d_km >= 0.015 AND NOT (hrs > 0 AND d_km / hrs > 150)),0)::float8 AS km
           FROM seg GROUP BY user_id`, [ids, s, e]),
      this.db.query(
        `SELECT user_id, count(*) FILTER (WHERE status='COMPLETED')::int AS done, count(*) FILTER (WHERE status='VOIDED')::int AS voided,
                COALESCE(sum(total_cents) FILTER (WHERE status='COMPLETED'),0)::bigint AS total
           FROM sales WHERE user_id = ANY($1::uuid[]) AND sold_at >= $2 AND sold_at < $3 GROUP BY user_id`, [ids, s, e]),
      this.db.query(
        `SELECT s.user_id, sp.method, sum(sp.amount_cents)::bigint AS total FROM sale_payments sp JOIN sales s ON s.id=sp.sale_id
          WHERE s.user_id = ANY($1::uuid[]) AND s.status='COMPLETED' AND s.sold_at >= $2 AND s.sold_at < $3 GROUP BY s.user_id, sp.method`, [ids, s, e]),
      this.reports.inventoryRecon(ids, range),
    ]);
    const pg = new Map(pings.rows.map((r) => [r.user_id, r]));
    const sl = new Map(sales.rows.map((r) => [r.user_id, r]));
    return {
      date,
      vans: vans.map((v) => {
        const p = pg.get(v.id), x = sl.get(v.id);
        return {
          userId: v.id, salesman: v.name, vanNumber: v.van_number, plateNumber: v.plate_number, driverName: v.driver_name, helperName: v.helper_name, route: v.route,
          firstPingAt: p?.first_ping ?? null, lastPingAt: p?.last_ping ?? null,
          hoursOnRoad: p && p.ping_count > 1 ? Math.round(((new Date(p.last_ping).getTime() - new Date(p.first_ping).getTime()) / 3_600_000) * 10) / 10 : 0,
          distanceKm: r2(p?.km ?? 0), pingCount: p?.ping_count ?? 0,
          invoiceCount: x?.done ?? 0, voidedCount: x?.voided ?? 0, totalSalesCents: Number(x?.total ?? 0),
          byPayment: pay.rows.filter((q) => q.user_id === v.id).map((q) => ({ method: q.method, totalCents: Number(q.total) })),
          inventory: this.reports.sumRecon(recon.filter((r) => r.userId === v.id)),
        };
      }),
    };
  }
}


