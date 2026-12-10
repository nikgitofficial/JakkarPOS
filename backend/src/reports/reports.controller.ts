import { Controller, Get, HttpCode, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, Roles } from '../common/decorators';
import { ownerOf } from '../common/owner';
import { actorOf, type Principal } from '../common/types';
import { rangeQuery } from '../common/utils/dates';
import { idParam } from '../common/utils/schemas';
import { ZBody, ZParam, ZQuery } from '../common/zod';
import { SalesService, voidSchema } from '../sales/sales.service';
import { reportQuery, salesQuery, type ReportQuery, type SalesQuery } from './reports.dto';
import { ReportsHttpService } from './reports-http.service';
import { ReportsService } from './reports.service';

const R = { passthrough: true } as const;

// ─────────────────────────── sub-admin: everything of their business ───────────────────────────
@ApiTags('subadmin') @ApiBearerAuth() @Roles('SUB_ADMIN') @Controller('subadmin')
export class SubAdminReportsController {
  constructor(private readonly http: ReportsHttpService, private readonly reports: ReportsService, private readonly sales: SalesService) {}

  @Get('dashboard')
  async dashboard(@CurrentUser() u: Principal, @ZQuery(rangeQuery) range: { from: string; to: string }) {
    const o = u.id;
    const [rep, vans] = await Promise.all([this.reports.salesReport({ ownerId: o }, range), this.reports.vanStatuses(o)]);
    const approvedIds = vans.filter((v) => v.approval_status === 'APPROVED').map((v) => v.id as string);
    const [recon, low] = await Promise.all([this.reports.inventoryRecon(approvedIds, range), this.reports.lowStockLines(approvedIds)]);
    return {
      range, sales: rep.totals, byDay: rep.byDay, byVan: rep.byVan, topProducts: rep.byProduct.slice(0, 8), byPayment: rep.byPayment,
      vans: { total: vans.length, approved: approvedIds.length, pendingApproval: vans.filter((v) => v.approval_status === 'PENDING').length },
      inventory: this.reports.sumRecon(recon), lowStockLines: low,
      vatThreshold: rep.bir.vatThreshold,
    };
  }

  @Get('reports/sales') reportSales(@CurrentUser() u: Principal, @ZQuery(reportQuery) f: ReportQuery, @Res(R) res: Response) { return this.http.salesReport({ ownerId: u.id }, f, res); }
  @Get('reports/bir') reportBir(@CurrentUser() u: Principal, @ZQuery(reportQuery) f: ReportQuery, @Res(R) res: Response) { return this.http.bir({ ownerId: u.id }, f, res); }
  @Get('reports/inventory') reportInventory(@CurrentUser() u: Principal, @ZQuery(reportQuery) f: ReportQuery, @Res(R) res: Response) { return this.http.inventory({ ownerId: u.id }, f, res); }

  @Get('sales') list(@CurrentUser() u: Principal, @ZQuery(salesQuery) f: SalesQuery, @Res(R) res: Response) { return this.http.salesList({ ownerId: u.id }, f, res); }
  @Get('sales/:id') one(@CurrentUser() u: Principal, @ZParam(idParam) p: { id: string }) { return this.sales.getById(p.id, { ownerId: u.id }); }
  @HttpCode(200) @Post('sales/:id/void')
  void(@CurrentUser() u: Principal, @ZParam(idParam) p: { id: string }, @ZBody(voidSchema) b: { reason: string }) {
    return this.sales.voidSale({ ownerId: u.id }, p.id, b.reason, u.id);
  }
}

// ─────────────────────────── van user: only their own van ───────────────────────────
@ApiTags('mobile') @ApiBearerAuth() @Roles('USER') @Controller('mobile')
export class MobileReportsController {
  constructor(private readonly http: ReportsHttpService, private readonly reports: ReportsService, private readonly sales: SalesService) {}
  private scope = (u: Principal) => ({ ownerId: u.ownerId, userId: u.id });

  @Get('reports/sales') reportSales(@CurrentUser() u: Principal, @ZQuery(reportQuery) f: ReportQuery, @Res(R) res: Response) { return this.http.salesReport(this.scope(u), f, res); }
  @Get('reports/bir') reportBir(@CurrentUser() u: Principal, @ZQuery(reportQuery) f: ReportQuery, @Res(R) res: Response) { return this.http.bir(this.scope(u), f, res); }
  @Get('reports/inventory') reportInventory(@CurrentUser() u: Principal, @ZQuery(reportQuery) f: ReportQuery, @Res(R) res: Response) { return this.http.inventory(this.scope(u), f, res); }

  @Get('sales') list(@CurrentUser() u: Principal, @ZQuery(salesQuery) f: SalesQuery, @Res(R) res: Response) { return this.http.salesList({ userId: u.id }, f, res); }
  @Get('sales/:id') one(@CurrentUser() u: Principal, @ZParam(idParam) p: { id: string }) { return this.sales.getById(p.id, { userId: u.id }); }
  @HttpCode(200) @Post('sales/:id/void')
  void(@CurrentUser() u: Principal, @ZParam(idParam) p: { id: string }, @ZBody(voidSchema) b: { reason: string }) {
    return this.sales.voidSale({ userId: u.id }, p.id, b.reason, u.id);
  }

  /** My dashboard for a date range: sales + beginning / loaded / sold / ending inventory. */
  @Get('summary')
  async summary(@CurrentUser() u: Principal, @ZQuery(rangeQuery) range: { from: string; to: string }) {
    const [rep, recon] = await Promise.all([this.reports.salesReport(this.scope(u), range), this.reports.inventoryRecon([u.id], range)]);
    return { range, sales: rep.totals, byPayment: rep.byPayment, byDay: rep.byDay, products: rep.byProduct, inventory: { totals: this.reports.sumRecon(recon), items: recon } };
  }
}
