import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { notFound } from '../common/errors';
import { rangeBounds, withDateRange } from '../common/utils/dates';
import { vanInfo } from '../common/van';
import { DatabaseService } from '../database/database.service';

export const stockCardQuery = withDateRange({ itemId: z.string().uuid().optional() });

const REASON_LABEL: Record<string, string> = { PICKLIST: 'Loaded to van', RETURN: 'Unloaded / returned', SALE: 'Sold', VOID: 'Sale voided (back in van)', ADJUSTMENT: 'Adjustment / count' };

/**
 * Stock card = the immutable stock ledger of one van, shown per item: every IN / OUT with its time,
 * the reason, the reference (picklist, invoice, reconciliation) and the quantity left after the movement.
 * Without `itemId` it returns the summary of every item that moved (opening, in, out, closing).
 */
@Injectable()
export class StockCardService {
  constructor(private readonly db: DatabaseService) {}

  async forVan(vanUserId: string, q: z.infer<typeof stockCardQuery>) {
    const { start, end } = rangeBounds(q);
    if (q.itemId) return this.detail(vanUserId, q.itemId, start, end, q);
    const { rows } = await this.db.query(
      `SELECT i.id, i.name, i.pcs_per_box,
              coalesce(sum(m.delta_pcs) FILTER (WHERE m.created_at < $2),0)::int AS opening,
              coalesce(sum(m.delta_pcs) FILTER (WHERE m.created_at >= $2 AND m.delta_pcs > 0),0)::int AS in_pcs,
              coalesce(-sum(m.delta_pcs) FILTER (WHERE m.created_at >= $2 AND m.delta_pcs < 0),0)::int AS out_pcs,
              count(*) FILTER (WHERE m.created_at >= $2)::int AS movements,
              max(m.created_at) AS last_at,
              (SELECT jsonb_build_object('id', w.id, 'name', w.name) FROM stock_movements x JOIN warehouses w ON w.id=x.warehouse_id
                WHERE x.user_id=$1 AND x.item_id=i.id AND x.created_at < $3 ORDER BY x.created_at DESC, x.id DESC LIMIT 1) AS warehouse
         FROM stock_movements m JOIN items i ON i.id=m.item_id
        WHERE m.user_id=$1 AND m.created_at < $3
        GROUP BY i.id, i.name, i.pcs_per_box
       HAVING count(*) FILTER (WHERE m.created_at >= $2) > 0 OR coalesce(sum(m.delta_pcs),0) <> 0
        ORDER BY i.name`, [vanUserId, start, end]);
    return {
      range: { from: q.from, to: q.to }, asOf: new Date().toISOString(), van: await vanInfo(this.db, vanUserId),
      items: rows.map((r) => ({ itemId: r.id, name: r.name, pcsPerBox: r.pcs_per_box, openingPcs: r.opening, inPcs: r.in_pcs, outPcs: r.out_pcs, closingPcs: r.opening + r.in_pcs - r.out_pcs, movements: r.movements, lastMovementAt: r.last_at, warehouse: r.warehouse ?? null })),
    };
  }

  private async detail(userId: string, itemId: string, start: Date, end: Date, q: { from: string; to: string }) {
    const item = await this.db.one(`SELECT id, name, pcs_per_box FROM items WHERE id=$1`, [itemId]);
    if (!item) throw notFound('Item');
    const opening = (await this.db.one(`SELECT coalesce(sum(delta_pcs),0)::int AS n FROM stock_movements WHERE user_id=$1 AND item_id=$2 AND created_at < $3`, [userId, itemId, start]))!.n as number;
    const { rows } = await this.db.query(
      `SELECT m.id, m.delta_pcs, m.reason, m.note, m.created_at, s.invoice_label, w.id AS warehouse_id, w.name AS warehouse_name
         FROM stock_movements m LEFT JOIN sales s ON s.id=m.ref_id AND m.reason IN ('SALE','VOID')
         LEFT JOIN warehouses w ON w.id=m.warehouse_id
        WHERE m.user_id=$1 AND m.item_id=$2 AND m.created_at >= $3 AND m.created_at < $4
        ORDER BY m.created_at, m.id LIMIT 2000`, [userId, itemId, start, end]);
    let bal = opening; let tin = 0; let tout = 0;
    const entries = rows.map((r) => {
      bal += r.delta_pcs; if (r.delta_pcs > 0) tin += r.delta_pcs; else tout -= r.delta_pcs;
      return {
        id: String(r.id), at: r.created_at, reason: r.reason, label: REASON_LABEL[r.reason] ?? r.reason,
        reference: r.invoice_label ?? r.note ?? null, note: r.reason === 'VOID' ? r.note : null,
        /** PICKLIST: the warehouse it was loaded from; RETURN: the warehouse it was unloaded into */
        warehouse: r.warehouse_id ? { id: r.warehouse_id, name: r.warehouse_name } : null,
        inPcs: r.delta_pcs > 0 ? r.delta_pcs : 0, outPcs: r.delta_pcs < 0 ? -r.delta_pcs : 0, balancePcs: bal,
      };
    });
    return { range: { from: q.from, to: q.to }, asOf: new Date().toISOString(), van: await vanInfo(this.db, userId), item: { itemId: item.id, name: item.name, pcsPerBox: item.pcs_per_box }, openingPcs: opening, totalIn: tin, totalOut: tout, closingPcs: bal, entries };
  }
}
