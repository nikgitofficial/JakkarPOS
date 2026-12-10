import { Global, Module } from '@nestjs/common';
import { MobileReportsController, SubAdminReportsController } from './reports.controller';
import { ReportsHttpService } from './reports-http.service';
import { ReportsService } from './reports.service';

@Global()
@Module({
  controllers: [SubAdminReportsController, MobileReportsController],
  providers: [ReportsService, ReportsHttpService],
  exports: [ReportsService],
})
export class ReportsModule {}
