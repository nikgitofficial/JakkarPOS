import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { jsonStorage } from '../lib/storage';

interface PrinterState {
  address: string | null;
  name: string | null;
  autoPrint: boolean;
  select: (address: string, name: string) => void;
  forget: () => void;
  setAutoPrint: (v: boolean) => void;
}

/** The paired Bluetooth receipt printer (same idea as Suki Store POS). */
export const usePrinter = create<PrinterState>()(
  persist(
    (set) => ({
      address: null, name: null, autoPrint: true,
      select: (address, name) => set({ address, name }),
      forget: () => set({ address: null, name: null }),
      setAutoPrint: (autoPrint) => set({ autoPrint }),
    }),
    { name: 'routevan.printer', storage: jsonStorage },
  ),
);
