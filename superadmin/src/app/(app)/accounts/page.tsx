'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { qs, useApi } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import type { AccountListItem, Paged } from '@/lib/types';
import { Card, DataTable, PageHeader, Pagination, inputCls, useDebounced, type Column } from '@/components/ui';
import { AccessBadge, ApprovalBadge, RoleBadge, SubscriptionBadge } from '@/components/badges';

export default function AccountsPage() {
  const router = useRouter();
  const [role, setRole] = useState(''); const [approval, setApproval] = useState(''); const [access, setAccess] = useState('');
  const [search, setSearch] = useState(''); const [page, setPage] = useState(1);
  const dSearch = useDebounced(search.trim());
  useEffect(() => setPage(1), [role, approval, access, dSearch]);

  const { data, error, loading, reload } = useApi<Paged<AccountListItem>>(`accounts${qs({ role, approval, access, search: dSearch, page, pageSize: 25 })}`);

  const cols: Column<AccountListItem>[] = [
    { header: 'Account', cell: (a) => <div><div className="font-medium">{a.name}</div><div className="break-all text-xs text-slate-500">{a.email}</div></div> },
    { header: 'Role', cell: (a) => <RoleBadge role={a.role} /> },
    { header: 'Business / owner', hideOnMobile: true, cell: (a) => <div><div>{a.businessName ?? '—'}</div>{a.parentName && <div className="text-xs text-slate-500">under {a.parentName}</div>}</div> },
    { header: 'Status', cell: (a) => <div className="flex flex-wrap gap-1"><ApprovalBadge status={a.approvalStatus} />{a.approvalStatus === 'APPROVED' && a.accessStatus !== 'ACTIVE' && <AccessBadge status={a.accessStatus} />}</div> },
    { header: 'Subscription', cell: (a) => <SubscriptionBadge sub={a.subscription} /> },
    { header: 'Joined', hideOnMobile: true, cell: (a) => <span className="whitespace-nowrap text-xs">{fmtDate(a.createdAt)}</span> },
  ];

  return (
    <>
      <PageHeader title="Accounts" subtitle="All sub-admins and users" />
      <Card>
        <div className="grid grid-cols-2 gap-3 border-b border-slate-100 p-4 md:grid-cols-4">
          <input aria-label="Search" placeholder="Search name, email, business" className={`${inputCls} col-span-2 md:col-span-1`} value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Role" className={inputCls} value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option><option value="SUB_ADMIN">Sub-admins</option><option value="USER">Users</option></select>
          <select aria-label="Approval" className={inputCls} value={approval} onChange={(e) => setApproval(e.target.value)}><option value="">Any approval</option><option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option></select>
          <select aria-label="Access" className={inputCls} value={access} onChange={(e) => setAccess(e.target.value)}><option value="">Any access</option><option value="ACTIVE">Active</option><option value="DISABLED">Disabled</option><option value="REVOKED">Revoked</option></select>
        </div>
        <DataTable columns={cols} rows={data?.items} rowKey={(a) => a.id} loading={loading} error={error} onRetry={reload}
          onRowClick={(a) => router.push(`/accounts/${a.id}`)} emptyTitle="No accounts found" emptyHint="Try changing the filters." />
        {data && <Pagination {...data} onPage={setPage} />}
      </Card>
    </>
  );
}
