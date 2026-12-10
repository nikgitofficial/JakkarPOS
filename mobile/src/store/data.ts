import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Bootstrap, Customer, Sale } from '../api/types';
import { jsonStorage } from '../lib/storage';

interface DataState {
  boot: Bootstrap | null;       // last server snapshot (items qty = server qty, NOT minus queued sales)
  bootUserId: string | null;
  lastBootAt: string | null;
  syncedSales: Record<string, Sale>;  // clientId -> server sale (recent), so a just-synced invoice can still be opened
  syncedOrder: string[];
  setBoot: (b: Bootstrap) => void;
  addCustomer: (c: Customer) => void;
  patchCustomerBalance: (id: string, balanceCents: number) => void;
  cacheSale: (s: Sale) => void;
  clear: () => void;
}

export const useData = create<DataState>()(
  persist(
    (set) => ({
      boot: null, bootUserId: null, lastBootAt: null, syncedSales: {}, syncedOrder: [],
      setBoot: (b) => set({ boot: b, bootUserId: b.user.id, lastBootAt: new Date().toISOString() }),
      addCustomer: (c) => set((s) => s.boot ? { boot: { ...s.boot, customers: [...s.boot.customers, c].sort((a, b) => a.name.localeCompare(b.name)) } } : s),
      patchCustomerBalance: (id, balanceCents) => set((s) => s.boot ? { boot: { ...s.boot, customers: s.boot.customers.map((c) => (c.id === id ? { ...c, balanceCents } : c)) } } : s),
      cacheSale: (sale) => set((s) => {
        const order = [...s.syncedOrder.filter((x) => x !== sale.clientId), sale.clientId];
        const syncedSales = { ...s.syncedSales, [sale.clientId]: sale };
        while (order.length > 60) delete syncedSales[order.shift()!];
        return { syncedSales, syncedOrder: order };
      }),
      clear: () => set({ boot: null, bootUserId: null, lastBootAt: null, syncedSales: {}, syncedOrder: [] }),
    }),
    { name: 'routevan.data', storage: jsonStorage },
  ),
);
