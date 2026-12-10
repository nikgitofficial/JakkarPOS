import { ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../../config/config.module';

/**
 * Two limiters, both keyed by client IP (set TRUST_PROXY correctly behind a reverse proxy):
 *   default — coarse flood guard for the whole API (THROTTLE_LIMIT / minute)
 *   auth    — only on routes decorated with @AuthThrottle(n): login, register, refresh, change-password
 * Per-ACCOUNT brute-force protection is separate: the account lockout in AuthService.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  @Inject(APP_CONFIG) private readonly cfg!: AppConfig;

  protected override async shouldSkip(_ctx: ExecutionContext): Promise<boolean> {
    return !this.cfg.THROTTLE_ENABLED;
  }

  protected override async getTracker(req: Request): Promise<string> {
    return req.ip ?? 'unknown';
  }
}
