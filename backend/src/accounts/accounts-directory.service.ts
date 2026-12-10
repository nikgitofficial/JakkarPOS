import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config.module';
import { DatabaseService } from '../database/database.service';
import type { Principal } from '../common/types';

export interface PrincipalRow extends Omit<Principal, 'ip'> {
  tokensValidAfter: Date | null;
  parentApproval: string | null;
  parentAccess: string | null;
}

/**
 * Loads the account behind a token on every request (so disabling an account takes effect at once),
 * with a tiny in-process TTL cache so a burst of requests costs one query, not hundreds.
 * Mutations call invalidate(); with several API instances the TTL (AUTH_CACHE_TTL_MS, default 5 s) is the worst-case delay.
 */
@Injectable()
export class AccountsDirectory {
  private readonly cache = new Map<string, { exp: number; row: PrincipalRow | null }>();
  private static readonly MAX = 5000;

  constructor(private readonly db: DatabaseService, @Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  async get(id: string): Promise<PrincipalRow | null> {
    const ttl = this.cfg.AUTH_CACHE_TTL_MS;
    const now = Date.now();
    if (ttl > 0) {
      const hit = this.cache.get(id);
      if (hit && hit.exp > now) return hit.row;
    }
    const a = await this.db.one(
      `SELECT a.id, a.role, a.email, a.name, a.parent_id, a.approval_status, a.access_status, a.plan, a.subscription_ends_at, a.tokens_valid_after,
              p.approval_status AS parent_approval, p.access_status AS parent_access
         FROM accounts a LEFT JOIN accounts p ON p.id = a.parent_id WHERE a.id = $1`,
      [id],
    );
    const row: PrincipalRow | null = a && {
      id: a.id, role: a.role, email: a.email, name: a.name, parentId: a.parent_id,
      approvalStatus: a.approval_status, accessStatus: a.access_status, plan: a.plan,
      subscriptionEndsAt: a.subscription_ends_at, tokensValidAfter: a.tokens_valid_after,
      parentApproval: a.parent_approval, parentAccess: a.parent_access,
      ownerId: a.role === 'SUB_ADMIN' ? a.id : a.role === 'USER' ? a.parent_id : null,
    };
    if (ttl > 0) {
      if (this.cache.size >= AccountsDirectory.MAX) this.cache.clear();
      this.cache.set(id, { exp: now + ttl, row });
    }
    return row;
  }

  /** One account changed. (Changes to a sub-admin affect their users too → use invalidateAll for those.) */
  invalidate(id: string) {
    this.cache.delete(id);
  }
  invalidateAll() {
    this.cache.clear();
  }
}
