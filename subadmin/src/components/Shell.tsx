'use client';
import { Logo } from './Logo';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { apiRaw } from '@/lib/api';
import { cx, PageLoading, Splash } from './ui';

const NAV: { href: string; label: string; icon: string; group?: string }[] = [
  { href: '/', label: 'Dashboard', icon: '▦' },
  { href: '/users', label: 'Mobile users / Vans', icon: '🚐', group: 'Operations' },
  { href: '/picklists', label: 'Picklists', icon: '📋' },
  { href: '/stock-on-hand', label: 'Stock on hand', icon: '🧮' },
  { href: '/stock-card', label: 'Stock card', icon: '🗂' },
  { href: '/reconciliation', label: 'Remittance & recon', icon: '⚖' },
  { href: '/sales', label: 'Sales', icon: '🧾' },
  { href: '/customers', label: 'Customers', icon: '👥' },
  { href: '/inventory', label: 'Inventory', icon: '📦', group: 'Inventory' },
  { href: '/warehouses', label: 'Warehouses', icon: '🏬' },
  { href: '/suppliers', label: 'Suppliers', icon: '🚚' },
  { href: '/inventory/receive', label: 'Receive stock', icon: '📥' },
  { href: '/inventory/transfer', label: 'Transfer stock', icon: '🔁' },
  { href: '/inventory/movements', label: 'Warehouse movements', icon: '↔' },
  { href: '/inventory/receipts', label: 'Stock receipts', icon: '🧾' },
  { href: '/items', label: 'Items / products', icon: '🏷', group: 'Catalog' },
  { href: '/price-lists', label: 'Price lists', icon: '💲' },
  { href: '/reports', label: 'Reports', icon: '📊', group: 'Reports & tax' },
  { href: '/settings/tax', label: 'BIR / Tax settings', icon: '⚙' },
  { href: '/tracking', label: 'Map tracking', icon: '📍', group: 'Fleet' },
  { href: '/dmr', label: 'Daily Monitoring (DMR)', icon: '🗓' },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState<{ name: string; business: string } | null>(null);
  // skeleton from the moment a link is clicked until the new page is on screen
  const [going, setGoing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => { setOpen(false); setGoing(false); }, [path]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const u = new URL(a.href);
      if (u.origin !== window.location.origin || u.pathname === window.location.pathname || u.pathname.startsWith('/api/')) return;
      setOpen(false); setGoing(true);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
  useEffect(() => { if (!going) return; const t = setTimeout(() => setGoing(false), 15000); return () => clearTimeout(t); }, [going]); // never stay stuck
  useEffect(() => { apiRaw('/api/me').then((d) => setWho({ name: d.account.name, business: d.account.businessName ?? '' })).catch(() => {}); }, []);
  // the most specific menu entry wins (/inventory/receive must not also light up /inventory)
  const match = (h: string) => (h === '/' ? path === '/' : path === h || path.startsWith(h + '/'));
  const best = NAV.filter((n) => match(n.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const active = (h: string) => h === best;
  async function logout() {
    setLeaving(true);
    try { await fetch('/api/auth/logout', { method: 'POST' }); window.location.href = '/login'; }
    catch { setLeaving(false); }
  }

  const nav = (
    <nav className="flex-1 overflow-y-auto px-3 py-3">
      {NAV.map((n) => (
        <div key={n.href}>
          {n.group && <div className="mb-1 mt-4 px-3 text-[11px] font-semibold uppercase tracking-wider text-ink-500">{n.group}</div>}
          <Link href={n.href} className={cx('flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm', active(n.href) ? 'bg-brand-600 font-medium text-white shadow-sm' : 'text-ink-700 hover:bg-brand-50 hover:text-brand-700')}>
            <span className="w-5 text-center text-base leading-none">{n.icon}</span>{n.label}
          </Link>
        </div>
      ))}
    </nav>
  );
  const brand = (
    <div className="flex items-center gap-3 border-b-2 border-brand-600 px-5 py-3.5">
      <Logo size={48} />
      <div className="min-w-0"><div className="text-lg font-extrabold leading-tight tracking-tight text-brand-600">JMC POS</div><div className="truncate text-xs text-ink-500">{who?.business || 'Distributor console'}</div></div>
    </div>
  );
  const foot = (
    <div className="border-t border-ink-200 p-3">
      <div className="mb-2 truncate px-2 text-xs text-ink-500">{who?.name}</div>
      <button onClick={logout} className="w-full rounded-lg px-3 py-2 text-left text-sm text-ink-700 hover:bg-brand-50 hover:text-brand-700">Sign out</button>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-ink-200 bg-white lg:flex">{brand}{nav}{foot}</aside>
      {open && <div className="no-print fixed inset-0 z-40 bg-ink-900/50 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={cx('no-print fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-white shadow-xl transition-transform lg:hidden', open ? 'translate-x-0' : '-translate-x-full')}>{brand}{nav}{foot}</aside>
      <header className="no-print sticky top-0 z-20 flex items-center gap-3 border-b-2 border-brand-600 bg-white px-4 py-2 lg:hidden">
        <button onClick={() => setOpen(true)} className="rounded p-1.5 text-xl leading-none hover:bg-ink-100" aria-label="Menu">☰</button>
        <Logo size={36} /><span className="text-lg font-extrabold tracking-tight text-brand-600">JMC POS</span>
      </header>
      <main className="print-wrap mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:py-8">
        {going && <PageLoading />}
        <div className={going ? 'hidden' : undefined}>{children}</div>
      </main>
      {leaving && <Splash text="Signing out…" />}
    </div>
  );
}
