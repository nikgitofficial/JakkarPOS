/** Pure helpers for van location sharing (no React Native imports, so they run in `npm test`). */

/** Fixes worse than this are dropped (sale coordinates are unaffected). */
export const MAX_ACCURACY_M = 100;
/** Keep at most one fix per this many ms (the phone may deliver a burst). */
export const MIN_GAP_MS = 12_000;

/** Keep a fix if it is accurate enough and far enough in time from the last kept one. */
export function keepFix(f: { timestamp: number; accuracy?: number | null }, lastKeptAt: number) {
  if (f.accuracy != null && f.accuracy > MAX_ACCURACY_M) return false;
  return f.timestamp - lastKeptAt >= MIN_GAP_MS;
}

/** "just now", "42s ago", "3 min ago", "2 h ago". */
export function ago(t: number | null | undefined, now: number) {
  if (!t) return '—';
  const sec = Math.max(0, Math.round((now - t) / 1000));
  if (sec < 5) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  const m = Math.floor(sec / 60);
  return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`;
}

export const kmh = (mps: number | null | undefined) => (mps == null || mps < 0 ? null : Math.round(mps * 3.6));

export type StartResult = 'ok' | 'denied' | 'background-denied' | 'services-off';
