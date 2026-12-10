import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { badRequest, conflict, notFound } from '../common/errors';
import type { Actor } from '../common/types';
import { withDateRange, rangeBounds } from '../common/utils/dates';
import { offsetOf, pageOut, pageQuery } from '../common/utils/schemas';
import { insertMany } from '../common/utils/sql';
import { DatabaseService, one } from '../database/database.service';
import { InventoryService } from '../inventory/inventory.service';

export const picklistBody = z.object({
  userId: z.string().uuid(),
  kind: z.enum(['LOAD', 'RETURN']).default('LOAD'),
  /** LOAD: the warehouse the stock is taken from. RETURN: the warehouse it goes back to. Omitted = the default warehouse. */
  warehouseId: z.string().uuid().optional(),
  note: z.string().trim().max(300).optional(),
  /** true (default): stock moves immediately. false: saved as DRAFT, nothing changes until it is issued. */
  issue: z.boolean().default(true),
  lines: z.array(z.object({ itemId: z.string().uuid(), boxes: z.number().int().min(0).max(100_000).default(0), pcs: z.number().int().min(0).max(100_000).default(0) })).min(1).max(300),
});
export const picklistPatchBody = z.object({
  note: z.string().trim().max(300).nullable().optional(),
  lines: picklistBody.shape.lines.optional(),
  /** only while the picklist has not moved stock yet (draft / for delivery) */
  warehouseId: z.string().uuid().optional(),
}).refine((v) => v.note !== undefined || v.lines !== undefined || v.warehouseId !== undefined, { message: 'Nothing to change' });
export const picklistListQuery = withDateRange({
  ...pageQuery.shape,
  userId: z.string().uuid().optional(),
  status: z.enum(['DRAFT', 'FOR_DELIVERY', 'ISSUED', 'CANCELLED']).optional(),
  kind: z.enum(['LOAD', 'RETURN']).optional(),
  warehouseId: z.string().uuid().optional(),
});

const out = (p: any, lines?: any[]) => ({
  id: p.id, number: p.number, kind: p.kind, status: p.status, note: p.note, userId: p.user_id, salesman: p.salesman_name, vanNumber: p.van_number,
  warehouseId: p.warehouse_id ?? null, warehouse: p.warehouse_id ? { id: p.warehouse_id, name: p.warehouse_name, code: p.warehouse_code ?? null } : null,
  createdAt: p.created_at, issuedAt: p.issued_at, forDeliveryAt: p.for_delivery_at, receivedAt: p.received_at, revision: p.revision, revisedAt: p.revised_at,
  van: p.plate_number !== undefined ? { vanNumber: p.van_number, plateNumber: p.plate_number, driver: p.driver_name, helper: p.helper_name, route: p.route } : undefined,
  totalPcs: p.total_pcs !== undefined ? Number(p.total_pcs) : undefined, lineCount: p.line_count !== undefined ? Number(p.line_count) : undefined,
  lines: lines?.map((l) => ({ itemId: l.item_id, name: l.name_snapshot, boxes: l.boxes, pcs: l.pcs, pcsPerBox: l.pcs_per_box, qtyPcs: l.qty_pcs })),
});

/** Picklists: the sub-admin loads a van from a warehouse (LOAD) or takes stock back into a warehouse (RETURN). Issuing moves the stock warehouse ⇄ van. */
@Injectable()
export class PicklistsService {
  constructor(private readonly db: DatabaseService, private readonly audit: AuditService, private readonly inventory: InventoryService) {}

  /**
   * Moves `qty` pcs of one item between the picklist's warehouse and the van, in the picklist's direction
   * (LOAD: warehouse → van, RETURN: van → warehouse). A negative qty moves the other way (used by revisions).
   * The warehouse row is always touched first (fixed lock order). Increases never fail, so a shortage is still
   * reported on the side that really lacks the stock.
   * Picklists loaded before warehouses existed (no warehouse_id) only touch the van, as before.
   */
  private async transfer(c: PoolClient, pl: any, itemId: string, qty: number, name: string, note: string, actorId: string | null) {
    const toVan = pl.kind === 'LOAD' ? qty : -qty; // + = onto the van
    const van = () => this.inventory.moveStock(c, { userId: pl.user_id, itemId, deltaPcs: toVan, reason: pl.kind === 'LOAD' ? 'PICKLIST' : 'RETURN', refId: pl.id, note, itemName: name, warehouseId: pl.warehouse_id ?? null });
    if (!pl.warehouse_id) return van();
    const wh = () => this.inventory.moveWarehouse(c, {
      ownerId: pl.owner_id, warehouseId: pl.warehouse_id, itemId, deltaPcs: -toVan, reason: toVan > 0 ? 'LOAD_TO_VAN' : 'UNLOAD_FROM_VAN',
      vanUserId: pl.user_id, refId: pl.id, refLabel: pl.number, note: note === pl.number ? null : note, createdBy: actorId, itemName: name,
    });
    await wh(); await van();
  }

  private async apply(c: PoolClient, pl: any, lines: any[], actorId: string | null) {
    // fixed item order → two concurrent picklists can't deadlock each other
    for (const l of [...lines].sort((a, b) => String(a.item_id).localeCompare(String(b.item_id)))) {
      await this.transfer(c, pl, l.item_id, l.qty_pcs, l.name_snapshot, pl.number, actorId);
    }
    await c.query(`UPDATE picklists SET status='ISSUED', issued_at=now() WHERE id=$1`, [pl.id]);
  }

  /** Validates lines against the owner's items, merges duplicates and converts boxes → pcs. */
  private async buildLines(c: PoolClient, ownerId: string, input: z.infer<typeof picklistBody>['lines']) {
    const ids = [...new Set(input.map((l) => l.itemId))];
    const { rows: items } = await c.query(`SELECT id, name, pcs_per_box FROM items WHERE id = ANY($1::uuid[]) AND owner_id=$2 AND is_active`, [ids, ownerId]);
    if (items.length !== ids.length) throw notFound('One or more items');
    const byId = new Map<string, any>(items.map((i: any) => [i.id, i]));
    const qty = new Map<string, { boxes: number; pcs: number; total: number }>();
    for (const l of input) {
      const it = byId.get(l.itemId);
      if (l.boxes > 0 && it.pcs_per_box < 2) throw badRequest(`${it.name} is not sold by the box (1 pc per box)`, 'NOT_BOXED');
      const prev = qty.get(l.itemId) ?? { boxes: 0, pcs: 0, total: 0 };
      qty.set(l.itemId, { boxes: prev.boxes + l.boxes, pcs: prev.pcs + l.pcs, total: prev.total + l.boxes * it.pcs_per_box + l.pcs });
    }
    for (const [id, v] of qty) if (v.total <= 0) throw badRequest(`Enter a quantity for ${byId.get(id).name}`, 'EMPTY_LINE');
    return { byId, qty };
  }

  async create(actor: Actor, ownerId: string, b: z.infer<typeof picklistBody>) {
    const res = await this.db.tx(async (c) => {
      const u = await one(c, `SELECT id, email, approval_status FROM accounts WHERE id=$1 AND role='USER' AND parent_id=$2`, [b.userId, ownerId]);
      if (!u) throw notFound('User');
      if (u.approval_status !== 'APPROVED') throw conflict('This user is still waiting for super-admin approval. You can load their van once approved.', 'USER_NOT_APPROVED');

      const { byId, qty } = await this.buildLines(c, ownerId, b.lines);
      const wh = await this.inventory.resolveWarehouse(c, ownerId, b.warehouseId);

      const n = (await one(c, `INSERT INTO picklist_counters (owner_id,last_no) VALUES ($1,1) ON CONFLICT (owner_id) DO UPDATE SET last_no = picklist_counters.last_no + 1 RETURNING last_no`, [ownerId]))!.last_no;
      const number = `${b.kind === 'LOAD' ? 'PL' : 'RT'}-${String(n).padStart(6, '0')}`;
      const pl = (await one(c, `INSERT INTO picklists (owner_id,user_id,number,kind,status,note,created_by,warehouse_id) VALUES ($1,$2,$3,$4,'DRAFT',$5,$1,$6) RETURNING *`, [ownerId, b.userId, number, b.kind, b.note ?? null, wh.id]))!;
      await insertMany(c, 'picklist_lines', ['picklist_id', 'item_id', 'name_snapshot', 'boxes', 'pcs', 'pcs_per_box', 'qty_pcs'],
        [...qty].map(([itemId, v]) => [pl.id, itemId, byId.get(itemId).name, v.boxes, v.pcs, byId.get(itemId).pcs_per_box, v.total]));
      const { rows: lines } = await c.query(`SELECT * FROM picklist_lines WHERE picklist_id=$1`, [pl.id]);
      if (b.issue) await this.apply(c, pl, lines, actor.id); // ← moves warehouse ⇄ van right away
      await this.audit.log(actor, b.issue ? 'PICKLIST_ISSUED' : 'PICKLIST_DRAFTED', { id: b.userId, email: u.email }, { number, kind: b.kind, lines: lines.length, warehouse: wh.name }, c);
      return pl.id as string;
    });
    return this.get(ownerId, res);
  }

  async list(ownerId: string, f: z.infer<typeof picklistListQuery>) {
    const { start, end } = rangeBounds(f);
    const p: unknown[] = [ownerId, start, end];
    const w = ['p.owner_id=$1', 'p.created_at >= $2', 'p.created_at < $3'];
    for (const [k, col] of [['userId', 'p.user_id'], ['status', 'p.status'], ['kind', 'p.kind'], ['warehouseId', 'p.warehouse_id']] as const) {
      const v = f[k];
      if (v) { p.push(v); w.push(`${col}=$${p.length}`); }
    }
    const where = w.join(' AND ');
    const [total, { rows }] = await Promise.all([
      this.db.one(`SELECT count(*)::int n FROM picklists p WHERE ${where}`, p),
      this.db.query(
        `SELECT p.*, a.name AS salesman_name, v.van_number, t.total_pcs, t.line_count, w.name AS warehouse_name, w.code AS warehouse_code
           FROM picklists p JOIN accounts a ON a.id=p.user_id LEFT JOIN van_profiles v ON v.account_id=p.user_id
           LEFT JOIN warehouses w ON w.id=p.warehouse_id
           LEFT JOIN LATERAL (SELECT sum(qty_pcs) AS total_pcs, count(*) AS line_count FROM picklist_lines WHERE picklist_id=p.id) t ON true
          WHERE ${where} ORDER BY p.created_at DESC, p.id LIMIT ${f.pageSize} OFFSET ${offsetOf(f)}`, p),
    ]);
    return { items: rows.map((r) => out(r)), ...pageOut(total!.n, f), range: { from: f.from, to: f.to } };
  }

  async get(ownerId: string, id: string) {
    const p = await this.db.one(`SELECT p.*, a.name AS salesman_name, v.van_number, v.plate_number, v.driver_name, v.helper_name, v.route, w.name AS warehouse_name, w.code AS warehouse_code FROM picklists p JOIN accounts a ON a.id=p.user_id LEFT JOIN van_profiles v ON v.account_id=p.user_id LEFT JOIN warehouses w ON w.id=p.warehouse_id WHERE p.id=$1 AND p.owner_id=$2`, [id, ownerId]);
    if (!p) throw notFound('Picklist');
    const { rows } = await this.db.query(`SELECT * FROM picklist_lines WHERE picklist_id=$1 ORDER BY name_snapshot`, [id]);
    return out(p, rows);
  }

  async issue(actor: Actor, ownerId: string, id: string) {
    await this.db.tx(async (c) => {
      const pl = await one(c, `SELECT * FROM picklists WHERE id=$1 AND owner_id=$2 AND status IN ('DRAFT','FOR_DELIVERY') FOR UPDATE`, [id, ownerId]);
      if (!pl) throw conflict('Only a draft or for-delivery picklist can be loaded to the van', 'NOT_DRAFT');
      const u = await one(c, `SELECT approval_status FROM accounts WHERE id=$1`, [pl.user_id]);
      if (u!.approval_status !== 'APPROVED') throw conflict('User is not approved', 'USER_NOT_APPROVED');
      // a picklist created before warehouses existed loads from the default warehouse
      if (!pl.warehouse_id) {
        pl.warehouse_id = (await this.inventory.resolveWarehouse(c, ownerId)).id;
        await c.query(`UPDATE picklists SET warehouse_id=$2 WHERE id=$1`, [pl.id, pl.warehouse_id]);
      }
      const { rows } = await c.query(`SELECT * FROM picklist_lines WHERE picklist_id=$1`, [pl.id]);
      await this.apply(c, pl, rows, actor.id);
      await this.audit.log(actor, 'PICKLIST_ISSUED', { id: pl.user_id }, { number: pl.number }, c);
    });
    return this.get(ownerId, id);
  }

  async cancel(ownerId: string, id: string) {
    const r = await this.db.query(`UPDATE picklists SET status='CANCELLED' WHERE id=$1 AND owner_id=$2 AND status IN ('DRAFT','FOR_DELIVERY')`, [id, ownerId]);
    if (!r.rowCount) throw conflict('Only a draft or for-delivery picklist can be cancelled. To take stock back from a van, create a RETURN picklist.', 'NOT_DRAFT');
    return { cancelled: true };
  }

  /** DRAFT → FOR_DELIVERY: the stock is being prepared/delivered; the van inventory is untouched until it is loaded. */
  async forDelivery(actor: Actor, ownerId: string, id: string) {
    const r = await this.db.tx(async (c) => {
      const u = await one(c, `UPDATE picklists SET status='FOR_DELIVERY', for_delivery_at=now() WHERE id=$1 AND owner_id=$2 AND status='DRAFT' RETURNING number, user_id`, [id, ownerId]);
      if (u) await this.audit.log(actor, 'PICKLIST_FOR_DELIVERY', { id: u.user_id }, { number: u.number }, c);
      return u;
    });
    if (!r) throw conflict('Only a draft picklist can be marked for delivery', 'NOT_DRAFT');
    return this.get(ownerId, id);
  }

  /**
   * Revise a picklist (note and/or lines). Draft / for-delivery: lines are simply replaced.
   * Already loaded: only the difference is moved in/out of the van, so a correction never double-loads.
   * A reduction the van can no longer cover (already sold) fails with INSUFFICIENT_STOCK and changes nothing.
   */
  async revise(actor: Actor, ownerId: string, id: string, b: z.infer<typeof picklistPatchBody>) {
    await this.db.tx(async (c) => {
      const pl = await one(c, `SELECT * FROM picklists WHERE id=$1 AND owner_id=$2 FOR UPDATE`, [id, ownerId]);
      if (!pl) throw notFound('Picklist');
      if (pl.status === 'CANCELLED') throw conflict('A cancelled picklist cannot be edited', 'NOT_EDITABLE');

      let changed = 0;
      if (b.warehouseId !== undefined && b.warehouseId !== pl.warehouse_id) {
        if (pl.status === 'ISSUED') throw conflict('The stock already moved, so the warehouse can no longer be changed. Create a RETURN picklist instead.', 'WAREHOUSE_LOCKED');
        const wh = await this.inventory.resolveWarehouse(c, ownerId, b.warehouseId);
        await c.query(`UPDATE picklists SET warehouse_id=$2 WHERE id=$1`, [id, wh.id]);
        changed++;
      }
      if (b.lines) {
        const { byId, qty } = await this.buildLines(c, ownerId, b.lines);
        const { rows: oldLines } = await c.query(`SELECT item_id, name_snapshot, qty_pcs FROM picklist_lines WHERE picklist_id=$1`, [id]);
        if (pl.status === 'ISSUED') {
          const delta = new Map<string, { d: number; name: string }>();
          for (const o of oldLines) delta.set(o.item_id, { d: -o.qty_pcs, name: o.name_snapshot });
          for (const [itemId, v] of qty) delta.set(itemId, { d: (delta.get(itemId)?.d ?? 0) + v.total, name: byId.get(itemId).name });
          for (const [itemId, v] of [...delta].sort((x, y) => x[0].localeCompare(y[0]))) {
            if (v.d === 0) continue;
            changed++;
            await this.transfer(c, pl, itemId, v.d, v.name, `${pl.number} rev ${pl.revision + 1}`, actor.id);
          }
        } else changed = 1;
        await c.query(`DELETE FROM picklist_lines WHERE picklist_id=$1`, [id]);
        await insertMany(c, 'picklist_lines', ['picklist_id', 'item_id', 'name_snapshot', 'boxes', 'pcs', 'pcs_per_box', 'qty_pcs'],
          [...qty].map(([itemId, v]) => [id, itemId, byId.get(itemId).name, v.boxes, v.pcs, byId.get(itemId).pcs_per_box, v.total]));
      }
      if (b.note !== undefined) { await c.query(`UPDATE picklists SET note=$2 WHERE id=$1`, [id, b.note]); changed++; }
      if (changed === 0) return; // identical resubmit: no revision bump
      await c.query(`UPDATE picklists SET revision=revision+1, revised_at=now(), received_at=NULL WHERE id=$1`, [id]);
      await this.audit.log(actor, 'PICKLIST_REVISED', { id: pl.user_id }, { number: pl.number, status: pl.status, revision: pl.revision + 1 }, c);
    });
    return this.get(ownerId, id);
  }

  // ── van salesman (mobile) ──

  /** The salesman sees only their own picklists once they are on the way or loaded (never drafts or cancelled ones). */
  async listForUser(userId: string) {
    const { rows } = await this.db.query(
      `SELECT p.*, a.name AS salesman_name, v.van_number, t.total_pcs, t.line_count, w.name AS warehouse_name, w.code AS warehouse_code
         FROM picklists p JOIN accounts a ON a.id=p.user_id LEFT JOIN van_profiles v ON v.account_id=p.user_id
         LEFT JOIN warehouses w ON w.id=p.warehouse_id
         LEFT JOIN LATERAL (SELECT sum(qty_pcs) AS total_pcs, count(*) AS line_count FROM picklist_lines WHERE picklist_id=p.id) t ON true
        WHERE p.user_id=$1 AND p.status IN ('FOR_DELIVERY','ISSUED') AND p.created_at > now() - interval '60 days'
        ORDER BY p.created_at DESC LIMIT 50`, [userId]);
    return { items: rows.map((r) => out(r)) };
  }

  async getForUser(userId: string, id: string) {
    const p = await this.db.one(`SELECT p.*, a.name AS salesman_name, v.van_number, w.name AS warehouse_name, w.code AS warehouse_code FROM picklists p JOIN accounts a ON a.id=p.user_id LEFT JOIN van_profiles v ON v.account_id=p.user_id LEFT JOIN warehouses w ON w.id=p.warehouse_id WHERE p.id=$1 AND p.user_id=$2 AND p.status IN ('FOR_DELIVERY','ISSUED')`, [id, userId]);
    if (!p) throw notFound('Picklist');
    const { rows } = await this.db.query(`SELECT * FROM picklist_lines WHERE picklist_id=$1 ORDER BY name_snapshot`, [id]);
    return out(p, rows);
  }

  /** Salesman confirms receipt of a loaded picklist. Safe to repeat: the first confirmation time is kept. */
  async receive(actor: Actor, userId: string, id: string) {
    const p = await this.db.one(`SELECT id, number, status FROM picklists WHERE id=$1 AND user_id=$2 AND status IN ('FOR_DELIVERY','ISSUED')`, [id, userId]);
    if (!p) throw notFound('Picklist');
    if (p.status !== 'ISSUED') throw conflict('This picklist is not loaded yet. Confirm once your sub-admin marks it as loaded.', 'NOT_LOADED');
    const r = await this.db.one(`UPDATE picklists SET received_at=now() WHERE id=$1 AND received_at IS NULL RETURNING id`, [id]);
    if (r) await this.audit.log(actor, 'PICKLIST_RECEIVED', { id: userId }, { number: p.number });
    return this.getForUser(userId, id);
  }
}
