'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Field, Modal, Notice, Spinner } from './ui';

export function WarehouseModal({ w, onClose, onSaved }: { w: any | null; onClose: () => void; onSaved: (w: any) => void }) {
  const [f, setF] = useState({ name: w?.name ?? '', code: w?.code ?? '', address: w?.address ?? '', isDefault: w?.isDefault ?? false, isActive: w?.isActive ?? true });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const body: any = { name: f.name.trim(), code: f.code.trim(), address: f.address.trim() };
      let r;
      if (!w) r = await api('warehouses', { method: 'POST', body: { ...body, isDefault: f.isDefault || undefined } });
      else {
        if (f.isDefault && !w.isDefault) body.isDefault = true;
        if (f.isActive !== w.isActive) body.isActive = f.isActive;
        r = await api(`warehouses/${w.id}`, { method: 'PATCH', body });
      }
      onSaved(r);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={w ? `Edit ${w.name}` : 'New warehouse'} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" form="wh-form" disabled={busy || f.name.trim().length < 2}>{busy && <Spinner />}Save</button></>}>
      <form id="wh-form" onSubmit={save} className="grid gap-3 sm:grid-cols-3">
        <Field label="Name *" className="sm:col-span-2"><input className="input" required minLength={2} maxLength={80} value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Main Warehouse" autoFocus /></Field>
        <Field label="Code"><input className="input uppercase" maxLength={20} value={f.code} onChange={(e) => set({ code: e.target.value })} placeholder="MAIN" /></Field>
        <Field label="Address" className="sm:col-span-3"><input className="input" maxLength={200} value={f.address} onChange={(e) => set({ address: e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" checked={f.isDefault} disabled={!!w?.isDefault} onChange={(e) => set({ isDefault: e.target.checked })} />Default warehouse (pre-selected on picklists and unloads)</label>
        {w && !w.isDefault && <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" checked={f.isActive} onChange={(e) => set({ isActive: e.target.checked })} />Active <span className="text-ink-500">(a warehouse can only be deactivated when it is empty)</span></label>}
      </form>
      {err && <div className="mt-3"><Notice tone="red">{err}</Notice></div>}
    </Modal>
  );
}
