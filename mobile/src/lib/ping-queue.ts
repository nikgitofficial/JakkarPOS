import type { Ping } from '../api/types';

export const MAX_QUEUE = 5000;
export const CHUNK = 200;

/** Append pings (de-duplicated by recordedAt), keep newest MAX_QUEUE. */
export function appendPings(queue: Ping[], add: Ping[], max = MAX_QUEUE): Ping[] {
  const seen = new Set(queue.map((p) => p.recordedAt));
  const merged = [...queue];
  for (const p of add) if (!seen.has(p.recordedAt)) { seen.add(p.recordedAt); merged.push(p); }
  return merged.length > max ? merged.slice(merged.length - max) : merged;
}
export function chunk<T>(arr: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}
/** Only keep the fields the backend accepts, in range. */
export function cleanPing(p: Ping): Ping {
  const o: Ping = { lat: p.lat, lng: p.lng, recordedAt: p.recordedAt };
  if (p.accuracyM != null && p.accuracyM >= 0) o.accuracyM = p.accuracyM;
  if (p.speedMps != null && p.speedMps >= 0) o.speedMps = p.speedMps; // GPS reports -1 when unknown
  if (p.heading != null && p.heading >= 0 && p.heading <= 360) o.heading = p.heading;
  if (p.batteryPct != null) o.batteryPct = Math.max(0, Math.min(100, Math.round(p.batteryPct)));
  return o;
}
