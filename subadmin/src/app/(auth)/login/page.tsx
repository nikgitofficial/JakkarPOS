'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Field, Spinner, Splash } from '@/components/ui';
import { AuthFrame } from '@/components/AuthFrame';
import { ApiError } from '@/lib/format';
import { PasswordInput } from '@/components/PasswordInput';

export default function Login() {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [entering, setEntering] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
      const j = await r.json().catch(() => null);
      if (!j?.success) throw new ApiError(j?.error?.code ?? 'ERR', j?.error?.message ?? 'Login failed', r.status);
      setEntering(true);
      window.location.href = '/';
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <AuthFrame title="Sign in" sub="Distributor console">
      {entering && <Splash text="Signing you in…" />}
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email"><input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password"><PasswordInput autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {err && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{err}</div>}
        <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />}Sign in</button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-500">New distributor adsad animssdsd? <Link href="/register" className="link">Create an account</Link></p>
    </AuthFrame>
  );
}
