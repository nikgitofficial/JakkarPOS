import { Global, Module } from '@nestjs/common';
import { MobileSalesController } from './sales.controller';
import { SalesService } from './sales.service';

@Global()
@Module({ controllers: [MobileSalesController], providers: [SalesService], exports: [SalesService] })
export class SalesModule {}
