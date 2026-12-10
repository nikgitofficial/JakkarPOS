'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { num, peso } from '@/lib/format';
import { Async, Badge, Card, Confirm, Empty, Field, Modal, Notice, PageHeader, Pagination, Spinner, StatusBadge, Table, useDebounced, useToast } from '@/components/ui';
import { MoneyInput } from '@/components/MoneyInput';

type Form = { name: string; sku: string; barcode: string; category: string; pcsPerBox: number; priceCents: number | null; boxPriceCents: number | null; costCents: number | null; vatCategory: string; lowStockThreshold: number };
const blank: Form = { name: '', sku: '', barcode: '', category: '', pcsPerBox: 1, priceCents: null, boxPriceCents: null, costCents: null, vatCategory: 'VATABLE', lowStockThreshold: 0 };

export default function Items() {
  const [page, setPage] = useState(1); const [search, setSearch] = useState(''); const [active, setActive] = useState('true');
  const s = useDebounced(search);
  const st = useApi<any>('items', { page, pageSize: 25, search: s, active });
  const toast = useToast();
  const [editing, setEditing] = useState<any | 'new' | null>(null); const [bulk, setBulk] = useState(false); const [deact, setDeact] = useState<any>(null); const [busy, setBusy] = useState(false);
  async function deactivate() {
    setBusy(true);
    try { await api(`items/${deact.id}`, { method: 'DELETE' }); toast.ok('Item deactivated'); setDeact(null); st.reload(); } catch (e: any) { toast.err(e.message); } finally { setBusy(false); }
  }
  async function reactivate(i: any) { try { await api(`items/${i.id}`, { method: 'PATCH', body: { isActive: true } }); toast.ok('Item reactivated'); st.reload(); } catch (e: any) { toast.err(e.message); } }
  return (
    <>
      <PageHeader title="Items" sub="Your product catalog. Prices include VAT.">
        <button className="btn-secondary" onClick={() => setBulk(true)}>Bulk import (CSV)</button>
        <button className="btn-primary" onClick={() => setEditing('new')}>+ New item</button>
      </PageHeader>
      <Card pad={false}>
        <div className="flex flex-wrap gap-2 border-b border-ink-100 p-3">
          <input className="input max-w-xs" placeholder="Search name, SKU, barcode, category" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          <select className="input !w-auto" value={active} onChange={(e) => { setActive(e.target.value); setPage(1); }}><option value="true">Active</option><option value="false">Inactive</option><option value="all">All</option></select>
        </div>
        <Async state={st}>{(d) => d.items.length === 0 ? <Empty title="No items found" hint="Add an item or import a CSV." /> : (
          <>
            <Table head={['Name', 'SKU / barcode', 'Category', 'Pcs/box', 'Price/pc', 'Box price', 'Cost', 'VAT', 'Low stock', '']}>
              {d.items.map((i: any) => (
                <tr key={i.id} className={i.isActive ? '' : 'opacity-60'}>
                  <td className="td font-medium">{i.name}{!i.isActive && <span className="ml-2"><Badge>Inactive</Badge></span>}</td>
                  <td className="td text-ink-500">{i.sku || '—'}<div className="text-xs">{i.barcode}</div></td>
                  <td className="td">{i.category || '—'}</td>
                  <td className="td num">{i.pcsPerBox}</td>
                  <td className="td num">{peso(i.priceCents)}</td>
                  <td className="td num">{i.pcsPerBox > 1 ? peso(i.effectiveBoxPriceCents) : '—'}{i.boxPriceCents === null && i.pcsPerBox > 1 && <span className="block text-[10px] text-ink-400">auto</span>}</td>
                  <td className="td num">{peso(i.costCents)}</td>
                  <td className="td"><StatusBadge s={i.vatCategory} /></td>
                  <td className="td num">{i.lowStockThreshold || '—'}</td>
                  <td className="td whitespace-nowrap text-right">
                    <button className="btn-secondary btn-sm" onClick={() => setEditing(i)}>Edit</button>{' '}
                    {i.isActive ? <button className="btn-ghost btn-sm text-red-600" onClick={() => setDeact(i)}>Deactivate</button> : <button className="btn-ghost btn-sm" onClick={() => reactivate(i)}>Reactivate</button>}
                  </td>
                </tr>
              ))}
            </Table>
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={setPage} />
          </>
        )}</Async>
      </Card>
      {editing && <ItemModal item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); st.reload(); toast.ok('Item saved'); }} />}
      {bulk && <BulkModal onClose={() => setBulk(false)} onDone={(n) => { setBulk(false); st.reload(); toast.ok(`${n} items imported`); }} />}
      <Confirm open={!!deact} danger busy={busy} title="Deactivate item?" confirmLabel="Deactivate" text={<>“{deact?.name}” will no longer be available for new picklists or sales. Past sales keep their records.</>} onConfirm={deactivate} onClose={() => setDeact(null)} />
    </>
  );
}

function ItemModal({ item, onClose, onSaved }: { item: any | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Form>(item ? { name: item.name, sku: item.sku ?? '', barcode: item.barcode ?? '', category: item.category ?? '', pcsPerBox: item.pcsPerBox, priceCents: item.priceCents, boxPriceCents: item.boxPriceCents, costCents: item.costCents, vatCategory: item.vatCategory, lowStockThreshold: item.lowStockThreshold } : blank);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const computed = (f.priceCents ?? 0) * f.pcsPerBox;
  async function save() {
    setBusy(true); setErr('');
    const body = { name: f.name, sku: f.sku, barcode: f.barcode, category: f.category, pcsPerBox: f.pcsPerBox, priceCents: f.priceCents ?? 0, boxPriceCents: f.boxPriceCents, costCents: f.costCents ?? 0, vatCategory: f.vatCategory, lowStockThreshold: f.lowStockThreshold };
    try {
      // on edit send blank text fields as null-ish: backend treats '' as "not provided", so only send non-empty
      const b: any = { ...body };
      for (const k of ['sku', 'barcode', 'category']) if (b[k] === '') delete b[k];
      if (item) await api(`items/${item.id}`, { method: 'PATCH', body: b }); else await api('items', { method: 'POST', body: b });
      onSaved();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} wide title={item ? 'Edit item' : 'New item'} footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || !f.name.trim() || f.priceCents === null} onClick={save}>{busy && <Spinner />}Save</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name *" className="sm:col-span-2"><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="SKU"><input className="input" value={f.sku} onChange={(e) => set('sku', e.target.value)} /></Field>
        <Field label="Barcode"><input className="input" value={f.barcode} onChange={(e) => set('barcode', e.target.value)} /></Field>
        <Field label="Category"><input className="input" value={f.category} onChange={(e) => set('category', e.target.value)} /></Field>
        <Field label="VAT category"><select className="input" value={f.vatCategory} onChange={(e) => set('vatCategory', e.target.value)}><option value="VATABLE">VATable (12%)</option><option value="VAT_EXEMPT">VAT-exempt</option><option value="ZERO_RATED">Zero-rated</option></select></Field>
        <Field label="Pcs per box" hint="1 = not sold by the box"><input className="input" type="number" min={1} value={f.pcsPerBox} onChange={(e) => set('pcsPerBox', Math.max(1, Math.floor(Number(e.target.value) || 1)))} /></Field>
        <Field label="Price per pc *"><MoneyInput value={f.priceCents} onChange={(c) => set('priceCents', c)} /></Field>
        <Field label="Box price" hint={`Leave blank = pcs × price = ${peso(computed)}`}><MoneyInput value={f.boxPriceCents} onChange={(c) => set('boxPriceCents', c)} disabled={f.pcsPerBox < 2} placeholder={(computed / 100).toFixed(2)} /></Field>
        <Field label="Cost per pc"><MoneyInput value={f.costCents} onChange={(c) => set('costCents', c)} /></Field>
        <Field label="Low-stock threshold (pcs)" hint="0 = no alert"><input className="input" type="number" min={0} value={f.lowStockThreshold} onChange={(e) => set('lowStockThreshold', Math.max(0, Math.floor(Number(e.target.value) || 0)))} /></Field>
      </div>
      {err && <div className="mt-3"><Notice tone="red">{err}</Notice></div>}
    </Modal>
  );
}

/** Minimal CSV/TSV parser with quotes. */
function parseCsv(text: string): string[][] {
  const first = text.split('\n')[0] ?? ''; const d = first.includes('\t') ? '\t' : ',';
  const rows: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === d) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some((x) => x.trim())) rows.push(row);
  return rows.map((r) => r.map((x) => x.trim()));
}
const COLS = ['name', 'sku', 'barcode', 'category', 'pcsPerBox', 'price', 'boxPrice', 'cost', 'vatCategory', 'lowStockThreshold'];
const pesoToCents = (s: string) => (s === '' ? null : Math.round(Number(s.replace(/[,₱\s]/g, '')) * 100));

function BulkModal({ onClose, onDone }: { onClose: () => void; onDone: (n: number) => void }) {
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  function build() {
    let rows = parseCsv(text); const errs: string[] = [];
    if (rows[0]?.[0]?.toLowerCase() === 'name') rows = rows.slice(1);
    const items = rows.map((r, i) => {
      const [name, sku, barcode, category, ppb, price, boxPrice, cost, vat, low] = r;
      const p = pesoToCents(price ?? ''); const bp = pesoToCents(boxPrice ?? ''); const c = pesoToCents(cost ?? '');
      if (!name) errs.push(`Row ${i + 1}: name is required`);
      if (p === null || isNaN(p)) errs.push(`Row ${i + 1}: price is required`);
      const v = (vat || 'VATABLE').toUpperCase();
      if (!['VATABLE', 'VAT_EXEMPT', 'ZERO_RATED'].includes(v)) errs.push(`Row ${i + 1}: vatCategory must be VATABLE, VAT_EXEMPT or ZERO_RATED`);
      const o: any = { name, pcsPerBox: Number(ppb) || 1, priceCents: p ?? 0, costCents: c && !isNaN(c) ? c : 0, vatCategory: v, lowStockThreshold: Number(low) || 0 };
      if (sku) o.sku = sku; if (barcode) o.barcode = barcode; if (category) o.category = category; if (bp !== null && !isNaN(bp)) o.boxPriceCents = bp;
      return o;
    });
    return { items, errs };
  }
  const { items, errs } = text.trim() ? build() : { items: [], errs: [] as string[] };
  async function go() {
    setBusy(true); setErr('');
    try { const r = await api('items/bulk', { method: 'POST', body: { items } }); onDone(r.created); } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} wide title="Bulk import items" footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || !items.length || errs.length > 0} onClick={go}>{busy && <Spinner />}Import {items.length || ''} items</button></>}>
      <div className="space-y-3">
        <Notice>
          Paste rows from a spreadsheet (comma or tab separated), one item per row. Columns in order:<br />
          <code className="text-xs">{COLS.join(', ')}</code><br />
          Only <b>name</b> and <b>price</b> are required. Prices are in pesos (e.g. 12.50). Leave <b>boxPrice</b> blank to use pcs × price. vatCategory: VATABLE (default), VAT_EXEMPT or ZERO_RATED. A header row is optional. Max 500 rows; all rows are imported together or none.
        </Notice>
        <textarea className="input h-48 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder={'Lucky Me Pancit Canton,LM-PC,4807770270017,Noodles,24,10.00,,8.00,VATABLE,48'} />
        {errs.length > 0 && <Notice tone="red">{errs.slice(0, 6).map((e) => <div key={e}>{e}</div>)}{errs.length > 6 && <div>…and {errs.length - 6} more</div>}</Notice>}
        {items.length > 0 && errs.length === 0 && <div className="text-sm text-emerald-700">{items.length} rows look valid.</div>}
        {err && <Notice tone="red">{err}</Notice>}
      </div>
    </Modal>
  );
}
