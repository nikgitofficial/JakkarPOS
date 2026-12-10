'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Field, Modal, Notice, Spinner } from './ui';

/** Add or edit a supplier. */
export function SupplierModal({ s, onClose, onSaved }: { s: any | null; onClose: () => void; onSaved: (saved: any) => void }) {
  const [f, setF] = useState({
    name: s?.name ?? '', contactPerson: s?.contactPerson ?? '', phone: s?.phone ?? '', email: s?.email ?? '',
    address: s?.address ?? '', tin: s?.tin ?? '', note: s?.note ?? '',
  });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const valid = f.name.trim().length >= 2;
  async function save(e: React.FormEvent) {
    e.preventDefault(); e.stopPropagation(); // may sit on top of the Receive stock form
    if (!valid || busy) return;
    setBusy(true); setErr('');
    try { onSaved(s ? await api(`suppliers/${s.id}`, { method: 'PATCH', body: f }) : await api('suppliers', { method: 'POST', body: f })); }
    catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={s ? 'Edit supplier' : 'New supplier'} wide
      footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="submit" form="supplier-form" className="btn-primary" disabled={busy || !valid}>{busy && <Spinner />}Save supplier</button></>}>
      <form id="supplier-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <Field label="Supplier name *" className="sm:col-span-2"><input className="input" autoFocus maxLength={120} value={f.name} onChange={set('name')} /></Field>
        <Field label="Contact person"><input className="input" maxLength={80} value={f.contactPerson} onChange={set('contactPerson')} /></Field>
        <Field label="Phone"><input className="input" maxLength={40} value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Email"><input className="input" type="email" maxLength={120} value={f.email} onChange={set('email')} /></Field>
        <Field label="TIN"><input className="input" maxLength={30} value={f.tin} onChange={set('tin')} /></Field>
        <Field label="Address" className="sm:col-span-2"><input className="input" maxLength={200} value={f.address} onChange={set('address')} /></Field>
        <Field label="Note" className="sm:col-span-2"><input className="input" maxLength={300} value={f.note} onChange={set('note')} placeholder="e.g. payment terms, delivery days" /></Field>
        {err && <div className="sm:col-span-2"><Notice tone="red">{err}</Notice></div>}
      </form>
    </Modal>
  );
}
