import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { badRequest, conflict, notFound } from '../common/errors';
import type { Actor } from '../common/types';
import { rangeBounds, withDateRange } from '../common/utils/dates';
import { offsetOf, pageOut, pageQuery } from '../common/utils/schemas';
import { insertMany } from '../common/utils/sql';
import { DatabaseService, one } from '../database/database.service';
import { InventoryService } from '../inventory/inventory.service';
import { boxPrice } from '../tax/tax';
import { hasMoney, stockValue, summarise, type RemitSummary } from './remittance';

const lineSchema = z.object({
  itemId: z.string().uuid(),
  countedPcs: z.number().int().min(0).max(1_000_000),
  /** RETURN = unload it back to the warehouse, KEEP = it stays on the van */
  action: z.enum(['RETURN', 'KEEP']).default('RETURN'),
});
/** may be empty when the van sold out and only money is being remitted */
const linesSchema = z.array(lineSchema).max(300);
const cashSchema = z.number().int().min(0).max(2_000_000_000);
const somethingToSend = (hasCash: boolean, lines: unknown[]) => hasCash || lines.length > 0;
const NOTHING = { message: 'Count at least one item, or include the cash being remitted', path: ['lines'] };

/** the warehouse the RETURN lines are unloaded into; omitted = the default warehouse */
const warehouseIdSchema = z.string().uuid().optional();
export const reconcileCreateBody = z.object({ userId: z.string().uuid(), note: z.string().trim().max(300).optional(), lines: linesSchema, cashReceivedCents: cashSchema.optional(), warehouseId: warehouseIdSchema })
  .refine((v) => somethingToSend(v.cashReceivedCents !== undefined, v.lines), NOTHING);
export const reconcileSubmitBody = z.object({ note: z.string().trim().max(300).optional(), lines: linesSchema, cashCents: cashSchema.optional() })
  .refine((v) => somethingToSend(v.cashCents !== undefined, v.lines), NOTHING);
export const reconcileConfirmBody = z.object({ note: z.string().trim().max(300).optional(), lines: linesSchema.optional(), cashReceivedCents: cashSchema.optional(), warehouseId: warehouseIdSchema });
export const reconcilePreviewQuery = z.object({ userId: z.string().uuid() });
export const reconcileRejectBody = z.object({ reason: z.string().trim().min(3).max(200) });
export const reconcileListQuery = withDateRange({
  ...pageQuery.shape,
  userId: z.string().uuid().optional(),
  status: z.enum(['PENDING', 'COMPLETED', 'REJECTED', 'CANCELLED']).optional(),
});

type LineIn = z.infer<typeof lineSchema>;

const lineOut = (l: any) => ({
  itemId: l.item_id, name: l.name_snapshot, pcsPerBox: l.pcs_per_box,
  expectedPcs: l.expected_pcs, countedPcs: l.counted_pcs, action: l.action,
  systemPcs: l.system_pcs, variancePcs: l.variance_pcs ?? l.counted_pcs - l.expected_pcs,
  returnPcs: l.action === 'RETURN' ? l.counted_pcs : 0,
  ...lineMoney(l),
});

/** Selling value of a line. Counts made before remittance existed have no price: those values are null. */
function lineMoney(l: any) {
  if (l.price_cents == null) return { priceCents: null, boxPriceCents: null, valueCents: null, differenceValueCents: null };
  const value = (pcs: number) => stockValue(pcs, l.pcs_per_box, l.price_cents, l.box_price_cents);
  const system = l.system_pcs ?? l.expected_pcs;
  return { priceCents: l.price_cents as number, boxPriceCents: l.box_price_cents as number, valueCents: value(l.counted_pcs), differenceValueCents: value(l.counted_pcs) - value(system) };
}

const num = (v: unknown) => (v == null ? null : Number(v));

function remittanceOut(r: any, detail: boolean) {
  if (!r.has_remittance) return null;
  const s = r.remit_summary as RemitSummary;
  const expected = Number(r.expected_cash_cents), declared = num(r.declared_cash_cents), received = num(r.received_cash_cents);
  const handed = received ?? declared;
  return {
    expectedCashCents: expected, declaredCashCents: declared, receivedCashCents: received,
    /** negative = cash short, positive = cash over */
    differenceCents: handed == null ? null : handed - expected,
    salesCount: s.salesCount, totalCents: s.totalCents,
    ...(detail ? s : {}),
  };
}

const out = (r: any, lines?: any[]) => {
  const ls = lines?.map(lineOut);
  return {
    id: r.id, number: r.number, status: r.status, submittedBy: r.submitted_by_role, note: r.note, reviewNote: r.review_note,
    userId: r.user_id, salesman: r.salesman_name, vanNumber: r.van_number, createdAt: r.created_at, completedAt: r.completed_at,
    warehouseId: r.warehouse_id ?? null, warehouse: r.warehouse_id ? { id: r.warehouse_id, name: r.warehouse_name, code: r.warehouse_code ?? null } : null,
    lineCount: r.line_count !== undefined ? Number(r.line_count) : ls?.length,
    expectedPcs: r.expected_pcs !== undefined ? Number(r.expected_pcs) : ls?.reduce((s, l) => s + l.expectedPcs, 0),
    countedPcs: r.counted_pcs !== undefined ? Number(r.counted_pcs) : ls?.reduce((s, l) => s + l.countedPcs, 0),
    returnPcs: r.return_pcs !== undefined ? Number(r.return_pcs) : ls?.reduce((s, l) => s + l.returnPcs, 0),
    shortagePcs: r.shortage_pcs !== undefined ? Number(r.shortage_pcs) : ls?.reduce((s, l) => s + Math.max(0, -l.variancePcs), 0),
    overagePcs: r.overage_pcs !== undefined ? Number(r.overage_pcs) : ls?.reduce((s, l) => s + Math.max(0, l.variancePcs), 0),
    van: r.plate_number !== undefined ? { vanNumber: r.van_number, plateNumber: r.plate_number, driver: r.driver_name, helper: r.helper_name, route: r.route } : undefined,
    lines: ls,
    remittance: remittanceOut(r, !!lines),
    stockValue: ls && ls.every((l) => l.valueCents != null) ? {
      countedCents: ls.reduce((s, l) => s + l.valueCents!, 0),
      keepCents: ls.reduce((s, l) => s + (l.action === 'KEEP' ? l.valueCents! : 0), 0),
      returnCents: ls.reduce((s, l) => s + (l.action === 'RETURN' ? l.valueCents! : 0), 0),
      shortageCents: ls.reduce((s, l) => s + Math.max(0, -l.differenceValueCents!), 0),
      overageCents: ls.reduce((s, l) => s + Math.max(0, l.differenceValueCents!), 0),
    } : null,
  };
};

const LIST_SQL = `SELECT r.*, a.name AS salesman_name, v.van_number, t.line_count, t.expected_pcs, t.counted_pcs, t.return_pcs, t.shortage_pcs, t.overage_pcs, w.name AS warehouse_name, w.code AS warehouse_code
    FROM reconciliations r JOIN accounts a ON a.id=r.user_id LEFT JOIN van_profiles v ON v.account_id=r.user_id
    LEFT JOIN warehouses w ON w.id=r.warehouse_id
    LEFT JOIN LATERAL (
      SELECT count(*) AS line_count, sum(expected_pcs) AS expected_pcs, sum(counted_pcs) AS counted_pcs,
             coalesce(sum(counted_pcs) FILTER (WHERE action='RETURN'),0) AS return_pcs,
             coalesce(sum(-coalesce(variance_pcs, counted_pcs-expected_pcs)) FILTER (WHERE coalesce(variance_pcs, counted_pcs-expected_pcs) < 0),0) AS shortage_pcs,
             coalesce(sum(coalesce(variance_pcs, counted_pcs-expected_pcs)) FILTER (WHERE coalesce(variance_pcs, counted_pcs-expected_pcs) > 0),0) AS overage_pcs
        FROM reconciliation_lines WHERE reconciliation_id=r.id) t ON true`;

/**
 * Van reconciliation (end-of-route count) + remittance (the money for what was sold).
 *  - A remittance covers every sale and utang collection not remitted yet; expected cash = cash sales + cash collections.
 *  - The salesman counts what is left and submits it (PENDING); nothing moves until the sub-admin approves.
 *  - The sub-admin can also run a count directly for a van; it completes immediately.
 *  - On completion each line is brought to the counted quantity (difference booked as an ADJUSTMENT = shortage / overage),
 *    then, if the line says RETURN, the counted quantity is unloaded from the van (a RETURN stock movement).
 *    Everything goes through InventoryService, so van stock stays consistent and every move is in the ledger.
 */
@Injectable()
export class ReconciliationService {
  constructor(private readonly db: DatabaseService, private readonly audit: AuditService, private readonly inventory: InventoryService) {}

  /** Validates lines against the owner's items and snapshots what the system currently says is on the van. */
  private async buildLines(c: PoolClient, ownerId: string, userId: string, input: LineIn[]) {
    const ids = input.map((l) => l.itemId);
    if (new Set(ids).size !== ids.length) throw badRequest('Each item can only appear once', 'DUPLICATE_ITEM');
    const { rows: items } = await c.query(
      `SELECT i.id, i.name, i.pcs_per_box, i.price_cents, i.box_price_cents, pli.price_cents AS pl_price, pli.box_price_cents AS pl_box
         FROM items i LEFT JOIN van_profiles v ON v.account_id=$3
         LEFT JOIN price_list_items pli ON pli.item_id=i.id AND pli.price_list_id=v.price_list_id
        WHERE i.id = ANY($1::uuid[]) AND i.owner_id=$2`, [ids, ownerId, userId]);
    if (items.length !== ids.length) throw notFound('One or more items');
    const { rows: inv } = await c.query(`SELECT item_id, qty_pcs FROM van_inventory WHERE user_id=$1 AND item_id = ANY($2::uuid[])`, [userId, ids]);
    const stock = new Map<string, number>(inv.map((r: any) => [r.item_id, r.qty_pcs]));
    const byId = new Map<string, any>(items.map((i: any) => [i.id, i]));
    return input.map((l) => {
      const it = byId.get(l.itemId);
      return { ...l, name: it.name as string, pcsPerBox: it.pcs_per_box as number, expected: stock.get(l.itemId) ?? 0, ...this.priceOf(it) };
    });
  }

  /** The van's price list wins, exactly as at checkout. */
  private priceOf(it: any): { price: number; boxPriceC: number } {
    const price: number = it.pl_price ?? it.price_cents;
    return { price, boxPriceC: it.pl_price != null ? (it.pl_box ?? it.pl_price * it.pcs_per_box) : boxPrice(it) };
  }

  /**
   * Tags every not-yet-remitted sale and utang collection of the van with this reconciliation and freezes the totals.
   * Tag first, then add up the tagged rows, so a sale arriving at the same moment is either fully in or left for next time.
   */
  private async attachMoney(c: PoolClient, recId: string, userId: string) {
    await c.query(`UPDATE sales SET reconciliation_id=$1 WHERE user_id=$2 AND reconciliation_id IS NULL AND NOT remit_exempt AND status='COMPLETED'`, [recId, userId]);
    await c.query(`UPDATE credit_entries SET reconciliation_id=$1 WHERE created_by=$2 AND reconciliation_id IS NULL AND NOT remit_exempt AND type='PAYMENT'`, [recId, userId]);
    const s = await summarise(c, { reconciliationId: recId });
    await c.query(`UPDATE reconciliations SET has_remittance=true, expected_cash_cents=$2, remit_summary=$3 WHERE id=$1`, [recId, s.expectedCashCents, JSON.stringify(s)]);
    return s;
  }

  /** A rejected / cancelled count gives its sales back, to be remitted next time. */
  private async releaseMoney(c: PoolClient, recId: string) {
    await c.query(`UPDATE sales SET reconciliation_id=NULL WHERE reconciliation_id=$1`, [recId]);
    await c.query(`UPDATE credit_entries SET reconciliation_id=NULL WHERE reconciliation_id=$1`, [recId]);
  }

  /** What a remittance would contain right now: money not yet remitted + the stock left in the van, valued. */
  async preview(userId: string) {
    const money = await summarise(this.db, { unremittedBy: userId });
    const { rows } = await this.db.query(
      `SELECT i.id, i.name, i.pcs_per_box, i.price_cents, i.box_price_cents, pli.price_cents AS pl_price, pli.box_price_cents AS pl_box, vi.qty_pcs
         FROM van_inventory vi JOIN items i ON i.id=vi.item_id LEFT JOIN van_profiles v ON v.account_id=vi.user_id
         LEFT JOIN price_list_items pli ON pli.item_id=i.id AND pli.price_list_id=v.price_list_id
        WHERE vi.user_id=$1 AND vi.qty_pcs > 0 ORDER BY i.name`, [userId]);
    const stock = rows.map((r: any) => {
      const p = this.priceOf(r);
      return { itemId: r.id as string, name: r.name as string, pcsPerBox: r.pcs_per_box as number, qtyPcs: r.qty_pcs as number, priceCents: p.price, boxPriceCents: p.boxPriceC, valueCents: stockValue(r.qty_pcs, r.pcs_per_box, p.price, p.boxPriceC) };
    });
    return { money, stock, stockValueCents: stock.reduce((s, l) => s + l.valueCents, 0) };
  }

  async previewForOwner(ownerId: string, userId: string) {
    if (!(await this.db.one(`SELECT 1 FROM accounts WHERE id=$1 AND role='USER' AND parent_id=$2`, [userId, ownerId]))) throw notFound('User');
    return this.preview(userId);
  }

  private async nextNumber(c: PoolClient, ownerId: string) {
    const n = (await one(c, `INSERT INTO reconciliation_counters (owner_id,last_no) VALUES ($1,1) ON CONFLICT (owner_id) DO UPDATE SET last_no = reconciliation_counters.last_no + 1 RETURNING last_no`, [ownerId]))!.last_no;
    return `RC-${String(n).padStart(6, '0')}`;
  }

  private async insertLines(c: PoolClient, recId: string, lines: Awaited<ReturnType<ReconciliationService['buildLines']>>) {
    await insertMany(c, 'reconciliation_lines', ['reconciliation_id', 'item_id', 'name_snapshot', 'pcs_per_box', 'expected_pcs', 'counted_pcs', 'action', 'price_cents', 'box_price_cents'],
      lines.map((l) => [recId, l.itemId, l.name, l.pcsPerBox, l.expected, l.countedPcs, l.action, l.price, l.boxPriceC]));
  }

  /**
   * Brings the van to the counted quantity and unloads the lines marked RETURN into the warehouse.
   * Caller holds the transaction.
   */
  private async complete(c: PoolClient, rec: any, actor: Actor, warehouseId?: string) {
    const { rows: lines } = await c.query(`SELECT * FROM reconciliation_lines WHERE reconciliation_id=$1 ORDER BY item_id`, [rec.id]);
    const unloads = lines.some((l: any) => l.action === 'RETURN' && l.counted_pcs > 0);
    const wh = unloads || warehouseId ? await this.inventory.resolveWarehouse(c, rec.owner_id, warehouseId ?? rec.warehouse_id) : null;
    if (wh) await c.query(`UPDATE reconciliations SET warehouse_id=$2 WHERE id=$1`, [rec.id, wh.id]);
    for (const l of lines) {
      const cur = (await one(c, `SELECT qty_pcs FROM van_inventory WHERE user_id=$1 AND item_id=$2 FOR UPDATE`, [rec.user_id, l.item_id]))?.qty_pcs ?? 0;
      const variance = l.counted_pcs - cur;
      if (variance !== 0) {
        await this.inventory.moveStock(c, { userId: rec.user_id, itemId: l.item_id, deltaPcs: variance, reason: 'ADJUSTMENT', refId: rec.id, note: `${rec.number} ${variance < 0 ? 'shortage' : 'overage'}`, itemName: l.name_snapshot });
      }
      if (l.action === 'RETURN' && l.counted_pcs > 0) {
        await this.inventory.moveStock(c, { userId: rec.user_id, itemId: l.item_id, deltaPcs: -l.counted_pcs, reason: 'RETURN', refId: rec.id, note: `${rec.number} unloaded`, itemName: l.name_snapshot, warehouseId: wh!.id });
        await this.inventory.moveWarehouse(c, {
          ownerId: rec.owner_id, warehouseId: wh!.id, itemId: l.item_id, deltaPcs: l.counted_pcs, reason: 'UNLOAD_FROM_VAN',
          vanUserId: rec.user_id, refId: rec.id, refLabel: rec.number, createdBy: actor.id, itemName: l.name_snapshot,
        });
      }
      await c.query(`UPDATE reconciliation_lines SET system_pcs=$2, variance_pcs=$3 WHERE id=$1`, [l.id, cur, variance]);
    }
    await c.query(`UPDATE reconciliations SET status='COMPLETED', completed_at=now(), completed_by=$2 WHERE id=$1`, [rec.id, actor.id]);
    await this.audit.log(actor, 'RECONCILIATION_COMPLETED', { id: rec.user_id }, { number: rec.number, lines: lines.length, warehouse: wh?.name ?? null }, c);
  }

  private async fresh(id: string) {
    const r = await this.db.one(`${LIST_SQL} WHERE r.id=$1`, [id]);
    const { rows } = await this.db.query(`SELECT * FROM reconciliation_lines WHERE reconciliation_id=$1 ORDER BY name_snapshot`, [id]);
    return { r, rows };
  }

  // ── sub-admin ──

  /** Sub-admin counts a van directly: completes immediately. */
  async createByOwner(actor: Actor, ownerId: string, b: z.infer<typeof reconcileCreateBody>) {
    const id = await this.db.tx(async (c) => {
      const u = await one(c, `SELECT id, email FROM accounts WHERE id=$1 AND role='USER' AND parent_id=$2`, [b.userId, ownerId]);
      if (!u) throw notFound('User');
      await c.query(`SELECT 1 FROM accounts WHERE id=$1 FOR UPDATE`, [b.userId]); // serialise with a salesman submitting at the same time
      if (await one(c, `SELECT 1 FROM reconciliations WHERE user_id=$1 AND status='PENDING'`, [b.userId])) {
        throw conflict('This van already has a count waiting for approval. Approve or reject it first.', 'PENDING_EXISTS');
      }
      const lines = await this.buildLines(c, ownerId, b.userId, b.lines);
      const number = await this.nextNumber(c, ownerId);
      const rec = (await one(c, `INSERT INTO reconciliations (owner_id,user_id,number,status,submitted_by_role,note,created_by) VALUES ($1,$2,$3,'PENDING','SUB_ADMIN',$4,$1) RETURNING *`, [ownerId, b.userId, number, b.note ?? null]))!;
      await this.insertLines(c, rec.id, lines);
      if (b.cashReceivedCents !== undefined) {
        const money = await this.attachMoney(c, rec.id, b.userId);
        if (!lines.length && !hasMoney(money)) throw badRequest('There is nothing to remit for this van', 'NOTHING_TO_REMIT');
        await c.query(`UPDATE reconciliations SET received_cash_cents=$2 WHERE id=$1`, [rec.id, b.cashReceivedCents]);
      }
      await this.complete(c, rec, actor, b.warehouseId);
      return rec.id as string;
    });
    return this.get(ownerId, id);
  }

  /** Sub-admin approves a salesman's count. They may correct the counted quantities / actions first. */
  async confirm(actor: Actor, ownerId: string, id: string, b: z.infer<typeof reconcileConfirmBody>) {
    await this.db.tx(async (c) => {
      const rec = await one(c, `SELECT * FROM reconciliations WHERE id=$1 AND owner_id=$2 FOR UPDATE`, [id, ownerId]);
      if (!rec) throw notFound('Reconciliation');
      if (rec.status !== 'PENDING') throw conflict('Only a count that is waiting for approval can be confirmed', 'NOT_PENDING');
      await c.query(`SELECT 1 FROM accounts WHERE id=$1 FOR UPDATE`, [rec.user_id]);
      if (b.lines?.length) {
        const lines = await this.buildLines(c, ownerId, rec.user_id, b.lines);
        await c.query(`DELETE FROM reconciliation_lines WHERE reconciliation_id=$1`, [id]);
        await this.insertLines(c, id, lines);
      }
      if (b.note !== undefined) await c.query(`UPDATE reconciliations SET review_note=$2 WHERE id=$1`, [id, b.note || null]);
      if (rec.has_remittance && b.cashReceivedCents === undefined) throw badRequest('Enter the cash you actually received', 'CASH_RECEIVED_REQUIRED');
      if (b.cashReceivedCents !== undefined) {
        // a count sent without money (older app) can still be remitted at approval
        if (!rec.has_remittance) await this.attachMoney(c, id, rec.user_id);
        await c.query(`UPDATE reconciliations SET received_cash_cents=$2 WHERE id=$1`, [id, b.cashReceivedCents]);
      }
      await this.complete(c, rec, actor, b.warehouseId);
    });
    return this.get(ownerId, id);
  }

  async reject(actor: Actor, ownerId: string, id: string, reason: string) {
    const r = await this.db.tx(async (c) => {
      const rec = await one(c, `UPDATE reconciliations SET status='REJECTED', review_note=$3, completed_at=now(), completed_by=$4 WHERE id=$1 AND owner_id=$2 AND status='PENDING' RETURNING number, user_id`, [id, ownerId, reason, actor.id]);
      if (rec) {
        await this.releaseMoney(c, id);
        await this.audit.log(actor, 'RECONCILIATION_REJECTED', { id: rec.user_id }, { number: rec.number, reason }, c);
      }
      return rec;
    });
    if (!r) throw conflict('Only a count that is waiting for approval can be rejected', 'NOT_PENDING');
    return this.get(ownerId, id);
  }

  async list(ownerId: string, f: z.infer<typeof reconcileListQuery>) {
    const { start, end } = rangeBounds(f);
    const p: unknown[] = [ownerId, start, end];
    const w = ['r.owner_id=$1', 'r.created_at >= $2', 'r.created_at < $3'];
    for (const [k, col] of [['userId', 'r.user_id'], ['status', 'r.status']] as const) {
      const v = f[k];
      if (v) { p.push(v); w.push(`${col}=$${p.length}`); }
    }
    const where = w.join(' AND ');
    const [total, { rows }, pending] = await Promise.all([
      this.db.one(`SELECT count(*)::int n FROM reconciliations r WHERE ${where}`, p),
      this.db.query(`${LIST_SQL} WHERE ${where} ORDER BY r.created_at DESC, r.id LIMIT ${f.pageSize} OFFSET ${offsetOf(f)}`, p),
      this.db.one(`SELECT count(*)::int n FROM reconciliations WHERE owner_id=$1 AND status='PENDING'`, [ownerId]),
    ]);
    return { items: rows.map((r) => out(r)), ...pageOut(total!.n, f), pendingCount: pending!.n };
  }

  async get(ownerId: string, id: string) {
    const r = await this.db.one(`${LIST_SQL.replace('v.van_number,', 'v.van_number, v.plate_number, v.driver_name, v.helper_name, v.route,')} WHERE r.id=$1 AND r.owner_id=$2`, [id, ownerId]);
    if (!r) throw notFound('Reconciliation');
    const { rows } = await this.db.query(`SELECT * FROM reconciliation_lines WHERE reconciliation_id=$1 ORDER BY name_snapshot`, [id]);
    return out(r, rows);
  }

  // ── van salesman (mobile) ──

  /** The salesman submits what is left in the van. Nothing moves until the sub-admin approves. */
  async submit(actor: Actor, userId: string, ownerId: string, b: z.infer<typeof reconcileSubmitBody>) {
    const id = await this.db.tx(async (c) => {
      await c.query(`SELECT 1 FROM accounts WHERE id=$1 FOR UPDATE`, [userId]);
      if (await one(c, `SELECT 1 FROM reconciliations WHERE user_id=$1 AND status='PENDING'`, [userId])) {
        throw conflict('You already have a count waiting for your sub-admin. Wait for it to be approved, or cancel it first.', 'PENDING_EXISTS');
      }
      const lines = await this.buildLines(c, ownerId, userId, b.lines);
      const number = await this.nextNumber(c, ownerId);
      const rec = (await one(c, `INSERT INTO reconciliations (owner_id,user_id,number,status,submitted_by_role,note,created_by) VALUES ($1,$2,$3,'PENDING','USER',$4,$5) RETURNING *`, [ownerId, userId, number, b.note ?? null, userId]))!;
      await this.insertLines(c, rec.id, lines);
      if (b.cashCents !== undefined) {
        const money = await this.attachMoney(c, rec.id, userId);
        if (!lines.length && !hasMoney(money)) throw badRequest('There is nothing to remit', 'NOTHING_TO_REMIT');
        await c.query(`UPDATE reconciliations SET declared_cash_cents=$2 WHERE id=$1`, [rec.id, b.cashCents]);
      }
      await this.audit.log(actor, 'RECONCILIATION_SUBMITTED', { id: userId }, { number, lines: lines.length, cashCents: b.cashCents }, c);
      return rec.id as string;
    });
    return this.getForUser(userId, id);
  }

  async cancelOwn(actor: Actor, userId: string, id: string) {
    const r = await this.db.tx(async (c) => {
      const rec = await one(c, `UPDATE reconciliations SET status='CANCELLED', completed_at=now(), completed_by=$2 WHERE id=$1 AND user_id=$2 AND status='PENDING' RETURNING number`, [id, userId]);
      if (rec) {
        await this.releaseMoney(c, id);
        await this.audit.log(actor, 'RECONCILIATION_CANCELLED', { id: userId }, { number: rec.number }, c);
      }
      return rec;
    });
    if (!r) throw conflict('Only a count that is still waiting for approval can be cancelled', 'NOT_PENDING');
    return this.getForUser(userId, id);
  }

  async listForUser(userId: string) {
    const { rows } = await this.db.query(`${LIST_SQL} WHERE r.user_id=$1 AND r.created_at > now() - interval '60 days' ORDER BY r.created_at DESC LIMIT 50`, [userId]);
    return { items: rows.map((r) => out(r)) };
  }

  async getForUser(userId: string, id: string) {
    const { r, rows } = await this.fresh(id);
    if (!r || r.user_id !== userId) throw notFound('Reconciliation');
    return out(r, rows);
  }
}
