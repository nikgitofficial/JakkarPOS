'use client';
import { Pcs, BoxPcs } from '@/components/Unit';
import { useState } from 'react';
import { download, useApi } from '@/lib/api';
import { defaultRange, num, peso, PAY_LABEL } from '@/lib/format';
import { Async, Card, Notice, PageHeader, Spinner, Stat, Table, Empty, useToast } from '@/components/ui';
import { DateRange } from '@/components/DateRange';

const TABS = [['sales', 'Sales summary'], ['inventory', 'Van inventory'], ['bir', 'BIR / VAT summary']] as const;

export default function Reports() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('sales'); const [range, setRange] = useState(defaultRange());
  return (
    <>
      <PageHeader title="Reports"><DateRange value={range} onChange={setRange} /></PageHeader>
      <div className="no-print mb-4 flex gap-1 border-b border-ink-200">{TABS.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === k ? 'border-brand-600 text-brand-700' : 'border-transparent text-ink-500 hover:text-ink-800'}`}>{l}</button>)}</div>
      {tab === 'sales' && <SalesTab range={range} />}{tab === 'inventory' && <InvTab range={range} />}{tab === 'bir' && <BirTab range={range} />}
    </>
  );
}

function CsvBtn({ path, query }: { path: string; query: any }) {
  const [b, setB] = useState(false); const t = useToast();
  return <button className="btn-secondary" disabled={b} onClick={async () => { setB(true); try { await download(path, { ...query, format: 'csv' }); } catch (e: any) { t.err(e.message); } finally { setB(false); } }}>{b && <Spinner />}Download CSV</button>;
}

function SalesTab({ range }: { range: any }) {
  const st = useApi<any>('reports/sales', range);
  return <Async state={st}>{(d) => (
    <div className="space-y-5">
      <div className="flex justify-end"><CsvBtn path="reports/sales" query={range} /></div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Net sales" value={peso(d.totals.totalCents)} /><Stat label="Invoices" value={num(d.totals.count)} /><Stat label="Discounts" value={peso(d.totals.discountCents)} /><Stat label="Gross profit (est.)" value={peso(d.totals.totalCents - d.totals.costCents)} sub="Sales − cost of goods" /></div>
      <Card title="By payment method" pad={false}>{d.byPayment.length ? <Table head={['Method', 'Payments', 'Amount']}>{d.byPayment.map((p: any) => <tr key={p.method}><td className="td">{PAY_LABEL[p.method] ?? p.method}</td><td className="td num">{p.count}</td><td className="td num">{peso(p.totalCents)}</td></tr>)}</Table> : <Empty title="No payments" />}</Card>
      <Card title="Sales by product" pad={false}>{d.byProduct.length ? <Table head={['Product', 'Qty', 'Sales', 'Cost', 'Profit']}>{d.byProduct.map((p: any) => <tr key={p.itemId}><td className="td">{p.name}</td><td className="td num"><BoxPcs pcs={p.qtyPcs} per={p.pcsPerBox ?? Math.max(1, (p.qtyPcs - p.loosePcs) / (p.boxes || 1))} /> <span className="text-xs text-ink-400">({num(p.qtyPcs)})</span></td><td className="td num">{peso(p.salesCents)}</td><td className="td num">{peso(p.costCents)}</td><td className="td num">{peso(p.salesCents - p.costCents)}</td></tr>)}</Table> : <Empty title="No sales in this period" />}</Card>
    </div>)}</Async>;
}

function InvTab({ range }: { range: any }) {
  const [userId, setUserId] = useState('');
  const users = useApi<any>('users', { pageSize: 200 });
  const st = useApi<any>('reports/inventory', { ...range, userId });
  const van = new Map<string, any>((users.data?.items ?? []).map((u: any) => [u.id, u]));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><select className="input !w-auto" value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">All vans</option>{(users.data?.items ?? []).map((u: any) => <option key={u.id} value={u.id}>{u.van.vanNumber} · {u.van.salesmanName}</option>)}</select><CsvBtn path="reports/inventory" query={{ ...range, userId }} /></div>
      <Notice>Beginning + Loaded − Returned − Sold ± Adjustments = Ending. All quantities in pieces.</Notice>
      <Async state={st}>{(d) => (
        <Card pad={false}>{d.items.length ? (
          <Table head={['Van', 'Product', 'Pcs/box', 'Beginning', 'Loaded', 'Returned', 'Sold', 'Adj.', 'Ending', 'Ending value']}>
            {d.items.map((r: any) => { const v = van.get(r.userId); return <tr key={r.userId + r.itemId}><td className="td">{v?.van.vanNumber ?? '—'}</td><td className="td">{r.name}</td><td className="td num">{r.pcsPerBox}</td>{[r.beginning, r.loaded, r.returned, r.sold, r.adjustments, r.ending].map((x: number, i: number) => <td key={i} className="td num"><Pcs>{num(x)}</Pcs></td>)}<td className="td num">{peso(r.ending * r.priceCents)}</td></tr>; })}
            <tr className="bg-ink-50 font-semibold"><td className="td" colSpan={3}>Total</td>{[d.totals.beginning, d.totals.loaded, d.totals.returned, d.totals.sold, d.totals.adjustments, d.totals.ending].map((x: number, i: number) => <td key={i} className="td num"><Pcs>{num(x)}</Pcs></td>)}<td className="td num">{peso(d.totals.endingValueCents)}</td></tr>
          </Table>) : <Empty title="No inventory movement in this period" />}</Card>)}</Async>
    </div>
  );
}

function BirTab({ range }: { range: any }) {
  const st = useApi<any>('reports/bir', range);
  return (
    <div className="space-y-4">
      <Notice tone="amber">Summary to help prepare your VAT (2550Q) / percentage tax (2551Q) returns — not tax advice; confirm with your accountant/BIR.</Notice>
      <Async state={st}>{(b) => {
        const vat = b.taxType === 'VAT';
        const lines: [string, number, boolean?][] = vat
          ? [['VATable sales (VAT-exclusive)', b.vatableSalesCents], ['Output VAT', b.outputVatCents, true], ['VAT-exempt sales', b.vatExemptSalesCents], ['Zero-rated sales', b.zeroRatedSalesCents], ['SC/PWD discounts given', b.scPwdDiscountCents]]
          : [['Non-VAT sales (net of SC/PWD discounts)', b.nonVatSalesCents], ['SC/PWD discounts given', b.scPwdDiscountCents], ['Percentage tax base', b.percentageTaxBaseCents], [`Percentage tax due @ ${b.percentageTaxRateBps / 100}%`, b.percentageTaxDueCents, true]];
        return (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2"><div className="text-sm text-ink-600">{b.registeredName || 'No registered name set'} · TIN {b.tin || '—'} · <b>{vat ? 'VAT-registered' : 'Non-VAT'}</b></div><CsvBtn path="reports/bir" query={range} /></div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Total sales" value={peso(b.totalSalesCents)} /><Stat label={vat ? 'Output VAT' : 'Percentage tax due'} value={peso(vat ? b.outputVatCents : b.percentageTaxDueCents)} /><Stat label="Voided invoices" value={num(b.voidedCount)} /></div>
            <Card pad={false}><Table head={['Line', 'Amount']}>{lines.map(([l, v, bold]) => <tr key={l} className={bold ? 'font-semibold' : ''}><td className="td">{l}</td><td className="td num">{peso(v)}</td></tr>)}</Table></Card>
            {!vat && <Notice>You are set as NON_VAT, so no VAT is charged. Percentage tax = {b.percentageTaxRateBps / 100}% of gross receipts (after SC/PWD discounts). Change this in BIR / Tax settings.</Notice>}
          </>); }}</Async>
    </div>
  );
}
