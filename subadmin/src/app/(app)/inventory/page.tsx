'use client';
import { Pcs, BoxPcs } from '@/components/Unit';
import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { num, peso } from '@/lib/format';
import { Async, Badge, Card, Empty, PageHeader, Stat, Table, useDebounced } from '@/components/ui';

/** Every item: stock in each warehouse, out on the vans, and the total. */
export default function Inventory() {
  const [search, setSearch] = useState(''); const s = useDebounced(search);
  const [hideZero, setHideZero] = useState(false);
  const st = useApi<any>('warehouses/overview', { search: s });
  return (
    <>
      <PageHeader title="Inventory" sub="Stock of every item per warehouse and on the vans.">
        <Link href="/inventory/movements" className="btn-secondary">Movements</Link>
        <Link href="/inventory/transfer" className="btn-secondary">Transfer</Link>
        <Link href="/items" className="btn-secondary">+ New item</Link>
        <Link href="/inventory/receive" className="btn-primary">+ Receive stock</Link>
      </PageHeader>
      <Async state={st}>{(d) => {
        // a warehouse gets a column if it is active or still holds stock
        const cols = d.warehouses.filter((w: any) => w.isActive || d.items.some((i: any) => i.byWarehouse[w.id]));
        const items = hideZero ? d.items.filter((i: any) => i.totalPcs !== 0) : d.items;
        return (
          <>
            <div className="mb-5 grid gap-3 sm:grid-cols-3">
              <Stat label="In warehouses" value={<Pcs>{num(d.totals.inWarehousesPcs)}</Pcs>} sub={`${cols.length} warehouse(s)`} />
              <Stat label="Out on vans" value={<Pcs>{num(d.totals.onVansPcs)}</Pcs>} />
              <Stat label="Total value (cost)" value={peso(d.totals.costValueCents)} />
            </div>
            <Card pad={false}>
              <div className="flex flex-wrap items-center gap-3 border-b border-ink-100 p-3">
                <input className="input max-w-xs" placeholder="Search name, SKU, barcode, category" value={search} onChange={(e) => setSearch(e.target.value)} />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} />Hide items with no stock</label>
              </div>
              {items.length === 0 ? <Empty title="No items" hint="Create items on the Items page, then receive stock into a warehouse." /> : (
                <Table head={['Item', ...cols.map((w: any) => <Link key={w.id} href={`/warehouses/${w.id}`} className="hover:underline">{w.code || w.name}</Link>), 'On vans', 'Total', 'Value (cost)']}>
                  {items.map((i: any) => (
                    <tr key={i.itemId} className={i.isActive ? '' : 'opacity-60'}>
                      <td className="td font-medium">{i.name}{i.low && <span className="ml-2"><Badge tone="red">Low</Badge></span>}<div className="text-xs font-normal text-ink-500">{i.sku ?? ''}{i.pcsPerBox > 1 ? ` · ${i.pcsPerBox}/box` : ''}</div></td>
                      {cols.map((w: any) => <td key={w.id} className="td num">{i.byWarehouse[w.id] ? <Pcs>{num(i.byWarehouse[w.id])}</Pcs> : <span className="text-ink-300">0</span>}</td>)}
                      <td className="td num">{i.onVansPcs ? <Pcs>{num(i.onVansPcs)}</Pcs> : <span className="text-ink-300">0</span>}</td>
                      <td className="td num font-semibold"><Pcs>{num(i.totalPcs)}</Pcs><div className="text-xs font-normal text-ink-500"><BoxPcs pcs={i.totalPcs} per={i.pcsPerBox} /></div></td>
                      <td className="td num">{peso(i.totalPcs * i.costCents)}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          </>
        );
      }}</Async>
    </>
  );
}
