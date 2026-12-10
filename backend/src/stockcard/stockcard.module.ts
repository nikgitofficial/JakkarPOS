import { Module } from '@nestjs/common';
import { MobileStockCardController, SubAdminStockCardController } from './stockcard.controller';
import { StockCardService } from './stockcard.service';

@Module({ controllers: [SubAdminStockCardController, MobileStockCardController], providers: [StockCardService] })
export class StockCardModule {}
