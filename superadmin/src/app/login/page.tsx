'use client';
import { Suspense, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { Alert, Button, Field, inputCls } from '@/components/ui';

function LoginForm() {
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setError(json?.error?.message ?? 'Sign in failed. Please try again.');
        setBusy(false);
        return;
      }
      const next = params.get('next');
      // full navigation so middleware sees the new cookie; only allow same-site paths
      location.href = next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
    } catch {
      setError('Cannot reach the server. Check your connection.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <Field label="Email">
        {(id) => <input id={id} type="email" required autoComplete="username" autoFocus className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} />}
      </Field>
      <Field label="Password">
        {(id) => <input id={id} type="password" required autoComplete="current-password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <Button type="submit" variant="primary" className="w-full" loading={busy}>Sign in</Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-xl font-semibold">RouteVan POS</h1>
        <p className="mb-6 mt-1 text-sm text-slate-500">Super admin sign in</p>
        <Suspense><LoginForm /></Suspense>
      </div>
    </div>
  );
}
