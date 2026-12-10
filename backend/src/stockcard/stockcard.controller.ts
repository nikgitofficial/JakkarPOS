import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import { notFound } from '../common/errors';
import { type Principal } from '../common/types';
import { idParam } from '../common/utils/schemas';
import { ZParam, ZQuery } from '../common/zod';
import { DatabaseService } from '../database/database.service';
import { StockCardService, stockCardQuery } from './stockcard.service';

/** Sub-admin: stock card of any of their vans. */
@ApiTags('subadmin') @ApiBearerAuth() @Roles('SUB_ADMIN') @Controller('subadmin/users/:id/stock-card')
export class SubAdminStockCardController {
  constructor(private readonly svc: StockCardService, private readonly db: DatabaseService) {}
  @Get() async get(@CurrentUser() u: Principal, @ZParam(idParam) p: { id: string }, @ZQuery(stockCardQuery) q: any) {
    if (!(await this.db.one(`SELECT 1 FROM accounts WHERE id=$1 AND role='USER' AND parent_id=$2`, [p.id, u.id]))) throw notFound('User');
    return this.svc.forVan(p.id, q);
  }
}

/** Van salesman: own stock card. */
@ApiTags('mobile') @ApiBearerAuth() @Roles('USER') @Controller('mobile/stock-card')
export class MobileStockCardController {
  constructor(private readonly svc: StockCardService) {}
  @Get() get(@CurrentUser() u: Principal, @ZQuery(stockCardQuery) q: any) { return this.svc.forVan(u.id, q); }
}
