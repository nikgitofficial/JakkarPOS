import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import { actorOf, type Principal } from '../common/types';
import { idParam } from '../common/utils/schemas';
import { ZBody, ZParam, ZQuery } from '../common/zod';
import * as S from './superadmin.service';

type Id = { id: string };

@ApiTags('superadmin') @ApiBearerAuth() @Roles('SUPER_ADMIN') @Controller('superadmin')
export class SuperAdminController {
  constructor(private readonly svc: S.SuperAdminService) {}

  @Get('stats') stats() { return this.svc.stats(); }
  @Get('accounts') list(@ZQuery(S.listQuery) q: any) { return this.svc.list(q); }
  @Get('accounts/:id') detail(@ZParam(idParam) p: Id) { return this.svc.detail(p.id); }

  @HttpCode(200) @Post('accounts/:id/approve')
  approve(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(S.approveSchema) b: any) { return this.svc.approve(actorOf(u), p.id, b); }
  @HttpCode(200) @Post('accounts/:id/reject')
  reject(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(S.rejectSchema) b: any) { return this.svc.reject(actorOf(u), p.id, b.reason); }
  @HttpCode(200) @Post('accounts/:id/assign')
  assign(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(S.assignSchema) b: any) { return this.svc.assign(actorOf(u), p.id, b.parentId); }
  @HttpCode(200) @Post('accounts/:id/extend')
  extend(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(S.extendSchema) b: any) { return this.svc.extend(actorOf(u), p.id, b); }
  @HttpCode(200) @Post('accounts/:id/reduce')
  reduce(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(S.reduceSchema) b: any) { return this.svc.reduce(actorOf(u), p.id, b); }
  @HttpCode(200) @Post('accounts/:id/revoke')
  revoke(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(S.rejectSchema) b: any) { return this.svc.revoke(actorOf(u), p.id, b.reason); }
  @HttpCode(200) @Post('accounts/:id/disable')
  disable(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(S.disableSchema) b: any) { return this.svc.disable(actorOf(u), p.id, b.reason); }
  @HttpCode(200) @Post('accounts/:id/reactivate')
  reactivate(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(S.reactivateSchema) b: any) { return this.svc.reactivate(actorOf(u), p.id, b.note); }

  /** POST (not DELETE) so the confirmation body survives proxies that drop DELETE bodies. */
  @HttpCode(200) @Post('accounts/:id/delete')
  remove(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(S.deleteSchema) b: any) { return this.svc.remove(actorOf(u), p.id, b); }

  @Get('audit-logs') audit(@ZQuery(S.auditQuery) q: any) { return this.svc.auditLogs(q); }
}
