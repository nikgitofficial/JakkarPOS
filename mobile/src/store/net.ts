import { create } from 'zustand';

interface NetState {
  online: boolean; syncing: boolean; lastSyncAt: string | null; lastError: string | null;
  set: (p: Partial<Omit<NetState, 'set'>>) => void;
}
export const useNet = create<NetState>((set) => ({ online: true, syncing: false, lastSyncAt: null, lastError: null, set: (p) => set(p) }));
