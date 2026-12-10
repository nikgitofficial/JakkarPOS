import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { AppError, conflict, notFound } from '../common/errors';
import { one } from '../database/database.service';

export type MoveReason = 'PICKLIST' | 'RETURN' | 'SALE' | 'VOID' | 'ADJUSTMENT';
export interface StockMove {
  userId: string; itemId: string; deltaPcs: number; reason: MoveReason;
  refId?: string | null; note?: string | null; itemName?: string;
  /** the warehouse a load came from / an unload went to */
  warehouseId?: string | null;
}

export type WarehouseReason = 'RECEIVE' | 'LOAD_TO_VAN' | 'UNLOAD_FROM_VAN' | 'TRANSFER_OUT' | 'TRANSFER_IN' | 'ADJUSTMENT';
export interface WarehouseMove {
  ownerId: string; warehouseId: string; itemId: string; deltaPcs: number; reason: WarehouseReason;
  vanUserId?: string | null; otherWarehouseId?: string | null;
  refId?: string | null; refLabel?: string | null; note?: string | null; createdBy?: string | null;
  itemName?: string; warehouseName?: string;
}

/**
 * The ONLY code that changes a van's or a warehouse's stock. Always called inside a transaction.
 *  - increase: upsert
 *  - decrease: guarded UPDATE (qty_pcs >= n) so stock can never go negative, even under concurrency
 * Every change also appends an immutable ledger row (stock_movements for vans, warehouse_movements for warehouses).
 */
@Injectable()
export class InventoryService {
  async moveStock(c: PoolClient, m: StockMove) {
    if (!Number.isInteger(m.deltaPcs) || m.deltaPcs === 0) throw new Error('deltaPcs must be a non-zero integer');
    if (m.deltaPcs > 0) {
      await c.query(
        `INSERT INTO van_inventory (user_id, item_id, qty_pcs) VALUES ($1,$2,$3)
         ON CONFLICT (user_id, item_id) DO UPDATE SET qty_pcs = van_inventory.qty_pcs + EXCLUDED.qty_pcs, updated_at = now()`,
        [m.userId, m.itemId, m.deltaPcs],
      );
    } else {
      const r = await c.query(
        `UPDATE van_inventory SET qty_pcs = qty_pcs + $3, updated_at = now() WHERE user_id=$1 AND item_id=$2 AND qty_pcs >= $4`,
        [m.userId, m.itemId, m.deltaPcs, -m.deltaPcs],
      );
      if (r.rowCount === 0) {
        const cur = await c.query(`SELECT qty_pcs FROM van_inventory WHERE user_id=$1 AND item_id=$2`, [m.userId, m.itemId]);
        throw new AppError(409, 'INSUFFICIENT_STOCK', `Not enough stock${m.itemName ? ` for ${m.itemName}` : ''}`, {
          itemId: m.itemId, available: cur.rows[0]?.qty_pcs ?? 0, requested: -m.deltaPcs,
        });
      }
    }
    await c.query(
      `INSERT INTO stock_movements (user_id, item_id, delta_pcs, reason, ref_id, note, warehouse_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [m.userId, m.itemId, m.deltaPcs, m.reason, m.refId ?? null, m.note ?? null, m.warehouseId ?? null],
    );
  }

  /** Same rules as moveStock, for a warehouse. Refuses with WAREHOUSE_STOCK (409) rather than going negative. */
  async moveWarehouse(c: PoolClient, m: WarehouseMove) {
    if (!Number.isInteger(m.deltaPcs) || m.deltaPcs === 0) throw new Error('deltaPcs must be a non-zero integer');
    if (m.deltaPcs > 0) {
      await c.query(
        `INSERT INTO warehouse_inventory (warehouse_id, item_id, qty_pcs) VALUES ($1,$2,$3)
         ON CONFLICT (warehouse_id, item_id) DO UPDATE SET qty_pcs = warehouse_inventory.qty_pcs + EXCLUDED.qty_pcs, updated_at = now()`,
        [m.warehouseId, m.itemId, m.deltaPcs],
      );
    } else {
      const r = await c.query(
        `UPDATE warehouse_inventory SET qty_pcs = qty_pcs + $3, updated_at = now() WHERE warehouse_id=$1 AND item_id=$2 AND qty_pcs >= $4`,
        [m.warehouseId, m.itemId, m.deltaPcs, -m.deltaPcs],
      );
      if (r.rowCount === 0) {
        const available = (await one(c, `SELECT qty_pcs FROM warehouse_inventory WHERE warehouse_id=$1 AND item_id=$2`, [m.warehouseId, m.itemId]))?.qty_pcs ?? 0;
        const wh = m.warehouseName ?? (await one(c, `SELECT name FROM warehouses WHERE id=$1`, [m.warehouseId]))?.name ?? 'the warehouse';
        throw new AppError(409, 'WAREHOUSE_STOCK',
          `Not enough stock in ${wh}${m.itemName ? ` for ${m.itemName}` : ''}: ${available} pcs available, ${-m.deltaPcs} pcs needed. Receive stock into the warehouse first.`,
          { itemId: m.itemId, warehouseId: m.warehouseId, available, requested: -m.deltaPcs });
      }
    }
    await c.query(
      `INSERT INTO warehouse_movements (owner_id, warehouse_id, item_id, delta_pcs, reason, van_user_id, other_warehouse_id, ref_id, ref_label, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [m.ownerId, m.warehouseId, m.itemId, m.deltaPcs, m.reason, m.vanUserId ?? null, m.otherWarehouseId ?? null, m.refId ?? null, m.refLabel ?? null, m.note ?? null, m.createdBy ?? null],
    );
  }

  /**
   * The warehouse to use: the one asked for (must be the owner's and active), else the default one.
   * A sub-admin with no warehouse at all (registered after the update) gets a "Main Warehouse" created on first use.
   */
  async resolveWarehouse(c: PoolClient, ownerId: string, warehouseId?: string | null): Promise<{ id: string; name: string }> {
    if (warehouseId) {
      const w = await one(c, `SELECT id, name, is_active FROM warehouses WHERE id=$1 AND owner_id=$2`, [warehouseId, ownerId]);
      if (!w) throw notFound('Warehouse');
      if (!w.is_active) throw conflict(`${w.name} is inactive. Reactivate it or choose another warehouse.`, 'WAREHOUSE_INACTIVE');
      return { id: w.id, name: w.name };
    }
    const d = await one(c, `SELECT id, name FROM warehouses WHERE owner_id=$1 AND is_active ORDER BY is_default DESC, created_at LIMIT 1`, [ownerId]);
    if (d) return { id: d.id, name: d.name };
    if (await one(c, `SELECT 1 FROM warehouses WHERE owner_id=$1`, [ownerId])) {
      throw conflict('All your warehouses are inactive. Reactivate one first.', 'WAREHOUSE_INACTIVE');
    }
    const n = await one(c,
      `INSERT INTO warehouses (owner_id, code, name, is_default) VALUES ($1,'MAIN','Main Warehouse',true)
       ON CONFLICT DO NOTHING RETURNING id, name`, [ownerId]);
    return n ? { id: n.id, name: n.name } : this.resolveWarehouse(c, ownerId);
  }

  /** Next document number of a kind for a sub-admin, e.g. RR-000001. */
  async nextDocNo(c: PoolClient, ownerId: string, kind: 'RR' | 'TR' | 'WC') {
    const n = (await one(c,
      `INSERT INTO warehouse_doc_counters (owner_id, kind, last_no) VALUES ($1,$2,1)
       ON CONFLICT (owner_id, kind) DO UPDATE SET last_no = warehouse_doc_counters.last_no + 1 RETURNING last_no`, [ownerId, kind]))!.last_no;
    return `${kind}-${String(n).padStart(6, '0')}`;
  }
}
