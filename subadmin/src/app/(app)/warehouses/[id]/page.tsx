'use client';
import { Pcs, BoxPcs } from '@/components/Unit';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { defaultRange, fmtDateTime, num, peso } from '@/lib/format';
import { Async, Badge, Card, Drawer, Empty, PageHeader, Stat, Table, useDebounced, useToast } from '@/components/ui';
import { DateRange } from '@/components/DateRange';
import { WarehouseModal } from '@/components/WarehouseModal';
import { MOVE_TONE } from '@/components/Warehouse';

export default function WarehouseDetail() {
  const { id } = useParams<{ id: string }>();
  const [search, setSearch] = useState(''); const s = useDebounced(search);
  const st = useApi<any>(`warehouses/${id}/stock`, { search: s });
  const [card, setCard] = useState<any>(null); const [edit, setEdit] = useState(false); const toast = useToast();
  return (
    <Async state={st}>{(d) => {
      const w = d.warehouse;
      return (
        <>
          <PageHeader title={w.name} sub={<span className="inline-flex flex-wrap items-center gap-2">{w.code && <span>{w.code}</span>}{w.isDefault && <Badge tone="blue">Default</Badge>}{!w.isActive && <Badge>Inactive</Badge>}{w.address && <span>· {w.address}</span>}</span>}>
            <Link href="/warehouses" className="btn-secondary">← Warehouses</Link>
            <button className="btn-secondary" onClick={() => setEdit(true)}>Edit</button>
            <Link href={`/inventory/movements?warehouseId=${id}`} className="btn-secondary">Movements</Link>
            <Link href={`/warehouses/${id}/count`} className="btn-secondary">Count stock</Link>
            <Link href={`/inventory/transfer?from=${id}`} className="btn-secondary">Transfer</Link>
            {w.isActive && <Link href={`/inventory/receive?warehouseId=${id}`} className="btn-primary">+ Receive stock</Link>}
          </PageHeader>
          <div className="mb-5 grid gap-3 sm:grid-cols-3">
            <Stat label="Items in stock" value={num(d.items.filter((i: any) => i.qtyPcs > 0).length)} />
            <Stat label="Total pieces" value={<Pcs>{num(d.totalPcs)}</Pcs>} />
            <Stat label="Value" value={peso(d.costValueCents)} sub={`at cost · ${peso(d.priceValueCents)} at selling price`} />
          </div>
          <Card pad={false}>
            <div className="border-b border-ink-100 p-3"><input className="input max-w-xs" placeholder="Search name, SKU, barcode, category" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            {d.items.length === 0 ? <Empty title={s ? 'No matching items' : 'This warehouse is empty'} hint={s ? undefined : 'Receive stock to put items in it.'}>{!s && w.isActive && <Link href={`/inventory/receive?warehouseId=${id}`} className="btn-primary">+ Receive stock</Link>}</Empty> : (
              <Table head={['Item', 'SKU', 'On hand', 'Boxes + pcs', 'Value (cost)', 'Last count', '']}>
                {d.items.map((i: any) => (
                  <tr key={i.itemId} className={i.qtyPcs === 0 ? 'text-ink-400' : ''}>
                    <td className="td font-medium">{i.name}{i.low && <span className="ml-2"><Badge tone="red">Low</Badge></span>}{!i.isActive && <span className="ml-2"><Badge>Inactive item</Badge></span>}</td>
                    <td className="td text-ink-500">{i.sku || '—'}</td>
                    <td className="td num font-semibold"><Pcs>{num(i.qtyPcs)}</Pcs></td>
                    <td className="td num"><BoxPcs pcs={i.qtyPcs} per={i.pcsPerBox} /></td>
                    <td className="td num">{peso(i.qtyPcs * i.costCents)}</td>
                    <td className="td text-ink-500">{i.lastCountedAt ? `${num(i.lastCountedPcs)} · ${fmtDateTime(i.lastCountedAt)}` : '—'}</td>
                    <td className="td text-right"><button className="btn-secondary btn-sm" onClick={() => setCard(i)}>Stock card</button></td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          {card && <StockCardDrawer warehouseId={id} item={card} onClose={() => setCard(null)} />}
          {edit && <WarehouseModal w={w} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); st.reload(); toast.ok('Warehouse saved'); }} />}
        </>
      );
    }}</Async>
  );
}

function StockCardDrawer({ warehouseId, item, onClose }: { warehouseId: string; item: any; onClose: () => void }) {
  const [range, setRange] = useState(defaultRange());
  const st = useApi<any>(`warehouses/${warehouseId}/stock-card`, { ...range, itemId: item.itemId });
  return (
    <Drawer open onClose={onClose} title={`Stock card · ${item.name}`}>
      <div className="mb-3"><DateRange value={range} onChange={setRange} /></div>
      <Async state={st}>{(d) => (
        <>
          <div className="mb-3 grid grid-cols-4 gap-2 text-center text-sm">
            {[['Opening', d.openingPcs], ['In', d.totalIn], ['Out', d.totalOut], ['Closing', d.closingPcs]].map(([l, v]) => <div key={l} className="rounded-lg border border-ink-200 px-2 py-1.5"><div className="label !mb-0">{l}</div><b className="tabular-nums"><Pcs>{num(v as number)}</Pcs></b></div>)}
          </div>
          <div className="-mx-5"><Table head={['When', 'Movement', 'Van / other', 'Ref', 'In', 'Out', 'Left']}>
            {d.entries.map((e: any) => (
              <tr key={e.id}>
                <td className="td whitespace-nowrap text-xs">{fmtDateTime(e.at)}</td>
                <td className="td"><Badge tone={MOVE_TONE[e.reason]}>{e.label}</Badge></td>
                <td className="td text-xs">{e.van ? `${e.van.vanNumber ?? ''} · ${e.van.salesman ?? ''}` : e.otherWarehouse ? `${e.reason === 'TRANSFER_OUT' ? 'to' : 'from'} ${e.otherWarehouse.name}` : '—'}</td>
                <td className="td text-xs text-ink-600">{e.reference ?? '—'}</td>
                <td className="td num text-emerald-700">{e.inPcs ? <Pcs>+{num(e.inPcs)}</Pcs> : ''}</td>
                <td className="td num text-red-600">{e.outPcs ? <Pcs>−{num(e.outPcs)}</Pcs> : ''}</td>
                <td className="td num font-semibold"><Pcs>{num(e.balancePcs)}</Pcs></td>
              </tr>
            ))}
            {d.entries.length === 0 && <tr><td className="td text-ink-500" colSpan={7}>No movement in this period.</td></tr>}
          </Table></div>
        </>
      )}</Async>
    </Drawer>
  );
}
