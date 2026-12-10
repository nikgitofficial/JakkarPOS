'use client';
import { Pcs, Boxes } from '@/components/Unit';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useApi } from '@/lib/api';
import { fmtDateTime, num, peso } from '@/lib/format';
import { Async, Card, Notice, PageHeader, Table } from '@/components/ui';

export default function ReceiptDetail() {
  const { id } = useParams<{ id: string }>();
  const st = useApi<any>(`stock-receipts/${id}`);
  return (
    <Async state={st}>{(r) => (
      <>
        <PageHeader title={r.number} sub={`Received into ${r.warehouse.name}`}>
          <Link href="/inventory/receipts" className="btn-secondary">← All receipts</Link>
          <Link href={`/warehouses/${r.warehouse.id}`} className="btn-secondary">Open warehouse</Link>
          <Link href={`/inventory/receive?warehouseId=${r.warehouse.id}`} className="btn-secondary">Receive more</Link>
          <button className="btn-secondary" onClick={() => window.print()}>Print</button>
        </PageHeader>
        <div className="no-print mb-4"><Notice tone="green">The stock below was added to <b>{r.warehouse.name}</b>. It can now be loaded onto vans with a picklist.</Notice></div>
        <Card className="print-area">
          <div className="mb-4 flex flex-wrap justify-between gap-4">
            <div><div className="text-xs uppercase tracking-wide text-ink-500">Stock receipt</div><div className="text-2xl font-semibold">{r.number}</div></div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-ink-500">Warehouse</dt><dd>{r.warehouse.name}</dd>
              <dt className="text-ink-500">Supplier</dt><dd>{r.supplier || '—'}</dd>
              <dt className="text-ink-500">DR / PO no.</dt><dd>{r.reference || '—'}</dd>
              <dt className="text-ink-500">Received</dt><dd>{fmtDateTime(r.createdAt)}</dd>
              <dt className="text-ink-500">By</dt><dd>{r.by ?? '—'}</dd>
            </dl>
          </div>
          {r.note && <p className="mb-3 text-sm"><b>Note:</b> {r.note}</p>}
          <Table head={['Item', 'SKU', 'Pcs/box', 'Boxes', 'Pcs', 'Total pcs', 'Cost / pc', 'Amount']}>
            {r.lines.map((l: any) => (
              <tr key={l.itemId}><td className="td">{l.name}</td><td className="td text-ink-500">{l.sku ?? '—'}</td><td className="td num">{l.pcsPerBox}</td><td className="td num"><Boxes>{l.boxes}</Boxes></td><td className="td num"><Pcs>{l.pcs}</Pcs></td><td className="td num font-medium"><Pcs>{num(l.qtyPcs)}</Pcs></td><td className="td num">{l.unitCostCents != null ? peso(l.unitCostCents) : '—'}</td><td className="td num">{l.unitCostCents != null ? peso(l.unitCostCents * l.qtyPcs) : '—'}</td></tr>
            ))}
            <tr className="font-semibold"><td className="td" colSpan={5}>Total</td><td className="td num"><Pcs>{num(r.totalPcs)}</Pcs></td><td /><td className="td num">{r.costCents ? peso(r.costCents) : '—'}</td></tr>
          </Table>
          <div className="mt-10 grid grid-cols-2 gap-10 text-sm text-ink-500"><div className="border-t border-ink-400 pt-1">Delivered by</div><div className="border-t border-ink-400 pt-1">Received by (warehouse)</div></div>
        </Card>
      </>
    )}</Async>
  );
}
