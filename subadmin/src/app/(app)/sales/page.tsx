'use client';
import { Unit } from '@/components/Unit';
import { useState } from 'react';
import { api, download, useApi } from '@/lib/api';
import { defaultRange, fmtDateTime, peso, PAY_LABEL } from '@/lib/format';
import { Async, Card, Drawer, Empty, Field, Loading, Notice, PageHeader, Pagination, Spinner, StatusBadge, Table, useDebounced, useToast, ErrorBox } from '@/components/ui';
import { DateRange } from '@/components/DateRange';

export default function Sales() {
  const [range, setRange] = useState(defaultRange()); const [page, setPage] = useState(1); const [userId, setUserId] = useState(''); const [status, setStatus] = useState(''); const [search, setSearch] = useState('');
  const s = useDebounced(search); const toast = useToast();
  const users = useApi<any>('users', { pageSize: 200 });
  const q = { ...range, userId, status, search: s };
  const st = useApi<any>('sales', { ...q, page, pageSize: 25 });
  const [sel, setSel] = useState<string | null>(null); const [exp, setExp] = useState(false);
  async function csv() { setExp(true); try { await download('sales', { ...q, format: 'csv' }); } catch (e: any) { toast.err(e.message); } finally { setExp(false); } }
  const reset = () => setPage(1);
  return (
    <>
      <PageHeader title="Sales" sub="Sales invoices from all your vans."><button className="btn-secondary" onClick={csv} disabled={exp}>{exp && <Spinner />}Export CSV</button></PageHeader>
      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <DateRange value={range} onChange={(r) => { setRange(r); reset(); }} />
          <select className="input !w-auto" value={userId} onChange={(e) => { setUserId(e.target.value); reset(); }}><option value="">All vans</option>{(users.data?.items ?? []).map((u: any) => <option key={u.id} value={u.id}>{u.van.vanNumber} · {u.van.salesmanName}</option>)}</select>
          <select className="input !w-auto" value={status} onChange={(e) => { setStatus(e.target.value); reset(); }}><option value="">All statuses</option><option value="COMPLETED">Completed</option><option value="VOIDED">Voided</option></select>
          <input className="input max-w-[14rem]" placeholder="Invoice # or customer" value={search} onChange={(e) => { setSearch(e.target.value); reset(); }} />
        </div>
        <Async state={st}>{(d) => d.items.length === 0 ? <Empty title="No sales found" hint="Try a wider date range." /> : (<>
          <Table head={['Date', 'Invoice', 'Van', 'Customer', 'Total', 'Status']}>{d.items.map((x: any) => (
            <tr key={x.id} className="cursor-pointer hover:bg-ink-50" onClick={() => setSel(x.id)}>
              <td className="td">{fmtDateTime(x.soldAt)}</td><td className="td font-medium text-brand-700">{x.invoiceLabel}</td><td className="td">{x.vanNumber} <span className="text-ink-500">{x.salesman}</span></td><td className="td">{x.customerName || 'Walk-in'}</td><td className="td num">{peso(x.totalCents)}</td><td className="td"><StatusBadge s={x.status} /></td></tr>))}</Table>
          <div className="flex justify-between border-t border-ink-100 px-4 py-2 text-sm"><span className="text-ink-500">Completed total for this filter</span><b className="tabular-nums">{peso(d.totalCents)}</b></div>
          <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={setPage} /></>)}</Async>
      </Card>
      <SaleDrawer id={sel} onClose={() => setSel(null)} onChanged={() => st.reload()} />
    </>
  );
}

function Row({ k, v, bold }: { k: string; v: React.ReactNode; bold?: boolean }) { return <div className={`flex justify-between py-1 text-sm ${bold ? 'font-semibold' : ''}`}><span className="text-ink-500">{k}</span><span className="tabular-nums">{v}</span></div>; }

function SaleDrawer({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const st = useApi<any>(id ? `sales/${id}` : null); const toast = useToast();
  const [voiding, setVoiding] = useState(false); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  async function doVoid() {
    setBusy(true); setErr('');
    try { await api(`sales/${id}/void`, { method: 'POST', body: { reason } }); toast.ok('Sale voided. Stock returned to the van.'); setVoiding(false); setReason(''); st.reload(); onChanged(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  const s = st.data;
  return (
    <Drawer open={!!id} onClose={() => { setVoiding(false); onClose(); }} title={s ? `Invoice ${s.invoiceLabel}` : 'Sale'}
      footer={s && s.status === 'COMPLETED' && !voiding ? <button className="btn-danger" onClick={() => setVoiding(true)}>Void sale</button> : undefined}>
      {st.error && !s ? <ErrorBox message={st.error} onRetry={st.reload} /> : !s ? <Loading /> : (
        <div className="space-y-5">
          <div className="flex items-center gap-2"><StatusBadge s={s.status} /><span className="text-sm text-ink-500">{fmtDateTime(s.soldAt)}</span></div>
          <div className="text-sm"><div><b>{s.customerName || 'Walk-in customer'}</b>{s.customerTin && <span className="text-ink-500"> · TIN {s.customerTin}</span>}</div><div className="text-ink-500">Van {s.vanNumber} · {s.salesman}</div>{s.note && <div className="mt-1">Note: {s.note}</div>}</div>
          {s.status === 'VOIDED' && <Notice tone="red">Voided {fmtDateTime(s.voidedAt)}{s.voidReason ? `: ${s.voidReason}` : ''}</Notice>}
          <Table head={['Item', 'Qty', 'Price', 'Total']}>{s.lines.map((l: any) => <tr key={l.id}><td className="td">{l.name}<div className="text-xs text-ink-400">{l.vatCategory.replace('_', ' ')}</div></td><td className="td">{l.uomQty} <Unit u={l.uom === 'BOX' ? 'box' : 'pc'} />{l.uom === 'BOX' && <span className="text-xs text-ink-400"> ({l.qtyPcs} pcs)</span>}</td><td className="td num">{peso(l.unitPriceCents)}</td><td className="td num">{peso(l.lineTotalCents)}</td></tr>)}</Table>
          <div className="rounded-lg bg-ink-50 p-3">
            <Row k="Gross" v={peso(s.grossCents)} />
            {s.discountCents > 0 && <Row k={`Discount (${s.discountType})`} v={`-${peso(s.discountCents)}`} />}
            <Row k="Total" v={peso(s.totalCents)} bold />
            <div className="my-2 border-t border-ink-200" />
            {s.taxType === 'VAT' ? (<>
              <Row k="VATable sales" v={peso(s.vatableSalesCents)} /><Row k={`VAT (${s.vatRateBps / 100}%)`} v={peso(s.vatCents)} />
              <Row k="VAT-exempt sales" v={peso(s.vatExemptSalesCents)} /><Row k="Zero-rated sales" v={peso(s.zeroRatedSalesCents)} /></>) : <Row k="Non-VAT sales" v={peso(s.nonVatSalesCents)} />}
          </div>
          {(s.discountType === 'SENIOR' || s.discountType === 'PWD') && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm"><b>{s.discountType === 'SENIOR' ? 'Senior Citizen' : 'PWD'} discount</b> (20%)<div>Name: {s.discountHolder || '—'}</div><div>ID no.: {s.discountIdNo || '—'}</div></div>}
          <div><div className="label">Payments</div>{s.payments.map((p: any, i: number) => <Row key={i} k={`${PAY_LABEL[p.method] ?? p.method}${p.reference ? ` · ${p.reference}` : ''}`} v={peso(p.amountCents)} />)}</div>
          {voiding && (
            <div className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-3">
              <Field label="Reason for voiding *"><input className="input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Wrong item / customer cancelled" /></Field>
              {err && <div className="text-sm text-red-700">{err}</div>}
              <div className="flex gap-2"><button className="btn-secondary" onClick={() => setVoiding(false)}>Cancel</button><button className="btn-danger" disabled={busy || reason.trim().length < 3} onClick={doVoid}>{busy && <Spinner />}Confirm void</button></div>
            </div>)}
        </div>
      )}
    </Drawer>
  );
}
