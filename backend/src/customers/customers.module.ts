import { Global, Module } from '@nestjs/common';
import { MobileCustomersController, SubAdminCustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

@Global()
@Module({ controllers: [SubAdminCustomersController, MobileCustomersController], providers: [CustomersService], exports: [CustomersService] })
export class CustomersModule {}
