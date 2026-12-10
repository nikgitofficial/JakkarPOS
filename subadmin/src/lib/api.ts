'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './format';

export { ApiError };
type Q = Record<string, string | number | boolean | undefined | null>;

export function qs(q?: Q): string {
  if (!q) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

function toLogin() { if (typeof window !== 'undefined' && !location.pathname.startsWith('/login')) location.href = '/login'; }

async function parse(r: Response) {
  const j: any = await r.json().catch(() => null);
  if (r.status === 401) { toLogin(); throw new ApiError('UNAUTHORIZED', 'Your session expired. Please sign in again.', 401); }
  if (!j) throw new ApiError('BAD_RESPONSE', `Unexpected response (${r.status})`, r.status);
  if (!j.success) throw new ApiError(j.error?.code ?? 'ERROR', j.error?.message ?? 'Request failed', r.status);
  return j.data;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; query?: Q } = {}): Promise<T> {
  const r = await fetch(`/api/proxy/${path.replace(/^\//, '')}${qs(opts.query)}`, {
    method: opts.method ?? 'GET',
    headers: opts.body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  return parse(r);
}

/** Calls a non-proxy route like /api/me. */
export async function apiRaw<T = any>(url: string): Promise<T> { return parse(await fetch(url)); }

/** Downloads a CSV (or any file) from the proxy, honouring content-disposition. */
export async function download(path: string, query?: Q, fallbackName = 'export.csv') {
  const r = await fetch(`/api/proxy/${path}${qs(query)}`);
  if (!r.ok) { await parse(r); return; }
  const cd = r.headers.get('content-disposition') ?? '';
  const name = /filename="?([^";]+)"?/i.exec(cd)?.[1] ?? fallbackName;
  saveBlob(await r.blob(), name);
}
export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function useApi<T = any>(path: string | null, query?: Q, opts: { refreshMs?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);
  const key = path ? path + qs(query) : null;
  const seq = useRef(0);
  const run = useCallback(async (silent = false) => {
    if (!path) return;
    const my = ++seq.current;
    if (!silent) setLoading(true);
    try {
      const d = await api<T>(path, { query });
      if (my === seq.current) { setData(d); setError(null); }
    } catch (e: any) { if (my === seq.current) setError(e.message); }
    finally { if (my === seq.current) setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => { if (key) run(); else { setData(null); setLoading(false); } }, [key, run]);
  useEffect(() => {
    if (!opts.refreshMs || !key) return;
    const t = setInterval(() => run(true), opts.refreshMs);
    return () => clearInterval(t);
  }, [opts.refreshMs, key, run]);
  return { data, error, loading, reload: () => run(true), setData };
}

/** Fetches every page of a paged list (capped). */
export async function fetchAll<T = any>(path: string, query: Q = {}, maxPages = 10): Promise<T[]> {
  const out: T[] = [];
  for (let p = 1; p <= maxPages; p++) {
    const r = await api<{ items: T[]; totalPages: number }>(path, { query: { ...query, page: p, pageSize: 200 } });
    out.push(...r.items);
    if (p >= r.totalPages) break;
  }
  return out;
}
