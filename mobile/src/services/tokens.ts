import * as SecureStore from 'expo-secure-store';

const KEY = 'routevan.tokens';
export interface Tokens { accessToken: string; refreshToken: string }
let mem: Tokens | null = null;
let loaded = false;

export async function loadTokens(): Promise<Tokens | null> {
  if (loaded) return mem;
  try { const raw = await SecureStore.getItemAsync(KEY); mem = raw ? (JSON.parse(raw) as Tokens) : null; } catch { mem = null; }
  loaded = true;
  return mem;
}
export async function saveTokens(t: Tokens | null) {
  mem = t; loaded = true;
  try { if (t) await SecureStore.setItemAsync(KEY, JSON.stringify(t)); else await SecureStore.deleteItemAsync(KEY); } catch { /* keep in memory */ }
}
