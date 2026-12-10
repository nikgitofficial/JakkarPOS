'use client';
import { Pcs, BoxPcs } from '@/components/Unit';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useApi } from '@/lib/api';
import { defaultRange, fmtDateTime, num } from '@/lib/format';
import { Async, Badge, Card, Empty, Loading, PageHeader, Table } from '@/components/ui';
import { DateRange } from '@/components/DateRange';
import { LocationHeading, LocationSelect, initialLocation, parseLocation, vanLabel } from '@/components/Location';
import { MOVE_TONE, useWarehouses } from '@/components/Warehouse';

export default function StockCardPage() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }

const TONE: Record<string, string> = { PICKLIST: 'blue', RETURN: 'violet', SALE: 'amber', VOID: 'green', ADJUSTMENT: 'gray' };

function Inner() {
  const sp = useSearchParams();
  const [range, setRange] = useState(defaultRange()); const [loc, setLoc] = useState(initialLocation(sp)); const [itemId, setItemId] = useState('');
  const users = useApi<any>('users', { pageSize: 200 });
  const warehouses = useWarehouses();
  const { userId, warehouseId } = parseLocation(loc);
  const path = userId ? `users/${userId}/stock-card` : warehouseId ? `warehouses/${warehouseId}/stock-card` : null;
  const sum = useApi<any>(path, range);
  const det = useApi<any>(itemId ? path : null, { ...range, itemId });
  return (
    <>
      <PageHeader title="Stock card" sub="Every IN and OUT of an item on a van or in a warehouse, with the date and time, the van, the warehouse, and how many are left after each movement.">
        {loc && <button className="btn-secondary" onClick={() => window.print()}>Print</button>}
      </PageHeader>
      <Card pad={false} className="no-print mb-5">
        <div className="flex flex-wrap items-center gap-2 p-3">
          <LocationSelect vans={users.data?.items ?? []} warehouses={warehouses.all} value={loc} onChange={(v) => { setLoc(v); setItemId(''); }} />
          <DateRange value={range} onChange={(r) => { setRange(r); }} />
        </div>
      </Card>
      {!loc && <Card><Empty title="Choose a van or warehouse" hint="Pick one to see the stock card of its items." /></Card>}
      {loc && !itemId && (
        <Async state={sum}>{(d) => (
          <Card className="print-area" pad={false}>
            <div className="p-4">
              <LocationHeading title="Stock card" van={d.van} warehouse={d.warehouse} asOf={d.asOf} />
              <div className="mt-1 text-sm text-ink-500">Movements from {d.range.from} to {d.range.to}</div>
            </div>
            {d.items.length === 0 ? <Empty title="No stock movement in this period" /> : (
              <Table head={['Item', userId ? 'Warehouse' : 'Last van', 'Last movement (date & time)', 'Opening', 'IN', 'OUT', 'Left (closing)', 'Movements', '']}>
                {d.items.map((r: any) => (
                  <tr key={r.itemId} className="hover:bg-ink-50">
                    <td className="td font-medium">{r.name}</td>
                    <td className="td">{userId ? (r.warehouse ? `🏬 ${r.warehouse.name}` : '—') : (r.lastVan ? `🚐 ${vanLabel(r.lastVan)}` : '—')}</td>
                    <td className="td whitespace-nowrap">{fmtDateTime(r.lastMovementAt)}</td>
                    <td className="td num"><Pcs>{num(r.openingPcs)}</Pcs></td>
                    <td className="td num text-emerald-700"><Pcs>+{num(r.inPcs)}</Pcs></td>
                    <td className="td num text-red-600"><Pcs>−{num(r.outPcs)}</Pcs></td>
                    <td className="td num font-semibold"><Pcs>{num(r.closingPcs)}</Pcs><div className="text-xs font-normal text-ink-500"><BoxPcs pcs={r.closingPcs} per={r.pcsPerBox} /></div></td>
                    <td className="td num">{r.movements}</td>
                    <td className="td text-right"><button className="btn-secondary btn-sm no-print" onClick={() => setItemId(r.itemId)}>Open card</button></td>
                  </tr>))}
              </Table>)}
          </Card>
        )}</Async>
      )}
      {loc && itemId && (
        <Async state={det}>{(d) => (
          <Card className="print-area" pad={false}>
            <div className="p-4">
              <LocationHeading title="Stock card" van={d.van} warehouse={d.warehouse} asOf={d.asOf} />
              <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div className="text-lg font-semibold">{d.item.name}</div>
                  <div className="text-sm text-ink-500">{d.range.from} to {d.range.to} · {d.item.pcsPerBox > 1 ? `${d.item.pcsPerBox} pcs / box` : 'per piece'} · quantities in pieces</div>
                </div>
                <button className="btn-secondary no-print" onClick={() => setItemId('')}>← All items</button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 px-4 pb-4 sm:grid-cols-4">
              <Tot l="Opening" v={num(d.openingPcs)} /><Tot l="Total IN" v={`+${num(d.totalIn)}`} t="text-emerald-700" /><Tot l="Total OUT" v={`−${num(d.totalOut)}`} t="text-red-600" /><Tot l="Left (closing)" v={<Pcs>{num(d.closingPcs)}</Pcs>} />
            </div>
            <Table head={['Date & time', 'Movement', 'Van', 'Warehouse', 'Reference', 'IN', 'OUT', 'Left']}>
              <tr className="bg-ink-50/60"><td className="td text-ink-500" colSpan={7}>Opening balance</td><td className="td num font-medium"><Pcs>{num(d.openingPcs)}</Pcs></td></tr>
              {d.entries.map((e: any) => {
                const van = userId ? d.van : e.van;
                const wh = userId ? e.warehouse : d.warehouse;
                return (
                  <tr key={e.id}>
                    <td className="td whitespace-nowrap">{fmtDateTime(e.at)}</td>
                    <td className="td"><Badge tone={(userId ? TONE : MOVE_TONE)[e.reason] ?? 'gray'}>{e.label}</Badge></td>
                    <td className="td">{van ? vanLabel(van) : '—'}</td>
                    <td className="td">{wh ? wh.name : '—'}{e.otherWarehouse && <div className="text-xs text-ink-500">{e.reason === 'TRANSFER_OUT' ? 'to' : 'from'} {e.otherWarehouse.name}</div>}</td>
                    <td className="td text-ink-600">{e.reference ?? '—'}</td>
                    <td className="td num text-emerald-700">{e.inPcs ? <Pcs>+{num(e.inPcs)}</Pcs> : ''}</td>
                    <td className="td num text-red-600">{e.outPcs ? <Pcs>−{num(e.outPcs)}</Pcs> : ''}</td>
                    <td className="td num font-semibold"><Pcs>{num(e.balancePcs)}</Pcs></td>
                  </tr>);
              })}
              {d.entries.length === 0 && <tr><td className="td text-ink-500" colSpan={8}>No movement in this period.</td></tr>}
            </Table>
          </Card>
        )}</Async>
      )}
    </>
  );
}
const Tot = ({ l, v, t = '' }: { l: string; v: React.ReactNode; t?: string }) => <div className="rounded-lg border border-ink-200 px-3 py-2"><div className="label !mb-0">{l}</div><div className={`text-base font-semibold tabular-nums ${t}`}>{v}</div></div>;
