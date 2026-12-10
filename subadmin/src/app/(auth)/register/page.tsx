'use client';
import Link from 'next/link';
import { useState } from 'react';
import { AuthFrame } from '@/components/AuthFrame';
import { Field, Notice, Spinner } from '@/components/ui';
import { PasswordInput } from '@/components/PasswordInput';

export default function Register() {
  const [f, setF] = useState({ name: '', email: '', password: '', phone: '', businessName: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const r = await fetch('/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(f) });
      const j = await r.json().catch(() => null);
      if (!j?.success) throw new Error(j?.error?.code === 'EMAIL_TAKEN' ? 'That email address is already registered.' : j?.error?.message ?? 'Registration failed');
      setDone(true);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  if (done) return (
    <AuthFrame title="Almost there" sub="Distributor sign-up">
      <Notice tone="green"><b>Waiting for super admin approval.</b> Your distributor account was created. A super admin must approve it before you can sign in. Please check back later.</Notice>
      <Link href="/login" className="btn-secondary mt-5 w-full">Back to sign in</Link>
    </AuthFrame>
  );
  return (
    <AuthFrame title="Create distributor account" sub="Distributor sign-up">
      <form onSubmit={submit} className="space-y-3.5">
        <Field label="Your name"><input className="input" required minLength={2} value={f.name} onChange={set('name')} /></Field>
        <Field label="Business / distributor name"><input className="input" required value={f.businessName} onChange={set('businessName')} /></Field>
        <Field label="Email"><input className="input" type="email" required value={f.email} onChange={set('email')} /></Field>
        <Field label="Phone"><input className="input" type="tel" value={f.phone} onChange={set('phone')} placeholder="09xx xxx xxxx" /></Field>
        <Field label="Password" hint="At least 8 characters"><PasswordInput required minLength={8} autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>
        {err && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{err}</div>}
        <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />}Register</button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-500">Already registered? <Link href="/login" className="link">Sign in</Link></p>
    </AuthFrame>
  );
}
