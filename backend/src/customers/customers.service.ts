import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { AppError, badRequest, notFound } from '../common/errors';
import { dateStr, dayEndExcl, dayStart, todayManila } from '../common/utils/dates';
import { ageBalance } from './statement';
import { likeTerm, offsetOf, pageOut, pageQuery, type PageQuery } from '../common/utils/schemas';
import { DatabaseService, one } from '../database/database.service';

export const customerCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(300).optional(),
  tin: z.string().trim().max(30).optional(),
  creditLimitCents: z.number().int().min(0).max(100_000_000).optional(),
});
export const customerPatchSchema = customerCreateSchema.partial().extend({ isActive: z.boolean().optional() });
export const customerListQuery = pageQuery.extend({ search: z.string().trim().max(80).optional(), withBalance: z.enum(['true', 'false']).optional(), addedBy: z.string().uuid().optional() });
export const paymentSchema = z.object({
  amountCents: z.number().int().min(1),
  method: z.enum(['CASH', 'GCASH', 'MAYA', 'CARD']).default('CASH'),
  reference: z.string().trim().max(64).optional(),
  note: z.string().trim().max(200).optional(),
});
export const adjustSchema = z.object({ deltaCents: z.number().int().refine((n) => n !== 0, 'Must not be zero'), note: z.string().trim().min(3).max(200) });

/** `from` omitted = from the very first entry. Both are inclusive Philippine days. */
export const statementQuery = z
  .object({ from: dateStr.optional(), to: dateStr.default(() => todayManila()) })
  .refine((v) => !v.from || v.from <= v.to, { message: 'from must be on or before to', path: ['from'] });

export const customerOut = (r: any) => ({
  id: r.id, name: r.name, phone: r.phone, address: r.address, tin: r.tin,
  creditLimitCents: r.credit_limit_cents, balanceCents: r.balance_cents, isActive: r.is_active,
});

/** Sub-admin view: who added the customer and which vans sell to them ("suki"). */
export interface CustomerOrigin {
  addedBy: { id: string; name: string; role: 'SUB_ADMIN' | 'USER'; vanNumber: string | null } | null;
  suki: { userId: string; name: string; vanNumber: string | null; salesCount: number; lastSaleAt: string }[];
}

export interface LedgerEntry {
  customerId: string; ownerId: string; type: 'CHARGE' | 'PAYMENT' | 'ADJUSTMENT'; deltaCents: number;
  saleId?: string | null; method?: string | null; reference?: string | null; note?: string | null; by?: string | null;
}

/** Customers belong to the sub-admin (owner). Their van users add customers (limit ₱0 until the sub-admin raises it), look them up and collect payments. */
@Injectable()
export class CustomersService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * The ONLY code that changes a customer's utang balance:
   * row-locks the customer, enforces the credit limit on charges, appends an immutable ledger entry.
   */
  async postLedger(c: PoolClient, e: LedgerEntry) {
    const cust = await one(c, `SELECT id, name, credit_limit_cents, balance_cents FROM customers WHERE id=$1 AND owner_id=$2 FOR UPDATE`, [e.customerId, e.ownerId]);
    if (!cust) throw notFound('Customer');
    const next = cust.balance_cents + e.deltaCents;
    if (e.type === 'CHARGE' && next > cust.credit_limit_cents) {
      throw new AppError(409, 'CREDIT_LIMIT', `Over credit limit for ${cust.name}`, { limitCents: cust.credit_limit_cents, balanceCents: cust.balance_cents, chargeCents: e.deltaCents });
    }
    if (e.type === 'PAYMENT' && next < 0) throw badRequest('Payment is more than the balance owed', 'OVERPAYMENT');
    await c.query(`UPDATE customers SET balance_cents=$2, updated_at=now() WHERE id=$1`, [cust.id, next]);
    await c.query(
      `INSERT INTO credit_entries (customer_id, type, amount_cents, balance_after_cents, sale_id, method, reference, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [cust.id, e.type, e.deltaCents, next, e.saleId ?? null, e.method ?? null, e.reference ?? null, e.note ?? null, e.by ?? null],
    );
    return next as number;
  }

  /** For the given customers: who created each one, and the vans that have sold to it (completed sales only). */
  private async origins(ownerId: string, ids: string[]): Promise<Map<string, CustomerOrigin>> {
    const m = new Map<string, CustomerOrigin>(ids.map((id) => [id, { addedBy: null, suki: [] }]));
    if (!ids.length) return m;
    const [{ rows: by }, { rows: suki }] = await Promise.all([
      this.db.query(
        `SELECT c.id AS customer_id, a.id AS account_id, a.name, a.role, v.van_number
           FROM customers c JOIN accounts a ON a.id=c.created_by LEFT JOIN van_profiles v ON v.account_id=a.id
          WHERE c.id = ANY($1::uuid[]) AND c.owner_id=$2`, [ids, ownerId]),
      this.db.query(
        `SELECT s.customer_id, s.user_id, a.name, v.van_number, count(*)::int AS sales_count, max(s.sold_at) AS last_sale_at
           FROM sales s JOIN accounts a ON a.id=s.user_id LEFT JOIN van_profiles v ON v.account_id=s.user_id
          WHERE s.customer_id = ANY($1::uuid[]) AND s.owner_id=$2 AND s.status='COMPLETED'
          GROUP BY s.customer_id, s.user_id, a.name, v.van_number ORDER BY count(*) DESC`, [ids, ownerId]),
    ]);
    for (const r of by) m.get(r.customer_id)!.addedBy = { id: r.account_id, name: r.name, role: r.role === 'USER' ? 'USER' : 'SUB_ADMIN', vanNumber: r.van_number ?? null };
    for (const r of suki) m.get(r.customer_id)!.suki.push({ userId: r.user_id, name: r.name, vanNumber: r.van_number ?? null, salesCount: r.sales_count, lastSaleAt: r.last_sale_at });
    return m;
  }

  async list(ownerId: string, f: PageQuery & { search?: string; withBalance?: string; addedBy?: string }, withOrigin = false) {
    const p: unknown[] = [ownerId];
    const w = ['owner_id=$1', 'is_active'];
    if (f.search) { p.push(likeTerm(f.search)); w.push(`(name ILIKE $${p.length} OR phone ILIKE $${p.length})`); }
    if (f.withBalance === 'true') w.push('balance_cents > 0');
    if (f.addedBy && withOrigin) { p.push(f.addedBy); w.push(`created_by=$${p.length}`); }
    const where = w.join(' AND ');
    const [total, { rows }] = await Promise.all([
      this.db.one(`SELECT count(*)::int n FROM customers WHERE ${where}`, p),
      this.db.query(`SELECT * FROM customers WHERE ${where} ORDER BY name LIMIT ${f.pageSize} OFFSET ${offsetOf(f)}`, p),
    ]);
    if (!withOrigin) return { items: rows.map(customerOut), ...pageOut(total!.n, f) };
    const o = await this.origins(ownerId, rows.map((r) => r.id));
    return { items: rows.map((r) => ({ ...customerOut(r), createdAt: r.created_at, ...o.get(r.id)! })), ...pageOut(total!.n, f) };
  }

  async create(ownerId: string, b: z.infer<typeof customerCreateSchema>, canSetCredit: boolean, createdBy: string) {
    const c = await this.db.one(
      `INSERT INTO customers (owner_id,name,phone,address,tin,credit_limit_cents,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [ownerId, b.name, b.phone ?? null, b.address ?? null, b.tin ?? null, canSetCredit ? (b.creditLimitCents ?? 0) : 0, createdBy],
    );
    return customerOut(c);
  }

  async update(ownerId: string, id: string, b: z.infer<typeof customerPatchSchema>) {
    const map: Record<string, string> = { name: 'name', phone: 'phone', address: 'address', tin: 'tin', creditLimitCents: 'credit_limit_cents', isActive: 'is_active' };
    const sets: string[] = [];
    const p: unknown[] = [id, ownerId];
    for (const [k, col] of Object.entries(map)) {
      const v = (b as Record<string, unknown>)[k];
      if (v !== undefined) { p.push(v); sets.push(`${col}=$${p.length}`); }
    }
    if (!sets.length) throw badRequest('Nothing to update');
    const c = await this.db.one(`UPDATE customers SET ${sets.join(',')}, updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *`, p);
    if (!c) throw notFound('Customer');
    return customerOut(c);
  }

  async ledger(ownerId: string, id: string, withOrigin = false) {
    const c = await this.db.one(`SELECT * FROM customers WHERE id=$1 AND owner_id=$2`, [id, ownerId]);
    if (!c) throw notFound('Customer');
    const { rows } = await this.db.query(
      `SELECT e.*, s.invoice_label FROM credit_entries e LEFT JOIN sales s ON s.id=e.sale_id WHERE e.customer_id=$1 ORDER BY e.created_at DESC LIMIT 200`, [c.id]);
    const origin = withOrigin ? (await this.origins(ownerId, [c.id])).get(c.id)! : {};
    return {
      customer: { ...customerOut(c), ...(withOrigin ? { createdAt: c.created_at } : {}), ...origin },
      entries: rows.map((e) => ({
        id: e.id, type: e.type, amountCents: e.amount_cents, balanceAfterCents: e.balance_after_cents,
        method: e.method, reference: e.reference, note: e.note, invoice: e.invoice_label, createdAt: e.created_at,
      })),
    };
  }

  /** Statement of account: balance brought forward, every entry in the period with a running balance, and aging. */
  async statement(ownerId: string, id: string, f: z.infer<typeof statementQuery>) {
    const c = await this.db.one(`SELECT * FROM customers WHERE id=$1 AND owner_id=$2`, [id, ownerId]);
    if (!c) throw notFound('Customer');
    const end = dayEndExcl(f.to);
    const start = f.from ? dayStart(f.from) : null;
    const [{ rows }, business] = await Promise.all([
      this.db.query(
        `SELECT e.*, s.invoice_label FROM credit_entries e LEFT JOIN sales s ON s.id=e.sale_id
          WHERE e.customer_id=$1 AND e.created_at < $2 ORDER BY e.created_at, e.id`, [c.id, end]),
      this.db.one(
        `SELECT coalesce(t.registered_name, a.business_name, a.name) AS name, t.trade_name, t.tin, t.branch_code, t.registered_address
           FROM accounts a LEFT JOIN tax_profiles t ON t.owner_id=a.id WHERE a.id=$1`, [ownerId]),
    ]);

    let balance = 0;
    let openingCents = 0;
    const totals = { chargesCents: 0, paymentsCents: 0, adjustmentsCents: 0 };
    const entries = [];
    for (const e of rows) {
      balance += e.amount_cents;
      if (start && e.created_at < start) { openingCents = balance; continue; }
      if (e.type === 'CHARGE') totals.chargesCents += e.amount_cents;
      else if (e.type === 'PAYMENT') totals.paymentsCents -= e.amount_cents;
      else totals.adjustmentsCents += e.amount_cents;
      entries.push({
        id: e.id, type: e.type, amountCents: e.amount_cents, balanceCents: balance,
        invoice: e.invoice_label ?? null, method: e.method, reference: e.reference, note: e.note, createdAt: e.created_at,
      });
    }
    // a statement for today ages as of now, not as of midnight tonight
    const asOf = new Date(Math.min(end.getTime() - 1, Date.now()));
    return {
      business: {
        name: business!.name, tradeName: business!.trade_name ?? null, tin: business!.tin ?? null,
        branchCode: business!.branch_code ?? null, address: business!.registered_address ?? null,
      },
      customer: customerOut(c),
      from: f.from ?? null, to: f.to,
      openingCents, ...totals, closingCents: balance,
      aging: ageBalance(rows.map((e) => ({ amountCents: e.amount_cents, saleId: e.sale_id, createdAt: e.created_at })), asOf),
      entries,
    };
  }

  async collectPayment(ownerId: string, id: string, b: z.infer<typeof paymentSchema>, by: string) {
    const balanceCents = await this.db.tx((c) => this.postLedger(c, { customerId: id, ownerId, type: 'PAYMENT', deltaCents: -b.amountCents, method: b.method, reference: b.reference, note: b.note, by }));
    return { balanceCents };
  }

  async adjust(ownerId: string, id: string, b: z.infer<typeof adjustSchema>, by: string, after: (c: PoolClient) => Promise<void>) {
    const balanceCents = await this.db.tx(async (c) => {
      const out = await this.postLedger(c, { customerId: id, ownerId, type: 'ADJUSTMENT', deltaCents: b.deltaCents, note: b.note, by });
      await after(c);
      return out;
    });
    return { balanceCents };
  }
}
