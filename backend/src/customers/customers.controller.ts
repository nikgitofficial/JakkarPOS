import { Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, Roles } from '../common/decorators';
import { ownerOf as owner } from '../common/owner';
import { actorOf, type Principal } from '../common/types';
import { ZBody, ZParam, ZQuery } from '../common/zod';
import { idParam } from '../common/utils/schemas';
import { adjustSchema, customerCreateSchema, customerListQuery, customerPatchSchema, CustomersService, paymentSchema, statementQuery } from './customers.service';

/** Sub-admin: manages everything incl. credit limits. */
@ApiTags('subadmin') @ApiBearerAuth() @Roles('SUB_ADMIN') @Controller('subadmin/customers')
export class SubAdminCustomersController {
  constructor(private readonly svc: CustomersService, private readonly audit: AuditService) {}

  @Get() list(@CurrentUser() u: Principal, @ZQuery(customerListQuery) q: any) { return this.svc.list(owner(u), q, true); }
  @Post() create(@CurrentUser() u: Principal, @ZBody(customerCreateSchema) b: any) { return this.svc.create(owner(u), b, true, u.id); }
  @Patch(':id') update(@CurrentUser() u: Principal, @ZParam(idParam) p: any, @ZBody(customerPatchSchema) b: any) { return this.svc.update(owner(u), p.id, b); }
  @Get(':id/ledger') ledger(@CurrentUser() u: Principal, @ZParam(idParam) p: any) { return this.svc.ledger(owner(u), p.id, true); }
  @Get(':id/statement') statement(@CurrentUser() u: Principal, @ZParam(idParam) p: any, @ZQuery(statementQuery) q: any) { return this.svc.statement(owner(u), p.id, q); }

  @Post(':id/payments') collect(@CurrentUser() u: Principal, @ZParam(idParam) p: any, @ZBody(paymentSchema) b: any) {
    return this.svc.collectPayment(owner(u), p.id, b, u.id);
  }

  /** Manual correction (sub-admin only), always audited. */
  @HttpCode(200) @Post(':id/adjust')
  adjust(@CurrentUser() u: Principal, @ZParam(idParam) p: any, @ZBody(adjustSchema) b: any) {
    return this.svc.adjust(owner(u), p.id, b, u.id, (c) => this.audit.log(actorOf(u), 'CREDIT_ADJUSTED', { id: p.id }, { deltaCents: b.deltaCents, note: b.note }, c));
  }
}

/** Van salesman: add customers (₱0 limit), look them up, collect payments. */
@ApiTags('mobile') @ApiBearerAuth() @Roles('USER') @Controller('mobile/customers')
export class MobileCustomersController {
  constructor(private readonly svc: CustomersService) {}

  @Get() list(@CurrentUser() u: Principal, @ZQuery(customerListQuery) q: any) { return this.svc.list(owner(u), q); }
  @Post() create(@CurrentUser() u: Principal, @ZBody(customerCreateSchema) b: any) { return this.svc.create(owner(u), b, false, u.id); }
  @Get(':id/ledger') ledger(@CurrentUser() u: Principal, @ZParam(idParam) p: any) { return this.svc.ledger(owner(u), p.id); }
  @Post(':id/payments') collect(@CurrentUser() u: Principal, @ZParam(idParam) p: any, @ZBody(paymentSchema) b: any) {
    return this.svc.collectPayment(owner(u), p.id, b, u.id);
  }
}
