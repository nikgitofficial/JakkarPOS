'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { api, fetchAll } from '@/lib/api';
import { SupplierModal } from '@/components/SupplierModal';
import { peso } from '@/lib/format';
import { Card, Field, Loading, Notice, PageHeader, Spinner } from '@/components/ui';
import { ItemLines, blankLine, lineTotal, linesPayload, linesValid, type QtyLine } from '@/components/ItemLines';
import { NewItemModal } from '@/components/NewItemModal';
import { WarehouseSelect, useWarehouses } from '@/components/Warehouse';

export default function ReceivePage() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }

/** Stock delivered into a warehouse (a stock receipt, RR-…). */
function Inner() {
  const sp = useSearchParams(); const router = useRouter();
  const whs = useWarehouses();
  const [items, setItems] = useState<any[] | null>(null); const [loadErr, setLoadErr] = useState('');
  useEffect(() => { fetchAll('items', { active: 'true' }).then(setItems).catch((e) => setLoadErr(e.message)); }, []);
  const [warehouseId, setWarehouseId] = useState(sp.get('warehouseId') ?? '');
  useEffect(() => { if (!warehouseId && whs.def) setWarehouseId(whs.def.id); }, [whs.def, warehouseId]);
  const [supplierId, setSupplierId] = useState(''); const [suppliers, setSuppliers] = useState<any[]>([]); const [newSupplier, setNewSupplier] = useState(false); const [reference, setReference] = useState(''); const [note, setNote] = useState('');
  const [lines, setLines] = useState<QtyLine[]>([blankLine()]); const [updateCost, setUpdateCost] = useState(false);
  const [newItem, setNewItem] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { fetchAll('suppliers', { active: 'true' }).then(setSuppliers).catch((e) => setLoadErr(e.message)); }, []);
  if (loadErr) return <Notice tone="red">{loadErr}</Notice>;
  if (!items || !whs.data) return <Loading />;
  const byId = new Map(items.map((i) => [i.id, i]));
  const cost = lines.reduce((s, l) => s + lineTotal(l, byId) * (l.unitCostCents ?? byId.get(l.itemId)?.costCents ?? 0), 0);
  const valid = !!warehouseId && linesValid(lines, byId);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const r = await api(`warehouses/${warehouseId}/receive`, { method: 'POST', body: { supplierId: supplierId || undefined, reference, note, updateItemCost: updateCost, lines: linesPayload(lines, true) } });
      router.push(`/inventory/receipts/${r.id}`);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <>
      <PageHeader title="Receive stock" sub="Stock delivered into a warehouse: a new supply, a purchase, or opening stock."><Link href="/inventory" className="btn-secondary">← Inventory</Link></PageHeader>
      <form onSubmit={submit} className="max-w-5xl space-y-5">
        <Card>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Into warehouse *"><WarehouseSelect list={whs.all} value={warehouseId} onChange={setWarehouseId} required placeholder="Select…" /></Field>
            <div>
              <Field label="Supplier"><select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">None</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
              <button type="button" className="link mt-1 text-xs" onClick={() => setNewSupplier(true)}>+ New supplier</button>
            </div>
            <Field label="DR / PO / invoice no."><input className="input" maxLength={60} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional" /></Field>
            <Field label="Note"><input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Opening stock" /></Field>
          </div>
        </Card>
        <Card title="Items received" pad={false}>
          {items.length === 0 && <div className="p-4"><Notice tone="amber">You have no items yet. Use <b>+ New item</b> below to create the products you are receiving.</Notice></div>}
          <ItemLines items={items} lines={lines} onChange={setLines} withCost
            footer={<button type="button" className="btn-secondary btn-sm" onClick={() => setNewItem(true)}>+ New item</button>} />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 px-4 py-3 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={updateCost} onChange={(e) => setUpdateCost(e.target.checked)} />Update each item’s cost to the cost entered here</label>
            <span>Value at cost: <b className="tabular-nums">{peso(cost)}</b></span>
          </div>
        </Card>
        {err && <Notice tone="red">{err}</Notice>}
        <div className="flex gap-2"><button className="btn-primary" disabled={busy || !valid}>{busy && <Spinner />}Receive into warehouse</button><Link href="/inventory" className="btn-secondary">Cancel</Link></div>
      </form>
      {newSupplier && <SupplierModal s={null} onClose={() => setNewSupplier(false)} onSaved={(s) => {
        setSuppliers([...suppliers, s].sort((a, b) => a.name.localeCompare(b.name))); setSupplierId(s.id); setNewSupplier(false);
      }} />}
      {newItem && <NewItemModal onClose={() => setNewItem(false)} onCreated={(it) => {
        setItems([...items, it].sort((a, b) => a.name.localeCompare(b.name)));
        // fill the first empty line, or add one
        const empty = lines.findIndex((l) => !l.itemId);
        setLines(empty >= 0 ? lines.map((l, i) => (i === empty ? { ...l, itemId: it.id } : l)) : [...lines, { ...blankLine(), itemId: it.id }]);
        setNewItem(false);
      }} />}
    </>
  );
}
