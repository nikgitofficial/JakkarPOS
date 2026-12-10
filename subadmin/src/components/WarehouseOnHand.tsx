'use client';
import Link from 'next/link';
import { useApi } from '@/lib/api';
import { fmtDateTime, num, peso } from '@/lib/format';
import { LocationHeading, vanLabel } from './Location';
import { BoxPcs, Pcs } from './Unit';
import { Async, Badge, Card, Empty, Stat, Table } from './ui';

/** Stock on hand of one warehouse, with the date and time of the last movement and the van involved. */
export function WarehouseOnHand({ warehouseId }: { warehouseId: string }) {
  const st = useApi<any>(`warehouses/${warehouseId}/stock`);
  return (
    <Async state={st}>{(d) => (
      <div className="space-y-5">
        <div className="no-print grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Stat label="Products in warehouse" value={num(d.items.filter((i: any) => i.qtyPcs > 0).length)} />
          <Stat label="Total pieces" value={<Pcs>{num(d.totalPcs)}</Pcs>} />
          <Stat label="Stock value" value={peso(d.costValueCents)} sub={`at cost · ${peso(d.priceValueCents)} at selling price`} />
        </div>
        <Card className="print-area" pad={false}>
          <div className="p-4"><LocationHeading title="Stock on hand" warehouse={d.warehouse} asOf={d.asOf} /></div>
          {d.items.length === 0 ? <Empty title="This warehouse is empty" hint="Receive stock to put items in it." /> : (
            <Table head={['Item', 'On hand', 'Pcs', 'Last van', 'Last movement (date & time)', 'Last physical count', 'Value (cost)', '']}>
              {d.items.map((i: any) => (
                <tr key={i.itemId} className="hover:bg-ink-50">
                  <td className="td font-medium">{i.name}<div className="text-xs font-normal text-ink-500">{[i.sku, i.pcsPerBox > 1 ? `${i.pcsPerBox} pcs / box` : 'per piece'].filter(Boolean).join(' · ')}</div></td>
                  <td className="td"><BoxPcs pcs={i.qtyPcs} per={i.pcsPerBox} /></td>
                  <td className="td num font-semibold"><Pcs>{num(i.qtyPcs)}</Pcs></td>
                  <td className="td">{i.lastVan ? `🚐 ${vanLabel(i.lastVan)}` : '—'}</td>
                  <td className="td whitespace-nowrap">{fmtDateTime(i.lastMovementAt)}</td>
                  <td className="td">{i.lastCountedAt ? <><Pcs>{num(i.lastCountedPcs)}</Pcs><div className="text-xs text-ink-500">{fmtDateTime(i.lastCountedAt)}</div></> : <span className="text-ink-400">never counted</span>}</td>
                  <td className="td num">{peso(i.qtyPcs * i.costCents)}</td>
                  <td className="td">{i.qtyPcs <= 0 ? <Badge tone="red">Out of stock</Badge> : i.low ? <Badge tone="amber">Low</Badge> : null}</td>
                </tr>))}
            </Table>)}
          <div className="no-print flex gap-2 border-t border-ink-100 p-3">
            <Link href={`/warehouses/${warehouseId}/count`} className="btn-primary">Count stock now</Link>
            <Link href={`/warehouses/${warehouseId}`} className="btn-secondary">Open warehouse</Link>
          </div>
        </Card>
      </div>
    )}</Async>
  );
}
