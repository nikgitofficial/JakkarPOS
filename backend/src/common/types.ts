export type Role = 'SUPER_ADMIN' | 'SUB_ADMIN' | 'USER';
export type AppName = 'superadmin' | 'subadmin' | 'mobile';
export const APP_ROLE: Record<AppName, Role> = { superadmin: 'SUPER_ADMIN', subadmin: 'SUB_ADMIN', mobile: 'USER' };
export const ROLE_APP: Record<Role, AppName> = { SUPER_ADMIN: 'superadmin', SUB_ADMIN: 'subadmin', USER: 'mobile' };

/** The authenticated caller, resolved on every request by JwtAuthGuard. */
export interface Principal {
  id: string;
  role: Role;
  email: string;
  name: string;
  parentId: string | null;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  accessStatus: 'ACTIVE' | 'DISABLED' | 'REVOKED';
  plan: 'MONTHLY' | 'YEARLY' | null;
  subscriptionEndsAt: Date | null;
  /** whose catalog / customers this account works with: a sub-admin's own id, a van user's sub-admin, null for super admin */
  ownerId: string | null;
  ip: string | null;
}

/** Minimal actor written to the audit log. */
export interface Actor { id: string; email: string; role: string; ip?: string | null }
export const actorOf = (p: Principal): Actor => ({ id: p.id, email: p.email, role: p.role, ip: p.ip });
