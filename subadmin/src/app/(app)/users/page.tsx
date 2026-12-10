'use client';
import { Pcs } from '@/components/Unit';
import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { num, fmtDate } from '@/lib/format';
import { Async, Card, Empty, PageHeader, Pagination, StatusBadge, Table, Badge, useDebounced } from '@/components/ui';

export default function Users() {
  const [page, setPage] = useState(1); const [search, setSearch] = useState(''); const [approval, setApproval] = useState('');
  const s = useDebounced(search);
  const st = useApi<any>('users', { page, pageSize: 25, search: s, approval });
  return (
    <>
      <PageHeader title="Mobile users / Vans" sub="Each van is run by one mobile POS user.">
        <Link href="/users/new" className="btn-primary">+ Add user</Link>
      </PageHeader>
      <Card pad={false}>
        <div className="flex flex-wrap gap-2 border-b border-ink-100 p-3">
          <input className="input max-w-xs" placeholder="Search name, email, van, plate, route" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          <select className="input !w-auto" value={approval} onChange={(e) => { setApproval(e.target.value); setPage(1); }}>
            <option value="">All approvals</option><option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option>
          </select>
        </div>
        <Async state={st}>{(d) => d.items.length === 0 ? <Empty title="No users yet" hint="Add your first van user to get started."><Link href="/users/new" className="btn-primary">+ Add user</Link></Empty> : (
          <>
            <Table head={['Van', 'Salesman', 'Plate', 'Route', 'Approval', 'Subscription', 'Stock (pcs)', 'Created']}>
              {d.items.map((u: any) => (
                <tr key={u.id} className="hover:bg-ink-50">
                  <td className="td font-medium"><Link className="link" href={`/users/${u.id}`}>{u.van.vanNumber ?? '—'}</Link></td>
                  <td className="td">{u.van.salesmanName ?? u.name}<div className="text-xs text-ink-500">{u.email}</div></td>
                  <td className="td">{u.van.plateNumber ?? '—'}</td>
                  <td className="td">{u.van.route ?? '—'}</td>
                  <td className="td"><StatusBadge s={u.approvalStatus} /></td>
                  <td className="td"><StatusBadge s={u.subscription.status} />{u.subscription.hasAccess && <span className="ml-1 text-xs text-ink-500">{u.subscription.daysLeft}d left</span>}</td>
                  <td className="td num"><Pcs>{num(u.stockPcs)}</Pcs></td>
                  <td className="td text-ink-500">{fmtDate(u.createdAt)}</td>
                </tr>
              ))}
            </Table>
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={setPage} />
          </>
        )}</Async>
      </Card>
    </>
  );
}
