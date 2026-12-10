import { Controller, Get, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import { actorOf, type Principal } from '../common/types';
import { ZBody } from '../common/zod';
import { taxProfileSchema, TaxProfileDto, TaxProfileService } from './tax-profile.service';

@ApiTags('subadmin') @ApiBearerAuth() @Roles('SUB_ADMIN') @Controller('subadmin/tax-profile')
export class TaxProfileController {
  constructor(private readonly svc: TaxProfileService) {}
  @Get() get(@CurrentUser() u: Principal) { return this.svc.get(u.id); }
  @Put() put(@CurrentUser() u: Principal, @ZBody(taxProfileSchema) b: TaxProfileDto) { return this.svc.update(actorOf(u), u.id, b); }
}
