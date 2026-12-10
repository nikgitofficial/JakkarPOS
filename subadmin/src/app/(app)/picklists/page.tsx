'use client';
import { Pcs } from '@/components/Unit';
import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { defaultRange, fmtDateTime, num } from '@/lib/format';
import { Async, Card, Empty, PageHeader, Pagination, StatusBadge, Table } from '@/components/ui';
import { DateRange } from '@/components/DateRange';
import { WarehouseSelect, useWarehouses } from '@/components/Warehouse';

export default function Picklists() {
  const [range, setRange] = useState(defaultRange()); const [page, setPage] = useState(1); const [status, setStatus] = useState(''); const [kind, setKind] = useState(''); const [userId, setUserId] = useState(''); const [warehouseId, setWarehouseId] = useState('');
  const users = useApi<any>('users', { pageSize: 200 }); const whs = useWarehouses();
  const st = useApi<any>('picklists', { ...range, page, pageSize: 25, status, kind, userId, warehouseId });
  return (
    <>
      <PageHeader title="Picklists" sub="Load stock onto vans, or take it back."><Link href="/picklists/new" className="btn-primary">+ New picklist</Link></PageHeader>
      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <DateRange value={range} onChange={(r) => { setRange(r); setPage(1); }} />
          <select className="input !w-auto" value={userId} onChange={(e) => { setUserId(e.target.value); setPage(1); }}><option value="">All vans</option>{(users.data?.items ?? []).map((u: any) => <option key={u.id} value={u.id}>{u.van.vanNumber} · {u.van.salesmanName}</option>)}</select>
          <WarehouseSelect list={whs.all} value={warehouseId} onChange={(v) => { setWarehouseId(v); setPage(1); }} placeholder="All warehouses" className="!w-auto" />
          <select className="input !w-auto" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }}><option value="">Load & return</option><option value="LOAD">Load</option><option value="RETURN">Return</option></select>
          <select className="input !w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Any status</option><option value="DRAFT">Draft</option><option value="FOR_DELIVERY">For delivery</option><option value="ISSUED">Loaded to van</option><option value="CANCELLED">Cancelled</option></select>
        </div>
        <Async state={st}>{(d) => d.items.length === 0 ? <Empty title="No picklists in this period" /> : (
          <>
            <Table head={['Number', 'Van', 'Warehouse', 'Kind', 'Status', 'Lines', 'Total pcs', 'Created']}>
              {d.items.map((p: any) => <tr key={p.id} className="hover:bg-ink-50"><td className="td"><Link className="link" href={`/picklists/${p.id}`}>{p.number}</Link></td><td className="td">{p.vanNumber} · {p.salesman}</td><td className="td">{p.warehouse?.name ?? <span className="text-ink-400">—</span>}</td><td className="td"><StatusBadge s={p.kind} /></td><td className="td"><StatusBadge s={p.status} /></td><td className="td num">{p.lineCount}</td><td className="td num"><Pcs>{num(p.totalPcs)}</Pcs></td><td className="td text-ink-500">{fmtDateTime(p.createdAt)}</td></tr>)}
            </Table>
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={setPage} />
          </>
        )}</Async>
      </Card>
    </>
  );
}
