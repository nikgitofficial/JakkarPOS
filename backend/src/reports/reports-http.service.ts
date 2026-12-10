import { Injectable, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { csvFile, pesos } from '../common/utils/csv';
import { SalesService, type SaleScope } from '../sales/sales.service';
import type { ReportQuery, SalesQuery } from './reports.dto';
import { ReportsService, type ReportScope } from './reports.service';

const CSV_MAX_ROWS = 10_000;

/** JSON-or-CSV response builders shared by the sub-admin and the mobile controllers (they differ only in scope). */
@Injectable()
export class ReportsHttpService {
  constructor(private readonly reports: ReportsService, private readonly sales: SalesService) {}

  async salesReport(scope: ReportScope, f: ReportQuery, res: Response) {
    const rep = await this.reports.salesReport(scope, f, { userId: f.userId });
    if (f.format === 'csv') {
      return csvFile(res, `sales-by-product_${f.from}_${f.to}.csv`, ['Product', 'Qty (pcs)', 'Boxes', 'Loose pcs', 'Sales', 'Cost', 'Gross profit'],
        rep.byProduct.map((x) => [x.name, x.qtyPcs, x.boxes, x.loosePcs, pesos(x.salesCents), pesos(x.costCents), pesos(x.salesCents - x.costCents)]));
    }
    return rep;
  }

  async bir(scope: ReportScope, f: ReportQuery, res: Response) {
    const rep = await this.reports.salesReport(scope, f, { userId: f.userId });
    const b = rep.bir;
    if (f.format === 'csv') {
      return csvFile(res, `bir-summary_${f.from}_${f.to}.csv`, ['Line', 'Amount'], [
        ['Taxpayer', b.registeredName ?? ''], ['TIN', b.tin ?? ''], ['Tax type', b.taxType], ['Period', `${f.from} to ${f.to}`],
        ['VATable sales (VAT-exclusive)', pesos(b.vatableSalesCents)], ['Output VAT', pesos(b.vatCents)],
        ['VAT-exempt sales', pesos(b.vatExemptSalesCents)], ['Zero-rated sales', pesos(b.zeroRatedSalesCents)],
        ['Non-VAT sales', pesos(b.nonVatSalesCents)], ['SC/PWD discounts', pesos(b.scPwdDiscountCents)],
        ['Percentage tax base', pesos(b.percentageTaxBaseCents)], [`Percentage tax due @ ${b.percentageTaxRateBps / 100}%`, pesos(b.percentageTaxDueCents)],
      ]);
    }
    return { range: rep.range, ...b, totalSalesCents: rep.totals.totalCents, voidedCount: rep.totals.voidedCount };
  }

  async inventory(scope: ReportScope, f: ReportQuery, res: Response) {
    const users = scope.userId ? [scope.userId] : await this.reports.vanIds(scope.ownerId!, f.userId);
    const rows = await this.reports.inventoryRecon(users, f);
    if (f.format === 'csv') {
      return csvFile(res, `van-inventory_${f.from}_${f.to}.csv`,
        ['Van', 'Salesman', 'Product', 'Pcs per box', 'Beginning (pcs)', 'Loaded', 'Returned', 'Sold', 'Adjustments', 'Ending (pcs)', 'Ending value'],
        rows.map((x) => [x.vanNumber, x.salesman, x.name, x.pcsPerBox, x.beginning, x.loaded, x.returned, x.sold, x.adjustments, x.ending, pesos(x.ending * x.priceCents)]));
    }
    return { range: { from: f.from, to: f.to }, totals: this.reports.sumRecon(rows), items: rows };
  }

  async salesList(scope: SaleScope, f: SalesQuery, res: Response): Promise<StreamableFile | object> {
    const range = { from: f.from, to: f.to };
    if (f.format === 'csv') {
      const all = await this.sales.list(scope, { ...range, page: 1, pageSize: CSV_MAX_ROWS, userId: f.userId, status: f.status, search: f.search });
      return csvFile(res, `sales_${f.from}_${f.to}.csv`,
        ['Date', 'Invoice', 'Status', 'Van', 'Salesman', 'Customer', 'Gross', 'Discount', 'Total', 'VATable sales', 'VAT', 'VAT-exempt', 'Zero-rated', 'Non-VAT', 'Discount type', 'SC/PWD ID'],
        all.items.map((s) => [s.soldAt, s.invoiceLabel, s.status, s.vanNumber, s.salesman, s.customerName, pesos(s.grossCents), pesos(s.discountCents), pesos(s.totalCents),
          pesos(s.vatableSalesCents), pesos(s.vatCents), pesos(s.vatExemptSalesCents), pesos(s.zeroRatedSalesCents), pesos(s.nonVatSalesCents), s.discountType, s.discountIdNo]));
    }
    return { ...(await this.sales.list(scope, { ...range, page: f.page, pageSize: f.pageSize, userId: f.userId, status: f.status, search: f.search })), range };
  }
}
