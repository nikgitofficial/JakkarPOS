import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database/database.service';

/** Nightly housekeeping: expired / long-revoked refresh tokens. */
@Injectable()
export class TokenCleanupService {
  private readonly log = new Logger('Housekeeping');
  constructor(private readonly db: DatabaseService) {}

  @Cron('30 3 * * *', { timeZone: 'Asia/Manila' })
  async purge() {
    try {
      const r = await this.db.query(`DELETE FROM refresh_tokens WHERE expires_at < now() - interval '1 day' OR revoked_at < now() - interval '7 days'`);
      if (r.rowCount) this.log.log(`Purged ${r.rowCount} stale refresh tokens`);
    } catch (e) {
      this.log.error(`Token purge failed: ${(e as Error).message}`);
    }
  }
}
