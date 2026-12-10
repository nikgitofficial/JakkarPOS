'use client';
import { Logo } from './Logo';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

// ─────────── Toast ───────────
type T = { id: number; kind: 'ok' | 'err'; text: string };
const ToastCtx = createContext<{ ok: (s: string) => void; err: (s: string) => void }>({ ok: () => {}, err: () => {} });
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<T[]>([]);
  const idRef = useRef(0);
  const push = useCallback((kind: T['kind'], text: string) => {
    const id = ++idRef.current;
    setList((l) => [...l, { id, kind, text }]);
    setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), kind === 'err' ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={{ ok: (s) => push('ok', s), err: (s) => push('err', s) }}>
      {children}
      <div className="no-print pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(92vw,22rem)] flex-col gap-2" role="status" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={cx('pointer-events-auto rounded-lg border px-4 py-3 text-sm shadow-lg', t.kind === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700')}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ─────────── Badge ───────────
const TONES: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', red: 'bg-red-50 text-red-700 ring-red-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20', blue: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  gray: 'bg-ink-100 text-ink-600 ring-ink-400/20', violet: 'bg-violet-50 text-violet-700 ring-violet-600/20',
};
export function Badge({ tone = 'gray', children }: { tone?: keyof typeof TONES | string; children: ReactNode }) {
  return <span className={cx('inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[tone] ?? TONES.gray)}>{children}</span>;
}
const STATUS_TONE: Record<string, string> = {
  APPROVED: 'green', PENDING: 'amber', REJECTED: 'red', ACTIVE: 'green', EXPIRING_SOON: 'amber', EXPIRED: 'red', DISABLED: 'red', REVOKED: 'red', NONE: 'gray',
  COMPLETED: 'green', VOIDED: 'red', DRAFT: 'amber', FOR_DELIVERY: 'blue', ISSUED: 'green', CANCELLED: 'gray', LOAD: 'blue', RETURN: 'violet',
  VAT: 'blue', NON_VAT: 'gray', VATABLE: 'blue', VAT_EXEMPT: 'amber', ZERO_RATED: 'violet',
};
const STATUS_LABEL: Record<string, string> = { ISSUED: 'LOADED' };
export const StatusBadge = ({ s }: { s?: string | null }) => (s ? <Badge tone={STATUS_TONE[s] ?? 'gray'}>{STATUS_LABEL[s] ?? s.replace(/_/g, ' ')}</Badge> : null);

// ─────────── Layout bits ───────────
export function PageHeader({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-ink-900 sm:text-2xl">{title}</h1>
        {sub && <p className="mt-0.5 text-sm text-ink-500">{sub}</p>}
      </div>
      <div className="no-print flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}
export const Card = ({ title, right, children, className, pad = true }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) => (
  <section className={cx('card', className)}>
    {(title || right) && (
      <div className="flex items-center justify-between gap-2 border-b border-ink-100 px-4 py-3">
        <h2 className="text-sm font-semibold text-ink-800">{title}</h2>{right}
      </div>
    )}
    <div className={pad ? 'p-4' : ''}>{children}</div>
  </section>
);
export const Stat = ({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'red' | 'amber' }) => (
  <div className="card p-4">
    <div className="text-xs font-medium uppercase tracking-wide text-ink-500">{label}</div>
    <div className={cx('mt-1 text-2xl font-semibold tabular-nums', tone === 'red' ? 'text-red-600' : tone === 'amber' ? 'text-amber-600' : 'text-ink-900')}>{value}</div>
    {sub && <div className="mt-0.5 text-xs text-ink-500">{sub}</div>}
  </div>
);
export const Spinner = ({ className }: { className?: string }) => (
  <span className={cx('inline-block h-4 w-4 animate-spin rounded-full border-2 border-ink-200 border-t-brand-600', className)} aria-label="Loading" />
);
/** Grey pulsing placeholder block. */
export const Skeleton = ({ className }: { className?: string }) => <div className={cx('animate-pulse rounded-md bg-ink-200/70', className)} aria-hidden />;
/** The JMC POS mark inside a spinning red ring. */
export const LogoSpinner = ({ size = 64 }: { size?: number }) => (
  <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
    <span className="absolute inset-0 animate-spin rounded-full border-[3px] border-brand-100 border-t-brand-600" />
    <Logo size={Math.round(size * 0.64)} />
  </span>
);
/** Full-screen loader: app start, signing in, signing out. */
export const Splash = ({ text = 'Loading…' }: { text?: string }) => (
  <div role="status" className="fixed inset-0 z-[90] flex flex-col items-center justify-center gap-5 bg-white">
    <Logo full size={180} />
    <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-brand-100 border-t-brand-600" />
    <span className="text-sm font-medium text-ink-500">{text}</span>
  </div>
);
/** Logo + page-shaped skeleton shown while data loads. */
export const Loading = ({ rows = 6, text = 'Loading…' }: { text?: string; rows?: number }) => (
  <div role="status" aria-label="Loading" className="space-y-4 [.card_&]:p-4">
    <div className="flex flex-col items-center gap-2 py-4"><LogoSpinner /><span className="text-sm font-medium text-ink-500">{text}</span></div>
    <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="card space-y-2 p-4"><Skeleton className="h-3 w-1/3" /><Skeleton className="h-7 w-2/3" /></div>)}</div>
    <div className="card divide-y divide-ink-100">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 p-4"><Skeleton className="h-4 w-1/4" /><Skeleton className="h-4 w-1/3" /><Skeleton className="ml-auto h-4 w-16" /></div>
      ))}
    </div>
  </div>
);
/** Whole-page placeholder (title bar + content) shown while a page is opening. */
export const PageLoading = () => (
  <>
    <div className="mb-5 space-y-2"><Skeleton className="h-7 w-52" /><Skeleton className="h-4 w-72 max-w-full" /></div>
    <Loading />
  </>
);
export const ErrorBox = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
  <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
    {message} {onRetry && <button className="ml-2 font-medium underline" onClick={onRetry}>Retry</button>}
  </div>
);
export const Empty = ({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) => (
  <div className="py-12 text-center">
    <div className="text-sm font-medium text-ink-700">{title}</div>
    {hint && <div className="mt-1 text-sm text-ink-500">{hint}</div>}
    {children && <div className="mt-3">{children}</div>}
  </div>
);
export const Notice = ({ tone = 'blue', children }: { tone?: 'blue' | 'amber' | 'green' | 'red'; children: ReactNode }) => {
  const c = { blue: 'border-sky-200 bg-sky-50 text-sky-900', amber: 'border-amber-200 bg-amber-50 text-amber-900', green: 'border-emerald-200 bg-emerald-50 text-emerald-900', red: 'border-red-200 bg-red-50 text-red-800' }[tone];
  return <div className={cx('rounded-lg border px-4 py-3 text-sm leading-relaxed', c)}>{children}</div>;
};

/** Handles loading / error for a useApi result. */
export function Async({ state, children, empty }: { state: { data: any; error: string | null; loading: boolean; reload: () => void }; children: (d: any) => ReactNode; empty?: (d: any) => boolean }) {
  if (state.error && !state.data) return <ErrorBox message={state.error} onRetry={state.reload} />;
  if (state.loading && !state.data) return <Loading />;
  if (!state.data) return null;
  return (
    <>
      {state.loading && (
        <div role="status" className="no-print pointer-events-none fixed left-1/2 top-3 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full border border-ink-200 bg-white py-1 pl-1 pr-4 shadow-lg">
          <LogoSpinner size={32} /><span className="text-xs font-medium text-ink-600">Loading…</span>
        </div>
      )}
      {children(state.data)}
    </>
  );
}

export const Table = ({ head, children, className }: { head: ReactNode[]; children: ReactNode; className?: string }) => (
  <div className={cx('overflow-x-auto', className)}>
    <table className="w-full min-w-max border-collapse">
      <thead><tr>{head.map((h, i) => <th key={i} className="th">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-ink-100">{children}</tbody>
    </table>
  </div>
);

// ─────────── Form ───────────
export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-500">{hint}</span>}
    </label>
  );
}

// ─────────── Modal / Drawer ───────────
function useEsc(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', h);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', h); document.body.style.overflow = prev; };
  }, [open, onClose]);
}
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEsc(open, onClose);
  if (!open) return null;
  return (
    <div className="no-print fixed inset-0 z-50 flex items-end justify-center bg-ink-900/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" className={cx('flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3.5">
          <h3 className="text-base font-semibold text-ink-900">{title}</h3>
          <button onClick={onClose} className="rounded p-1 text-ink-400 hover:bg-ink-100" aria-label="Close">✕</button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-ink-100 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}
export function Drawer({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useEsc(open, onClose);
  if (!open) return null;
  return (
    <div className="no-print fixed inset-0 z-50 flex justify-end bg-ink-900/40" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3.5">
          <h3 className="text-base font-semibold text-ink-900">{title}</h3>
          <button onClick={onClose} className="rounded p-1 text-ink-400 hover:bg-ink-100" aria-label="Close">✕</button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-ink-100 px-5 py-3">{footer}</div>}
      </aside>
    </div>
  );
}

export function Confirm({ open, title, text, confirmLabel = 'Confirm', danger, busy, onConfirm, onClose }: { open: boolean; title: string; text: ReactNode; confirmLabel?: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className={danger ? 'btn-danger' : 'btn-primary'} disabled={busy} onClick={onConfirm}>{busy && <Spinner />}{confirmLabel}</button>
    </>}>
      <div className="text-sm text-ink-700">{text}</div>
    </Modal>
  );
}

// ─────────── Pagination ───────────
export function Pagination({ page, totalPages, total, onPage }: { page: number; totalPages: number; total?: number; onPage: (p: number) => void }) {
  if (totalPages <= 1 && !total) return null;
  return (
    <div className="no-print flex items-center justify-between gap-3 border-t border-ink-100 px-4 py-3 text-sm text-ink-500">
      <span>{total !== undefined ? `${new Intl.NumberFormat('en-PH').format(total)} result${total === 1 ? '' : 's'}` : ''}</span>
      <div className="flex items-center gap-2">
        <button className="btn-secondary btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <span>Page {page} of {totalPages}</span>
        <button className="btn-secondary btn-sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

export function useDebounced<T>(v: T, ms = 350): T {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button className="btn-secondary btn-sm" onClick={async () => {
      try { await navigator.clipboard.writeText(text); } catch {
        const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      }
      setDone(true); setTimeout(() => setDone(false), 1500);
    }}>{done ? 'Copied' : label}</button>
  );
}
