import { Module } from '@nestjs/common';
import { MobileStockOnHandController, SubAdminStockOnHandController } from './stockonhand.controller';
import { StockOnHandService } from './stockonhand.service';

@Module({ controllers: [SubAdminStockOnHandController, MobileStockOnHandController], providers: [StockOnHandService] })
export class StockOnHandModule {}
