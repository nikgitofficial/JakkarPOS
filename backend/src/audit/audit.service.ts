import { Injectable } from '@nestjs/common';
import type { Actor } from '../common/types';
import { DatabaseService, type Db } from '../database/database.service';

/** Append-only trail of security- and money-relevant actions (who did what to whom, from which IP). */
@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService) {}

  async log(
    actor: Actor,
    action: string,
    target?: { id?: string | null; email?: string | null },
    details?: Record<string, unknown>,
    d: Db = this.db,
  ) {
    await d.query(
      `INSERT INTO audit_logs (actor_id, actor_email, actor_role, action, target_id, target_email, details, ip)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [actor.id, actor.email, actor.role, action, target?.id ?? null, target?.email ?? null, details ? JSON.stringify(details) : null, actor.ip ?? null],
    );
  }
}
