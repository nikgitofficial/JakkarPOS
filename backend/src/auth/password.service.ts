import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../config/config.module';

/** bcrypt (native, runs off the event loop) + a REAL dummy hash so unknown-email logins cost the same as real ones. */
@Injectable()
export class PasswordService implements OnModuleInit {
  private dummy = '';
  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  async onModuleInit() {
    this.dummy = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), this.cfg.BCRYPT_COST);
  }
  hash(plain: string) {
    return bcrypt.hash(plain, this.cfg.BCRYPT_COST);
  }
  /** Always performs one bcrypt comparison, even when the account does not exist. */
  verify(plain: string, hash: string | null | undefined) {
    return bcrypt.compare(plain, hash ?? this.dummy);
  }
}
