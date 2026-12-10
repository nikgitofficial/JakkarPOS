'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { PasswordInput } from '@/components/PasswordInput';
import { Field, Notice, PageHeader, Spinner, Card, useToast } from '@/components/ui';

const blank = { salesmanName: '', name: '', email: '', password: '', phone: '', vanNumber: '', plateNumber: '', driverName: '', helperName: '', route: '', priceListId: '', invoicePrefix: 'SI', requestedPlan: 'MONTHLY' };

export default function NewUser() {
  const [f, setF] = useState(blank); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [created, setCreated] = useState<any>(null);
  const pls = useApi<any[]>('price-lists');
  const toast = useToast();
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const body: any = { ...f, priceListId: f.priceListId || null };
      if (!body.name) delete body.name;
      setCreated(await api('users', { method: 'POST', body })); toast.ok('User created');
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  if (created) return (
    <>
      <PageHeader title="User created" />
      <div className="max-w-2xl space-y-4">
        <Notice tone="amber"><b>Sent to Super Admin for subscription approval</b> — the user can log in and be loaded once approved.</Notice>
        <Card>
          <div className="text-sm"><b>{created.van.salesmanName}</b> · Van {created.van.vanNumber} · {created.van.plateNumber}<div className="text-ink-500">{created.email}</div></div>
          <div className="mt-4 flex gap-2"><Link href={`/users/${created.id}`} className="btn-primary">Open user</Link><button className="btn-secondary" onClick={() => { setCreated(null); setF(blank); }}>Add another</button><Link href="/users" className="btn-ghost">Back to list</Link></div>
        </Card>
      </div>
    </>
  );
  return (
    <>
      <PageHeader title="Add mobile user" sub="Creates the login and the van profile. A super admin approves it and sets the subscription." />
      <form onSubmit={submit} className="card max-w-3xl space-y-5 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Salesman name *"><input className="input" required minLength={2} value={f.salesmanName} onChange={set('salesmanName')} /></Field>
          <Field label="Account display name" hint="Optional; defaults to the salesman name"><input className="input" value={f.name} onChange={set('name')} /></Field>
          <Field label="Email *"><input className="input" type="email" required value={f.email} onChange={set('email')} /></Field>
          <Field label="Password *" hint="At least 8 characters"><PasswordInput required minLength={8} autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>
          <Field label="Phone"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Route *"><input className="input" required value={f.route} onChange={set('route')} placeholder="e.g. Quezon City North" /></Field>
          <Field label="Van number *"><input className="input" required value={f.vanNumber} onChange={set('vanNumber')} placeholder="VAN-01" /></Field>
          <Field label="Plate number *"><input className="input" required minLength={2} value={f.plateNumber} onChange={set('plateNumber')} placeholder="ABC 1234" /></Field>
          <Field label="Driver"><input className="input" value={f.driverName} onChange={set('driverName')} /></Field>
          <Field label="Helper"><input className="input" value={f.helperName} onChange={set('helperName')} /></Field>
          <Field label="Price list">
            <select className="input" value={f.priceListId} onChange={set('priceListId')}><option value="">Default / catalog prices</option>{(pls.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </Field>
          <Field label="Invoice prefix" hint="Letters, numbers, dash. Used in invoice numbers"><input className="input" required maxLength={10} pattern="[A-Za-z0-9\-]+" value={f.invoicePrefix} onChange={set('invoicePrefix')} /></Field>
          <Field label="Requested plan"><select className="input" value={f.requestedPlan} onChange={set('requestedPlan')}><option value="MONTHLY">Monthly</option><option value="YEARLY">Yearly</option></select></Field>
        </div>
        {err && <Notice tone="red">{err}</Notice>}
        <div className="flex gap-2"><button className="btn-primary" disabled={busy}>{busy && <Spinner />}Create user</button><Link href="/users" className="btn-secondary">Cancel</Link></div>
      </form>
    </>
  );
}
