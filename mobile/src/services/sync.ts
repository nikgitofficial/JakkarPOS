import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { ApiError } from '../api/client';
import * as E from '../api/endpoints';
import { SYNC_INTERVAL_MS } from '../config';
import { classifyError, sendable } from '../lib/outbox';
import { useAuth } from '../store/auth';
import { useData } from '../store/data';
import { useNet } from '../store/net';
import { useOutbox } from '../store/outbox';
import { flushPings } from './tracking';

let running: Promise<SyncResult> | null = null;
export interface SyncResult { sent: number; attention: number; stopped: boolean; error?: string }

/** Re-download van stock / prices / customers / tax. */
export async function bootstrap() {
  const b = await E.getBootstrap();
  useData.getState().setBoot(b);
  return b;
}

async function run(): Promise<SyncResult> {
  const res: SyncResult = { sent: 0, attention: 0, stopped: false };
  const auth = useAuth.getState();
  const uid = auth.account?.id;
  if (!uid || !auth.signedIn || auth.blocked) return { ...res, stopped: true };
  useNet.getState().set({ syncing: true });
  try {
    let queue = sendable(useOutbox.getState().entries, uid);
    for (const e of queue) {
      try {
        const r = await E.postSale(e.payload);      // replayed:true is a success too
        useData.getState().cacheSale(r.sale);
        useOutbox.getState().remove(e.clientId);
        res.sent++;
      } catch (err) {
        const a = err as ApiError;
        const cls = classifyError(a);
        if (cls === 'permanent') { useOutbox.getState().attention(e.clientId, { code: a.code, message: a.message }); res.attention++; continue; }
        useOutbox.getState().bump(e.clientId);
        res.stopped = true; res.error = a.message;   // retry / auth / subscription: keep order, try again later
        break;
      }
    }
    if (!res.stopped) {
      try { await bootstrap(); useNet.getState().set({ lastSyncAt: new Date().toISOString(), lastError: null, online: true }); }
      catch (err) { res.error = (err as Error).message; }
    }
    if (res.error) useNet.getState().set({ lastError: res.error });
    flushPings().catch(() => {});
  } finally {
    useNet.getState().set({ syncing: false });
  }
  return res;
}

/** Sync the outbox (in order) and then re-bootstrap. Safe to call from anywhere; concurrent calls share one run. */
export function syncNow(): Promise<SyncResult> {
  if (!running) running = run().finally(() => { running = null; });
  return running;
}

let started = false;
export function startSyncWorker() {
  if (started) return () => {};
  started = true;
  const trigger = () => { if (useNet.getState().online) syncNow().catch(() => {}); };
  const unNet = NetInfo.addEventListener((s) => {
    const online = !!s.isConnected && s.isInternetReachable !== false;
    const was = useNet.getState().online;
    useNet.getState().set({ online });
    if (online && !was) trigger();
  });
  const unApp = AppState.addEventListener('change', (st) => { if (st === 'active') trigger(); });
  // every 30s: cheap when idle -> only sync if sales are queued, or the stock snapshot is older than 5 minutes
  const timer = setInterval(() => {
    if (AppState.currentState !== 'active') return;
    const uid = useAuth.getState().account?.id;
    const queued = uid ? sendable(useOutbox.getState().entries, uid).length > 0 : false;
    const last = useData.getState().lastBootAt;
    const stale = !last || Date.now() - Date.parse(last) > 5 * 60_000;
    if (queued || stale) trigger();
    else flushPings().catch(() => {});
  }, SYNC_INTERVAL_MS);
  trigger();
  return () => { started = false; unNet(); unApp.remove(); clearInterval(timer); };
}
