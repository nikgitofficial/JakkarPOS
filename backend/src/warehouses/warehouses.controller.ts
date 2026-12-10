import { Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import { actorOf, type Principal } from '../common/types';
import { idParam } from '../common/utils/schemas';
import { ZBody, ZParam, ZQuery } from '../common/zod';
import * as W from './warehouses.service';

type Id = { id: string };

/** Sub-admin: warehouses, their stock, receiving, counts, transfers and the warehouse ledger. */
@ApiTags('subadmin') @ApiBearerAuth() @Roles('SUB_ADMIN') @Controller('subadmin')
export class WarehousesController {
  constructor(private readonly svc: W.WarehousesService) {}

  @Get('warehouses') list(@CurrentUser() u: Principal, @ZQuery(W.warehouseListQuery) q: any) { return this.svc.list(u.id, q); }
  @Post('warehouses') create(@CurrentUser() u: Principal, @ZBody(W.warehouseBody) b: any) { return this.svc.create(actorOf(u), u.id, b); }
  @Get('warehouses/overview') overview(@CurrentUser() u: Principal, @ZQuery(W.overviewQuery) q: any) { return this.svc.overview(u.id, q); }
  @Get('warehouses/:id') get(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.svc.get(u.id, p.id); }
  @Patch('warehouses/:id') patch(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(W.warehousePatch) b: any) { return this.svc.patch(actorOf(u), u.id, p.id, b); }
  @Get('warehouses/:id/stock') stock(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZQuery(W.warehouseStockQuery) q: any) { return this.svc.stock(u.id, p.id, q); }
  @Get('warehouses/:id/stock-card') card(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZQuery(W.warehouseCardQuery) q: any) { return this.svc.stockCard(u.id, p.id, q); }
  @Post('warehouses/:id/receive') receive(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(W.receiveBody) b: any) { return this.svc.receive(actorOf(u), u.id, p.id, b); }
  @HttpCode(200) @Post('warehouses/:id/count') count(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(W.countBody) b: any) { return this.svc.count(actorOf(u), u.id, p.id, b); }

  @Post('warehouse-transfers') transfer(@CurrentUser() u: Principal, @ZBody(W.transferBody) b: any) { return this.svc.transfer(actorOf(u), u.id, b); }
  @Get('warehouse-movements') movements(@CurrentUser() u: Principal, @ZQuery(W.movementQuery) q: any) { return this.svc.movements(u.id, q); }
  @Get('stock-receipts') receipts(@CurrentUser() u: Principal, @ZQuery(W.receiptListQuery) q: any) { return this.svc.receipts(u.id, q); }
  @Get('stock-receipts/:id') receipt(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.svc.receipt(u.id, p.id); }
}
