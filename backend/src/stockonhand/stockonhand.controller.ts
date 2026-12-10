import { Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import { ownerOf as owner } from '../common/owner';
import { actorOf, type Principal } from '../common/types';
import { idParam } from '../common/utils/schemas';
import { ZBody, ZParam, ZQuery } from '../common/zod';
import { StockOnHandService, stockCountBody, stockCountCreateBody, stockCountListQuery } from './stockonhand.service';

type Id = { id: string };

/** Sub-admin: see a van's stock on hand, count a van directly, review every physical count and its variance. */
@ApiTags('subadmin') @ApiBearerAuth() @Roles('SUB_ADMIN') @Controller('subadmin')
export class SubAdminStockOnHandController {
  constructor(private readonly svc: StockOnHandService) {}
  @Get('users/:id/stock-on-hand') onHand(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.svc.onHandForOwner(u.id, p.id); }
  @Get('stock-counts') list(@CurrentUser() u: Principal, @ZQuery(stockCountListQuery) q: any) { return this.svc.list(u.id, q); }
  @Get('stock-counts/:id') get(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.svc.get(u.id, p.id); }
  @Post('stock-counts') create(@CurrentUser() u: Principal, @ZBody(stockCountCreateBody) b: any) { return this.svc.record(actorOf(u), u.id, b.userId, 'SUB_ADMIN', b); }
}

/** Van salesman: stock on hand and the physical count. A count becomes the stock on hand immediately. */
@ApiTags('mobile') @ApiBearerAuth() @Roles('USER') @Controller('mobile')
export class MobileStockOnHandController {
  constructor(private readonly svc: StockOnHandService) {}
  @Get('stock-on-hand') onHand(@CurrentUser() u: Principal) { return this.svc.onHand(u.id); }
  @Post('stock-on-hand/count') count(@CurrentUser() u: Principal, @ZBody(stockCountBody) b: any) { return this.svc.record(actorOf(u), owner(u), u.id, 'USER', b); }
  @Get('stock-counts') list(@CurrentUser() u: Principal) { return this.svc.listForUser(u.id); }
  @Get('stock-counts/:id') get(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.svc.getForUser(u.id, p.id); }
}
