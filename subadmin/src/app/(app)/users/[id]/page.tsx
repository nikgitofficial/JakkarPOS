'use client';
import { Pcs, BoxPcs } from '@/components/Unit';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { defaultRange, fmtDateTime, num, peso, PAY_LABEL } from '@/lib/format';
import { Async, Badge, Card, Field, Modal, Notice, PageHeader, Spinner, Stat, StatusBadge, Table, useToast, Empty } from '@/components/ui';
import { DateRange } from '@/components/DateRange';

export default function UserDetail() {
  const { id } = useParams<{ id: string }>();
  const [range, setRange] = useState(defaultRange());
  const st = useApi<any>(`users/${id}`, range);
  const toast = useToast();
  const [edit, setEdit] = useState(false); const [pw, setPw] = useState(false); const [adj, setAdj] = useState(false);
  return (
    <Async state={st}>{(d) => {
      const u = d.user; const inv = d.inventory.totals;
      return (
        <>
          <PageHeader title={`${u.van.vanNumber ?? 'Van'} · ${u.van.salesmanName ?? u.name}`} sub={<span className="inline-flex flex-wrap items-center gap-2"><StatusBadge s={u.approvalStatus} /><StatusBadge s={u.subscription.status} />{u.subscription.endsAt && <span>Ends {fmtDateTime(u.subscription.endsAt)}</span>}</span>}>
            <Link href="/users" className="btn-secondary">← All users</Link>
            <Link href={`/picklists/new?userId=${u.id}`} className="btn-primary">New picklist</Link>
            <Link href={`/stock-on-hand?userId=${u.id}`} className="btn-secondary">Stock on hand</Link>
            <Link href={`/tracking?userId=${u.id}`} className="btn-secondary">Route</Link>
            <Link href="/dmr" className="btn-secondary">DMR</Link>
          </PageHeader>
          {u.approvalStatus !== 'APPROVED' && <div className="mb-4"><Notice tone="amber">{u.approvalStatus === 'REJECTED' ? `Rejected${u.rejectionReason ? `: ${u.rejectionReason}` : ''}.` : 'Sent to Super Admin for subscription approval — the user can log in and be loaded once approved.'}</Notice></div>}
          <div className="grid gap-5 lg:grid-cols-3">
            <Card title="Van profile" right={<button className="btn-secondary btn-sm" onClick={() => setEdit(true)}>Edit</button>}>
              <dl className="grid grid-cols-[7rem_1fr] gap-y-1.5 text-sm">
                {[['Email', u.email], ['Phone', u.phone], ['Plate', u.van.plateNumber], ['Driver', u.van.driverName], ['Helper', u.van.helperName], ['Route', u.van.route], ['Price list', u.van.priceListName ?? 'Default'], ['Invoice prefix', u.van.invoicePrefix], ['Plan', u.subscription.plan ?? (u.subscription.requestedPlan ? `${u.subscription.requestedPlan} (requested)` : '—')], ['Last login', fmtDateTime(u.lastLoginAt)]].map(([k, v]) => (<div key={k} className="contents"><dt className="text-ink-500">{k}</dt><dd className="break-all">{v || '—'}</dd></div>))}
              </dl>
              <button className="btn-secondary btn-sm mt-4" onClick={() => setPw(true)}>Reset password</button>
            </Card>
            <div className="space-y-5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold">Performance</h2><DateRange value={range} onChange={setRange} /></div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Stat label="Total sales" value={peso(d.sales.totalCents)} /><Stat label="Invoices" value={num(d.sales.count)} sub={`${d.sales.voidedCount} voided`} />
                <Stat label="Avg sale" value={peso(d.sales.avgSaleCents)} />
              </div>
              <Card title="Inventory movement (pcs)" pad={false}>
                <Table head={['Beginning', 'Loaded', 'Returned', 'Sold', 'Adjustments', 'Ending']}>
                  <tr>{(['beginning', 'loaded', 'returned', 'sold', 'adjustments', 'ending'] as const).map((k) => <td key={k} className="td num">{num(inv[k])}</td>)}</tr>
                </Table>
              </Card>
            </div>
          </div>
          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <Card title="Current stock on van" right={<span className="flex flex-wrap gap-2"><Link href={`/stock-on-hand?userId=${u.id}`} className="btn-primary btn-sm">Physical count</Link><button className="btn-secondary btn-sm" onClick={() => setAdj(true)}>Adjust one item</button></span>} pad={false}>
              {d.stock.length ? <Table head={['Item', 'Boxes + loose', 'Pcs', '']}>{d.stock.map((s: any) => (
                <tr key={s.itemId}><td className="td">{s.name}</td><td className="td"><BoxPcs pcs={s.qtyPcs} per={s.pcsPerBox ?? Math.max(1, (s.qtyPcs - s.loosePcs) / (s.boxes || 1))} /> <span className="text-xs text-ink-400">({s.pcsPerBox}/box)</span></td><td className="td num"><Pcs>{num(s.qtyPcs)}</Pcs></td><td className="td">{s.low && <Badge tone="amber">Low</Badge>}</td></tr>
              ))}</Table> : <Empty title="No stock on this van" hint="Create a LOAD picklist to load it." />}
            </Card>
            <Card title="By payment & products sold" pad={false}>
              <div className="border-b border-ink-100 p-3 text-sm">{d.byPayment.length ? d.byPayment.map((p: any) => <span key={p.method} className="mr-4 inline-block">{PAY_LABEL[p.method] ?? p.method}: <b>{peso(p.totalCents)}</b></span>) : <span className="text-ink-500">No payments in this period</span>}</div>
              {d.products.length ? <Table head={['Product', 'Qty', 'Sales']}>{d.products.map((p: any) => <tr key={p.itemId}><td className="td">{p.name}</td><td className="td"><BoxPcs pcs={p.qtyPcs} per={p.pcsPerBox ?? Math.max(1, (p.qtyPcs - p.loosePcs) / (p.boxes || 1))} /></td><td className="td num">{peso(p.salesCents)}</td></tr>)}</Table> : <Empty title="No products sold in this period" />}
            </Card>
          </div>
          <Card title="Inventory reconciliation by item (pcs)" className="mt-5" pad={false}>
            {d.inventory.items.length ? <Table head={['Item', 'Beginning', 'Loaded', 'Returned', 'Sold', 'Adj.', 'Ending']}>{d.inventory.items.map((r: any) => <tr key={r.itemId}><td className="td">{r.name}</td>{[r.beginning, r.loaded, r.returned, r.sold, r.adjustments, r.ending].map((v: number, i: number) => <td key={i} className="td num"><Pcs>{num(v)}</Pcs></td>)}</tr>)}</Table> : <Empty title="No stock movement in this period" />}
          </Card>
          <Card title="Recent picklists" className="mt-5" pad={false}>
            {d.recentPicklists.length ? <Table head={['Number', 'Kind', 'Status', 'Created']}>{d.recentPicklists.map((p: any) => <tr key={p.id}><td className="td"><Link className="link" href={`/picklists/${p.id}`}>{p.number}</Link></td><td className="td"><StatusBadge s={p.kind} /></td><td className="td"><StatusBadge s={p.status} /></td><td className="td">{fmtDateTime(p.createdAt)}</td></tr>)}</Table> : <Empty title="No picklists yet" />}
          </Card>
          {edit && <EditModal u={u} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); st.reload(); toast.ok('Saved'); }} />}
          {pw && <PwModal id={u.id} onClose={() => setPw(false)} />}
          {adj && <AdjustModal id={u.id} onClose={() => setAdj(false)} onSaved={() => { setAdj(false); st.reload(); toast.ok('Stock adjusted'); }} />}
        </>
      );
    }}</Async>
  );
}

function EditModal({ u, onClose, onSaved }: { u: any; onClose: () => void; onSaved: () => void }) {
  const pls = useApi<any[]>('price-lists');
  const [f, setF] = useState({ salesmanName: u.van.salesmanName ?? '', phone: u.phone ?? '', vanNumber: u.van.vanNumber ?? '', plateNumber: u.van.plateNumber ?? '', driverName: u.van.driverName ?? '', helperName: u.van.helperName ?? '', route: u.van.route ?? '', priceListId: u.van.priceListId ?? '', invoicePrefix: u.van.invoicePrefix ?? 'SI' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setBusy(true); setErr('');
    try { await api(`users/${u.id}`, { method: 'PATCH', body: { ...f, name: f.salesmanName, priceListId: f.priceListId || null } }); onSaved(); } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title="Edit van profile" wide footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy && <Spinner />}Save</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {([['salesmanName', 'Salesman'], ['phone', 'Phone'], ['vanNumber', 'Van number'], ['plateNumber', 'Plate number'], ['driverName', 'Driver'], ['helperName', 'Helper'], ['route', 'Route'], ['invoicePrefix', 'Invoice prefix']] as const).map(([k, l]) => <Field key={k} label={l}><input className="input" value={f[k]} onChange={set(k)} /></Field>)}
        <Field label="Price list"><select className="input" value={f.priceListId} onChange={set('priceListId')}><option value="">Default / catalog</option>{(pls.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      </div>
      {err && <div className="mt-3"><Notice tone="red">{err}</Notice></div>}
    </Modal>
  );
}
function PwModal({ id, onClose }: { id: string; onClose: () => void }) {
  const [p, setP] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const toast = useToast();
  async function go() { setBusy(true); setErr(''); try { await api(`users/${id}/reset-password`, { method: 'POST', body: { newPassword: p } }); toast.ok('Password reset. The user is signed out everywhere.'); onClose(); } catch (e: any) { setErr(e.message); setBusy(false); } }
  return <Modal open onClose={onClose} title="Reset password" footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || p.length < 8} onClick={go}>Reset</button></>}>
    <Field label="New password" hint="At least 8 characters. The user will be signed out."><input className="input" type="text" autoComplete="off" value={p} onChange={(e) => setP(e.target.value)} /></Field>{err && <div className="mt-3"><Notice tone="red">{err}</Notice></div>}</Modal>;
}
function AdjustModal({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const inv = useApi<any[]>(`users/${id}/inventory`);
  const [itemId, setItem] = useState(''); const [boxes, setBoxes] = useState(''); const [pcs, setPcs] = useState(''); const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const items = useApi<any>('items', { pageSize: 200 });
  const it = (items.data?.items ?? []).find((i: any) => i.id === itemId);
  const cur = (inv.data ?? []).find((x) => x.itemId === itemId)?.qtyPcs ?? 0;
  const counted = (Number(boxes || 0) * (it?.pcsPerBox ?? 1)) + Number(pcs || 0);
  async function go() { setBusy(true); setErr(''); try { await api(`users/${id}/inventory/adjust`, { method: 'POST', body: { itemId, countedPcs: counted, note } }); onSaved(); } catch (e: any) { setErr(e.message); setBusy(false); } }
  return <Modal open onClose={onClose} title="Stock count-out / adjustment" footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || !itemId || note.trim().length < 3} onClick={go}>{busy && <Spinner />}Set stock</button></>}>
    <div className="space-y-3">
      <Notice>Enter what you physically counted on the van. The van stock for the item is set to that number and logged as an adjustment.</Notice>
      <Field label="Item"><select className="input" value={itemId} onChange={(e) => setItem(e.target.value)}><option value="">Select item…</option>{(items.data?.items ?? []).map((i: any) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
      {it && <div className="text-sm text-ink-600">System shows <b><BoxPcs pcs={cur} per={it.pcsPerBox} /></b> (<Pcs>{num(cur)}</Pcs>). {it.pcsPerBox} pcs per box.</div>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Counted boxes"><input className="input" type="number" min={0} value={boxes} onChange={(e) => setBoxes(e.target.value)} disabled={!it || it.pcsPerBox < 2} /></Field>
        <Field label="Counted loose pcs"><input className="input" type="number" min={0} value={pcs} onChange={(e) => setPcs(e.target.value)} /></Field>
      </div>
      {it && <div className="text-sm">New stock: <b><Pcs>{num(counted)}</Pcs></b> ({counted - cur >= 0 ? '+' : ''}{counted - cur})</div>}
      <Field label="Reason / note *"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. End-of-day count, 2 broken" /></Field>
      {err && <Notice tone="red">{err}</Notice>}
    </div>
  </Modal>;
}
