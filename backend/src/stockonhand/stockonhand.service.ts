import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { badRequest, notFound } from '../common/errors';
import type { Actor } from '../common/types';
import { rangeBounds, withDateRange } from '../common/utils/dates';
import { offsetOf, pageOut, pageQuery } from '../common/utils/schemas';
import { insertMany } from '../common/utils/sql';
import { vanInfo } from '../common/van';
import { DatabaseService, one } from '../database/database.service';
import { InventoryService } from '../inventory/inventory.service';

const lineSchema = z.object({ itemId: z.string().uuid(), countedPcs: z.number().int().min(0).max(1_000_000) });
const linesSchema = z.array(lineSchema).min(1).max(300);

/** The salesman's physical count: applied at once, no approval step. */
export const stockCountBody = z.object({ note: z.string().trim().max(300).optional(), lines: linesSchema });
/** The sub-admin counts a van directly. */
export const stockCountCreateBody = stockCountBody.extend({ userId: z.string().uuid() });
export const stockCountListQuery = withDateRange({ ...pageQuery.shape, userId: z.string().uuid().optional() });

const lineOut = (l: any) => ({
  itemId: l.item_id, name: l.name_snapshot, pcsPerBox: l.pcs_per_box,
  systemPcs: l.system_pcs, countedPcs: l.counted_pcs, variancePcs: l.variance_pcs,
});

const out = (r: any, lines?: any[]) => ({
  id: r.id, number: r.number, countedByRole: r.counted_by_role, note: r.note,
  userId: r.user_id, salesman: r.salesman_name, vanNumber: r.van_number, createdAt: r.created_at,
  lineCount: Number(r.line_count), systemPcs: Number(r.system_pcs), countedPcs: Number(r.counted_pcs),
  shortagePcs: Number(r.shortage_pcs), overagePcs: Number(r.overage_pcs),
  shortageCents: Number(r.shortage_cents), overageCents: Number(r.overage_cents),
  lines: lines?.map(lineOut),
});

const LIST_SQL = `SELECT c.*, a.name AS salesman_name, v.van_number, t.line_count, t.system_pcs, t.counted_pcs, t.shortage_pcs, t.overage_pcs, t.shortage_cents, t.overage_cents
    FROM stock_counts c JOIN accounts a ON a.id=c.user_id LEFT JOIN van_profiles v ON v.account_id=c.user_id
    LEFT JOIN LATERAL (
      SELECT count(*) AS line_count, coalesce(sum(l.system_pcs),0) AS system_pcs, coalesce(sum(l.counted_pcs),0) AS counted_pcs,
             coalesce(sum(-l.variance_pcs) FILTER (WHERE l.variance_pcs < 0),0) AS shortage_pcs,
             coalesce(sum(l.variance_pcs) FILTER (WHERE l.variance_pcs > 0),0) AS overage_pcs,
             coalesce(sum(-l.variance_pcs::bigint * i.price_cents) FILTER (WHERE l.variance_pcs < 0),0) AS shortage_cents,
             coalesce(sum(l.variance_pcs::bigint * i.price_cents) FILTER (WHERE l.variance_pcs > 0),0) AS overage_cents
        FROM stock_count_lines l JOIN items i ON i.id=l.item_id WHERE l.stock_count_id=c.id) t ON true`;

/**
 * STOCK ON HAND = the real physical count.
 *  - van_inventory.qty_pcs is the stock on hand the app sells from.
 *  - Recording a count sets it to the counted quantity right away. The difference is booked in the stock ledger as an
 *    ADJUSTMENT (shortage / overage), so beginning → ending inventory and the stock card still add up.
 *  - Every count is kept (who, when, system vs counted, variance) and the last count is stored on the van's stock row.
 */
@Injectable()
export class StockOnHandService {
  constructor(private readonly db: DatabaseService, private readonly audit: AuditService, private readonly inventory: InventoryService) {}

  /** Current stock on hand of one van, with the last physical count of every item and what moved since. */
  async onHand(userId: string) {
    const { rows } = await this.db.query(
      `SELECT i.id, i.name, i.sku, i.barcode, i.pcs_per_box, i.price_cents, i.low_stock_threshold, vi.qty_pcs, vi.counted_pcs, vi.counted_at,
              CASE WHEN vi.counted_at IS NULL THEN 0 ELSE
                COALESCE((SELECT sum(m.delta_pcs) FROM stock_movements m WHERE m.user_id=vi.user_id AND m.item_id=vi.item_id AND m.created_at > vi.counted_at),0)
              END::int AS since_count,
              (SELECT max(m.created_at) FROM stock_movements m WHERE m.user_id=vi.user_id AND m.item_id=vi.item_id) AS last_movement_at,
              (SELECT jsonb_build_object('id', w.id, 'name', w.name) FROM stock_movements m JOIN warehouses w ON w.id=m.warehouse_id
                WHERE m.user_id=vi.user_id AND m.item_id=vi.item_id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS warehouse
         FROM van_inventory vi JOIN items i ON i.id=vi.item_id
        WHERE vi.user_id=$1 AND i.is_active AND (vi.qty_pcs > 0 OR vi.updated_at > now() - interval '7 days')
        ORDER BY i.name`, [userId]);
    let last: Date | null = null;
    const items = rows.map((r) => {
      if (r.counted_at && (!last || new Date(r.counted_at) > last)) last = new Date(r.counted_at);
      return {
        itemId: r.id as string, name: r.name as string, sku: r.sku ?? null, barcode: r.barcode ?? null, pcsPerBox: r.pcs_per_box as number,
        qtyPcs: r.qty_pcs as number, boxes: Math.floor(r.qty_pcs / r.pcs_per_box), loosePcs: r.qty_pcs % r.pcs_per_box, priceCents: r.price_cents as number,
        low: r.low_stock_threshold > 0 && r.qty_pcs <= r.low_stock_threshold,
        lastCountedPcs: (r.counted_pcs ?? null) as number | null, lastCountedAt: r.counted_at ?? null, movementSinceCountPcs: r.since_count as number,
        /** date and time stock last moved, and the warehouse of the last load / unload */
        lastMovementAt: r.last_movement_at ?? null, warehouse: (r.warehouse ?? null) as { id: string; name: string } | null,
      };
    });
    return {
      asOf: new Date().toISOString(), van: await vanInfo(this.db, userId),
      items, totalPcs: items.reduce((s, i) => s + i.qtyPcs, 0), valueCents: items.reduce((s, i) => s + i.qtyPcs * i.priceCents, 0),
      lastCountedAt: (last as Date | null)?.toISOString() ?? null,
    };
  }

  async onHandForOwner(ownerId: string, userId: string) {
    if (!(await this.db.one(`SELECT 1 FROM accounts WHERE id=$1 AND role='USER' AND parent_id=$2`, [userId, ownerId]))) throw notFound('User');
    return this.onHand(userId);
  }

  /** Records a physical count and makes it the stock on hand. One transaction; any failure changes nothing. */
  async record(actor: Actor, ownerId: string, userId: string, role: 'USER' | 'SUB_ADMIN', b: z.infer<typeof stockCountBody>) {
    const id = await this.db.tx(async (c: PoolClient) => {
      const u = await one(c, `SELECT id, email FROM accounts WHERE id=$1 AND role='USER' AND parent_id=$2`, [userId, ownerId]);
      if (!u) throw notFound('User');
      await c.query(`SELECT 1 FROM accounts WHERE id=$1 FOR UPDATE`, [userId]); // one count / reconciliation at a time per van
      const ids = b.lines.map((l) => l.itemId);
      if (new Set(ids).size !== ids.length) throw badRequest('Each item can only appear once', 'DUPLICATE_ITEM');
      const { rows: items } = await c.query(`SELECT id, name, pcs_per_box FROM items WHERE id = ANY($1::uuid[]) AND owner_id=$2`, [ids, ownerId]);
      if (items.length !== ids.length) throw notFound('One or more items');
      const byId = new Map<string, any>(items.map((i: any) => [i.id, i]));

      const n = (await one(c, `INSERT INTO stock_count_counters (owner_id,last_no) VALUES ($1,1) ON CONFLICT (owner_id) DO UPDATE SET last_no = stock_count_counters.last_no + 1 RETURNING last_no`, [ownerId]))!.last_no;
      const number = `SC-${String(n).padStart(6, '0')}`;
      const rec = (await one(c, `INSERT INTO stock_counts (owner_id,user_id,number,counted_by_role,note,created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [ownerId, userId, number, role, b.note ?? null, actor.id]))!;

      const rows: unknown[][] = [];
      let shortage = 0, overage = 0;
      for (const l of [...b.lines].sort((x, y) => x.itemId.localeCompare(y.itemId))) { // fixed order → no deadlocks
        const it = byId.get(l.itemId);
        const cur = (await one(c, `SELECT qty_pcs FROM van_inventory WHERE user_id=$1 AND item_id=$2 FOR UPDATE`, [userId, l.itemId]))?.qty_pcs ?? 0;
        const variance = l.countedPcs - cur;
        if (variance !== 0) {
          await this.inventory.moveStock(c, { userId, itemId: l.itemId, deltaPcs: variance, reason: 'ADJUSTMENT', refId: rec.id, note: `${number} ${variance < 0 ? 'shortage' : 'overage'}`, itemName: it.name });
          if (variance < 0) shortage -= variance; else overage += variance;
        }
        // remember the count on the van's stock row (qty already equals the count here; a brand-new row is inserted at the counted qty)
        await c.query(
          `INSERT INTO van_inventory (user_id,item_id,qty_pcs,counted_pcs,counted_at,counted_by) VALUES ($1,$2,$3,$3,now(),$4)
           ON CONFLICT (user_id,item_id) DO UPDATE SET counted_pcs=EXCLUDED.counted_pcs, counted_at=EXCLUDED.counted_at, counted_by=EXCLUDED.counted_by`,
          [userId, l.itemId, l.countedPcs, actor.id]);
        rows.push([rec.id, l.itemId, it.name, it.pcs_per_box, cur, l.countedPcs, variance]);
      }
      await insertMany(c, 'stock_count_lines', ['stock_count_id', 'item_id', 'name_snapshot', 'pcs_per_box', 'system_pcs', 'counted_pcs', 'variance_pcs'], rows);
      await this.audit.log(actor, 'STOCK_COUNTED', { id: userId, email: u.email }, { number, lines: rows.length, shortagePcs: shortage, overagePcs: overage }, c);
      return rec.id as string;
    });
    return this.getById(id);
  }

  private async getById(id: string) {
    const r = await this.db.one(`${LIST_SQL} WHERE c.id=$1`, [id]);
    if (!r) throw notFound('Stock count');
    const { rows } = await this.db.query(`SELECT * FROM stock_count_lines WHERE stock_count_id=$1 ORDER BY name_snapshot`, [id]);
    return out(r, rows);
  }

  async get(ownerId: string, id: string) {
    if (!(await this.db.one(`SELECT 1 FROM stock_counts WHERE id=$1 AND owner_id=$2`, [id, ownerId]))) throw notFound('Stock count');
    return this.getById(id);
  }

  async getForUser(userId: string, id: string) {
    if (!(await this.db.one(`SELECT 1 FROM stock_counts WHERE id=$1 AND user_id=$2`, [id, userId]))) throw notFound('Stock count');
    return this.getById(id);
  }

  async list(ownerId: string, f: z.infer<typeof stockCountListQuery>) {
    const { start, end } = rangeBounds(f);
    const p: unknown[] = [ownerId, start, end];
    const w = ['c.owner_id=$1', 'c.created_at >= $2', 'c.created_at < $3'];
    if (f.userId) { p.push(f.userId); w.push(`c.user_id=$${p.length}`); }
    const where = w.join(' AND ');
    const [total, { rows }] = await Promise.all([
      this.db.one(`SELECT count(*)::int n FROM stock_counts c WHERE ${where}`, p),
      this.db.query(`${LIST_SQL} WHERE ${where} ORDER BY c.created_at DESC, c.id LIMIT ${f.pageSize} OFFSET ${offsetOf(f)}`, p),
    ]);
    return { items: rows.map((r) => out(r)), ...pageOut(total!.n, f), range: { from: f.from, to: f.to } };
  }

  /** The salesman's own recent counts. */
  async listForUser(userId: string) {
    const { rows } = await this.db.query(`${LIST_SQL} WHERE c.user_id=$1 AND c.created_at > now() - interval '60 days' ORDER BY c.created_at DESC LIMIT 50`, [userId]);
    return { items: rows.map((r) => out(r)) };
  }
}
