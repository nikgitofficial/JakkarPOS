import { Injectable } from '@nestjs/common';
import { rangeBounds, type DateRange } from '../common/utils/dates';
import { DatabaseService, one } from '../database/database.service';
import { percentageTax, vatThreshold } from '../tax/tax';

/** Which sales a report covers: everything of a sub-admin (ownerId), or one van's own (userId). A van scope still carries its ownerId for tax settings. */
export interface ReportScope { ownerId: string | null; userId?: string }

const N = (v: unknown) => Number(v);

@Injectable()
export class ReportsService {
  constructor(private readonly db: DatabaseService) {}

  /** Full sales report for a date range: totals, by payment, by day, by product, by van, and the BIR view. */
  async salesReport(scope: ReportScope, range: DateRange, opts: { userId?: string } = {}) {
    const { start, end } = rangeBounds(range);
    const col = scope.userId ? 's.user_id' : 's.owner_id';
    const p: unknown[] = [scope.userId ?? scope.ownerId, start, end];
    let extra = '';
    if (opts.userId && !scope.userId) { p.push(opts.userId); extra = ` AND s.user_id = $${p.length}`; }
    const base = `${col} = $1 AND s.sold_at >= $2 AND s.sold_at < $3${extra}`;
    const ownerForTax = scope.ownerId;

    const [tot, byPay, byDay, byProduct, byVan, taxp] = await Promise.all([
      // completed AND voided totals in ONE pass over the range
      one(this.db, `SELECT
          count(*) FILTER (WHERE status='COMPLETED')::int AS count,
          COALESCE(sum(gross_cents) FILTER (WHERE status='COMPLETED'),0)::bigint AS gross,
          COALESCE(sum(discount_cents) FILTER (WHERE status='COMPLETED'),0)::bigint AS discount,
          COALESCE(sum(total_cents) FILTER (WHERE status='COMPLETED'),0)::bigint AS total,
          COALESCE(sum(vatable_sales_cents) FILTER (WHERE status='COMPLETED'),0)::bigint AS vatable,
          COALESCE(sum(vat_cents) FILTER (WHERE status='COMPLETED'),0)::bigint AS vat,
          COALESCE(sum(vat_exempt_sales_cents) FILTER (WHERE status='COMPLETED'),0)::bigint AS vat_exempt,
          COALESCE(sum(zero_rated_sales_cents) FILTER (WHERE status='COMPLETED'),0)::bigint AS zero_rated,
          COALESCE(sum(non_vat_sales_cents) FILTER (WHERE status='COMPLETED'),0)::bigint AS non_vat,
          COALESCE(sum(discount_cents) FILTER (WHERE status='COMPLETED' AND discount_type IN ('SENIOR','PWD')),0)::bigint AS scpwd_discount,
          count(*) FILTER (WHERE status='VOIDED')::int AS voided_count,
          COALESCE(sum(total_cents) FILTER (WHERE status='VOIDED'),0)::bigint AS voided_total
        FROM sales s WHERE ${base}`, p),
      this.db.query(`SELECT sp.method, COALESCE(sum(sp.amount_cents),0)::bigint AS total, count(*)::int AS count
                       FROM sale_payments sp JOIN sales s ON s.id=sp.sale_id WHERE ${base} AND s.status='COMPLETED' GROUP BY sp.method ORDER BY 2 DESC`, p),
      this.db.query(`SELECT to_char(s.sold_at AT TIME ZONE 'Asia/Manila','YYYY-MM-DD') AS day, count(*)::int AS count, COALESCE(sum(s.total_cents),0)::bigint AS total
                       FROM sales s WHERE ${base} AND s.status='COMPLETED' GROUP BY 1 ORDER BY 1`, p),
      this.db.query(`SELECT sl.item_id, sl.name_snapshot AS name, sum(sl.qty_pcs)::int AS qty_pcs,
                            sum(sl.line_total_cents)::bigint AS gross, sum(sl.qty_pcs * sl.unit_cost_cents)::bigint AS cost, max(sl.pcs_per_box) AS pcs_per_box
                       FROM sale_lines sl JOIN sales s ON s.id=sl.sale_id WHERE ${base} AND s.status='COMPLETED'
                      GROUP BY sl.item_id, sl.name_snapshot ORDER BY gross DESC`, p),
      scope.userId ? Promise.resolve({ rows: [] as any[] }) : this.db.query(
        `SELECT s.user_id, a.name AS salesman, v.van_number, v.plate_number, count(*)::int AS count, COALESCE(sum(s.total_cents),0)::bigint AS total
           FROM sales s JOIN accounts a ON a.id=s.user_id LEFT JOIN van_profiles v ON v.account_id=s.user_id
          WHERE ${base} AND s.status='COMPLETED' GROUP BY s.user_id, a.name, v.van_number, v.plate_number ORDER BY total DESC`, p),
      ownerForTax
        ? one(this.db, `SELECT tax_type, vat_rate_bps, pct_tax_rate_bps, tin, registered_name FROM tax_profiles WHERE owner_id = $1`, [ownerForTax])
        : Promise.resolve(null),
    ]);

    const taxType: 'VAT' | 'NON_VAT' = taxp?.tax_type ?? 'NON_VAT';
    // 2026: non-VAT sellers are watched against the ₱3M VAT-registration threshold (sub-admin view only)
    const threshold = !scope.userId && taxType === 'NON_VAT' && scope.ownerId ? await this.vatThresholdFor(scope.ownerId) : null;
    const total = N(tot!.total);
    return {
      range, currency: 'PHP',
      totals: {
        count: tot!.count, grossCents: N(tot!.gross), discountCents: N(tot!.discount), totalCents: total,
        avgSaleCents: tot!.count ? Math.round(total / tot!.count) : 0,
        costCents: byProduct.rows.reduce((s, r) => s + N(r.cost), 0),
        voidedCount: tot!.voided_count, voidedCents: N(tot!.voided_total),
      },
      byPayment: byPay.rows.map((r) => ({ method: r.method, totalCents: N(r.total), count: r.count })),
      byDay: byDay.rows.map((r) => ({ day: r.day, count: r.count, totalCents: N(r.total) })),
      byProduct: byProduct.rows.map((r) => ({
        itemId: r.item_id, name: r.name, qtyPcs: r.qty_pcs, boxes: Math.floor(r.qty_pcs / r.pcs_per_box), loosePcs: r.qty_pcs % r.pcs_per_box,
        salesCents: N(r.gross), costCents: N(r.cost),
      })),
      byVan: byVan.rows.map((r) => ({ userId: r.user_id, salesman: r.salesman, vanNumber: r.van_number, plateNumber: r.plate_number, count: r.count, totalCents: N(r.total) })),
      bir: {
        taxType, vatRateBps: taxp?.vat_rate_bps ?? 1200, tin: taxp?.tin ?? null, registeredName: taxp?.registered_name ?? null,
        vatableSalesCents: N(tot!.vatable), vatCents: N(tot!.vat), vatExemptSalesCents: N(tot!.vat_exempt), zeroRatedSalesCents: N(tot!.zero_rated),
        nonVatSalesCents: N(tot!.non_vat), scPwdDiscountCents: N(tot!.scpwd_discount),
        // Non-VAT sellers owe percentage tax on gross receipts (already net of SC/PWD discounts)
        percentageTaxBaseCents: taxType === 'NON_VAT' ? N(tot!.non_vat) : 0,
        percentageTaxRateBps: taxp?.pct_tax_rate_bps ?? 300,
        percentageTaxDueCents: taxType === 'NON_VAT' ? percentageTax(N(tot!.non_vat), taxp?.pct_tax_rate_bps ?? 300) : 0,
        outputVatCents: N(tot!.vat),
        vatThreshold: threshold,
      },
    };
  }

  /** Gross sales of the last 12 months vs the ₱3,000,000 VAT-registration threshold. */
  async vatThresholdFor(ownerId: string) {
    const r = await one(this.db, `SELECT COALESCE(sum(gross_cents),0)::bigint AS gross FROM sales WHERE owner_id=$1 AND status='COMPLETED' AND sold_at >= now() - interval '12 months'`, [ownerId]);
    return vatThreshold(N(r!.gross));
  }

  /**
   * Van inventory reconciliation from the stock ledger:
   *   Beginning (stock at start of range) + Loaded (picklists) − Returned − Sold (net of voids) ± Adjustments = Ending
   */
  async inventoryRecon(userIds: string[], range: DateRange) {
    if (!userIds.length) return [];
    const { start, end } = rangeBounds(range);
    const { rows } = await this.db.query(
      `SELECT m.user_id, a.name AS salesman, v.van_number, m.item_id, i.name, i.pcs_per_box, i.price_cents, i.cost_cents,
              COALESCE(sum(m.delta_pcs) FILTER (WHERE m.created_at <  $2),0)::int AS beginning,
              COALESCE(sum(m.delta_pcs) FILTER (WHERE m.created_at >= $2 AND m.reason='PICKLIST'),0)::int AS loaded,
              COALESCE(-sum(m.delta_pcs) FILTER (WHERE m.created_at >= $2 AND m.reason='RETURN'),0)::int AS returned,
              COALESCE(-sum(m.delta_pcs) FILTER (WHERE m.created_at >= $2 AND m.reason IN ('SALE','VOID')),0)::int AS sold,
              COALESCE(sum(m.delta_pcs) FILTER (WHERE m.created_at >= $2 AND m.reason='ADJUSTMENT'),0)::int AS adjustments,
              COALESCE(sum(m.delta_pcs),0)::int AS ending
         FROM stock_movements m JOIN items i ON i.id=m.item_id JOIN accounts a ON a.id=m.user_id LEFT JOIN van_profiles v ON v.account_id=m.user_id
        WHERE m.user_id = ANY($1::uuid[]) AND m.created_at < $3
        GROUP BY m.user_id, a.name, v.van_number, m.item_id, i.name, i.pcs_per_box, i.price_cents, i.cost_cents
       HAVING COALESCE(sum(m.delta_pcs),0) <> 0 OR count(*) FILTER (WHERE m.created_at >= $2) > 0
        ORDER BY i.name`, [userIds, start, end]);
    return rows.map((r) => ({
      userId: r.user_id as string, salesman: r.salesman as string, vanNumber: (r.van_number ?? null) as string | null,
      itemId: r.item_id as string, name: r.name as string, pcsPerBox: r.pcs_per_box as number,
      priceCents: r.price_cents as number, costCents: r.cost_cents as number,
      beginning: r.beginning as number, loaded: r.loaded as number, returned: r.returned as number, sold: r.sold as number,
      adjustments: r.adjustments as number, ending: r.ending as number,
    }));
  }

  sumRecon(rows: Awaited<ReturnType<ReportsService['inventoryRecon']>>) {
    return rows.reduce((a, r) => ({
      beginning: a.beginning + r.beginning, loaded: a.loaded + r.loaded, returned: a.returned + r.returned, sold: a.sold + r.sold,
      adjustments: a.adjustments + r.adjustments, ending: a.ending + r.ending,
      beginningValueCents: a.beginningValueCents + r.beginning * r.priceCents, endingValueCents: a.endingValueCents + r.ending * r.priceCents,
    }), { beginning: 0, loaded: 0, returned: 0, sold: 0, adjustments: 0, ending: 0, beginningValueCents: 0, endingValueCents: 0 });
  }

  /** All van users of a sub-admin with their approval state (dashboard counters). */
  async vanStatuses(ownerId: string) {
    const { rows } = await this.db.query(`SELECT id, approval_status FROM accounts WHERE parent_id=$1 AND role='USER'`, [ownerId]);
    return rows as { id: string; approval_status: string }[];
  }

  /** Van stock lines at or below the item's low-stock threshold. */
  async lowStockLines(userIds: string[]) {
    if (!userIds.length) return 0;
    const r = await one(this.db, `SELECT count(*)::int AS n FROM van_inventory vi JOIN items i ON i.id=vi.item_id WHERE vi.user_id = ANY($1::uuid[]) AND i.low_stock_threshold > 0 AND vi.qty_pcs <= i.low_stock_threshold`, [userIds]);
    return r?.n ?? 0;
  }

  /** Ids of every van that belongs to a sub-admin. */
  async vanIds(ownerId: string, onlyUser?: string) {
    const { rows } = await this.db.query(`SELECT id FROM accounts WHERE parent_id=$1 AND role='USER'${onlyUser ? ' AND id=$2' : ''}`, onlyUser ? [ownerId, onlyUser] : [ownerId]);
    return rows.map((x) => x.id as string);
  }
}
