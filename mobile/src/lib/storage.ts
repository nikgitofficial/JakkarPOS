import AsyncStorage from '@react-native-async-storage/async-storage';
import { createJSONStorage } from 'zustand/middleware';

export const jsonStorage = createJSONStorage(() => AsyncStorage);
export async function readJson<T>(key: string, fallback: T): Promise<T> {
  try { const r = await AsyncStorage.getItem(key); return r ? (JSON.parse(r) as T) : fallback; } catch { return fallback; }
}
export async function writeJson(key: string, v: unknown) { try { await AsyncStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ } }
