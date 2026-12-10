import { API_URL, REQUEST_TIMEOUT_MS } from '../config';
import { loadTokens, saveTokens, type Tokens } from '../services/tokens';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any, public network = false) { super(message); }
}

/** Hooks wired by the auth store (avoids an import cycle). */
export const hooks: {
  onAuthLost: (reason: string) => void;
  onBlocked: (code: string, message: string) => void;
  onTokens: (account: any, subscription: any) => void;
} = { onAuthLost: () => {}, onBlocked: () => {}, onTokens: () => {} };

async function raw(method: string, path: string, body: unknown, token: string | null, timeoutMs = REQUEST_TIMEOUT_MS) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(API_URL + path, {
      method, signal: ctl.signal,
      headers: { 'content-type': 'application/json', accept: 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let json: any = null;
    try { json = await r.json(); } catch { /* non-JSON */ }
    if (r.ok && json?.success) return json.data;
    const err = json?.error;
    throw new ApiError(r.status, err?.code ?? `HTTP_${r.status}`, err?.message ?? `Request failed (${r.status})`, err?.details);
  } catch (e: any) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, 'NETWORK', e?.name === 'AbortError' ? 'The server took too long to respond.' : 'No internet connection.', undefined, true);
  } finally { clearTimeout(timer); }
}

let refreshing: Promise<Tokens> | null = null;

/** Single-flight rotating refresh: concurrent 401s share one POST /auth/refresh. */
export function refreshTokens(): Promise<Tokens> {
  if (!refreshing) {
    refreshing = (async () => {
      const cur = await loadTokens();
      if (!cur) throw new ApiError(401, 'TOKEN_MISSING', 'Please log in again.');
      const d = await raw('POST', '/auth/refresh', { refreshToken: cur.refreshToken }, null);
      const t = { accessToken: d.accessToken as string, refreshToken: d.refreshToken as string };
      await saveTokens(t); // persist the rotated token before anything else can use it
      hooks.onTokens(d.account, d.subscription);
      return t;
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

export interface ReqOpts { body?: unknown; query?: Record<string, string | number | undefined>; auth?: boolean; timeoutMs?: number }

export async function api<T = any>(method: string, path: string, o: ReqOpts = {}): Promise<T> {
  const auth = o.auth !== false;
  let url = path;
  if (o.query) {
    const qs = Object.entries(o.query).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
    if (qs) url += `?${qs}`;
  }
  const handle = (e: ApiError) => {
    if (e.status === 402) hooks.onBlocked(e.code, e.message);
    else if (e.status === 403 && /^ACCESS_/.test(e.code)) hooks.onBlocked(e.code, e.message);
    throw e;
  };
  if (!auth) { try { return await raw(method, url, o.body, null, o.timeoutMs); } catch (e) { return handle(e as ApiError); } }

  const t = await loadTokens();
  if (!t) { hooks.onAuthLost('no-token'); throw new ApiError(401, 'TOKEN_MISSING', 'Please log in again.'); }
  try {
    return await raw(method, url, o.body, t.accessToken, o.timeoutMs);
  } catch (e) {
    const err = e as ApiError;
    if (err.status !== 401) return handle(err);
    let fresh: Tokens;
    try { fresh = await refreshTokens(); } catch (re) {
      const r = re as ApiError;
      if (r.network) throw r; // offline / server down: keep the session, try later
      if (r.status === 403 && /^ACCESS_/.test(r.code)) { hooks.onBlocked(r.code, r.message); throw r; }
      await saveTokens(null); hooks.onAuthLost('refresh-failed'); throw r;
    }
    try { return await raw(method, url, o.body, fresh.accessToken, o.timeoutMs); } catch (e2) { return handle(e2 as ApiError); }
  }
}
