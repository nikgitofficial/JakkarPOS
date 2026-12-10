export type Role = 'SUB_ADMIN' | 'USER';
export type Approval = 'PENDING' | 'APPROVED' | 'REJECTED';
export type Access = 'ACTIVE' | 'DISABLED' | 'REVOKED';
export type Plan = 'MONTHLY' | 'YEARLY';
export type Unit = 'days' | 'months' | 'years';
export type SubStatus =
  | 'PENDING' | 'REJECTED' | 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'DISABLED' | 'REVOKED' | 'NONE';

export interface Subscription {
  status: SubStatus;
  daysLeft: number;
  hasAccess: boolean;
  plan: Plan | null;
  startedAt: string | null;
  endsAt: string | null;
  requestedPlan: Plan | null;
}

export interface Account {
  id: string;
  role: Role;
  email: string;
  name: string;
  phone: string | null;
  address: string | null;
  businessName: string | null;
  inviteCode: string | null;
  parentId: string | null;
  approvalStatus: Approval;
  accessStatus: Access;
  createdAt: string;
  lastLoginAt: string | null;
  parentName: string | null;
}

export interface AccountListItem extends Account {
  van: { vanNumber: string | null; plateNumber: string | null; route: string | null } | null;
  subscription: Subscription | null;
  createdByAdmin: boolean;
}

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface AuditRow {
  id: string;
  actor_id: string | null;
  actor_email: string;
  actor_role: string;
  action: string;
  target_id: string | null;
  target_email: string | null;
  details: Record<string, unknown> | null;
  ip: string | null;
  created_at: string;
}

export interface VanProfile {
  van_number: string | null;
  plate_number: string | null;
  salesman_name: string | null;
  driver_name: string | null;
  helper_name: string | null;
  route: string | null;
  invoice_prefix: string;
  invoice_seq: number;
}

export interface AccountDetail {
  account: Account & { rejectionReason: string | null; approvedAt: string | null };
  subscription: Subscription | null;
  van: VanProfile | null;
  stats: { users?: number; sales_count: number; total: number; totalCents: number };
  audit: AuditRow[];
}

export interface Stats {
  accounts: { pending_sub_admins: number; pending_users: number; sub_admins: number; users: number; disabled: number };
  subscriptions: { active: number; expiring_soon: number; expired_or_none: number };
  salesToday: { count: number; totalCents: number };
}
