import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthService, publicAccount, subscriptionOf } from '../auth/auth.service';
import { password } from '../auth/auth.dto';
import { PasswordService } from '../auth/password.service';
import { badRequest, conflict, notFound } from '../common/errors';
import type { Actor } from '../common/types';
import { likeTerm, clearable, offsetOf, optStr, pageOut, pageQuery, type PageQuery } from '../common/utils/schemas';
import { DatabaseService, one } from '../database/database.service';
import { InventoryService } from '../inventory/inventory.service';
import { ReportsService } from '../reports/reports.service';
import type { DateRange } from '../common/utils/dates';

const vanFields = {
  vanNumber: z.string().trim().min(1).max(30),
  plateNumber: z.string().trim().min(2).max(20).transform((s) => s.toUpperCase()),
  salesmanName: z.string().trim().min(2).max(120),
  driverName: optStr(120), helperName: optStr(120),
  route: z.string().trim().min(1).max(120),
  priceListId: z.string().uuid().nullable().optional(),
  invoicePrefix: z.string().trim().min(1).max(10).regex(/^[A-Za-z0-9\-]+$/).optional(),
};
export const createUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(), // defaults to the salesman name
  email: z.string().trim().toLowerCase().email().max(200),
  password,
  phone: optStr(40),
  requestedPlan: z.enum(['MONTHLY', 'YEARLY']).default('MONTHLY'),
  ...vanFields,
});
export const patchUserSchema = z.object({
  name: vanFields.salesmanName.optional(), phone: optStr(40),
  vanNumber: vanFields.vanNumber.optional(), plateNumber: vanFields.plateNumber.optional(), salesmanName: vanFields.salesmanName.optional(),
  driverName: clearable(120), helperName: clearable(120), route: vanFields.route.optional(),
  priceListId: vanFields.priceListId, invoicePrefix: vanFields.invoicePrefix,
});
export const userListQuery = pageQuery.extend({ search: z.string().trim().max(80).optional(), approval: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional() });
export const resetPasswordSchema = z.object({ newPassword: password });
export const adjustStockSchema = z.object({ itemId: z.string().uuid(), countedPcs: z.number().int().min(0), note: z.string().trim().min(3).max(200) });

const USER_SELECT = `SELECT a.*, v.van_number, v.plate_number, v.salesman_name, v.driver_name, v.helper_name, v.route, v.price_list_id, v.invoice_prefix, pl.name AS price_list_name,
       COALESCE((SELECT sum(qty_pcs) FROM van_inventory WHERE user_id=a.id),0)::int AS stock_pcs,
       (SELECT count(*) FROM van_inventory WHERE user_id=a.id AND qty_pcs>0)::int AS stock_lines
  FROM accounts a LEFT JOIN van_profiles v ON v.account_id=a.id LEFT JOIN price_lists pl ON pl.id=v.price_list_id`;

export const userRow = (a: any) => ({
  ...publicAccount(a), createdAt: a.created_at, lastLoginAt: a.last_login_at, subscription: subscriptionOf(a), rejectionReason: a.rejection_reason,
  van: { vanNumber: a.van_number, plateNumber: a.plate_number, salesmanName: a.salesman_name, driverName: a.driver_name, helperName: a.helper_name, route: a.route, priceListId: a.price_list_id, priceListName: a.price_list_name ?? null, invoicePrefix: a.invoice_prefix },
  stockPcs: a.stock_pcs ?? undefined, stockLines: a.stock_lines ?? undefined,
});
const stockRow = (s: any) => ({ itemId: s.id, name: s.name, pcsPerBox: s.pcs_per_box, qtyPcs: s.qty_pcs, boxes: Math.floor(s.qty_pcs / s.pcs_per_box), loosePcs: s.qty_pcs % s.pcs_per_box, priceCents: s.price_cents });

/** The sub-admin's van users (mobile POS accounts). Creating one does NOT activate it: it waits for the super admin (approval + subscription). */
@Injectable()
export class UsersService {
  constructor(
    private readonly db: DatabaseService, private readonly audit: AuditService, private readonly auth: AuthService, private readonly passwords: PasswordService,
    private readonly stock: InventoryService, private readonly reports: ReportsService,
  ) {}

  /** The van user must belong to this sub-admin — every sub-admin query goes through here (tenant isolation). */
  async owned(ownerId: string, userId: string) {
    const a = await this.db.one(`${USER_SELECT} WHERE a.id=$1 AND a.role='USER' AND a.parent_id=$2`, [userId, ownerId]);
    if (!a) throw notFound('User');
    return a;
  }

  private async assertPriceList(ownerId: string, id?: string | null) {
    if (id && !(await this.db.one(`SELECT 1 FROM price_lists WHERE id=$1 AND owner_id=$2`, [id, ownerId]))) throw badRequest('Unknown price list', 'BAD_PRICE_LIST');
  }

  async list(ownerId: string, f: z.infer<typeof userListQuery>) {
    const p: unknown[] = [ownerId];
    const w = [`a.role='USER'`, 'a.parent_id=$1'];
    if (f.approval) { p.push(f.approval); w.push(`a.approval_status=$${p.length}`); }
    if (f.search) { p.push(likeTerm(f.search)); w.push(`(a.name ILIKE $${p.length} OR a.email ILIKE $${p.length} OR v.van_number ILIKE $${p.length} OR v.plate_number ILIKE $${p.length} OR v.route ILIKE $${p.length})`); }
    const where = w.join(' AND ');
    const [total, { rows }] = await Promise.all([
      this.db.one(`SELECT count(*)::int n FROM accounts a LEFT JOIN van_profiles v ON v.account_id=a.id WHERE ${where}`, p),
      this.db.query(`${USER_SELECT} WHERE ${where} ORDER BY a.created_at DESC LIMIT ${f.pageSize} OFFSET ${offsetOf(f as PageQuery)}`, p),
    ]);
    return { items: rows.map(userRow), ...pageOut(total!.n, f) };
  }

  async create(actor: Actor, ownerId: string, b: z.infer<typeof createUserSchema>) {
    await this.assertPriceList(ownerId, b.priceListId);
    if (await this.db.one(`SELECT 1 FROM van_profiles v JOIN accounts a ON a.id=v.account_id WHERE a.parent_id=$1 AND lower(v.van_number)=lower($2)`, [ownerId, b.vanNumber])) throw conflict(`Van number ${b.vanNumber} is already used`, 'VAN_TAKEN');
    if (await this.db.one(`SELECT 1 FROM accounts WHERE lower(email)=lower($1)`, [b.email])) throw conflict('Email already registered', 'EMAIL_TAKEN');
    const hash = await this.passwords.hash(b.password);
    const id = await this.db.tx(async (c) => {
      const a = (await one(c, `INSERT INTO accounts (role,email,password_hash,name,phone,parent_id,created_by,requested_plan) VALUES ('USER',$1,$2,$3,$4,$5,$5,$6) RETURNING id`,
        [b.email, hash, b.name ?? b.salesmanName, b.phone ?? null, ownerId, b.requestedPlan]))!;
      await c.query(`INSERT INTO van_profiles (account_id,van_number,plate_number,salesman_name,driver_name,helper_name,route,price_list_id,invoice_prefix) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [a.id, b.vanNumber, b.plateNumber, b.salesmanName, b.driverName ?? null, b.helperName ?? null, b.route, b.priceListId ?? null, b.invoicePrefix ?? 'SI']);
      await this.audit.log(actor, 'USER_CREATED_PENDING', { id: a.id, email: b.email }, { vanNumber: b.vanNumber, requestedPlan: b.requestedPlan }, c);
      return a.id as string;
    });
    return { ...userRow(await this.owned(ownerId, id)), pendingSuperAdminApproval: true };
  }

  /** Per-van dashboard: sales, beginning → loaded → sold → ending inventory, current stock, recent picklists. */
  async detail(ownerId: string, userId: string, range: DateRange) {
    const a = await this.owned(ownerId, userId);
    const [rep, recon, stock, picks] = await Promise.all([
      this.reports.salesReport({ ownerId }, range, { userId: a.id }),
      this.reports.inventoryRecon([a.id], range),
      this.db.query(`SELECT i.id, i.name, i.pcs_per_box, i.price_cents, i.low_stock_threshold, vi.qty_pcs FROM van_inventory vi JOIN items i ON i.id=vi.item_id WHERE vi.user_id=$1 AND vi.qty_pcs>0 ORDER BY i.name`, [a.id]),
      this.db.query(`SELECT id, number, kind, status, created_at FROM picklists WHERE user_id=$1 ORDER BY created_at DESC LIMIT 10`, [a.id]),
    ]);
    return {
      user: userRow(a), range, sales: rep.totals, byDay: rep.byDay, byPayment: rep.byPayment, products: rep.byProduct, bir: rep.bir,
      inventory: { totals: this.reports.sumRecon(recon), items: recon },
      stock: stock.rows.map((s) => ({ ...stockRow(s), low: s.low_stock_threshold > 0 && s.qty_pcs <= s.low_stock_threshold })),
      recentPicklists: picks.rows.map((x) => ({ id: x.id, number: x.number, kind: x.kind, status: x.status, createdAt: x.created_at })),
    };
  }

  async patch(ownerId: string, userId: string, b: z.infer<typeof patchUserSchema>) {
    const a = await this.owned(ownerId, userId);
    await this.assertPriceList(ownerId, b.priceListId);
    if (b.vanNumber && (await this.db.one(`SELECT 1 FROM van_profiles v JOIN accounts x ON x.id=v.account_id WHERE x.parent_id=$1 AND lower(v.van_number)=lower($2) AND v.account_id<>$3`, [ownerId, b.vanNumber, a.id]))) throw conflict(`Van number ${b.vanNumber} is already used`, 'VAN_TAKEN');
    await this.db.tx(async (c) => {
      if (b.name !== undefined || b.phone !== undefined) await c.query(`UPDATE accounts SET name=COALESCE($2,name), phone=COALESCE($3,phone), updated_at=now() WHERE id=$1`, [a.id, b.name ?? null, b.phone ?? null]);
      const map: Record<string, string> = { vanNumber: 'van_number', plateNumber: 'plate_number', salesmanName: 'salesman_name', driverName: 'driver_name', helperName: 'helper_name', route: 'route', priceListId: 'price_list_id', invoicePrefix: 'invoice_prefix' };
      const sets: string[] = [];
      const p: unknown[] = [a.id];
      for (const [k, col] of Object.entries(map)) { const v = (b as Record<string, unknown>)[k]; if (v !== undefined) { p.push(v); sets.push(`${col}=$${p.length}`); } }
      if (sets.length) await c.query(`UPDATE van_profiles SET ${sets.join(',')} WHERE account_id=$1`, p);
    });
    return userRow(await this.owned(ownerId, a.id));
  }

  async resetPassword(actor: Actor, ownerId: string, userId: string, newPassword: string) {
    const a = await this.owned(ownerId, userId);
    await this.auth.setPassword(a.id, newPassword);
    await this.audit.log(actor, 'USER_PASSWORD_RESET', { id: a.id, email: a.email });
    return { reset: true };
  }

  async inventory(ownerId: string, userId: string) {
    const a = await this.owned(ownerId, userId);
    const { rows } = await this.db.query(`SELECT i.id, i.name, i.pcs_per_box, i.price_cents, i.low_stock_threshold, vi.qty_pcs FROM van_inventory vi JOIN items i ON i.id=vi.item_id WHERE vi.user_id=$1 ORDER BY i.name`, [a.id]);
    return rows.map(stockRow);
  }

  /** Count-out / correction: sets the van's stock for an item to the counted number (logged as ADJUSTMENT). */
  async adjustStock(actor: Actor, ownerId: string, userId: string, b: z.infer<typeof adjustStockSchema>) {
    const a = await this.owned(ownerId, userId);
    await this.db.tx(async (c) => {
      const it = await one(c, `SELECT id, name FROM items WHERE id=$1 AND owner_id=$2`, [b.itemId, ownerId]);
      if (!it) throw notFound('Item');
      const cur = await one(c, `SELECT qty_pcs FROM van_inventory WHERE user_id=$1 AND item_id=$2 FOR UPDATE`, [a.id, it.id]);
      const delta = b.countedPcs - (cur?.qty_pcs ?? 0);
      if (delta !== 0) await this.stock.moveStock(c, { userId: a.id, itemId: it.id, deltaPcs: delta, reason: 'ADJUSTMENT', note: b.note, itemName: it.name });
      await this.audit.log(actor, 'STOCK_ADJUSTED', { id: a.id, email: a.email }, { item: it.name, delta, note: b.note }, c);
    });
    return { adjusted: true };
  }
}
