'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Field, Modal, Notice, Spinner } from './ui';
import { MoneyInput } from './MoneyInput';

/** Quick "add a product" while receiving stock. The full form is on the Items page. */
export function NewItemModal({ onClose, onCreated }: { onClose: () => void; onCreated: (item: any) => void }) {
  const [f, setF] = useState({ name: '', sku: '', barcode: '', category: '', pcsPerBox: 1, priceCents: null as number | null, costCents: null as number | null, vatCategory: 'VATABLE' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const it = await api('items', { method: 'POST', body: { name: f.name.trim(), sku: f.sku, barcode: f.barcode, category: f.category, pcsPerBox: f.pcsPerBox, priceCents: f.priceCents ?? 0, costCents: f.costCents ?? 0, vatCategory: f.vatCategory } });
      onCreated(it);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title="New item / product" footer={<><button className="btn-secondary" type="button" onClick={onClose}>Cancel</button><button className="btn-primary" form="new-item" disabled={busy || !f.name.trim() || f.priceCents === null}>{busy && <Spinner />}Create item</button></>}>
      <form id="new-item" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <Field label="Name *" className="sm:col-span-2"><input className="input" required maxLength={160} value={f.name} onChange={(e) => set({ name: e.target.value })} autoFocus /></Field>
        <Field label="SKU"><input className="input" maxLength={60} value={f.sku} onChange={(e) => set({ sku: e.target.value })} /></Field>
        <Field label="Barcode"><input className="input" maxLength={60} value={f.barcode} onChange={(e) => set({ barcode: e.target.value })} /></Field>
        <Field label="Category"><input className="input" maxLength={60} value={f.category} onChange={(e) => set({ category: e.target.value })} /></Field>
        <Field label="Pcs per box"><input className="input text-right" type="number" min={1} value={f.pcsPerBox} onChange={(e) => set({ pcsPerBox: Math.max(1, Number(e.target.value) || 1) })} /></Field>
        <Field label="Selling price / pc *" hint="VAT-inclusive"><MoneyInput value={f.priceCents} onChange={(c) => set({ priceCents: c })} required /></Field>
        <Field label="Cost / pc"><MoneyInput value={f.costCents} onChange={(c) => set({ costCents: c })} /></Field>
        <Field label="VAT"><select className="input" value={f.vatCategory} onChange={(e) => set({ vatCategory: e.target.value })}><option value="VATABLE">VATable</option><option value="VAT_EXEMPT">VAT-exempt</option><option value="ZERO_RATED">Zero-rated</option></select></Field>
      </form>
      {err && <div className="mt-3"><Notice tone="red">{err}</Notice></div>}
      <p className="mt-3 text-xs text-ink-500">Box price, low-stock level and price lists can be set later on the Items page.</p>
    </Modal>
  );
}
