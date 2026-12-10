import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { APP_CONFIG, type AppConfig } from '../config/config.module';
import { DatabaseService } from '../database/database.service';

/** GPS pings are high-volume: keep PINGS_RETENTION_DAYS of history (sales keep their own lat/lng forever). */
@Injectable()
export class TrackingRetentionService {
  private readonly log = new Logger('Housekeeping');
  constructor(private readonly db: DatabaseService, @Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  @Cron('15 3 * * *', { timeZone: 'Asia/Manila' })
  async purge() {
    try {
      const r = await this.db.query(`DELETE FROM location_pings WHERE created_at < now() - make_interval(days => $1)`, [this.cfg.PINGS_RETENTION_DAYS]);
      if (r.rowCount) this.log.log(`Purged ${r.rowCount} old GPS pings`);
    } catch (e) {
      this.log.error(`Ping purge failed: ${(e as Error).message}`);
    }
  }
}
