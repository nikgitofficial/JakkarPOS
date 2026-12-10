'use client';
import { Pcs } from '@/components/Unit';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { fetchAll, useApi } from '@/lib/api';
import { defaultRange, fmtDateTime, num } from '@/lib/format';
import { Async, Badge, Card, Empty, Loading, PageHeader, Pagination, Table } from '@/components/ui';
import { DateRange } from '@/components/DateRange';
import { MOVE_LABEL, MOVE_TONE, WarehouseSelect, refHref, useWarehouses } from '@/components/Warehouse';

export default function MovementsPage() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }

/** The warehouse ledger: received, loaded to which van, unloaded from which van, transfers and counts. */
function Inner() {
  const sp = useSearchParams();
  const whs = useWarehouses();
  const users = useApi<any>('users', { pageSize: 200 });
  const [items, setItems] = useState<any[]>([]);
  useEffect(() => { fetchAll('items', { active: 'all' }).then(setItems).catch(() => {}); }, []);
  const [range, setRange] = useState(defaultRange()); const [page, setPage] = useState(1);
  const [warehouseId, setWarehouseId] = useState(sp.get('warehouseId') ?? ''); const [itemId, setItemId] = useState(sp.get('itemId') ?? '');
  const [vanUserId, setVanUserId] = useState(sp.get('vanUserId') ?? ''); const [reason, setReason] = useState('');
  const st = useApi<any>('warehouse-movements', { ...range, page, pageSize: 50, warehouseId, itemId, vanUserId, reason });
  const f = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };
  return (
    <>
      <PageHeader title="Warehouse movements" sub="Every IN and OUT of every warehouse: what was received, which van it was loaded to, which van it came back from." />
      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <DateRange value={range} onChange={f(setRange)} />
          <WarehouseSelect list={whs.all} value={warehouseId} onChange={f(setWarehouseId)} placeholder="All warehouses" className="!w-auto" />
          <select className="input !w-auto" value={vanUserId} onChange={(e) => f(setVanUserId)(e.target.value)}><option value="">All vans</option>{(users.data?.items ?? []).map((u: any) => <option key={u.id} value={u.id}>{u.van.vanNumber} · {u.van.salesmanName}</option>)}</select>
          <select className="input !w-auto max-w-[14rem]" value={itemId} onChange={(e) => f(setItemId)(e.target.value)}><option value="">All items</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
          <select className="input !w-auto" value={reason} onChange={(e) => f(setReason)(e.target.value)}><option value="">Any movement</option>{Object.entries(MOVE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
        <Async state={st}>{(d) => d.items.length === 0 ? <Empty title="No warehouse movement in this period" /> : (
          <>
            <div className="flex gap-6 border-b border-ink-100 px-4 py-2 text-sm">
              <span>IN <b className="tabular-nums text-emerald-700"><Pcs>+{num(d.inPcs)}</Pcs></b></span><span>OUT <b className="tabular-nums text-red-600"><Pcs>−{num(d.outPcs)}</Pcs></b></span><span className="text-ink-500">pcs, all pages</span>
            </div>
            <Table head={['Date & time', 'Warehouse', 'Movement', 'Item', 'IN', 'OUT', 'Van / from / to', 'Reference', 'By']}>
              {d.items.map((m: any) => {
                const href = refHref(m);
                return (
                  <tr key={m.id}>
                    <td className="td whitespace-nowrap">{fmtDateTime(m.at)}</td>
                    <td className="td"><Link className="link" href={`/warehouses/${m.warehouse.id}`}>{m.warehouse.name}</Link></td>
                    <td className="td"><Badge tone={MOVE_TONE[m.reason]}>{m.label}</Badge></td>
                    <td className="td">{m.item.name}</td>
                    <td className="td num text-emerald-700">{m.inPcs ? <Pcs>+{num(m.inPcs)}</Pcs> : ''}</td>
                    <td className="td num text-red-600">{m.outPcs ? <Pcs>−{num(m.outPcs)}</Pcs> : ''}</td>
                    <td className="td">{m.van ? <Link className="link" href={`/stock-card?userId=${m.van.userId}`}>🚐 {m.van.vanNumber ?? '—'} · {m.van.salesman ?? ''}</Link> : m.otherWarehouse ? <span>{m.reason === 'TRANSFER_OUT' ? 'to' : 'from'} {m.otherWarehouse.name}</span> : '—'}</td>
                    <td className="td">{href ? <Link className="link" href={href}>{m.reference}</Link> : (m.reference ?? '—')}{m.note && <div className="max-w-[16rem] truncate text-xs text-ink-500" title={m.note}>{m.note}</div>}</td>
                    <td className="td text-ink-500">{m.by ?? '—'}</td>
                  </tr>
                );
              })}
            </Table>
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={setPage} />
          </>
        )}</Async>
      </Card>
    </>
  );
}
