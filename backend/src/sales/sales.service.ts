import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { AppError, badRequest, conflict, notFound } from '../common/errors';
import { rangeBounds, type DateRange } from '../common/utils/dates';
import { likeTerm, offsetOf, pageOut } from '../common/utils/schemas';
import { insertMany } from '../common/utils/sql';
import { CustomersService } from '../customers/customers.service';
import { DatabaseService, one, type Db } from '../database/database.service';
import { InventoryService } from '../inventory/inventory.service';
import { boxPrice, computeTax, toPcs, type TaxType } from '../tax/tax';

export const checkoutSchema = z.object({
  clientId: z.string().min(8).max(64),
  customerId: z.string().uuid().optional(),
  lines: z.array(z.object({ itemId: z.string().uuid(), uom: z.enum(['PC', 'BOX']).default('PC'), qty: z.number().int().min(1).max(100_000) })).min(1).max(200),
  payments: z.array(z.object({
    method: z.enum(['CASH', 'GCASH', 'MAYA', 'CARD', 'CREDIT']),
    amountCents: z.number().int().min(1),
    reference: z.string().trim().max(64).optional(),
  })).min(1).max(5),
  discount: z.object({
    type: z.enum(['NONE', 'SENIOR', 'PWD', 'MANUAL']).default('NONE'),
    idNo: z.string().trim().max(40).optional(),
    holderName: z.string().trim().max(120).optional(),
    manualCents: z.number().int().min(0).optional(),
  }).default({ type: 'NONE' }),
  note: z.string().trim().max(300).optional(),
  soldAt: z.string().datetime().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});
export type CheckoutInput = z.infer<typeof checkoutSchema>;
export const voidSchema = z.object({ reason: z.string().trim().min(3).max(200) });

export interface SaleScope { ownerId?: string | null; userId?: string }

export const saleOut = (s: any, lines?: any[], payments?: any[]) => ({
  id: s.id, clientId: s.client_id, invoiceNo: s.invoice_no, invoiceLabel: s.invoice_label, status: s.status,
  userId: s.user_id, salesman: s.salesman_name ?? undefined, vanNumber: s.van_number ?? undefined,
  customerId: s.customer_id, customerName: s.customer_name, customerTin: s.customer_tin,
  taxType: s.tax_type, vatRateBps: s.vat_rate_bps,
  discountType: s.discount_type, discountIdNo: s.discount_id_no, discountHolder: s.discount_holder,
  grossCents: s.gross_cents, discountCents: s.discount_cents, totalCents: s.total_cents,
  vatableSalesCents: s.vatable_sales_cents, vatCents: s.vat_cents, vatExemptSalesCents: s.vat_exempt_sales_cents,
  zeroRatedSalesCents: s.zero_rated_sales_cents, nonVatSalesCents: s.non_vat_sales_cents,
  note: s.note, lat: s.lat, lng: s.lng, soldAt: s.sold_at, voidedAt: s.voided_at, voidReason: s.void_reason,
  lines: lines?.map((l) => ({
    id: l.id, itemId: l.item_id, name: l.name_snapshot, uom: l.uom, uomQty: l.uom_qty, qtyPcs: l.qty_pcs,
    unitPriceCents: l.unit_price_cents, lineTotalCents: l.line_total_cents, vatCategory: l.vat_category,
  })),
  payments: payments?.map((p) => ({ method: p.method, amountCents: p.amount_cents, reference: p.reference })),
});

const scopeWhere = (s: SaleScope) => (s.userId ? { col: 's.user_id', id: s.userId } : { col: 's.owner_id', id: s.ownerId! });

@Injectable()
export class SalesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly inventory: InventoryService,
    private readonly customers: CustomersService,
  ) {}

  private async load(d: Db, where: string, params: unknown[]) {
    const s = await one(d, `SELECT s.*, a.name AS salesman_name, v.van_number FROM sales s JOIN accounts a ON a.id=s.user_id LEFT JOIN van_profiles v ON v.account_id=s.user_id WHERE ${where}`, params);
    if (!s) return null;
    const [lines, pays] = await Promise.all([
      d.query(`SELECT * FROM sale_lines WHERE sale_id=$1 ORDER BY name_snapshot`, [s.id]),
      d.query(`SELECT * FROM sale_payments WHERE sale_id=$1`, [s.id]),
    ]);
    return saleOut(s, lines.rows, pays.rows);
  }

  getById(id: string, scope: SaleScope) {
    const { col, id: sid } = scopeWhere(scope);
    return this.load(this.db, `s.id=$1 AND ${col}=$2`, [id, sid]).then((s) => {
      if (!s) throw notFound('Sale');
      return s;
    });
  }

  /** Paged sales list for a date range, with filters. (pageSize may be large for CSV export.) */
  async list(scope: SaleScope, f: DateRange & { page: number; pageSize: number; userId?: string; status?: string; search?: string }) {
    const { start, end } = rangeBounds(f);
    const { col, id } = scopeWhere(scope);
    const p: unknown[] = [id, start, end];
    const w = [`${col}=$1`, 's.sold_at >= $2', 's.sold_at < $3'];
    if (f.userId && !scope.userId) { p.push(f.userId); w.push(`s.user_id=$${p.length}`); }
    if (f.status) { p.push(f.status); w.push(`s.status=$${p.length}`); }
    if (f.search) { p.push(likeTerm(f.search)); w.push(`(s.invoice_label ILIKE $${p.length} OR s.customer_name ILIKE $${p.length})`); }
    const where = w.join(' AND ');
    const [agg, { rows }] = await Promise.all([
      one(this.db, `SELECT count(*)::int n, COALESCE(sum(total_cents) FILTER (WHERE status='COMPLETED'),0)::bigint sum FROM sales s WHERE ${where}`, p),
      this.db.query(
        `SELECT s.*, a.name AS salesman_name, v.van_number FROM sales s JOIN accounts a ON a.id=s.user_id LEFT JOIN van_profiles v ON v.account_id=s.user_id
          WHERE ${where} ORDER BY s.sold_at DESC, s.id LIMIT ${f.pageSize} OFFSET ${offsetOf(f)}`, p),
    ]);
    return { items: rows.map((r) => saleOut(r)), ...pageOut(agg!.n, f), totalCents: Number(agg!.sum) };
  }

  /**
   * CHECKOUT — one atomic transaction (any failure rolls back everything):
   *  0 idempotency (phone retries / offline replays return the original sale)
   *  1 lock the van row → next sales-invoice number (gap-free per van)
   *  2 load items & the van's price list → prices come from the DB, never from the phone
   *  3 take stock out of the VAN inventory (guarded; can't go negative)
   *  4 BIR tax split (VAT / VAT-exempt / zero-rated / non-VAT, SC-PWD discount)
   *  5 payments must equal the amount due; CREDIT → customer ledger with credit-limit check
   */
  async checkout(user: { id: string; ownerId: string | null }, input: CheckoutInput) {
    if (!user.ownerId) throw new AppError(409, 'NO_OWNER', 'Your account is not linked to a sub-admin yet.');
    const ownerId = user.ownerId;

    try {
      return await this.db.tx(async (c) => {
        const replay = await this.load(c, 's.user_id=$1 AND s.client_id=$2', [user.id, input.clientId]);
        if (replay) return { sale: replay, replayed: true };

        // 1 ─ van + invoice number
        const van = await one(c, `UPDATE van_profiles SET invoice_seq = invoice_seq + 1 WHERE account_id=$1 RETURNING invoice_seq, invoice_prefix, price_list_id`, [user.id]);
        if (!van) throw notFound('Van profile');
        const tp = await one(c, `SELECT tax_type, vat_rate_bps FROM tax_profiles WHERE owner_id=$1`, [ownerId]);
        const taxType: TaxType = tp?.tax_type ?? 'NON_VAT';
        const vatRateBps: number = taxType === 'VAT' ? (tp?.vat_rate_bps ?? 1200) : 0;

        // 2 ─ items (merge duplicate item+uom lines)
        const merged = new Map<string, { itemId: string; uom: 'PC' | 'BOX'; qty: number }>();
        for (const l of input.lines) {
          const k = `${l.itemId}:${l.uom}`;
          merged.set(k, { ...l, qty: (merged.get(k)?.qty ?? 0) + l.qty });
        }
        const ids = [...new Set([...merged.values()].map((l) => l.itemId))];
        const { rows: items } = await c.query(
          `SELECT i.*, pli.price_cents AS pl_price, pli.box_price_cents AS pl_box
             FROM items i LEFT JOIN price_list_items pli ON pli.item_id = i.id AND pli.price_list_id = $3
            WHERE i.id = ANY($1::uuid[]) AND i.owner_id = $2 AND i.is_active`,
          [ids, ownerId, van.price_list_id],
        );
        if (items.length !== ids.length) throw notFound('One or more items');
        const byId = new Map<string, any>(items.map((i: any) => [i.id, i]));

        const lines = [...merged.values()].map((l) => {
          const it = byId.get(l.itemId);
          const perPc = it.pl_price ?? it.price_cents;
          const perBox = it.pl_price != null ? (it.pl_box ?? it.pl_price * it.pcs_per_box) : boxPrice(it);
          const unit = l.uom === 'BOX' ? perBox : perPc;
          return { it, uom: l.uom, uomQty: l.qty, qtyPcs: toPcs(l.uom, l.qty, it.pcs_per_box), unitPriceCents: unit, grossCents: unit * l.qty, vatCategory: it.vat_category as any };
        });
        if (lines.some((l) => l.uom === 'BOX' && l.it.pcs_per_box < 2)) throw badRequest('This item is not sold by the box (pcs per box is 1)', 'NOT_BOXED');

        // 3 ─ stock (sorted → no deadlocks between two concurrent checkouts)
        const pcsByItem = new Map<string, number>();
        for (const l of lines) pcsByItem.set(l.it.id, (pcsByItem.get(l.it.id) ?? 0) + l.qtyPcs);
        const invNo: number = van.invoice_seq;
        const pending = [...pcsByItem.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([itemId, pcs]) => ({ itemId, pcs, name: byId.get(itemId).name as string }));

        // 4 ─ tax
        const d = input.discount;
        if ((d.type === 'SENIOR' || d.type === 'PWD') && (!d.idNo || !d.holderName)) {
          throw badRequest('Senior/PWD discount needs the ID number and the cardholder name (required on the invoice).', 'DISCOUNT_ID_REQUIRED');
        }
        if (d.type === 'MANUAL' && !(d.manualCents && d.manualCents > 0)) throw badRequest('Enter the discount amount', 'DISCOUNT_AMOUNT');
        const gross = lines.reduce((s, l) => s + l.grossCents, 0);
        if (d.type === 'MANUAL' && d.manualCents! >= gross) throw badRequest('Discount must be less than the total', 'DISCOUNT_TOO_BIG');
        const t = computeTax({ lines: lines.map((l) => ({ grossCents: l.grossCents, vatCategory: l.vatCategory })), taxType, vatRateBps, discountType: d.type, manualDiscountCents: d.manualCents });
        if (t.totalCents <= 0) throw badRequest('Total must be above zero');

        // 5 ─ payments
        const paid = input.payments.reduce((s, p) => s + p.amountCents, 0);
        if (paid !== t.totalCents) throw new AppError(400, 'PAYMENT_MISMATCH', `Payments (${paid}) must equal the amount due (${t.totalCents})`, { paid, total: t.totalCents });
        const credit = input.payments.find((p) => p.method === 'CREDIT');
        let customer: any = null;
        if (input.customerId) {
          customer = await one(c, `SELECT id, name, tin FROM customers WHERE id=$1 AND owner_id=$2`, [input.customerId, ownerId]);
          if (!customer) throw notFound('Customer');
        }
        if (credit && !customer) throw badRequest('Choose the customer who is taking credit (utang)', 'CUSTOMER_REQUIRED');

        const label = `${van.invoice_prefix}-${String(invNo).padStart(6, '0')}`;
        const sale = (await one(c, `
          INSERT INTO sales (owner_id,user_id,client_id,invoice_no,invoice_label,customer_id,customer_name,customer_tin,tax_type,vat_rate_bps,
                             discount_type,discount_id_no,discount_holder,gross_cents,discount_cents,total_cents,vatable_sales_cents,vat_cents,
                             vat_exempt_sales_cents,zero_rated_sales_cents,non_vat_sales_cents,note,lat,lng,sold_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25) RETURNING *`,
          [ownerId, user.id, input.clientId, invNo, label, customer?.id ?? null, customer?.name ?? null, customer?.tin ?? null, taxType, vatRateBps,
            d.type, d.idNo ?? null, d.holderName ?? null, t.grossCents, t.discountCents, t.totalCents, t.vatableSalesCents, t.vatCents,
            t.vatExemptSalesCents, t.zeroRatedSalesCents, t.nonVatSalesCents, input.note ?? null, input.lat ?? null, input.lng ?? null,
            input.soldAt ? new Date(Math.min(Date.parse(input.soldAt), Date.now())) : new Date()]))!;

        for (const p of pending) await this.inventory.moveStock(c, { userId: user.id, itemId: p.itemId, deltaPcs: -p.pcs, reason: 'SALE', refId: sale.id, itemName: p.name });
        await insertMany(c, 'sale_lines',
          ['sale_id', 'item_id', 'name_snapshot', 'uom', 'uom_qty', 'pcs_per_box', 'qty_pcs', 'unit_price_cents', 'unit_cost_cents', 'vat_category', 'line_total_cents'],
          lines.map((l) => [sale.id, l.it.id, l.it.name, l.uom, l.uomQty, l.it.pcs_per_box, l.qtyPcs, l.unitPriceCents, l.it.cost_cents, l.vatCategory, l.grossCents]));
        await insertMany(c, 'sale_payments', ['sale_id', 'method', 'amount_cents', 'reference'], input.payments.map((p) => [sale.id, p.method, p.amountCents, p.reference ?? null]));
        if (credit) await this.customers.postLedger(c, { customerId: customer.id, ownerId, type: 'CHARGE', deltaCents: credit.amountCents, saleId: sale.id, note: `Invoice ${label}`, by: user.id });

        return { sale: (await this.load(c, 's.id=$1', [sale.id]))!, replayed: false };
      });
    } catch (e: any) {
      // two identical requests raced: the unique (user_id, client_id) index rejected the loser
      if (e?.code === '23505' && String(e.constraint).includes('client_id')) {
        const again = await this.load(this.db, 's.user_id=$1 AND s.client_id=$2', [user.id, input.clientId]);
        if (again) return { sale: again, replayed: true };
      }
      throw e;
    }
  }

  /** Void: restores stock into the van and reverses the utang charge, atomically. The invoice number stays used (BIR: voided invoices are kept). */
  async voidSale(scope: SaleScope, saleId: string, reason: string, byId: string) {
    const col = scope.userId ? 'user_id' : 'owner_id';
    const sid = scope.userId ?? scope.ownerId;
    return this.db.tx(async (c: PoolClient) => {
      const s = await one(c, `UPDATE sales SET status='VOIDED', voided_at=now(), void_reason=$3 WHERE id=$1 AND status='COMPLETED' AND reconciliation_id IS NULL AND ${col}=$2 RETURNING *`, [saleId, sid, reason]);
      if (!s) {
        const exists = await one(c, `SELECT s.status, r.number, r.status AS rec_status FROM sales s LEFT JOIN reconciliations r ON r.id=s.reconciliation_id WHERE s.id=$1 AND s.${col}=$2`, [saleId, sid]);
        if (!exists) throw notFound('Sale');
        if (exists.status === 'COMPLETED' && exists.number) {
          throw conflict(exists.rec_status === 'PENDING'
            ? `This sale is in remittance ${exists.number}, waiting for approval. Cancel or reject it first.`
            : `This sale was already remitted (${exists.number}) and cannot be voided.`, 'ALREADY_REMITTED');
        }
        throw conflict('Sale already voided', 'ALREADY_VOIDED');
      }
      const { rows: lines } = await c.query(`SELECT item_id, sum(qty_pcs)::int AS pcs FROM sale_lines WHERE sale_id=$1 GROUP BY item_id ORDER BY item_id`, [saleId]);
      for (const l of lines) await this.inventory.moveStock(c, { userId: s.user_id, itemId: l.item_id, deltaPcs: l.pcs, reason: 'VOID', refId: saleId, note: reason });
      const credit = await one(c, `SELECT amount_cents FROM sale_payments WHERE sale_id=$1 AND method='CREDIT'`, [saleId]);
      if (credit && s.customer_id) await this.customers.postLedger(c, { customerId: s.customer_id, ownerId: s.owner_id, type: 'ADJUSTMENT', deltaCents: -credit.amount_cents, saleId, note: `Void ${s.invoice_label}: ${reason}`, by: byId });
      return (await this.load(c, 's.id=$1', [saleId]))!;
    });
  }
}
