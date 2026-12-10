'use client';
import { Pcs } from '@/components/Unit';
import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { defaultRange, fmtDateTime, num, peso } from '@/lib/format';
import { Async, Card, Empty, PageHeader, Pagination, Table } from '@/components/ui';
import { DateRange } from '@/components/DateRange';
import { WarehouseSelect, useWarehouses } from '@/components/Warehouse';

export default function Receipts() {
  const whs = useWarehouses();
  const [range, setRange] = useState(defaultRange()); const [page, setPage] = useState(1); const [warehouseId, setWarehouseId] = useState('');
  const st = useApi<any>('stock-receipts', { ...range, page, pageSize: 25, warehouseId });
  return (
    <>
      <PageHeader title="Stock receipts" sub="Every delivery received into a warehouse."><Link href="/inventory/receive" className="btn-primary">+ Receive stock</Link></PageHeader>
      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <DateRange value={range} onChange={(r) => { setRange(r); setPage(1); }} />
          <WarehouseSelect list={whs.all} value={warehouseId} onChange={(v) => { setWarehouseId(v); setPage(1); }} placeholder="All warehouses" className="!w-auto" />
        </div>
        <Async state={st}>{(d) => d.items.length === 0 ? <Empty title="No stock received in this period" /> : (
          <>
            <Table head={['Number', 'Warehouse', 'Supplier', 'DR / PO', 'Lines', 'Total pcs', 'Cost', 'Received', 'By']}>
              {d.items.map((r: any) => (
                <tr key={r.id} className="hover:bg-ink-50">
                  <td className="td"><Link className="link" href={`/inventory/receipts/${r.id}`}>{r.number}</Link></td>
                  <td className="td">{r.warehouse.name}</td><td className="td">{r.supplier || '—'}</td><td className="td">{r.reference || '—'}</td>
                  <td className="td num">{r.lineCount}</td><td className="td num font-medium"><Pcs>{num(r.totalPcs)}</Pcs></td><td className="td num">{r.costCents ? peso(r.costCents) : '—'}</td>
                  <td className="td text-ink-500">{fmtDateTime(r.createdAt)}</td><td className="td text-ink-500">{r.by ?? '—'}</td>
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
