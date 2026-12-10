import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { jsonStorage } from '../lib/storage';
import * as ob from '../lib/outbox';

interface OutboxState {
  entries: ob.OutboxEntry[];
  enqueue: (e: Omit<ob.OutboxEntry, 'seq' | 'status' | 'attempts'>) => void;
  remove: (clientId: string) => void;
  attention: (clientId: string, err: { code: string; message: string }) => void;
  retry: (clientId: string) => void;
  bump: (clientId: string) => void;
}

export const useOutbox = create<OutboxState>()(
  persist(
    (set) => ({
      entries: [],
      enqueue: (e) => set((s) => ({ entries: ob.enqueue(s.entries, e) })),
      remove: (id) => set((s) => ({ entries: ob.remove(s.entries, id) })),
      attention: (id, err) => set((s) => ({ entries: ob.markAttention(s.entries, id, err) })),
      retry: (id) => set((s) => ({ entries: ob.markRetry(s.entries, id) })),
      bump: (id) => set((s) => ({ entries: ob.bumpAttempts(s.entries, id) })),
    }),
    { name: 'routevan.outbox', storage: jsonStorage },
  ),
);
