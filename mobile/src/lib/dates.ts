/** The business runs on Philippine time (UTC+8, no DST). Mirrors backend/src/lib/dates.ts. */
const OFFSET_MS = 8 * 3_600_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const ymd = (d: Date) => new Date(d.getTime() + OFFSET_MS).toISOString().slice(0, 10);
export const todayManila = (now = new Date()) => ymd(now);
const addDays = (s: string, n: number) => ymd(new Date(Date.parse(`${s}T00:00:00.000Z`) - OFFSET_MS + n * 86_400_000));
export const isYmd = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

export type RangePreset = 'TODAY' | 'YESTERDAY' | 'LAST7' | 'MONTH' | 'CUSTOM';
export function presetRange(p: Exclude<RangePreset, 'CUSTOM'>, now = new Date()): { from: string; to: string } {
  const t = todayManila(now);
  if (p === 'TODAY') return { from: t, to: t };
  if (p === 'YESTERDAY') { const y = addDays(t, -1); return { from: y, to: y }; }
  if (p === 'LAST7') return { from: addDays(t, -6), to: t };
  return { from: `${t.slice(0, 7)}-01`, to: t };
}

/** "2026-12-06" -> "Dec 6, 2026" */
export function formatYmd(s: string) {
  const [y, m, d] = s.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}
export function formatDateTime(iso: string) {
  const d = new Date(new Date(iso).getTime() + OFFSET_MS);
  let h = d.getUTCHours(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()} ${h}:${String(d.getUTCMinutes()).padStart(2, '0')} ${ap}`;
}
export function formatTime(iso: string) {
  const d = new Date(new Date(iso).getTime() + OFFSET_MS);
  let h = d.getUTCHours(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return `${h}:${String(d.getUTCMinutes()).padStart(2, '0')} ${ap}`;
}
