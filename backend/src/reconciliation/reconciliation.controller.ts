import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import { ownerOf as owner } from '../common/owner';
import { actorOf, type Principal } from '../common/types';
import { idParam } from '../common/utils/schemas';
import { ZBody, ZParam, ZQuery } from '../common/zod';
import { ReconciliationService, reconcileConfirmBody, reconcileCreateBody, reconcileListQuery, reconcilePreviewQuery, reconcileRejectBody, reconcileSubmitBody } from './reconciliation.service';

type Id = { id: string };

/** Sub-admin: count a van directly, or review the counts the salesmen submit. */
@ApiTags('subadmin') @ApiBearerAuth() @Roles('SUB_ADMIN') @Controller('subadmin/reconciliations')
export class SubAdminReconciliationController {
  constructor(private readonly svc: ReconciliationService) {}
  @Get() list(@CurrentUser() u: Principal, @ZQuery(reconcileListQuery) q: any) { return this.svc.list(u.id, q); }
  @Get('preview') preview(@CurrentUser() u: Principal, @ZQuery(reconcilePreviewQuery) q: any) { return this.svc.previewForOwner(u.id, q.userId); }
  @Get(':id') get(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.svc.get(u.id, p.id); }
  @Post() create(@CurrentUser() u: Principal, @ZBody(reconcileCreateBody) b: any) { return this.svc.createByOwner(actorOf(u), u.id, b); }
  @HttpCode(200) @Post(':id/confirm') confirm(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(reconcileConfirmBody) b: any) { return this.svc.confirm(actorOf(u), u.id, p.id, b); }
  @HttpCode(200) @Post(':id/reject') reject(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(reconcileRejectBody) b: any) { return this.svc.reject(actorOf(u), u.id, p.id, b.reason); }
}

/** Van salesman: count what is left and send it to the sub-admin for approval. */
@ApiTags('mobile') @ApiBearerAuth() @Roles('USER') @Controller('mobile/reconciliations')
export class MobileReconciliationController {
  constructor(private readonly svc: ReconciliationService) {}
  @Get() list(@CurrentUser() u: Principal) { return this.svc.listForUser(u.id); }
  @Get('preview') preview(@CurrentUser() u: Principal) { return this.svc.preview(u.id); }
  @Get(':id') get(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.svc.getForUser(u.id, p.id); }
  @Post() submit(@CurrentUser() u: Principal, @ZBody(reconcileSubmitBody) b: any) { return this.svc.submit(actorOf(u), u.id, owner(u), b); }
  @HttpCode(200) @Post(':id/cancel') cancel(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.svc.cancelOwn(actorOf(u), u.id, p.id); }
}
