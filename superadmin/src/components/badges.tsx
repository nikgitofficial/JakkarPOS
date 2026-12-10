import { Badge, type Tone } from './ui';
import { titleCase } from '@/lib/format';
import type { Account, Subscription } from '@/lib/types';

const subTone: Record<string, Tone> = {
  ACTIVE: 'green', EXPIRING_SOON: 'amber', EXPIRED: 'red', DISABLED: 'slate', REVOKED: 'red', NONE: 'slate', PENDING: 'amber', REJECTED: 'red',
};

export function ApprovalBadge({ status }: { status: Account['approvalStatus'] }) {
  return <Badge tone={status === 'APPROVED' ? 'green' : status === 'PENDING' ? 'amber' : 'red'}>{titleCase(status)}</Badge>;
}

export function AccessBadge({ status }: { status: Account['accessStatus'] }) {
  return <Badge tone={status === 'ACTIVE' ? 'green' : status === 'DISABLED' ? 'slate' : 'red'}>{titleCase(status)}</Badge>;
}

export function SubscriptionBadge({ sub }: { sub: Subscription | null }) {
  if (!sub) return <span className="text-slate-400">—</span>;
  const showDays = sub.status === 'ACTIVE' || sub.status === 'EXPIRING_SOON';
  return (
    <Badge tone={subTone[sub.status] ?? 'slate'}>
      {titleCase(sub.status)}{showDays && ` · ${sub.daysLeft}d left`}
    </Badge>
  );
}

export const RoleBadge = ({ role }: { role: Account['role'] }) => <Badge tone={role === 'SUB_ADMIN' ? 'purple' : 'blue'}>{role === 'SUB_ADMIN' ? 'Sub-admin' : 'User'}</Badge>;
