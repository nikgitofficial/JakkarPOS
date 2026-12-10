'use client';
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useApi } from '@/lib/api';
import { fmtDate, fmtDateTime, money } from '@/lib/format';
import type { AccountDetail } from '@/lib/types';
import { Badge, Button, Card, ErrorState, Loading, PageHeader, useToast } from '@/components/ui';
import { AccessBadge, ApprovalBadge, RoleBadge, SubscriptionBadge } from '@/components/badges';
import { ActionDialogs, type ActionKey } from '@/components/account-actions';
import { actionTone, DetailsText } from '@/components/audit';
import { api } from '@/lib/api';

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4 border-b border-slate-50 px-4 py-2.5 text-sm last:border-0">
    <dt className="shrink-0 text-slate-500">{label}</dt><dd className="min-w-0 break-words text-right text-slate-900">{children || '—'}</dd>
  </div>
);

export default function AccountDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<AccountDetail>(`accounts/${id}`);
  const [dialog, setDialog] = useState<ActionKey | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorState message={error ?? 'Not found'} onRetry={reload} />;

  const { account: a, subscription: sub, van, stats, audit } = data;
  const isUser = a.role === 'USER';
  const approved = a.approvalStatus === 'APPROVED';

  async function simple(path: string, body: unknown, msg: string) {
    setBusy(true);
    try { await api(path, { method: 'POST', body }); toast.success(msg); reload(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <>
      <Link href="/accounts" className="mb-3 inline-block text-sm text-slate-500 hover:text-slate-800">← Accounts</Link>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-2">{a.name} <RoleBadge role={a.role} /></span>}
        subtitle={a.email}
        actions={
          <div className="flex flex-wrap gap-2">
            {a.approvalStatus !== 'APPROVED' && <Button variant="primary" onClick={() => setDialog('approve')}>Approve</Button>}
            {a.approvalStatus === 'PENDING' && <Button variant="danger" onClick={() => setDialog('reject')}>Reject</Button>}
            {approved && isUser && <>
              <Button variant="primary" onClick={() => setDialog('extend')}>Extend</Button>
              <Button onClick={() => setDialog('reduce')} disabled={!sub?.endsAt}>Reduce</Button>
              <Button onClick={() => setDialog('assign')}>Assign sub-admin</Button>
              {a.accessStatus !== 'REVOKED' && <Button variant="danger" onClick={() => setDialog('revoke')}>Revoke</Button>}
            </>}
            {approved && (a.accessStatus === 'ACTIVE'
              ? <Button variant="danger" onClick={() => setDialog('disable')}>Disable</Button>
              : <Button variant="primary" loading={busy} onClick={() => simple(`accounts/${a.id}/reactivate`, {}, 'Account reactivated')}>Reactivate</Button>)}
            <Button variant="danger" onClick={() => setDialog('delete')}>Delete</Button>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Profile">
          <dl>
            <Row label="Approval"><ApprovalBadge status={a.approvalStatus} /></Row>
            <Row label="Access"><AccessBadge status={a.accessStatus} /></Row>
            <Row label="Phone">{a.phone}</Row>
            <Row label="Address">{a.address}</Row>
            <Row label="Business">{a.businessName}</Row>
            {!isUser && <Row label="Invite code">{a.inviteCode && <code className="rounded bg-slate-100 px-1.5 py-0.5">{a.inviteCode}</code>}</Row>}
            {isUser && <Row label="Sub-admin">{a.parentId ? <>{a.parentName}</> : 'None (direct)'}</Row>}
            <Row label="Registered">{fmtDateTime(a.createdAt)}</Row>
            <Row label="Approved">{fmtDateTime(a.approvedAt)}</Row>
            <Row label="Last login">{fmtDateTime(a.lastLoginAt)}</Row>
            {a.rejectionReason && <Row label="Rejection reason">{a.rejectionReason}</Row>}
          </dl>
        </Card>

        <div className="space-y-4">
          {isUser && (
            <Card title="Subscription">
              <dl>
                <Row label="Status"><SubscriptionBadge sub={sub} /></Row>
                <Row label="Plan">{sub?.plan ?? (sub?.requestedPlan ? `Requested: ${sub.requestedPlan}` : null)}</Row>
                <Row label="Started">{fmtDate(sub?.startedAt)}</Row>
                <Row label="Ends">{fmtDateTime(sub?.endsAt)}</Row>
                <Row label="Days left">{sub ? String(sub.daysLeft) : null}</Row>
              </dl>
            </Card>
          )}
          {isUser && (
            <Card title="Van profile">
              <dl>
                <Row label="Van number">{van?.van_number}</Row>
                <Row label="Plate">{van?.plate_number}</Row>
                <Row label="Route">{van?.route}</Row>
                <Row label="Salesman">{van?.salesman_name}</Row>
                <Row label="Driver">{van?.driver_name}</Row>
                <Row label="Helper">{van?.helper_name}</Row>
                <Row label="Invoice prefix">{van ? `${van.invoice_prefix} (last #${van.invoice_seq})` : null}</Row>
              </dl>
            </Card>
          )}
          <Card title="Stats">
            <dl>
              {!isUser && <Row label="Users">{String(stats.users ?? 0)}</Row>}
              <Row label="Completed sales">{String(stats.sales_count)}</Row>
              <Row label="Total sales">{money(stats.totalCents)}</Row>
            </dl>
          </Card>
        </div>
      </div>

      <Card title="Audit trail (latest 20)" className="mt-4">
        {audit.length === 0 ? <p className="px-4 py-8 text-center text-sm text-slate-500">No activity recorded yet.</p> : (
          <ul className="divide-y divide-slate-100">
            {audit.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3">
                <Badge tone={actionTone(r.action)}>{r.action}</Badge>
                <span className="text-xs text-slate-500">{fmtDateTime(r.created_at)} · {r.actor_email}</span>
                <div className="w-full"><DetailsText details={r.details} /></div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ActionDialogs
        active={dialog}
        account={{ id: a.id, name: a.name, email: a.email, role: a.role, parentId: a.parentId, parentName: a.parentName, requestedPlan: sub?.requestedPlan }}
        plan={sub?.plan ?? null}
        onClose={() => setDialog(null)}
        onDone={(k) => { setDialog(null); if (k === 'delete') router.replace('/accounts'); else reload(); }}
      />
    </>
  );
}
