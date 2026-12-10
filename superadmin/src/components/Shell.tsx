'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Button } from './ui';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: '▦' },
  { href: '/approvals', label: 'Approvals', icon: '✓' },
  { href: '/accounts', label: 'Accounts', icon: '☰' },
  { href: '/audit', label: 'Audit log', icon: '⌕' },
];

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function logout() {
    setBusy(true);
    try { await fetch('/api/auth/logout', { method: 'POST' }); } finally {
      router.replace('/login'); router.refresh();
    }
  }

  const nav = (
    <nav className="flex-1 space-y-1 p-3">
      {NAV.map((n) => {
        const active = path === n.href || path.startsWith(n.href + '/');
        return (
          <Link
            key={n.href} href={n.href} onClick={() => setOpen(false)}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${active ? 'bg-brand-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`}
          >
            <span aria-hidden className="w-4 text-center">{n.icon}</span>{n.label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen md:flex">
      {/* desktop sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col bg-slate-900 md:sticky md:top-0 md:flex md:h-screen">
        <div className="px-5 py-5"><p className="text-base font-semibold text-white">RouteVan POS</p><p className="text-xs text-slate-400">Super Admin</p></div>
        {nav}
        <div className="p-3"><Button variant="ghost" className="w-full !text-slate-300 hover:!bg-slate-800" onClick={logout} loading={busy}>Sign out</Button></div>
      </aside>

      {/* mobile bar + drawer */}
      <div className="sticky top-0 z-30 flex items-center justify-between bg-slate-900 px-4 py-3 md:hidden">
        <p className="font-semibold text-white">RouteVan · Super Admin</p>
        <button aria-label="Menu" onClick={() => setOpen(true)} className="text-xl text-white">☰</button>
      </div>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-slate-900">
            <div className="px-5 py-5"><p className="font-semibold text-white">RouteVan POS</p></div>
            {nav}
            <div className="p-3"><Button variant="ghost" className="w-full !text-slate-300" onClick={logout} loading={busy}>Sign out</Button></div>
          </aside>
        </div>
      )}

      <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8"><div className="mx-auto max-w-6xl">{children}</div></main>
    </div>
  );
}
