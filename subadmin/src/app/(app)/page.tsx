'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { defaultRange, num, peso, PAY_LABEL, boxesPcs } from '@/lib/format';
import { Async, Card, PageHeader, Stat, Table, Empty } from '@/components/ui';
import { DateRange } from '@/components/DateRange';
import { BarChart, HBars } from '@/components/BarChart';

export default function Dashboard() {
  const [range, setRange] = useState(defaultRange());
  const st = useApi<any>('dashboard', range);
  return (
    <>
      <PageHeader title="Dashboard" sub={`${range.from} to ${range.to} (Philippine time)`}><DateRange value={range} onChange={setRange} /></PageHeader>
      <Async state={st}>{(d) => (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Total sales" value={peso(d.sales.totalCents)} />
            <Stat label="Invoices" value={num(d.sales.count)} />
            <Stat label="Average sale" value={peso(d.sales.avgSaleCents)} />
            <Stat label="Voided" value={num(d.sales.voidedCount)} sub={peso(d.sales.voidedCents)} tone={d.sales.voidedCount ? 'red' : undefined} />
          </div>
          <div className="grid gap-5 lg:grid-cols-3">
            <Card title="Sales by day" className="lg:col-span-2">
              {d.byDay.length ? <BarChart data={d.byDay.map((x: any) => ({ label: x.day, value: x.totalCents, sub: `${x.count} invoices` }))} /> : <Empty title="No sales in this period" />}
            </Card>
            <Card title="Vans">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div><div className="text-2xl font-semibold">{d.vans.total}</div><div className="text-xs text-ink-500">Total</div></div>
                <div><div className="text-2xl font-semibold text-emerald-600">{d.vans.approved}</div><div className="text-xs text-ink-500">Approved</div></div>
                <div><div className="text-2xl font-semibold text-amber-600">{d.vans.pendingApproval}</div><div className="text-xs text-ink-500">Pending approval</div></div>
              </div>
              {d.lowStockLines > 0 && <div className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{d.lowStockLines} low-stock line{d.lowStockLines > 1 ? 's' : ''} across your vans</div>}
              <Link href="/users" className="link mt-4 block text-sm">Manage vans →</Link>
            </Card>
          </div>
          <div className="grid gap-5 lg:grid-cols-3">
            <Card title="Sales by van">{d.byVan.length ? <HBars rows={d.byVan.map((v: any) => ({ label: `${v.vanNumber ?? '—'} · ${v.salesman}`, value: v.totalCents, right: `${peso(v.totalCents)} (${v.count})` }))} /> : <Empty title="No van sales" />}</Card>
            <Card title="Top products">{d.topProducts.length ? <HBars rows={d.topProducts.map((p: any) => ({ label: p.name, value: p.salesCents, right: `${peso(p.salesCents)} · ${num(p.qtyPcs)} pcs` }))} /> : <Empty title="No products sold" />}</Card>
            <Card title="By payment">{d.byPayment.length ? <HBars rows={d.byPayment.map((p: any) => ({ label: PAY_LABEL[p.method] ?? p.method, value: p.totalCents, right: `${peso(p.totalCents)}` }))} /> : <Empty title="No payments" />}</Card>
          </div>
          <Card title="Van inventory (pcs)" pad={false}>
            <Table head={['Beginning', 'Loaded', 'Returned', 'Sold', 'Adjustments', 'Ending', 'Ending value']}>
              <tr>{(['beginning', 'loaded', 'returned', 'sold', 'adjustments', 'ending'] as const).map((k) => <td key={k} className="td num">{num(d.inventory[k])}</td>)}<td className="td num">{peso(d.inventory.endingValueCents)}</td></tr>
            </Table>
          </Card>
        </div>
      )}</Async>
    </>
  );
}
