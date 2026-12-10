import { Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import { actorOf, type Principal } from '../common/types';
import { rangeQuery } from '../common/utils/dates';
import { idParam } from '../common/utils/schemas';
import { ZBody, ZParam, ZQuery } from '../common/zod';
import { PicklistsService, picklistBody, picklistListQuery, picklistPatchBody } from './picklists.service';
import * as U from './users.service';

type Id = { id: string };

@ApiTags('subadmin') @ApiBearerAuth() @Roles('SUB_ADMIN') @Controller('subadmin')
export class FleetController {
  constructor(private readonly users: U.UsersService, private readonly picklists: PicklistsService) {}

  // ── mobile users (vans) ──
  @Get('users') listUsers(@CurrentUser() u: Principal, @ZQuery(U.userListQuery) q: any) { return this.users.list(u.id, q); }
  @Post('users') createUser(@CurrentUser() u: Principal, @ZBody(U.createUserSchema) b: any) { return this.users.create(actorOf(u), u.id, b); }
  @Get('users/:id') userDetail(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZQuery(rangeQuery) r: any) { return this.users.detail(u.id, p.id, r); }
  @Patch('users/:id') patchUser(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(U.patchUserSchema) b: any) { return this.users.patch(u.id, p.id, b); }
  @HttpCode(200) @Post('users/:id/reset-password')
  reset(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(U.resetPasswordSchema) b: any) { return this.users.resetPassword(actorOf(u), u.id, p.id, b.newPassword); }
  @Get('users/:id/inventory') inventory(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.users.inventory(u.id, p.id); }
  @HttpCode(200) @Post('users/:id/inventory/adjust')
  adjust(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(U.adjustStockSchema) b: any) { return this.users.adjustStock(actorOf(u), u.id, p.id, b); }

  // ── picklists ──
  @Post('picklists') createPicklist(@CurrentUser() u: Principal, @ZBody(picklistBody) b: any) { return this.picklists.create(actorOf(u), u.id, b); }
  @Get('picklists') listPicklists(@CurrentUser() u: Principal, @ZQuery(picklistListQuery) q: any) { return this.picklists.list(u.id, q); }
  @Get('picklists/:id') getPicklist(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.picklists.get(u.id, p.id); }
  @Patch('picklists/:id') revisePicklist(@CurrentUser() u: Principal, @ZParam(idParam) p: Id, @ZBody(picklistPatchBody) b: any) { return this.picklists.revise(actorOf(u), u.id, p.id, b); }
  @HttpCode(200) @Post('picklists/:id/for-delivery') forDelivery(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.picklists.forDelivery(actorOf(u), u.id, p.id); }
  @HttpCode(200) @Post('picklists/:id/load') load(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.picklists.issue(actorOf(u), u.id, p.id); }
  @HttpCode(200) @Post('picklists/:id/issue') issue(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.picklists.issue(actorOf(u), u.id, p.id); }
  @HttpCode(200) @Post('picklists/:id/cancel') cancel(@CurrentUser() u: Principal, @ZParam(idParam) p: Id) { return this.picklists.cancel(u.id, p.id); }
}
