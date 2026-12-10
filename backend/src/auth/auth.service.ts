import { Inject, Injectable } from '@nestjs/common';
import { AccountsDirectory } from '../accounts/accounts-directory.service';
import { evaluate } from '../accounts/subscription';
import { AuditService } from '../audit/audit.service';
import { AppError, badRequest, conflict, forbidden, unauthorized } from '../common/errors';
import { APP_ROLE, ROLE_APP, type Actor, type AppName, type Role } from '../common/types';
import { APP_CONFIG, type AppConfig } from '../config/config.module';
import { DatabaseService, one } from '../database/database.service';
import type { LoginDto, RegisterDto } from './auth.dto';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';

export const publicAccount = (a: any) => ({
  id: a.id, role: a.role, email: a.email, name: a.name, phone: a.phone, address: a.address,
  businessName: a.business_name, inviteCode: a.invite_code ?? null, parentId: a.parent_id,
  approvalStatus: a.approval_status, accessStatus: a.access_status,
});

export const subscriptionOf = (a: any) => {
  const ev = evaluate(a);
  return {
    status: ev.status, daysLeft: ev.daysLeft, hasAccess: ev.hasAccess, plan: a.plan,
    startedAt: a.subscription_started_at, endsAt: a.subscription_ends_at, requestedPlan: a.requested_plan,
  };
};

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
    private readonly directory: AccountsDirectory,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  // ───────────── register: SUB_ADMIN or USER. Never returns tokens — both wait for super-admin approval. ─────────────
  async register(b: RegisterDto) {
    if (b.role === 'SUB_ADMIN' && !b.businessName) throw badRequest('businessName: Enter your business / distributor name', 'VALIDATION');
    const hash = await this.passwords.hash(b.password);
    try {
      await this.db.tx(async (c) => {
        let parentId: string | null = null;
        if (b.role === 'USER' && b.subAdminCode) {
          const p = await one(c, `SELECT id FROM accounts WHERE invite_code = $1 AND role='SUB_ADMIN' AND approval_status='APPROVED' AND access_status='ACTIVE'`, [b.subAdminCode]);
          if (!p) throw new AppError(400, 'BAD_CODE', 'That sub-admin code is not valid');
          parentId = p.id;
        }
        let invite: string | null = null;
        if (b.role === 'SUB_ADMIN') {
          for (let i = 0; i < 5 && !invite; i++) {
            const code = this.tokens.randomCode(6);
            if (!(await one(c, `SELECT 1 FROM accounts WHERE invite_code=$1`, [code]))) invite = code;
          }
        }
        const acc = await one(
          c,
          `INSERT INTO accounts (role, email, password_hash, name, phone, address, business_name, invite_code, parent_id, requested_plan)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [b.role, b.email, hash, b.name, b.phone ?? null, b.address ?? null, b.businessName ?? null, invite, parentId, b.role === 'USER' ? b.requestedPlan : null],
        );
        if (b.role === 'USER') await c.query(`INSERT INTO van_profiles (account_id, salesman_name) VALUES ($1,$2)`, [acc!.id, b.name]);
      });
    } catch (e: any) {
      if (e?.code === '23505' && String(e.constraint).includes('email')) throw conflict('Email already registered', 'EMAIL_TAKEN');
      throw e;
    }
    return {
      status: 'PENDING',
      message: b.role === 'SUB_ADMIN'
        ? 'Account created. A super admin must approve your sub-admin account before you can log in.'
        : 'Account created. Your account must be approved before you can use the mobile POS.',
    };
  }

  // ───────────── login ─────────────
  async login(b: LoginDto, ip: string | null) {
    const a = await this.db.one(`SELECT a.*, p.approval_status AS parent_approval, p.access_status AS parent_access FROM accounts a LEFT JOIN accounts p ON p.id=a.parent_id WHERE lower(a.email)=lower($1)`, [b.email]);
    const valid = await this.passwords.verify(b.password, a?.password_hash);
    if (!a || !valid) {
      if (a) await this.recordFailure(a.id);
      throw unauthorized('Invalid email or password', 'BAD_CREDENTIALS');
    }
    if (a.locked_until && new Date(a.locked_until) > new Date()) {
      const mins = Math.max(1, Math.ceil((new Date(a.locked_until).getTime() - Date.now()) / 60_000));
      throw new AppError(429, 'ACCOUNT_LOCKED', `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
    }

    // Status details are revealed only AFTER the password was proven.
    if (a.role !== APP_ROLE[b.app]) {
      const where = a.role === 'SUPER_ADMIN' ? 'the super-admin site' : a.role === 'SUB_ADMIN' ? 'the sub-admin site' : 'the mobile POS app';
      throw forbidden(`This account belongs to ${where}.`, 'WRONG_APP');
    }
    if (a.approval_status === 'PENDING') throw forbidden('Your account is still waiting for approval.', 'APPROVAL_PENDING');
    if (a.approval_status === 'REJECTED') throw forbidden(a.rejection_reason ? `Your account was not approved: ${a.rejection_reason}` : 'Your account was not approved.', 'APPROVAL_REJECTED');
    if (a.access_status === 'DISABLED') throw forbidden('Your account has been disabled.', 'ACCESS_DISABLED');
    if (a.role === 'USER' && a.parent_id && (a.parent_approval !== 'APPROVED' || a.parent_access === 'DISABLED')) {
      throw forbidden('Your distributor account is not active. Contact your administrator.', 'ACCESS_PARENT_DISABLED');
    }

    await this.db.query(`UPDATE accounts SET last_login_at = now(), failed_login_count = 0, locked_until = NULL WHERE id = $1`, [a.id]);
    void this.audit.log({ id: a.id, email: a.email, role: a.role, ip }, 'LOGIN', { id: a.id, email: a.email }, { app: b.app }).catch(() => undefined);
    return { ...(await this.issueTokens(a.id, a.role, b.app)), account: publicAccount(a), subscription: a.role === 'USER' ? subscriptionOf(a) : null };
  }

  /** Counts a wrong password; locks the account after LOGIN_MAX_ATTEMPTS (the lock itself never extends, so an attacker can't keep a victim out forever). */
  private async recordFailure(id: string) {
    await this.db.tx(async (c) => {
      const r = await one(c, `SELECT failed_login_count, locked_until FROM accounts WHERE id=$1 FOR UPDATE`, [id]);
      if (!r) return;
      const now = new Date();
      if (r.locked_until && new Date(r.locked_until) > now) return;
      const count = (r.locked_until ? 0 : r.failed_login_count) + 1; // an expired lock starts a fresh count
      const lock = count >= this.cfg.LOGIN_MAX_ATTEMPTS ? new Date(now.getTime() + this.cfg.LOGIN_LOCK_MINUTES * 60_000) : null;
      await c.query(`UPDATE accounts SET failed_login_count=$2, locked_until=$3 WHERE id=$1`, [id, lock ? 0 : count, lock]);
    });
  }

  private async issueTokens(accountId: string, role: Role, app: AppName) {
    const refresh = this.tokens.newRefreshToken();
    await this.db.query(
      `INSERT INTO refresh_tokens (account_id, token_hash, app, expires_at) VALUES ($1,$2,$3, now() + make_interval(days => $4))`,
      [accountId, this.tokens.hash(refresh), app, this.cfg.REFRESH_TOKEN_TTL_DAYS],
    );
    return { accessToken: this.tokens.signAccess(accountId, role, app), refreshToken: refresh };
  }

  // ───────────── refresh: rotating, atomic, with reuse detection ─────────────
  async refresh(refreshToken: string) {
    const hash = this.tokens.hash(refreshToken);
    // atomic claim: of two concurrent requests carrying the same token only one wins
    let rec = await this.db.one(
      `UPDATE refresh_tokens SET revoked_at = now(), rotated_at = now() WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now() RETURNING *`,
      [hash],
    );
    if (!rec) {
      const prev = await this.db.one(`SELECT * FROM refresh_tokens WHERE token_hash = $1`, [hash]);
      if (!prev) throw unauthorized('Invalid refresh token', 'TOKEN_INVALID');
      if (new Date(prev.expires_at) <= new Date()) throw unauthorized('Refresh token expired', 'TOKEN_INVALID');
      const graceMs = this.cfg.REFRESH_REUSE_GRACE_SECONDS * 1000;
      const benignRetry = prev.rotated_at && Date.now() - new Date(prev.rotated_at).getTime() < graceMs; // the response got lost on a bad network
      if (!benignRetry) {
        // a rotated / revoked token came back much later → assume it was stolen: end every session of this account
        await this.db.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL`, [prev.account_id]);
        throw unauthorized('Refresh token reuse detected', 'TOKEN_INVALID');
      }
      rec = prev;
    }
    const a = await this.db.one(`SELECT a.*, p.approval_status AS parent_approval, p.access_status AS parent_access FROM accounts a LEFT JOIN accounts p ON p.id=a.parent_id WHERE a.id=$1`, [rec.account_id]);
    if (!a || a.approval_status !== 'APPROVED') throw unauthorized('Account not available', 'TOKEN_INVALID');
    if (a.access_status === 'DISABLED') throw forbidden('Your account has been disabled.', 'ACCESS_DISABLED');
    if (a.role === 'USER' && a.parent_id && (a.parent_approval !== 'APPROVED' || a.parent_access === 'DISABLED')) {
      throw forbidden('Your distributor account is not active. Contact your administrator.', 'ACCESS_PARENT_DISABLED');
    }
    if (ROLE_APP[a.role as Role] !== rec.app) throw unauthorized('Invalid refresh token', 'TOKEN_INVALID');
    return { ...(await this.issueTokens(a.id, a.role, rec.app)), account: publicAccount(a), subscription: a.role === 'USER' ? subscriptionOf(a) : null };
  }

  async logout(refreshToken?: string) {
    if (refreshToken) await this.db.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash=$1 AND revoked_at IS NULL`, [this.tokens.hash(refreshToken)]);
    return { loggedOut: true };
  }

  async me(id: string) {
    const a = (await this.db.one(`SELECT * FROM accounts WHERE id=$1`, [id]))!;
    const van = a.role === 'USER' ? await this.db.one(`SELECT * FROM van_profiles WHERE account_id=$1`, [a.id]) : null;
    return { account: publicAccount(a), subscription: a.role === 'USER' ? subscriptionOf(a) : null, van };
  }

  async changePassword(actor: Actor, currentPassword: string, newPassword: string) {
    const a = await this.db.one(`SELECT id, password_hash FROM accounts WHERE id=$1`, [actor.id]);
    if (!a || !(await this.passwords.verify(currentPassword, a.password_hash))) throw forbidden('Wrong current password', 'WRONG_PASSWORD');
    await this.setPassword(a.id, newPassword);
    await this.audit.log(actor, 'PASSWORD_CHANGED', { id: actor.id, email: actor.email });
    return { changed: true };
  }

  /** New hash, kills every refresh token AND every access token issued so far. */
  async setPassword(accountId: string, newPassword: string) {
    await this.db.query(
      `UPDATE accounts SET password_hash=$2, updated_at=now(), tokens_valid_after=now(), failed_login_count=0, locked_until=NULL WHERE id=$1`,
      [accountId, await this.passwords.hash(newPassword)],
    );
    await this.db.query(`UPDATE refresh_tokens SET revoked_at=now() WHERE account_id=$1 AND revoked_at IS NULL`, [accountId]);
    this.directory.invalidate(accountId);
  }
}
