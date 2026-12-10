import { Module } from '@nestjs/common';
import { FleetController } from './fleet.controller';
import { MobilePicklistsController } from './mobile-picklists.controller';
import { PicklistsService } from './picklists.service';
import { UsersService } from './users.service';

@Module({ controllers: [FleetController, MobilePicklistsController], providers: [UsersService, PicklistsService] })
export class FleetModule {}
