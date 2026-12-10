import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { badRequest, conflict, notFound } from '../common/errors';
import type { Actor } from '../common/types';
import { rangeBounds, withDateRange } from '../common/utils/dates';
import { clearable, likeTerm, offsetOf, optStr, pageOut, pageQuery } from '../common/utils/schemas';
import { insertMany } from '../common/utils/sql';
import { DatabaseService, one, type Db } from '../database/database.service';
import { InventoryService, type WarehouseReason } from '../inventory/inventory.service';

// ───────────── input schemas ─────────────
export const warehouseBody = z.object({
  name: z.string().trim().min(2).max(80),
  code: optStr(20),
  address: optStr(200),
  isDefault: z.boolean().optional(),
});
export const warehousePatch = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  code: clearable(20),
  address: clearable(200),
  isDefault: z.literal(true).optional(),
  isActive: z.boolean().optional(),
});
export const warehouseListQuery = z.object({ active: z.enum(['true', 'false', 'all']).default('all') });
export const warehouseStockQuery = z.object({
  search: z.string().trim().max(80).optional(),
  /** true: every active item, even with 0 in this warehouse (for counting) */
  all: z.enum(['true', 'false']).default('false'),
});
export const overviewQuery = z.object({ search: z.string().trim().max(80).optional() });

const qtyLine = z.object({
  itemId: z.string().uuid(),
  boxes: z.number().int().min(0).max(1_000_000).default(0),
  pcs: z.number().int().min(0).max(1_000_000).default(0),
});
export const receiveBody = z.object({
  /** a supplier from the list; wins over the free-text name */
  supplierId: z.string().uuid().optional(),
  supplier: optStr(120),
  reference: optStr(60),
  note: optStr(300),
  /** true: also set each item's cost to the unit cost entered here */
  updateItemCost: z.boolean().default(false),
  lines: z.array(qtyLine.extend({ unitCostCents: z.number().int().min(0).max(100_000_000).nullable().optional() })).min(1).max(300),
});
export const countBody = z.object({
  note: optStr(300),
  lines: z.array(z.object({ itemId: z.string().uuid(), countedPcs: z.number().int().min(0).max(10_000_000) })).min(1).max(500),
});
export const transferBody = z.object({
  fromWarehouseId: z.string().uuid(),
  toWarehouseId: z.string().uuid(),
  note: optStr(300),
  lines: z.array(qtyLine).min(1).max(300),
}).refine((v) => v.fromWarehouseId !== v.toWarehouseId, { message: 'Choose two different warehouses', path: ['toWarehouseId'] });

const REASONS = ['RECEIVE', 'LOAD_TO_VAN', 'UNLOAD_FROM_VAN', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT'] as const;
export const movementQuery = withDateRange({
  ...pageQuery.shape,
  warehouseId: z.string().uuid().optional(),
  itemId: z.string().uuid().optional(),
  vanUserId: z.string().uuid().optional(),
  reason: z.enum(REASONS).optional(),
});
export const warehouseCardQuery = withDateRange({ itemId: z.string().uuid().optional() });
export const receiptListQuery = withDateRange({ ...pageQuery.shape, warehouseId: z.string().uuid().optional() });

export const REASON_LABEL: Record<WarehouseReason, string> = {
  RECEIVE: 'Received', LOAD_TO_VAN: 'Loaded to van', UNLOAD_FROM_VAN: 'Unloaded from van',
  TRANSFER_OUT: 'Transfer out', TRANSFER_IN: 'Transfer in', ADJUSTMENT: 'Count / adjustment',
};

// ───────────── output mappers ─────────────
const whOut = (w: any) => ({
  id: w.id as string, code: w.code ?? null, name: w.name as string, address: w.address ?? null,
  isDefault: w.is_default as boolean, isActive: w.is_active as boolean, createdAt: w.created_at,
  itemCount: w.item_count !== undefined ? Number(w.item_count) : undefined,
  totalPcs: w.total_pcs !== undefined ? Number(w.total_pcs) : undefined,
  costValueCents: w.cost_cents !== undefined ? Number(w.cost_cents) : undefined,
  priceValueCents: w.price_cents !== undefined ? Number(w.price_cents) : undefined,
  lastMovementAt: w.last_movement_at ?? null,
});

const moveOut = (m: any) => ({
  id: String(m.id), at: m.created_at, reason: m.reason as WarehouseReason, label: REASON_LABEL[m.reason as WarehouseReason] ?? m.reason,
  warehouse: { id: m.warehouse_id, name: m.warehouse_name },
  item: { id: m.item_id, name: m.item_name, sku: m.sku ?? null, pcsPerBox: m.pcs_per_box },
  deltaPcs: m.delta_pcs as number, inPcs: m.delta_pcs > 0 ? m.delta_pcs : 0, outPcs: m.delta_pcs < 0 ? -m.delta_pcs : 0,
  van: m.van_user_id ? { userId: m.van_user_id, vanNumber: m.van_number ?? null, salesman: m.van_salesman ?? null } : null,
  otherWarehouse: m.other_warehouse_id ? { id: m.other_warehouse_id, name: m.other_warehouse_name } : null,
  refId: m.ref_id ?? null, reference: m.ref_label ?? null, note: m.note ?? null, by: m.created_by_name ?? null,
});

const MOVE_SQL = `SELECT m.*, w.name AS warehouse_name, i.name AS item_name, i.sku, i.pcs_per_box,
       a.name AS van_salesman, v.van_number, ow.name AS other_warehouse_name, cb.name AS created_by_name
  FROM warehouse_movements m JOIN warehouses w ON w.id=m.warehouse_id JOIN items i ON i.id=m.item_id
  LEFT JOIN accounts a ON a.id=m.van_user_id LEFT JOIN van_profiles v ON v.account_id=m.van_user_id
  LEFT JOIN warehouses ow ON ow.id=m.other_warehouse_id LEFT JOIN accounts cb ON cb.id=m.created_by`;

/** Latest van that loaded from / unloaded into warehouse $1 for item i (movements before `until`, if given). */
const lastVanSql = (until = '') => `(SELECT jsonb_build_object('userId', x.van_user_id, 'vanNumber', v.van_number, 'salesman', a.name)
     FROM warehouse_movements x JOIN accounts a ON a.id=x.van_user_id LEFT JOIN van_profiles v ON v.account_id=x.van_user_id
    WHERE x.warehouse_id=$1 AND x.item_id=i.id ${until} ORDER BY x.created_at DESC, x.id DESC LIMIT 1)`;

/**
 * Warehouses of one sub-admin: stock on hand per warehouse, receiving stock, physical counts, transfers between
 * warehouses, and the warehouse ledger (which also shows every van load / unload and the van it went to or came from).
 * Every quantity change goes through InventoryService.moveWarehouse.
 */
@Injectable()
export class WarehousesService {
  constructor(private readonly db: DatabaseService, private readonly audit: AuditService, private readonly inventory: InventoryService) {}

  // ── warehouses ──

  async list(ownerId: string, f: z.infer<typeof warehouseListQuery>) {
    // make sure an older account has at least its default warehouse
    if (!(await this.db.one(`SELECT 1 FROM warehouses WHERE owner_id=$1`, [ownerId]))) await this.db.tx((c) => this.inventory.resolveWarehouse(c, ownerId));
    const w = f.active === 'all' ? '' : f.active === 'true' ? 'AND w.is_active' : 'AND NOT w.is_active';
    const { rows } = await this.db.query(
      `SELECT w.*, t.item_count, t.total_pcs, t.cost_cents, t.price_cents,
              (SELECT max(created_at) FROM warehouse_movements m WHERE m.warehouse_id=w.id) AS last_movement_at
         FROM warehouses w
         LEFT JOIN LATERAL (
           SELECT count(*) FILTER (WHERE wi.qty_pcs > 0) AS item_count, coalesce(sum(wi.qty_pcs),0) AS total_pcs,
                  coalesce(sum(wi.qty_pcs::bigint * i.cost_cents),0) AS cost_cents, coalesce(sum(wi.qty_pcs::bigint * i.price_cents),0) AS price_cents
             FROM warehouse_inventory wi JOIN items i ON i.id=wi.item_id WHERE wi.warehouse_id=w.id) t ON true
        WHERE w.owner_id=$1 ${w}
        ORDER BY w.is_default DESC, w.is_active DESC, w.name`, [ownerId]);
    return { items: rows.map(whOut) };
  }

  async get(ownerId: string, id: string) {
    const { items } = await this.list(ownerId, { active: 'all' });
    const w = items.find((x) => x.id === id);
    if (!w) throw notFound('Warehouse');
    return w;
  }

  async create(actor: Actor, ownerId: string, b: z.infer<typeof warehouseBody>) {
    const id = await this.db.tx(async (c) => {
      const first = !(await one(c, `SELECT 1 FROM warehouses WHERE owner_id=$1 AND is_active`, [ownerId]));
      const makeDefault = first || !!b.isDefault;
      if (makeDefault) await c.query(`UPDATE warehouses SET is_default=false, updated_at=now() WHERE owner_id=$1 AND is_default`, [ownerId]);
      const w = (await one(c, `INSERT INTO warehouses (owner_id, code, name, address, is_default) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [ownerId, b.code ? b.code.toUpperCase() : null, b.name, b.address ?? null, makeDefault]))!;
      await this.audit.log(actor, 'WAREHOUSE_CREATED', { id: w.id }, { name: b.name, isDefault: makeDefault }, c);
      return w.id as string;
    });
    return this.get(ownerId, id);
  }

  async patch(actor: Actor, ownerId: string, id: string, b: z.infer<typeof warehousePatch>) {
    await this.db.tx(async (c) => {
      const w = await one(c, `SELECT * FROM warehouses WHERE id=$1 AND owner_id=$2 FOR UPDATE`, [id, ownerId]);
      if (!w) throw notFound('Warehouse');
      if (b.isActive === false) {
        if (w.is_default) throw conflict('This is your default warehouse. Make another warehouse the default first.', 'WAREHOUSE_DEFAULT');
        const left = await one(c, `SELECT coalesce(sum(qty_pcs),0)::int n FROM warehouse_inventory WHERE warehouse_id=$1`, [id]);
        if (left!.n > 0) throw conflict(`${w.name} still has ${left!.n} pcs in stock. Transfer or count it to zero before deactivating.`, 'WAREHOUSE_NOT_EMPTY');
        const open = await one(c, `SELECT count(*)::int n FROM picklists WHERE warehouse_id=$1 AND status IN ('DRAFT','FOR_DELIVERY')`, [id]);
        if (open!.n > 0) throw conflict(`${open!.n} open picklist(s) still use ${w.name}. Load, cancel or change them first.`, 'WAREHOUSE_IN_USE');
      }
      if (b.isDefault) {
        if (b.isActive === false || (!w.is_active && b.isActive !== true)) throw conflict('An inactive warehouse cannot be the default', 'WAREHOUSE_INACTIVE');
        await c.query(`UPDATE warehouses SET is_default=false, updated_at=now() WHERE owner_id=$1 AND is_default AND id<>$2`, [ownerId, id]);
      }
      const map: Record<string, string> = { name: 'name', code: 'code', address: 'address', isDefault: 'is_default', isActive: 'is_active' };
      const p: unknown[] = [id];
      const sets: string[] = [];
      for (const [k, col] of Object.entries(map)) {
        let v = (b as any)[k];
        if (v === undefined) continue;
        if (k === 'code' && typeof v === 'string') v = v.toUpperCase();
        p.push(v); sets.push(`${col}=$${p.length}`);
      }
      if (!sets.length) throw badRequest('Nothing to update');
      await c.query(`UPDATE warehouses SET ${sets.join(',')}, updated_at=now() WHERE id=$1`, p);
      await this.audit.log(actor, 'WAREHOUSE_UPDATED', { id }, { name: w.name, changes: Object.keys(b) }, c);
    });
    return this.get(ownerId, id);
  }

  private async mine(d: Db, ownerId: string, id: string) {
    const w = await one(d, `SELECT * FROM warehouses WHERE id=$1 AND owner_id=$2`, [id, ownerId]);
    if (!w) throw notFound('Warehouse');
    return w;
  }

  // ── stock ──

  /** Stock on hand in one warehouse. */
  async stock(ownerId: string, id: string, f: z.infer<typeof warehouseStockQuery>) {
    const w = await this.mine(this.db, ownerId, id);
    const p: unknown[] = [id, ownerId];
    let search = '';
    if (f.search) { p.push(likeTerm(f.search)); search = `AND (i.name ILIKE $${p.length} OR i.sku ILIKE $${p.length} OR i.barcode ILIKE $${p.length} OR i.category ILIKE $${p.length})`; }
    const join = f.all === 'true' ? 'LEFT JOIN' : 'JOIN';
    const keep = f.all === 'true' ? 'i.is_active' : `(wi.qty_pcs > 0 OR wi.updated_at > now() - interval '30 days')`;
    const { rows } = await this.db.query(
      `SELECT i.id, i.name, i.sku, i.barcode, i.category, i.pcs_per_box, i.cost_cents, i.price_cents, i.low_stock_threshold, i.is_active,
              coalesce(wi.qty_pcs,0) AS qty_pcs, wi.counted_pcs, wi.counted_at, wi.updated_at,
              (SELECT max(m.created_at) FROM warehouse_movements m WHERE m.warehouse_id=$1 AND m.item_id=i.id) AS last_movement_at,
              ${lastVanSql()} AS last_van
         FROM items i ${join} warehouse_inventory wi ON wi.item_id=i.id AND wi.warehouse_id=$1
        WHERE i.owner_id=$2 AND ${keep} ${search}
        ORDER BY i.name LIMIT 2000`, p);
    const items = rows.map((r) => ({
      itemId: r.id as string, name: r.name as string, sku: r.sku ?? null, barcode: r.barcode ?? null, category: r.category ?? null,
      pcsPerBox: r.pcs_per_box as number, qtyPcs: r.qty_pcs as number, boxes: Math.floor(r.qty_pcs / r.pcs_per_box), loosePcs: r.qty_pcs % r.pcs_per_box,
      costCents: r.cost_cents as number, priceCents: r.price_cents as number, isActive: r.is_active as boolean,
      low: r.low_stock_threshold > 0 && r.qty_pcs <= r.low_stock_threshold,
      lastCountedPcs: r.counted_pcs ?? null, lastCountedAt: r.counted_at ?? null, updatedAt: r.updated_at ?? null,
      lastMovementAt: r.last_movement_at ?? null, lastVan: r.last_van ?? null,
    }));
    return {
      asOf: new Date().toISOString(), warehouse: whOut(w), items,
      totalPcs: items.reduce((s, i) => s + i.qtyPcs, 0),
      costValueCents: items.reduce((s, i) => s + i.qtyPcs * i.costCents, 0),
      priceValueCents: items.reduce((s, i) => s + i.qtyPcs * i.priceCents, 0),
    };
  }

  /** Every item: how many in each warehouse, how many out on the vans, and the total. */
  async overview(ownerId: string, f: z.infer<typeof overviewQuery>) {
    const { items: whs } = await this.list(ownerId, { active: 'all' });
    const p: unknown[] = [ownerId];
    let search = '';
    if (f.search) { p.push(likeTerm(f.search)); search = `AND (i.name ILIKE $2 OR i.sku ILIKE $2 OR i.barcode ILIKE $2 OR i.category ILIKE $2)`; }
    const { rows } = await this.db.query(
      `SELECT i.id, i.name, i.sku, i.category, i.pcs_per_box, i.cost_cents, i.price_cents, i.low_stock_threshold, i.is_active,
              coalesce((SELECT jsonb_object_agg(wi.warehouse_id, wi.qty_pcs) FROM warehouse_inventory wi WHERE wi.item_id=i.id AND wi.qty_pcs <> 0), '{}'::jsonb) AS by_wh,
              coalesce((SELECT sum(vi.qty_pcs) FROM van_inventory vi JOIN accounts a ON a.id=vi.user_id WHERE vi.item_id=i.id AND a.parent_id=$1),0)::int AS on_vans
         FROM items i
        WHERE i.owner_id=$1 ${search}
          AND (i.is_active OR EXISTS (SELECT 1 FROM warehouse_inventory wi WHERE wi.item_id=i.id AND wi.qty_pcs > 0))
        ORDER BY i.name LIMIT 2000`, p);
    const items = rows.map((r) => {
      const byWarehouse = Object.fromEntries(Object.entries(r.by_wh as Record<string, number>).map(([k, v]) => [k, Number(v)]));
      const inWarehouses = Object.values(byWarehouse).reduce((s, n) => s + n, 0);
      return {
        itemId: r.id as string, name: r.name as string, sku: r.sku ?? null, category: r.category ?? null, pcsPerBox: r.pcs_per_box as number,
        costCents: r.cost_cents as number, priceCents: r.price_cents as number, isActive: r.is_active as boolean,
        byWarehouse, inWarehousesPcs: inWarehouses, onVansPcs: r.on_vans as number, totalPcs: inWarehouses + (r.on_vans as number),
        low: r.low_stock_threshold > 0 && inWarehouses <= r.low_stock_threshold,
      };
    });
    return {
      warehouses: whs.map((w) => ({ id: w.id, name: w.name, code: w.code, isDefault: w.isDefault, isActive: w.isActive })),
      items,
      totals: {
        inWarehousesPcs: items.reduce((s, i) => s + i.inWarehousesPcs, 0),
        onVansPcs: items.reduce((s, i) => s + i.onVansPcs, 0),
        costValueCents: items.reduce((s, i) => s + i.totalPcs * i.costCents, 0),
      },
    };
  }

  /** Validates lines against the owner's active items, merges repeats and converts boxes → pcs. */
  private async qtyLines(c: PoolClient, ownerId: string, input: { itemId: string; boxes: number; pcs: number; unitCostCents?: number | null }[]) {
    const ids = [...new Set(input.map((l) => l.itemId))];
    const { rows: items } = await c.query(`SELECT id, name, pcs_per_box, cost_cents FROM items WHERE id = ANY($1::uuid[]) AND owner_id=$2 AND is_active`, [ids, ownerId]);
    if (items.length !== ids.length) throw notFound('One or more items');
    const byId = new Map<string, any>(items.map((i: any) => [i.id, i]));
    const merged = new Map<string, { item: any; boxes: number; pcs: number; total: number; unitCostCents: number | null }>();
    for (const l of input) {
      const it = byId.get(l.itemId);
      if (l.boxes > 0 && it.pcs_per_box < 2) throw badRequest(`${it.name} is not sold by the box (1 pc per box)`, 'NOT_BOXED');
      const prev = merged.get(l.itemId) ?? { item: it, boxes: 0, pcs: 0, total: 0, unitCostCents: null };
      merged.set(l.itemId, {
        item: it, boxes: prev.boxes + l.boxes, pcs: prev.pcs + l.pcs, total: prev.total + l.boxes * it.pcs_per_box + l.pcs,
        unitCostCents: l.unitCostCents ?? prev.unitCostCents,
      });
    }
    for (const v of merged.values()) if (v.total <= 0) throw badRequest(`Enter a quantity for ${v.item.name}`, 'EMPTY_LINE');
    // fixed item order → concurrent documents can't deadlock each other
    return [...merged.values()].sort((a, b) => String(a.item.id).localeCompare(String(b.item.id)));
  }

  // ── receive ──

  /** Stock delivered into a warehouse. One stock receipt (RR-…) per delivery. */
  async receive(actor: Actor, ownerId: string, warehouseId: string, b: z.infer<typeof receiveBody>) {
    const id = await this.db.tx(async (c) => {
      const wh = await this.inventory.resolveWarehouse(c, ownerId, warehouseId);
      const lines = await this.qtyLines(c, ownerId, b.lines);
      // link the delivery to the supplier list (by id, or by a name that matches)
      const sup = b.supplierId
        ? await one(c, `SELECT id, name FROM suppliers WHERE id=$1 AND owner_id=$2`, [b.supplierId, ownerId])
        : b.supplier ? await one(c, `SELECT id, name FROM suppliers WHERE owner_id=$1 AND lower(name)=lower($2)`, [ownerId, b.supplier]) : null;
      if (b.supplierId && !sup) throw notFound('Supplier');
      const supplier = ((sup?.name as string | undefined) ?? b.supplier) || null;
      const number = await this.inventory.nextDocNo(c, ownerId, 'RR');
      const r = (await one(c, `INSERT INTO stock_receipts (owner_id, warehouse_id, number, supplier, supplier_id, reference, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [ownerId, wh.id, number, supplier, sup?.id ?? null, b.reference ?? null, b.note ?? null, actor.id]))!;
      await insertMany(c, 'stock_receipt_lines', ['receipt_id', 'item_id', 'name_snapshot', 'boxes', 'pcs', 'pcs_per_box', 'qty_pcs', 'unit_cost_cents'],
        lines.map((l) => [r.id, l.item.id, l.item.name, l.boxes, l.pcs, l.item.pcs_per_box, l.total, l.unitCostCents]));
      for (const l of lines) {
        await this.inventory.moveWarehouse(c, {
          ownerId, warehouseId: wh.id, itemId: l.item.id, deltaPcs: l.total, reason: 'RECEIVE', refId: r.id, refLabel: number,
          note: [supplier, b.reference].filter(Boolean).join(' · ') || null, createdBy: actor.id,
        });
        if (b.updateItemCost && l.unitCostCents != null) await c.query(`UPDATE items SET cost_cents=$2, updated_at=now() WHERE id=$1`, [l.item.id, l.unitCostCents]);
      }
      await this.audit.log(actor, 'STOCK_RECEIVED', { id: wh.id }, { number, warehouse: wh.name, lines: lines.length, pcs: lines.reduce((s, l) => s + l.total, 0) }, c);
      return r.id as string;
    });
    return this.receipt(ownerId, id);
  }

  async receipts(ownerId: string, f: z.infer<typeof receiptListQuery>) {
    const { start, end } = rangeBounds(f);
    const p: unknown[] = [ownerId, start, end];
    const w = ['r.owner_id=$1', 'r.created_at >= $2', 'r.created_at < $3'];
    if (f.warehouseId) { p.push(f.warehouseId); w.push(`r.warehouse_id=$${p.length}`); }
    const where = w.join(' AND ');
    const [total, { rows }] = await Promise.all([
      this.db.one(`SELECT count(*)::int n FROM stock_receipts r WHERE ${where}`, p),
      this.db.query(
        `SELECT r.*, w.name AS warehouse_name, cb.name AS created_by_name, t.line_count, t.total_pcs, t.cost_cents
           FROM stock_receipts r JOIN warehouses w ON w.id=r.warehouse_id LEFT JOIN accounts cb ON cb.id=r.created_by
           LEFT JOIN LATERAL (SELECT count(*) AS line_count, sum(qty_pcs) AS total_pcs, sum(qty_pcs::bigint * coalesce(unit_cost_cents,0)) AS cost_cents
                                FROM stock_receipt_lines WHERE receipt_id=r.id) t ON true
          WHERE ${where} ORDER BY r.created_at DESC, r.id LIMIT ${f.pageSize} OFFSET ${offsetOf(f)}`, p),
    ]);
    return { items: rows.map((r) => this.receiptOut(r)), ...pageOut(total!.n, f), range: { from: f.from, to: f.to } };
  }

  private receiptOut(r: any, lines?: any[]) {
    return {
      id: r.id, number: r.number, warehouse: { id: r.warehouse_id, name: r.warehouse_name }, supplier: r.supplier, reference: r.reference, note: r.note,
      createdAt: r.created_at, by: r.created_by_name ?? null,
      lineCount: r.line_count !== undefined ? Number(r.line_count) : lines?.length, totalPcs: r.total_pcs !== undefined ? Number(r.total_pcs) : lines?.reduce((s, l) => s + l.qty_pcs, 0),
      costCents: r.cost_cents !== undefined ? Number(r.cost_cents) : lines?.reduce((s, l) => s + l.qty_pcs * (l.unit_cost_cents ?? 0), 0),
      lines: lines?.map((l) => ({ itemId: l.item_id, name: l.name_snapshot, sku: l.sku ?? null, boxes: l.boxes, pcs: l.pcs, pcsPerBox: l.pcs_per_box, qtyPcs: l.qty_pcs, unitCostCents: l.unit_cost_cents })),
    };
  }

  async receipt(ownerId: string, id: string) {
    const r = await this.db.one(
      `SELECT r.*, w.name AS warehouse_name, cb.name AS created_by_name FROM stock_receipts r JOIN warehouses w ON w.id=r.warehouse_id
         LEFT JOIN accounts cb ON cb.id=r.created_by WHERE r.id=$1 AND r.owner_id=$2`, [id, ownerId]);
    if (!r) throw notFound('Stock receipt');
    const { rows } = await this.db.query(`SELECT l.*, i.sku FROM stock_receipt_lines l JOIN items i ON i.id=l.item_id WHERE l.receipt_id=$1 ORDER BY l.name_snapshot`, [id]);
    return this.receiptOut(r, rows);
  }

  // ── count / adjust ──

  /** Physical count of a warehouse: each counted item becomes the stock on hand; the difference is an ADJUSTMENT. */
  async count(actor: Actor, ownerId: string, warehouseId: string, b: z.infer<typeof countBody>) {
    return this.db.tx(async (c) => {
      const wh = await this.inventory.resolveWarehouse(c, ownerId, warehouseId);
      const ids = b.lines.map((l) => l.itemId);
      if (new Set(ids).size !== ids.length) throw badRequest('Each item can only appear once', 'DUPLICATE_ITEM');
      const { rows: items } = await c.query(`SELECT id, name, pcs_per_box, cost_cents FROM items WHERE id = ANY($1::uuid[]) AND owner_id=$2`, [ids, ownerId]);
      if (items.length !== ids.length) throw notFound('One or more items');
      const byId = new Map<string, any>(items.map((i: any) => [i.id, i]));
      const number = await this.inventory.nextDocNo(c, ownerId, 'WC');
      const refId = randomUUID();
      const out: { itemId: string; name: string; pcsPerBox: number; systemPcs: number; countedPcs: number; variancePcs: number }[] = [];
      for (const l of [...b.lines].sort((x, y) => x.itemId.localeCompare(y.itemId))) {
        const it = byId.get(l.itemId);
        const cur = (await one(c, `SELECT qty_pcs FROM warehouse_inventory WHERE warehouse_id=$1 AND item_id=$2 FOR UPDATE`, [wh.id, l.itemId]))?.qty_pcs ?? 0;
        const variance = l.countedPcs - cur;
        if (variance !== 0) {
          await this.inventory.moveWarehouse(c, { ownerId, warehouseId: wh.id, itemId: l.itemId, deltaPcs: variance, reason: 'ADJUSTMENT', refId, refLabel: number,
            note: [variance < 0 ? 'shortage' : 'overage', b.note].filter(Boolean).join(' · '), createdBy: actor.id, itemName: it.name });
        }
        await c.query(
          `INSERT INTO warehouse_inventory (warehouse_id, item_id, qty_pcs, counted_pcs, counted_at) VALUES ($1,$2,$3,$3,now())
           ON CONFLICT (warehouse_id, item_id) DO UPDATE SET counted_pcs=EXCLUDED.counted_pcs, counted_at=EXCLUDED.counted_at`, [wh.id, l.itemId, l.countedPcs]);
        out.push({ itemId: l.itemId, name: it.name, pcsPerBox: it.pcs_per_box, systemPcs: cur, countedPcs: l.countedPcs, variancePcs: variance });
      }
      const shortage = out.reduce((s, l) => s + Math.max(0, -l.variancePcs), 0), overage = out.reduce((s, l) => s + Math.max(0, l.variancePcs), 0);
      await this.audit.log(actor, 'WAREHOUSE_COUNTED', { id: wh.id }, { number, warehouse: wh.name, lines: out.length, shortagePcs: shortage, overagePcs: overage }, c);
      return { number, warehouse: wh, lines: out.sort((a, b2) => a.name.localeCompare(b2.name)), shortagePcs: shortage, overagePcs: overage };
    });
  }

  // ── transfer ──

  /** Moves stock from one warehouse to another (TR-…): a TRANSFER_OUT and a TRANSFER_IN per item. */
  async transfer(actor: Actor, ownerId: string, b: z.infer<typeof transferBody>) {
    return this.db.tx(async (c) => {
      const from = await this.inventory.resolveWarehouse(c, ownerId, b.fromWarehouseId);
      const to = await this.inventory.resolveWarehouse(c, ownerId, b.toWarehouseId);
      const lines = await this.qtyLines(c, ownerId, b.lines);
      const number = await this.inventory.nextDocNo(c, ownerId, 'TR');
      const refId = randomUUID();
      // lock the two warehouse rows of an item in a fixed order, whichever direction the transfer goes
      const [first, second] = from.id < to.id ? [from, to] : [to, from];
      for (const l of lines) {
        for (const w of [first, second]) {
          const out = w.id === from.id;
          await this.inventory.moveWarehouse(c, {
            ownerId, warehouseId: w.id, itemId: l.item.id, deltaPcs: out ? -l.total : l.total, reason: out ? 'TRANSFER_OUT' : 'TRANSFER_IN',
            otherWarehouseId: out ? to.id : from.id, refId, refLabel: number, note: b.note ?? null, createdBy: actor.id, itemName: l.item.name, warehouseName: w.name,
          });
        }
      }
      const pcs = lines.reduce((s, l) => s + l.total, 0);
      await this.audit.log(actor, 'WAREHOUSE_TRANSFER', { id: from.id }, { number, from: from.name, to: to.name, lines: lines.length, pcs }, c);
      return { number, refId, from, to, totalPcs: pcs, lines: lines.map((l) => ({ itemId: l.item.id, name: l.item.name, boxes: l.boxes, pcs: l.pcs, pcsPerBox: l.item.pcs_per_box, qtyPcs: l.total })) };
    });
  }

  // ── ledger ──

  /** The warehouse ledger, newest first: received, loaded to van X, unloaded from van Y, transfers, counts. */
  async movements(ownerId: string, f: z.infer<typeof movementQuery>) {
    const { start, end } = rangeBounds(f);
    const p: unknown[] = [ownerId, start, end];
    const w = ['m.owner_id=$1', 'm.created_at >= $2', 'm.created_at < $3'];
    for (const [k, col] of [['warehouseId', 'm.warehouse_id'], ['itemId', 'm.item_id'], ['vanUserId', 'm.van_user_id'], ['reason', 'm.reason']] as const) {
      const v = f[k];
      if (v) { p.push(v); w.push(`${col}=$${p.length}`); }
    }
    const where = w.join(' AND ');
    const [total, { rows }, sums] = await Promise.all([
      this.db.one(`SELECT count(*)::int n FROM warehouse_movements m WHERE ${where}`, p),
      this.db.query(`${MOVE_SQL} WHERE ${where} ORDER BY m.created_at DESC, m.id DESC LIMIT ${f.pageSize} OFFSET ${offsetOf(f)}`, p),
      this.db.one(`SELECT coalesce(sum(delta_pcs) FILTER (WHERE delta_pcs > 0),0)::int AS in_pcs, coalesce(-sum(delta_pcs) FILTER (WHERE delta_pcs < 0),0)::int AS out_pcs FROM warehouse_movements m WHERE ${where}`, p),
    ]);
    return { items: rows.map(moveOut), ...pageOut(total!.n, f), range: { from: f.from, to: f.to }, inPcs: sums!.in_pcs, outPcs: sums!.out_pcs };
  }

  /** Stock card of a warehouse (same shape as a van's): summary per item, or every movement of one item with the running balance. */
  async stockCard(ownerId: string, warehouseId: string, q: z.infer<typeof warehouseCardQuery>) {
    const w = await this.mine(this.db, ownerId, warehouseId);
    const { start, end } = rangeBounds(q);
    const range = { from: q.from, to: q.to };
    if (!q.itemId) {
      const { rows } = await this.db.query(
        `SELECT i.id, i.name, i.pcs_per_box,
                coalesce(sum(m.delta_pcs) FILTER (WHERE m.created_at < $2),0)::int AS opening,
                coalesce(sum(m.delta_pcs) FILTER (WHERE m.created_at >= $2 AND m.delta_pcs > 0),0)::int AS in_pcs,
                coalesce(-sum(m.delta_pcs) FILTER (WHERE m.created_at >= $2 AND m.delta_pcs < 0),0)::int AS out_pcs,
                count(*) FILTER (WHERE m.created_at >= $2)::int AS movements,
                max(m.created_at) AS last_at,
                ${lastVanSql('AND x.created_at < $3')} AS last_van
           FROM warehouse_movements m JOIN items i ON i.id=m.item_id
          WHERE m.warehouse_id=$1 AND m.created_at < $3
          GROUP BY i.id, i.name, i.pcs_per_box
         HAVING count(*) FILTER (WHERE m.created_at >= $2) > 0 OR coalesce(sum(m.delta_pcs),0) <> 0
          ORDER BY i.name`, [warehouseId, start, end]);
      return { range, asOf: new Date().toISOString(), warehouse: whOut(w), items: rows.map((r) => ({ itemId: r.id, name: r.name, pcsPerBox: r.pcs_per_box, openingPcs: r.opening, inPcs: r.in_pcs, outPcs: r.out_pcs, closingPcs: r.opening + r.in_pcs - r.out_pcs, movements: r.movements, lastMovementAt: r.last_at, lastVan: r.last_van ?? null })) };
    }
    const item = await this.db.one(`SELECT id, name, pcs_per_box FROM items WHERE id=$1 AND owner_id=$2`, [q.itemId, ownerId]);
    if (!item) throw notFound('Item');
    const opening = (await this.db.one(`SELECT coalesce(sum(delta_pcs),0)::int AS n FROM warehouse_movements WHERE warehouse_id=$1 AND item_id=$2 AND created_at < $3`, [warehouseId, q.itemId, start]))!.n as number;
    const { rows } = await this.db.query(`${MOVE_SQL} WHERE m.warehouse_id=$1 AND m.item_id=$2 AND m.created_at >= $3 AND m.created_at < $4 ORDER BY m.created_at, m.id LIMIT 3000`, [warehouseId, q.itemId, start, end]);
    let bal = opening, tin = 0, tout = 0;
    const entries = rows.map((r) => {
      bal += r.delta_pcs; if (r.delta_pcs > 0) tin += r.delta_pcs; else tout -= r.delta_pcs;
      return { ...moveOut(r), balancePcs: bal };
    });
    return { range, asOf: new Date().toISOString(), warehouse: whOut(w), item: { itemId: item.id, name: item.name, pcsPerBox: item.pcs_per_box }, openingPcs: opening, totalIn: tin, totalOut: tout, closingPcs: bal, entries };
  }
}
