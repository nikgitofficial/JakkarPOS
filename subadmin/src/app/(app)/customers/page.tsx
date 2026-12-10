'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { peso } from '@/lib/format';
import { Async, Card, Empty, Field, Modal, Notice, PageHeader, Pagination, Spinner, Table, useDebounced, useToast } from '@/components/ui';
import { MoneyInput } from '@/components/MoneyInput';
import { AddedBy, Suki } from '@/components/CustomerOrigin';

export default function Customers() {
  const [page, setPage] = useState(1); const [search, setSearch] = useState(''); const [withBalance, setWB] = useState(false); const [addedBy, setAddedBy] = useState('');
  const users = useApi<any>('users', { pageSize: 200 });
  const s = useDebounced(search);
  const st = useApi<any>('customers', { page, pageSize: 25, search: s, withBalance: withBalance ? 'true' : undefined, addedBy });
  const [edit, setEdit] = useState<any | 'new' | null>(null); const toast = useToast();
  return (
    <>
      <PageHeader title="Customers" sub="Stores and buyers, with credit (utang) limits."><button className="btn-primary" onClick={() => setEdit('new')}>+ New customer</button></PageHeader>
      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-3 border-b border-ink-100 p-3">
          <input className="input max-w-xs" placeholder="Search name or phone" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          <select className="input !w-auto" value={addedBy} onChange={(e) => { setAddedBy(e.target.value); setPage(1); }} aria-label="Added by">
            <option value="">Added by: anyone</option>
            {(users.data?.items ?? []).map((u: any) => <option key={u.id} value={u.id}>{u.van.vanNumber} · {u.van.salesmanName}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={withBalance} onChange={(e) => { setWB(e.target.checked); setPage(1); }} />With balance only</label>
        </div>
        <Async state={st}>{(d) => d.items.length === 0 ? <Empty title="No customers found" /> : (<>
          <Table head={['Name', 'Phone', 'Added by', 'Suki of (van salesman)', 'Credit limit', 'Balance (utang)', '']}>{d.items.map((c: any) => (
            <tr key={c.id} className="hover:bg-ink-50"><td className="td font-medium"><Link className="link" href={`/customers/${c.id}`}>{c.name}</Link><div className="text-xs font-normal text-ink-500">{c.address}</div></td><td className="td">{c.phone || '—'}</td><td className="td"><AddedBy c={c} /></td><td className="td"><Suki c={c} /></td><td className="td num">{peso(c.creditLimitCents)}</td><td className={`td num ${c.balanceCents > 0 ? 'font-medium text-red-600' : ''}`}>{peso(c.balanceCents)}</td>
              <td className="td text-right"><Link href={`/customers/${c.id}/statement`} className="btn-secondary btn-sm mr-1" title="Statement of account">SOA</Link><button className="btn-secondary btn-sm" onClick={() => setEdit(c)}>Edit</button></td></tr>))}</Table>
          <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={setPage} /></>)}</Async>
      </Card>
      {edit && <CustomerModal c={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); st.reload(); toast.ok('Customer saved'); }} />}
    </>
  );
}

function CustomerModal({ c, onClose, onSaved }: { c: any | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: c?.name ?? '', phone: c?.phone ?? '', address: c?.address ?? '', tin: c?.tin ?? '' });
  const [limit, setLimit] = useState<number | null>(c?.creditLimitCents ?? 0); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  async function save() {
    setBusy(true); setErr('');
    const body: any = { name: f.name, phone: f.phone, address: f.address, tin: f.tin, creditLimitCents: limit ?? 0 };
    try { if (c) await api(`customers/${c.id}`, { method: 'PATCH', body }); else await api('customers', { method: 'POST', body }); onSaved(); } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={c ? 'Edit customer' : 'New customer'} footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || f.name.trim().length < 2} onClick={save}>{busy && <Spinner />}Save</button></>}>
      <div className="space-y-3">
        <Field label="Name *"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Phone"><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Address"><input className="input" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
        <Field label="TIN"><input className="input" value={f.tin} onChange={(e) => setF({ ...f, tin: e.target.value })} /></Field>
        <Field label="Credit limit" hint="Maximum utang allowed. ₱0 = no credit."><MoneyInput value={limit} onChange={setLimit} /></Field>
        {err && <Notice tone="red">{err}</Notice>}
      </div>
    </Modal>
  );
}
