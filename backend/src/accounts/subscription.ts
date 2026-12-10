import { AppError } from '../common/errors';

export type Plan = 'MONTHLY' | 'YEARLY';
export const PLAN_DAYS: Record<Plan, number> = { MONTHLY: 30, YEARLY: 365 };
export const SOON_DAYS: Record<Plan, number> = { MONTHLY: 7, YEARLY: 30 };
export const DAY_MS = 86_400_000;

export type SubStatus = 'PENDING' | 'REJECTED' | 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'DISABLED' | 'REVOKED' | 'NONE';

export interface AccessFields {
  approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  access_status: 'ACTIVE' | 'DISABLED' | 'REVOKED';
  plan: Plan | null;
  subscription_ends_at: Date | null;
}

/** Derived from dates at read time, so a subscription can never be stale. */
export function evaluate(a: AccessFields, now = new Date()): { status: SubStatus; daysLeft: number; hasAccess: boolean } {
  if (a.approval_status === 'PENDING') return { status: 'PENDING', daysLeft: 0, hasAccess: false };
  if (a.approval_status === 'REJECTED') return { status: 'REJECTED', daysLeft: 0, hasAccess: false };
  if (a.access_status === 'DISABLED') return { status: 'DISABLED', daysLeft: 0, hasAccess: false };
  if (a.access_status === 'REVOKED') return { status: 'REVOKED', daysLeft: 0, hasAccess: false };
  if (!a.plan || !a.subscription_ends_at) return { status: 'NONE', daysLeft: 0, hasAccess: false };
  const ms = new Date(a.subscription_ends_at).getTime() - now.getTime();
  if (ms <= 0) return { status: 'EXPIRED', daysLeft: 0, hasAccess: false };
  const daysLeft = Math.ceil(ms / DAY_MS);
  return { status: daysLeft <= SOON_DAYS[a.plan] ? 'EXPIRING_SOON' : 'ACTIVE', daysLeft, hasAccess: true };
}

export type Unit = 'days' | 'months' | 'years';
export const toDays = (amount: number, unit: Unit) =>
  unit === 'days' ? amount : unit === 'months' ? amount * PLAN_DAYS.MONTHLY : amount * PLAN_DAYS.YEARLY;

/** Throws the right 4xx for a mobile user that may not use the POS. */
export function assertUserAccess(a: AccessFields) {
  const ev = evaluate(a);
  if (ev.hasAccess) return ev;
  const msg: Record<string, [number, string]> = {
    PENDING: [403, 'Your account is waiting for approval.'],
    REJECTED: [403, 'Your account was not approved.'],
    DISABLED: [403, 'Your account has been disabled. Contact your administrator.'],
    REVOKED: [403, 'Your access has been revoked. Contact your administrator.'],
    EXPIRED: [402, 'Your subscription has expired. Please renew to continue.'],
    NONE: [402, 'No active subscription. Please subscribe to continue.'],
  };
  const [status, message] = msg[ev.status] ?? [403, 'No access'];
  throw new AppError(status, `ACCESS_${ev.status}`, message);
}
