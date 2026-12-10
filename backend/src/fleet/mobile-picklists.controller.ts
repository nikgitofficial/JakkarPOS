import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import { actorOf, type Principal } from '../common/types';
import { idParam } from '../common/utils/schemas';
import { ZParam } from '../common/zod';
import { PicklistsService } from './picklists.service';

/** What the van salesman sees: picklists that are for delivery or already loaded, and a "received" confirmation. */
@ApiTags('mobile') @ApiBearerAuth() @Roles('USER') @Controller('mobile/picklists')
export class MobilePicklistsController {
  constructor(private readonly picklists: PicklistsService) {}
  @Get() list(@CurrentUser() u: Principal) { return this.picklists.listForUser(u.id); }
  @Get(':id') get(@CurrentUser() u: Principal, @ZParam(idParam) p: { id: string }) { return this.picklists.getForUser(u.id, p.id); }
  @HttpCode(200) @Post(':id/receive') receive(@CurrentUser() u: Principal, @ZParam(idParam) p: { id: string }) { return this.picklists.receive(actorOf(u), u.id, p.id); }
}
