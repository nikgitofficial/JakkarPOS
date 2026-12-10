import type { Db } from '../database/database.service';

/** Value of `pcs` at the van's selling prices: full boxes at the box price, loose pieces at the piece price. */
export const stockValue = (pcs: number, pcsPerBox: number, priceCents: number, boxPriceCents: number) =>
  pcsPerBox > 1 ? Math.floor(pcs / pcsPerBox) * boxPriceCents + (pcs % pcsPerBox) * priceCents : pcs * priceCents;

export interface RemitSummary {
  salesCount: number;
  grossCents: number;
  discountCents: number;
  totalCents: number;
  /** how the sales above were paid */
  byMethod: Record<'CASH' | 'GCASH' | 'MAYA' | 'CARD' | 'CREDIT', number>;
  soldItems: { itemId: string; name: string; pcsPerBox: number; qtyPcs: number; amountCents: number }[];
  /** utang the salesman collected */
  collections: { count: number; totalCents: number; cashCents: number; list: { customer: string; method: string; reference: string | null; amountCents: number }[] };
  /** non-cash payments, so the sub-admin can check them against the e-wallet / bank */
  ePayments: { invoice: string; method: string; reference: string | null; amountCents: number }[];
  /** cash the salesman must hand over: cash sales + cash collections */
  expectedCashCents: number;
}

export const hasMoney = (s: RemitSummary) => s.salesCount > 0 || s.collections.count > 0;

/** Which money to add up: what is not remitted yet by a van, or what one reconciliation covers. */
export type RemitScope = { unremittedBy: string } | { reconciliationId: string };

export async function summarise(d: Db, scope: RemitScope): Promise<RemitSummary> {
  const open = 'unremittedBy' in scope;
  const id = open ? scope.unremittedBy : scope.reconciliationId;
  const sw = open ? `s.user_id=$1 AND s.reconciliation_id IS NULL AND NOT s.remit_exempt AND s.status='COMPLETED'` : `s.reconciliation_id=$1 AND s.status='COMPLETED'`;
  const cw = open ? `e.created_by=$1 AND e.reconciliation_id IS NULL AND NOT e.remit_exempt AND e.type='PAYMENT'` : `e.reconciliation_id=$1 AND e.type='PAYMENT'`;

  // one after the other: `d` may be a single transaction client
  const totals = (await d.query(`SELECT count(*)::int n, coalesce(sum(gross_cents),0)::bigint gross, coalesce(sum(discount_cents),0)::bigint disc, coalesce(sum(total_cents),0)::bigint total FROM sales s WHERE ${sw}`, [id])).rows[0];
  const items = (await d.query(`SELECT l.item_id, max(l.name_snapshot) AS name, max(l.pcs_per_box)::int AS ppb, sum(l.qty_pcs)::int AS pcs, sum(l.line_total_cents)::bigint AS amount
      FROM sale_lines l JOIN sales s ON s.id=l.sale_id WHERE ${sw} GROUP BY l.item_id ORDER BY max(l.name_snapshot)`, [id])).rows;
  const pays = (await d.query(`SELECT p.method, p.amount_cents, p.reference, s.invoice_label FROM sale_payments p JOIN sales s ON s.id=p.sale_id WHERE ${sw} ORDER BY s.invoice_no`, [id])).rows;
  const cols = (await d.query(`SELECT cu.name, e.method, e.reference, -e.amount_cents AS amount FROM credit_entries e JOIN customers cu ON cu.id=e.customer_id WHERE ${cw} ORDER BY e.created_at`, [id])).rows;

  const byMethod: RemitSummary['byMethod'] = { CASH: 0, GCASH: 0, MAYA: 0, CARD: 0, CREDIT: 0 };
  for (const p of pays) byMethod[p.method as keyof typeof byMethod] += p.amount_cents;
  const list = cols.map((c: any) => ({ customer: c.name as string, method: (c.method ?? 'CASH') as string, reference: c.reference as string | null, amountCents: Number(c.amount) }));
  const cashCents = list.filter((c) => c.method === 'CASH').reduce((s, c) => s + c.amountCents, 0);

  return {
    salesCount: totals.n,
    grossCents: Number(totals.gross),
    discountCents: Number(totals.disc),
    totalCents: Number(totals.total),
    byMethod,
    soldItems: items.map((i: any) => ({ itemId: i.item_id, name: i.name, pcsPerBox: i.ppb, qtyPcs: i.pcs, amountCents: Number(i.amount) })),
    collections: { count: list.length, totalCents: list.reduce((s, c) => s + c.amountCents, 0), cashCents, list },
    ePayments: pays.filter((p: any) => p.method !== 'CASH' && p.method !== 'CREDIT').map((p: any) => ({ invoice: p.invoice_label, method: p.method, reference: p.reference, amountCents: p.amount_cents })),
    expectedCashCents: byMethod.CASH + cashCents,
  };
}
