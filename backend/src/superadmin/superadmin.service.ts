import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AccountsDirectory } from '../accounts/accounts-directory.service';
import { PLAN_DAYS, SOON_DAYS, toDays, type Plan } from '../accounts/subscription';
import { AuditService } from '../audit/audit.service';
import { publicAccount, subscriptionOf } from '../auth/auth.service';
import { AppError, badRequest, conflict, notFound } from '../common/errors';
import type { Actor } from '../common/types';
import { likeTerm, offsetOf, pageOut, pageQuery, type PageQuery } from '../common/utils/schemas';
import { DatabaseService, one, type Db } from '../database/database.service';

const MAX_DAYS = 3650;
const unit = z.enum(['days', 'months', 'years']);
const plan = z.enum(['MONTHLY', 'YEARLY']);

export const listQuery = pageQuery.extend({
  role: z.enum(['SUB_ADMIN', 'USER']).optional(),
  approval: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
  access: z.enum(['ACTIVE', 'DISABLED', 'REVOKED']).optional(),
  parentId: z.string().uuid().optional(),
  search: z.string().trim().max(80).optional(),
});
export const approveSchema = z.object({
  plan: plan.optional(), amount: z.number().int().min(1).optional(), unit: unit.optional(),
  paymentConfirmed: z.boolean().optional(), paymentRef: z.string().trim().max(64).optional(),
  parentId: z.string().uuid().nullable().optional(), note: z.string().trim().max(200).optional(),
});
export const rejectSchema = z.object({ reason: z.string().trim().min(3).max(200) });
export const assignSchema = z.object({ parentId: z.string().uuid().nullable() });
export const extendSchema = z.object({
  amount: z.number().int().min(1), unit, plan: plan.optional(),
  paymentConfirmed: z.literal(true, { errorMap: () => ({ message: 'Confirm that payment was received' }) }),
  paymentRef: z.string().trim().max(64).optional(), note: z.string().trim().max(200).optional(),
});
export const reduceSchema = z.object({ amount: z.number().int().min(1), unit, reason: z.string().trim().min(3).max(200) });
export const disableSchema = z.object({ reason: z.string().trim().max(200).optional() });
export const reactivateSchema = z.object({ note: z.string().trim().max(200).optional() });
export const deleteSchema = z.object({ confirmEmail: z.string().trim().min(3), reason: z.string().trim().max(200).optional() });
export const auditQuery = pageQuery.extend({ search: z.string().trim().max(80).optional(), action: z.string().trim().max(40).optional() });

const DAY = 86_400_000;

@Injectable()
export class SuperAdminService {
  constructor(private readonly db: DatabaseService, private readonly audit: AuditService, private readonly directory: AccountsDirectory) {}

  async stats() {
    const [a, subs, sales] = await Promise.all([
      one(this.db, `SELECT
          count(*) FILTER (WHERE role='SUB_ADMIN' AND approval_status='PENDING')::int  AS pending_sub_admins,
          count(*) FILTER (WHERE role='USER'      AND approval_status='PENDING')::int  AS pending_users,
          count(*) FILTER (WHERE role='SUB_ADMIN' AND approval_status='APPROVED')::int AS sub_admins,
          count(*) FILTER (WHERE role='USER'      AND approval_status='APPROVED')::int AS users,
          count(*) FILTER (WHERE access_status='DISABLED')::int AS disabled
         FROM accounts WHERE role <> 'SUPER_ADMIN'`),
      one(this.db, `SELECT
          count(*) FILTER (WHERE approval_status='APPROVED' AND access_status='ACTIVE' AND subscription_ends_at > now())::int AS active,
          count(*) FILTER (WHERE approval_status='APPROVED' AND access_status='ACTIVE' AND subscription_ends_at > now()
                            AND subscription_ends_at <= now() + (CASE plan WHEN 'YEARLY' THEN ${SOON_DAYS.YEARLY} ELSE ${SOON_DAYS.MONTHLY} END || ' days')::interval)::int AS expiring_soon,
          count(*) FILTER (WHERE approval_status='APPROVED' AND access_status='ACTIVE' AND (subscription_ends_at IS NULL OR subscription_ends_at <= now()))::int AS expired_or_none
         FROM accounts WHERE role='USER'`),
      one(this.db, `SELECT count(*)::int AS n, COALESCE(sum(total_cents),0)::bigint AS total
                      FROM sales WHERE status='COMPLETED' AND sold_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila'`),
    ]);
    return { accounts: a, subscriptions: subs, salesToday: { count: sales!.n, totalCents: Number(sales!.total) } };
  }

  async list(f: z.infer<typeof listQuery>) {
    const where: string[] = [`a.role <> 'SUPER_ADMIN'`];
    const p: unknown[] = [];
    const add = (sql: string, v: unknown) => { p.push(v); where.push(sql.replace('?', `$${p.length}`)); };
    if (f.role) add('a.role = ?', f.role);
    if (f.approval) add('a.approval_status = ?', f.approval);
    if (f.access) add('a.access_status = ?', f.access);
    if (f.parentId) add('a.parent_id = ?', f.parentId);
    if (f.search) { p.push(likeTerm(f.search)); where.push(`(a.name ILIKE $${p.length} OR a.email ILIKE $${p.length} OR a.business_name ILIKE $${p.length})`); }
    const w = where.join(' AND ');
    const [total, { rows }] = await Promise.all([
      this.db.one(`SELECT count(*)::int n FROM accounts a WHERE ${w}`, p),
      this.db.query(
        `SELECT a.*, pa.name AS parent_name, pa.business_name AS parent_business, v.van_number, v.plate_number, v.route
           FROM accounts a LEFT JOIN accounts pa ON pa.id = a.parent_id LEFT JOIN van_profiles v ON v.account_id = a.id
          WHERE ${w} ORDER BY (a.approval_status='PENDING') DESC, a.created_at DESC LIMIT ${f.pageSize} OFFSET ${offsetOf(f as PageQuery)}`, p),
    ]);
    return {
      items: rows.map((a) => ({
        ...publicAccount(a), createdAt: a.created_at, lastLoginAt: a.last_login_at,
        parentName: a.parent_business ?? a.parent_name ?? null,
        van: a.role === 'USER' ? { vanNumber: a.van_number, plateNumber: a.plate_number, route: a.route } : null,
        subscription: a.role === 'USER' ? subscriptionOf(a) : null,
        createdByAdmin: !!a.created_by,
      })),
      ...pageOut(total!.n, f),
    };
  }

  async detail(id: string) {
    const a = await this.db.one(`SELECT a.*, pa.name AS parent_name, pa.business_name AS parent_business FROM accounts a LEFT JOIN accounts pa ON pa.id=a.parent_id WHERE a.id=$1 AND a.role <> 'SUPER_ADMIN'`, [id]);
    if (!a) throw notFound('Account');
    const isUser = a.role === 'USER';
    const [van, stats, log] = await Promise.all([
      isUser ? this.db.one(`SELECT * FROM van_profiles WHERE account_id=$1`, [a.id]) : null,
      isUser
        ? this.db.one(`SELECT count(*)::int AS sales_count, COALESCE(sum(total_cents),0)::bigint AS total FROM sales WHERE user_id=$1 AND status='COMPLETED'`, [a.id])
        : this.db.one(`SELECT (SELECT count(*)::int FROM accounts WHERE parent_id=$1) AS users, (SELECT count(*)::int FROM sales WHERE owner_id=$1 AND status='COMPLETED') AS sales_count, (SELECT COALESCE(sum(total_cents),0)::bigint FROM sales WHERE owner_id=$1 AND status='COMPLETED') AS total`, [a.id]),
      this.db.query(`SELECT * FROM audit_logs WHERE target_id=$1 ORDER BY created_at DESC LIMIT 20`, [a.id]),
    ]);
    return {
      account: { ...publicAccount(a), createdAt: a.created_at, lastLoginAt: a.last_login_at, rejectionReason: a.rejection_reason, approvedAt: a.approved_at, parentName: a.parent_business ?? a.parent_name ?? null },
      subscription: isUser ? subscriptionOf(a) : null,
      van, stats: { ...stats, total: Number(stats!.total), totalCents: Number(stats!.total) },
      audit: log.rows,
    };
  }

  private async assertSubAdmin(d: Db, id: string) {
    if (!(await one(d, `SELECT 1 FROM accounts WHERE id=$1 AND role='SUB_ADMIN' AND approval_status='APPROVED'`, [id]))) {
      throw badRequest('That sub-admin does not exist or is not approved', 'BAD_PARENT');
    }
  }

  async approve(actor: Actor, id: string, b: z.infer<typeof approveSchema>) {
    const out = await this.db.tx(async (c) => {
      const a = await one(c, `SELECT * FROM accounts WHERE id=$1 AND role <> 'SUPER_ADMIN' FOR UPDATE`, [id]);
      if (!a) throw notFound('Account');
      if (a.approval_status === 'APPROVED') throw conflict('Already approved', 'ALREADY_APPROVED');

      if (a.role === 'SUB_ADMIN') {
        await c.query(`UPDATE accounts SET approval_status='APPROVED', approved_at=now(), approved_by=$2, rejection_reason=NULL, updated_at=now() WHERE id=$1`, [a.id, actor.id]);
        await c.query(`INSERT INTO tax_profiles (owner_id, registered_name) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [a.id, a.business_name]);
        await c.query(`INSERT INTO price_lists (owner_id, name, is_default) VALUES ($1,'Standard',true) ON CONFLICT DO NOTHING`, [a.id]);
      } else {
        // USER → approval comes together with the subscription they are paying for
        const p: Plan = b.plan ?? a.requested_plan ?? 'MONTHLY';
        if (!b.paymentConfirmed) throw badRequest('Confirm that the subscription payment was received', 'PAYMENT_NOT_CONFIRMED');
        const days = b.amount && b.unit ? toDays(b.amount, b.unit) : PLAN_DAYS[p];
        if (days > MAX_DAYS) throw badRequest('Maximum 10 years');
        const parentId: string | null = b.parentId === undefined ? a.parent_id : b.parentId;
        if (parentId) await this.assertSubAdmin(c, parentId);
        const start = new Date();
        await c.query(
          `UPDATE accounts SET approval_status='APPROVED', approved_at=now(), approved_by=$2, rejection_reason=NULL, access_status='ACTIVE',
                  plan=$3, subscription_started_at=$4, subscription_ends_at=$5, parent_id=$6, updated_at=now() WHERE id=$1`,
          [a.id, actor.id, p, start, new Date(start.getTime() + days * DAY), parentId]);
      }
      await this.audit.log(actor, 'ACCOUNT_APPROVED', { id: a.id, email: a.email }, { role: a.role, ...b }, c);
      return (await one(c, `SELECT * FROM accounts WHERE id=$1`, [a.id]))!;
    });
    this.directory.invalidateAll();
    return { account: publicAccount(out), subscription: out.role === 'USER' ? subscriptionOf(out) : null };
  }

  async reject(actor: Actor, id: string, reason: string) {
    const a = await this.db.one(`UPDATE accounts SET approval_status='REJECTED', rejection_reason=$2, updated_at=now() WHERE id=$1 AND role <> 'SUPER_ADMIN' AND approval_status <> 'APPROVED' RETURNING *`, [id, reason]);
    if (!a) throw new AppError(409, 'NOT_PENDING', 'Only pending accounts can be rejected (disable an approved account instead)');
    await this.audit.log(actor, 'ACCOUNT_REJECTED', { id: a.id, email: a.email }, { reason });
    this.directory.invalidateAll();
    return { account: publicAccount(a) };
  }

  async assign(actor: Actor, id: string, parentId: string | null) {
    if (parentId) await this.assertSubAdmin(this.db, parentId);
    const a = await this.db.one(`UPDATE accounts SET parent_id=$2, updated_at=now() WHERE id=$1 AND role='USER' RETURNING *`, [id, parentId]);
    if (!a) throw notFound('User');
    await this.audit.log(actor, 'USER_ASSIGNED', { id: a.id, email: a.email }, { parentId });
    this.directory.invalidateAll();
    return { account: publicAccount(a) };
  }

  private async approvedUser(id: string) {
    const a = await this.db.one(`SELECT * FROM accounts WHERE id=$1 AND role='USER'`, [id]);
    if (!a) throw notFound('User');
    if (a.approval_status !== 'APPROVED') throw conflict('Approve this user first', 'NOT_APPROVED');
    return a;
  }
  private days(v: { amount: number; unit: 'days' | 'months' | 'years' }) {
    const d = toDays(v.amount, v.unit);
    if (d > MAX_DAYS) throw badRequest('Maximum 10 years per action');
    return d;
  }

  async extend(actor: Actor, id: string, b: z.infer<typeof extendSchema>) {
    const a = await this.approvedUser(id);
    const d = this.days(b);
    const base = a.subscription_ends_at && new Date(a.subscription_ends_at) > new Date() ? new Date(a.subscription_ends_at) : new Date();
    const ends = new Date(base.getTime() + d * DAY);
    const u = await this.db.one(`UPDATE accounts SET plan=COALESCE($2, plan, 'MONTHLY'), subscription_started_at=COALESCE(subscription_started_at, now()), subscription_ends_at=$3, access_status='ACTIVE', updated_at=now() WHERE id=$1 RETURNING *`, [a.id, b.plan ?? null, ends]);
    await this.audit.log(actor, 'SUBSCRIPTION_EXTENDED', { id: a.id, email: a.email }, { days: d, paymentRef: b.paymentRef, note: b.note, endsAt: ends });
    this.directory.invalidate(a.id);
    return { subscription: subscriptionOf(u) };
  }

  async reduce(actor: Actor, id: string, b: z.infer<typeof reduceSchema>) {
    const a = await this.approvedUser(id);
    const d = this.days(b);
    if (!a.subscription_ends_at) throw conflict('No subscription to reduce', 'NO_SUBSCRIPTION');
    const ends = new Date(new Date(a.subscription_ends_at).getTime() - d * DAY);
    const u = await this.db.one(`UPDATE accounts SET subscription_ends_at=$2, updated_at=now() WHERE id=$1 RETURNING *`, [a.id, ends]);
    await this.audit.log(actor, 'SUBSCRIPTION_REDUCED', { id: a.id, email: a.email }, { days: d, reason: b.reason, endsAt: ends });
    this.directory.invalidate(a.id);
    return { subscription: subscriptionOf(u) };
  }

  async revoke(actor: Actor, id: string, reason: string) {
    const a = await this.approvedUser(id);
    const u = await this.db.one(`UPDATE accounts SET access_status='REVOKED', updated_at=now() WHERE id=$1 RETURNING *`, [a.id]);
    await this.audit.log(actor, 'SUBSCRIPTION_REVOKED', { id: a.id, email: a.email }, { reason });
    this.directory.invalidate(a.id);
    return { subscription: subscriptionOf(u) };
  }

  /** Disabling ends every session right now: refresh tokens revoked, access tokens issued before this moment rejected. */
  async disable(actor: Actor, id: string, reason?: string) {
    const a = await this.db.one(`UPDATE accounts SET access_status='DISABLED', tokens_valid_after=now(), updated_at=now() WHERE id=$1 AND role <> 'SUPER_ADMIN' RETURNING *`, [id]);
    if (!a) throw notFound('Account');
    await this.db.query(`UPDATE refresh_tokens SET revoked_at=now() WHERE account_id=$1 AND revoked_at IS NULL`, [a.id]);
    await this.audit.log(actor, 'ACCOUNT_DISABLED', { id: a.id, email: a.email }, { reason });
    this.directory.invalidateAll();
    return { account: publicAccount(a) };
  }

  async reactivate(actor: Actor, id: string, note?: string) {
    const a = await this.db.one(`UPDATE accounts SET access_status='ACTIVE', updated_at=now() WHERE id=$1 AND role <> 'SUPER_ADMIN' RETURNING *`, [id]);
    if (!a) throw notFound('Account');
    await this.audit.log(actor, 'ACCOUNT_REACTIVATED', { id: a.id, email: a.email }, { note });
    this.directory.invalidateAll();
    return { account: publicAccount(a), subscription: a.role === 'USER' ? subscriptionOf(a) : null };
  }

  async remove(actor: Actor, id: string, b: z.infer<typeof deleteSchema>) {
    const a = await this.db.one(`SELECT * FROM accounts WHERE id=$1 AND role <> 'SUPER_ADMIN'`, [id]);
    if (!a) throw notFound('Account');
    if (b.confirmEmail.toLowerCase() !== a.email.toLowerCase()) throw badRequest('Email does not match', 'CONFIRM_MISMATCH');
    if (await this.db.one(`SELECT 1 FROM sales WHERE user_id=$1 OR owner_id=$1 LIMIT 1`, [a.id])) throw conflict('This account has sales history (kept for BIR records). Disable it instead of deleting.', 'HAS_HISTORY');
    if (await this.db.one(`SELECT 1 FROM accounts WHERE parent_id=$1 LIMIT 1`, [a.id])) throw conflict('This sub-admin still has users. Reassign or delete them first.', 'HAS_USERS');
    await this.db.query(`DELETE FROM accounts WHERE id=$1`, [a.id]);
    await this.audit.log(actor, 'ACCOUNT_DELETED', { id: a.id, email: a.email }, { reason: b.reason, role: a.role });
    this.directory.invalidate(a.id);
    return { deleted: true };
  }

  async auditLogs(f: z.infer<typeof auditQuery>) {
    const where: string[] = ['true'];
    const p: unknown[] = [];
    if (f.action) { p.push(f.action); where.push(`action = $${p.length}`); }
    if (f.search) { p.push(likeTerm(f.search)); where.push(`(actor_email ILIKE $${p.length} OR target_email ILIKE $${p.length})`); }
    const w = where.join(' AND ');
    const [total, { rows }] = await Promise.all([
      this.db.one(`SELECT count(*)::int n FROM audit_logs WHERE ${w}`, p),
      this.db.query(`SELECT * FROM audit_logs WHERE ${w} ORDER BY created_at DESC LIMIT ${f.pageSize} OFFSET ${offsetOf(f as PageQuery)}`, p),
    ]);
    return { items: rows, ...pageOut(total!.n, f) };
  }
}
