import { Module } from '@nestjs/common';
import { SubAdminReconciliationController, MobileReconciliationController } from './reconciliation.controller';
import { ReconciliationService } from './reconciliation.service';

@Module({ controllers: [SubAdminReconciliationController, MobileReconciliationController], providers: [ReconciliationService] })
export class ReconciliationModule {}
