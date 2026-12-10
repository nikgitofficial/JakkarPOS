import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, SkipSubscription } from '../common/decorators';
import type { Principal } from '../common/types';
import { MobileService } from './mobile.service';

@ApiTags('mobile') @ApiBearerAuth() @Roles('USER') @Controller('mobile')
export class MobileController {
  constructor(private readonly svc: MobileService) {}

  /** Stays reachable when the subscription expired so the app can show the renewal screen. */
  @SkipSubscription() @Get('subscription') subscription(@CurrentUser() u: Principal) { return this.svc.subscription(u); }
  @Get('bootstrap') bootstrap(@CurrentUser() u: Principal) { return this.svc.bootstrap(u); }
}
