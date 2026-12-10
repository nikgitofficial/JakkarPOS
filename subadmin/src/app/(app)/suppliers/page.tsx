'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { fmtDateTime, num } from '@/lib/format';
import { Async, Badge, Card, Empty, PageHeader, Pagination, Table, useDebounced, useToast } from '@/components/ui';
import { SupplierModal } from '@/components/SupplierModal';

export default function Suppliers() {
  const [page, setPage] = useState(1); const [search, setSearch] = useState(''); const [active, setActive] = useState('true');
  const s = useDebounced(search);
  const st = useApi<any>('suppliers', { page, pageSize: 25, search: s, active });
  const [edit, setEdit] = useState<any | 'new' | null>(null); const toast = useToast();
  async function setIsActive(x: any, isActive: boolean) {
    try { await api(`suppliers/${x.id}`, { method: 'PATCH', body: { isActive } }); toast.ok(isActive ? 'Supplier reactivated' : 'Supplier deactivated'); st.reload(); }
    catch (e: any) { toast.err(e.message); }
  }
  return (
    <>
      <PageHeader title="Suppliers" sub="Who you buy stock from. Pick one when you receive a delivery."><button className="btn-primary" onClick={() => setEdit('new')}>+ New supplier</button></PageHeader>
      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-3 border-b border-ink-100 p-3">
          <input className="input max-w-xs" placeholder="Search name, contact or phone" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          <select className="input !w-auto" value={active} onChange={(e) => { setActive(e.target.value); setPage(1); }} aria-label="Status">
            <option value="true">Active</option><option value="false">Inactive</option><option value="all">All</option>
          </select>
        </div>
        <Async state={st}>{(d) => d.items.length === 0 ? <Empty title="No suppliers found" hint="Use + New supplier to add one." /> : (<>
          <Table head={['Supplier', 'Contact', 'Phone', 'TIN', 'Deliveries', 'Last delivery', '']}>
            {d.items.map((x: any) => (
              <tr key={x.id} className="hover:bg-ink-50">
                <td className="td font-medium">{x.name} {!x.isActive && <Badge>Inactive</Badge>}<div className="text-xs font-normal text-ink-500">{x.address}</div></td>
                <td className="td">{x.contactPerson || '—'}<div className="text-xs text-ink-500">{x.email}</div></td>
                <td className="td">{x.phone || '—'}</td><td className="td">{x.tin || '—'}</td>
                <td className="td num">{num(x.receiptCount)}</td><td className="td text-ink-500">{x.lastReceivedAt ? fmtDateTime(x.lastReceivedAt) : '—'}</td>
                <td className="td text-right"><button className="btn-secondary btn-sm" onClick={() => setEdit(x)}>Edit</button><button className="btn-ghost btn-sm ml-1" onClick={() => setIsActive(x, !x.isActive)}>{x.isActive ? 'Deactivate' : 'Reactivate'}</button></td>
              </tr>
            ))}
          </Table>
          <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={setPage} />
        </>)}</Async>
      </Card>
      {edit && <SupplierModal s={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); st.reload(); toast.ok('Supplier saved'); }} />}
    </>
  );
}
