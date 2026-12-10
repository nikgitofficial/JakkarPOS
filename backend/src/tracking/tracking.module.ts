import { Module } from '@nestjs/common';
import { MobileLocationController, SubAdminTrackingController } from './tracking.controller';
import { TrackingService } from './tracking.service';
import { TrackingRetentionService } from './tracking-retention.service';
import { TrackingSessionsService } from './tracking-sessions.service';

@Module({
  controllers: [SubAdminTrackingController, MobileLocationController],
  providers: [TrackingService, TrackingRetentionService, TrackingSessionsService],
})
export class TrackingModule {}
