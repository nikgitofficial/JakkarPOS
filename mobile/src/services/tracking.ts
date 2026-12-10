/**
 * Van location sharing — same flow as the DTMTS driver app.
 *  - The salesman taps "Start sharing" at the start of his route: the server logs a session (phone + IP) and GPS starts.
 *    "Stop sharing" (or logging out) ends it. Nothing is shared until he starts.
 *  - Background: expo-task-manager + Location.startLocationUpdatesAsync with an Android foreground-service notification
 *    (needs the installed development/production build, not Expo Go). Foreground fallback: Location.watchPositionAsync.
 *  - Fixes are queued in AsyncStorage (survives restarts / offline) and POSTed to /mobile/location in chunks <= 200.
 *  - Offline-first: if Start/Stop can't reach the server, it is remembered and sent by the sync worker later.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { ApiError } from '../api/client';
import * as E from '../api/endpoints';
import type { DeviceInfo, Ping } from '../api/types';
import { appendPings, chunk, cleanPing } from '../lib/ping-queue';
import { keepFix, type StartResult } from '../lib/track';

export const BG_TASK = 'routevan-background-location';
const QUEUE_KEY = 'routevan.pings';
const META_KEY = 'routevan.trackmeta';
const ON_KEY = 'routevan.sharing';          // '1' while the salesman is sharing (read by the background task too)
const PENDING_KEY = 'routevan.trackpending'; // a Start / Stop that could not reach the server yet
const INTERVAL_MS = 15_000;

export type { StartResult };
export type TrackingMode = 'off' | 'foreground' | 'background' | 'denied';
export type Meta = {
  lastSentAt: number | null;
  last: { lat: number; lng: number; accuracy: number | null; speed: number | null; at: number } | null;
  error: string | null;
};
export const EMPTY_META: Meta = { lastSentAt: null, last: null, error: null };
type Pending = { op: 'start' } | { op: 'stop'; reason: 'driver' | 'logout' } | null;

// ---- small persisted state (plain AsyncStorage so the background task can use it without React/zustand) ----
let writeChain: Promise<unknown> = Promise.resolve();
const serial = <T,>(fn: () => Promise<T>) => { const p = writeChain.then(fn, fn); writeChain = p.catch(() => {}); return p; };
async function readJson<T>(key: string, fallback: T): Promise<T> {
  try { const r = await AsyncStorage.getItem(key); return r ? (JSON.parse(r) as T) : fallback; } catch { return fallback; }
}
const readQueue = () => readJson<Ping[]>(QUEUE_KEY, []);
export const enqueuePings = (add: Ping[]) => serial(async () => { await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(appendPings(await readQueue(), add))); });
export const queuedPingCount = async () => (await readQueue()).length;
export const clearPings = () => serial(() => AsyncStorage.removeItem(QUEUE_KEY));

export async function getMeta(): Promise<Meta> { return { ...EMPTY_META, ...(await readJson<Partial<Meta>>(META_KEY, {})) }; }
const patchMeta = (p: Partial<Meta>) => serial(async () => { await AsyncStorage.setItem(META_KEY, JSON.stringify({ ...(await getMeta()), ...p })); });

export const isSharingOn = async () => (await AsyncStorage.getItem(ON_KEY).catch(() => null)) === '1';
const setOn = (on: boolean) => (on ? AsyncStorage.setItem(ON_KEY, '1') : AsyncStorage.removeItem(ON_KEY)).catch(() => {});
const getPending = () => readJson<Pending>(PENDING_KEY, null);
const setPending = (p: Pending) => (p ? AsyncStorage.setItem(PENDING_KEY, JSON.stringify(p)) : AsyncStorage.removeItem(PENDING_KEY)).catch(() => {});

const s80 = (v: unknown) => (v == null || v === '' ? null : String(v).slice(0, 80));
/** Which phone is sharing (shown in the sub-admin's session log). No extra native module needed. */
export function deviceInfo(): DeviceInfo {
  const pc = (Platform.constants ?? {}) as Record<string, unknown>;
  return {
    name: s80(Constants.deviceName), brand: s80(pc.Brand ?? pc.Manufacturer ?? (Platform.OS === 'ios' ? 'Apple' : null)), model: s80(pc.Model),
    osName: Platform.OS === 'ios' ? s80(pc.systemName ?? 'iOS') : Platform.OS === 'android' ? 'Android' : s80(Platform.OS),
    osVersion: s80(pc.Release ?? pc.osVersion ?? Platform.Version), appVersion: s80(Constants.expoConfig?.version),
  };
}

const isNetwork = (e: unknown) => (e as ApiError)?.network === true || (e as ApiError)?.status === 0;

// ---- fixes ----
let lastKept = 0;
async function toPing(l: Location.LocationObject): Promise<Ping> {
  let batteryPct: number | undefined;
  try { const b = await Battery.getBatteryLevelAsync(); if (b >= 0) batteryPct = Math.round(b * 100); } catch { /* optional */ }
  return cleanPing({
    lat: l.coords.latitude, lng: l.coords.longitude, accuracyM: l.coords.accuracy ?? undefined,
    speedMps: l.coords.speed ?? undefined, heading: l.coords.heading ?? undefined, batteryPct,
    recordedAt: new Date(l.timestamp || Date.now()).toISOString(),
  });
}
async function takeFixes(locs: Location.LocationObject[], force = false) {
  const pings: Ping[] = [];
  for (const l of locs) {
    const f = { timestamp: l.timestamp || Date.now(), accuracy: l.coords.accuracy };
    if (!force && !keepFix(f, lastKept)) continue;
    if (force && f.accuracy != null && f.accuracy > 100) continue;
    lastKept = f.timestamp;
    pings.push(await toPing(l));
  }
  if (!pings.length) return;
  await enqueuePings(pings);
  const p = pings[pings.length - 1]!;
  await patchMeta({ last: { lat: p.lat, lng: p.lng, accuracy: p.accuracyM ?? null, speed: p.speedMps ?? null, at: Date.parse(p.recordedAt) } });
}

// ---- server session ----
/** Sends a Start / Stop that was made offline. Called before every upload (the sync worker runs it too). */
async function settlePending() {
  const p = await getPending();
  if (!p) return;
  try {
    if (p.op === 'start') await E.startTracking({ device: deviceInfo(), resume: true });
    else await E.stopTracking(p.reason);
    await setPending(null);
  } catch (e) {
    if (!isNetwork(e)) await setPending(null); // refused for good (e.g. subscription): don't retry forever
  }
}

// ---- upload ----
let flushing = false;
/** Send queued fixes in chunks of <=200; stops on the first failure, keeping what was not sent. */
export async function flushPings(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    await settlePending();
    const q = await readQueue();
    if (!q.length) return 0;
    const done = new Set<string>();
    let serverSharing: boolean | undefined;
    for (const part of chunk(q)) {
      try {
        const r = await E.postLocation(part);
        serverSharing = r.sharing;
        part.forEach((p) => done.add(p.recordedAt)); sent += part.length;
      } catch (e) {
        // a rejected (4xx, non-auth) chunk would block the queue forever: drop it; keep on network / auth / server errors
        const a = e as ApiError;
        if (a.status >= 400 && a.status < 500 && ![401, 402, 403, 408, 429].includes(a.status)) part.forEach((p) => done.add(p.recordedAt));
        await patchMeta({ error: isNetwork(e) ? 'No connection. Updates are saved and will send automatically.' : a.status === 401 ? 'Session ended. Please log in again.' : a.message });
        break;
      }
    }
    if (done.size) await serial(async () => { await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify((await readQueue()).filter((p) => !done.has(p.recordedAt)))); });
    if (sent) {
      await patchMeta({ lastSentAt: Date.now(), error: null });
      // the server closes a session after 30 min without GPS (tunnel, dead zone): reopen it while still sharing
      if (serverSharing === false && (await isSharingOn())) {
        await E.startTracking({ device: deviceInfo(), resume: true }).catch((e) => { if (isNetwork(e)) return setPending({ op: 'start' }); });
      }
    }
  } finally { flushing = false; }
  return sent;
}

// ---- background task (defined at module load; this file is imported from app/_layout.tsx) ----
try {
  if (!TaskManager.isTaskDefined(BG_TASK)) {
    TaskManager.defineTask(BG_TASK, async ({ data, error }: any) => {
      if (error || !data?.locations?.length) return;
      await takeFixes(data.locations as Location.LocationObject[]);
      flushPings().catch(() => {});
    });
  }
} catch { /* Expo Go / unsupported */ }

// ---- local GPS ----
let fgSub: Location.LocationSubscription | null = null;
let mode: TrackingMode = 'off';
export const trackingMode = () => mode;

export async function hasForegroundPermission() {
  try { return (await Location.getForegroundPermissionsAsync()).granted; } catch { return false; }
}
async function hasBackgroundPermission() {
  try { return (await Location.getBackgroundPermissionsAsync()).granted; } catch { return false; }
}
const bgRunning = () => Location.hasStartedLocationUpdatesAsync(BG_TASK).catch(() => false);

/** Starts GPS updates (background if allowed, else while the app is open). Never prompts. */
async function startUpdates(foregroundOnly: boolean): Promise<TrackingMode> {
  if (!foregroundOnly && (await hasBackgroundPermission())) {
    try {
      if (!(await bgRunning())) {
        await Location.startLocationUpdatesAsync(BG_TASK, {
          accuracy: Location.Accuracy.High, timeInterval: INTERVAL_MS, distanceInterval: 0, // keep reporting while parked at a store
          activityType: Location.ActivityType.AutomotiveNavigation, pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true,
          foregroundService: Platform.OS === 'android' ? {
            notificationTitle: 'Sharing live location',
            notificationBody: 'Your sub-admin can see your van. Stop sharing in JMC POS when your route is done.',
            notificationColor: '#D90B0B',
          } : undefined,
        });
      }
      return (mode = 'background');
    } catch { /* Expo Go: fall back to foreground tracking */ }
  }
  if (!fgSub) {
    fgSub = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, timeInterval: INTERVAL_MS, distanceInterval: 0 },
      (l) => { takeFixes([l]).then(() => flushPings()).catch(() => {}); },
    );
  }
  return (mode = 'foreground');
}

async function stopUpdates() {
  try { fgSub?.remove(); } catch { /* ignore */ }
  fgSub = null;
  try { if (await bgRunning()) await Location.stopLocationUpdatesAsync(BG_TASK); } catch { /* ignore */ }
  mode = 'off';
}

/** Send one fix right away so the sub-admin's map shows the van immediately. */
async function firstFix() {
  try {
    const cur = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>((r) => setTimeout(() => r(null), 10_000)),
    ]);
    if (cur) await takeFixes([cur], true);
  } catch { /* the regular updates deliver the first fix */ }
  flushPings().catch(() => {});
}

// ---- public API (used by tracking-controller) ----

/**
 * "Start sharing". Asks for permissions when needed. `foregroundOnly` = the salesman chose to share only while the app is open.
 * Throws an ApiError when the server refuses (e.g. expired subscription); works offline (the session is opened later).
 */
export async function startSharing(foregroundOnly = false): Promise<{ result: StartResult; mode: TrackingMode }> {
  if (!(await Location.hasServicesEnabledAsync().catch(() => true))) return { result: 'services-off', mode };
  let fg = await Location.getForegroundPermissionsAsync();
  if (!fg.granted) fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) return { result: 'denied', mode: (mode = 'denied') };
  if (!foregroundOnly) {
    // a van must keep reporting with the screen off, so "Allow all the time" is asked for
    let bg = false;
    try { bg = (await Location.getBackgroundPermissionsAsync()).granted || (await Location.requestBackgroundPermissionsAsync()).granted; } catch { /* Expo Go */ }
    if (!bg) return { result: 'background-denied', mode };
  }

  try { await E.startTracking({ device: deviceInfo(), resume: false }); await setPending(null); }
  catch (e) { if (!isNetwork(e)) throw e; await setPending({ op: 'start' }); }

  await setOn(true);
  await patchMeta({ error: null });
  lastKept = 0;
  const m = await startUpdates(foregroundOnly);
  firstFix();
  return { result: 'ok', mode: m };
}

/** On app start / login while the salesman is still sharing: restart GPS without prompting and keep the open session. */
export async function resumeSharing(): Promise<TrackingMode> {
  if (!(await isSharingOn())) { await stopUpdates(); return 'off'; }
  if (!(await hasForegroundPermission())) { await stopUpdates(); return (mode = 'denied'); }
  const m = await startUpdates(false);
  const pending = await getPending();
  if (!pending) E.startTracking({ device: deviceInfo(), resume: true }).catch((e) => { if (isNetwork(e)) setPending({ op: 'start' }); });
  else settlePending().catch(() => {});
  return m;
}

/** "Stop sharing" (reason "driver") or logout. Sends what is queued first. */
export async function stopSharing(reason: 'driver' | 'logout' = 'driver') {
  const wasOn = await isSharingOn();
  await stopUpdates();
  await setOn(false);
  await flushPings().catch(() => 0);
  if (wasOn || (await getPending())?.op === 'start') {
    try { await E.stopTracking(reason); await setPending(null); }
    catch (e) { await setPending(isNetwork(e) && reason !== 'logout' ? { op: 'stop', reason } : null); }
  }
  if (reason === 'logout') { await clearPings(); await setPending(null); await AsyncStorage.removeItem(META_KEY).catch(() => {}); } // never send one salesman's fixes as the next one's
}

/** Stops GPS on this phone only (session lost / account blocked). The server closes the session after 30 min. */
export const stopLocalOnly = () => stopUpdates();

/** One-shot position for a sale; never prompts, gives up after 4 s. */
export async function currentCoords(): Promise<{ lat: number; lng: number } | null> {
  try {
    if (!(await hasForegroundPermission())) return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 120_000 });
    if (last) return { lat: last.coords.latitude, lng: last.coords.longitude };
    const cur = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((r) => setTimeout(() => r(null), 4000)),
    ]);
    return cur ? { lat: cur.coords.latitude, lng: cur.coords.longitude } : null;
  } catch { return null; }
}
