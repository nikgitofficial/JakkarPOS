'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { qs, useApi } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import type { AccountListItem, Paged, Role } from '@/lib/types';
import { Badge, Button, Card, DataTable, PageHeader, Pagination, type Column } from '@/components/ui';
import { ApproveDialog, RejectDialog } from '@/components/dialogs';

function Queue() {
  const router = useRouter();
  const params = useSearchParams();
  const role: Role = params.get('tab') === 'USER' ? 'USER' : 'SUB_ADMIN';
  const [page, setPage] = useState(1);
  const [approving, setApproving] = useState<AccountListItem | null>(null);
  const [rejecting, setRejecting] = useState<AccountListItem | null>(null);

  const { data, error, loading, reload } = useApi<Paged<AccountListItem>>(`accounts${qs({ approval: 'PENDING', role, page, pageSize: 25 })}`);
  const counts = useApi<Paged<AccountListItem>>(`accounts${qs({ approval: 'PENDING', role: role === 'USER' ? 'SUB_ADMIN' : 'USER', pageSize: 1 })}`);

  const setTab = (t: Role) => { setPage(1); router.replace(`/approvals?tab=${t}`); };
  const done = () => { setApproving(null); setRejecting(null); reload(); counts.reload(); };

  const origin = (a: AccountListItem) => a.createdByAdmin
    ? <><Badge tone="blue">Created by sub-admin</Badge>{a.parentName && <div className="mt-1 text-xs text-slate-500">{a.parentName}</div>}</>
    : <><Badge>Self-registered</Badge>{a.parentName && <div className="mt-1 text-xs text-slate-500">Via code: {a.parentName}</div>}</>;

  const cols: Column<AccountListItem>[] = [
    { header: 'Name', cell: (a) => <Link className="font-medium text-brand-600 hover:underline" href={`/accounts/${a.id}`}>{a.name}</Link> },
    { header: 'Email', cell: (a) => <span className="break-all">{a.email}</span> },
    { header: 'Business', cell: (a) => a.businessName ?? '—', hideOnMobile: true },
    { header: 'Origin', cell: origin },
    ...(role === 'USER' ? [
      { header: 'Van', hideOnMobile: true, cell: (a: AccountListItem) => a.van && (a.van.vanNumber || a.van.plateNumber || a.van.route)
          ? <div className="text-xs"><div>{a.van.vanNumber ?? '—'} · {a.van.plateNumber ?? '—'}</div><div className="text-slate-500">{a.van.route ?? ''}</div></div> : '—' },
      { header: 'Plan', cell: (a: AccountListItem) => a.subscription?.requestedPlan ? <Badge tone="purple">{a.subscription.requestedPlan}</Badge> : '—' },
    ] : []),
    { header: 'Requested', hideOnMobile: true, cell: (a) => <span className="whitespace-nowrap text-xs">{fmtDateTime(a.createdAt)}</span> },
    { header: '', className: 'text-right', cell: (a) => (
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="primary" onClick={() => setApproving(a)}>Approve</Button>
        <Button size="sm" variant="danger" onClick={() => setRejecting(a)}>Reject</Button>
      </div>) },
  ];

  const other = counts.data?.total;
  const tab = (t: Role, label: string) => {
    const n = t === role ? data?.total : other;
    return (
      <button key={t} onClick={() => setTab(t)} className={`border-b-2 px-4 py-2.5 text-sm font-medium ${role === t ? 'border-brand-600 text-brand-600' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
        {label}{n !== undefined && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{n}</span>}
      </button>
    );
  };

  return (
    <>
      <PageHeader title="Approvals" subtitle="Accounts waiting for review" />
      <Card>
        <div className="flex border-b border-slate-200 px-2">{tab('SUB_ADMIN', 'Sub-admins')}{tab('USER', 'Users')}</div>
        <DataTable columns={cols} rows={data?.items} rowKey={(a) => a.id} loading={loading} error={error} onRetry={reload}
          emptyTitle="No pending accounts" emptyHint={`Nothing is waiting for ${role === 'USER' ? 'user' : 'sub-admin'} approval.`} />
        {data && <Pagination {...data} onPage={setPage} />}
      </Card>
      <ApproveDialog account={approving && { ...approving, requestedPlan: approving.subscription?.requestedPlan }} onClose={() => setApproving(null)} onDone={done} />
      <RejectDialog account={rejecting} onClose={() => setRejecting(null)} onDone={done} />
    </>
  );
}

export default function ApprovalsPage() {
  return <Suspense><Queue /></Suspense>;
}
