import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { jsonStorage } from '../lib/storage';

interface SettingsState {
  trackingEnabled: boolean;          // true while the salesman is sharing (he taps Start / Stop sharing, like the DTMTS driver app)
  trackingExplained: boolean;        // first-run explanation shown
  setTracking: (v: boolean) => void;
  setExplained: () => void;
}
export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      trackingEnabled: false, trackingExplained: false,
      setTracking: (trackingEnabled) => set({ trackingEnabled }),
      setExplained: () => set({ trackingExplained: true }),
    }),
    {
      name: 'routevan.settings', storage: jsonStorage, version: 2,
      // v1 shared location automatically whenever logged in; from v2 the salesman starts sharing himself
      migrate: (old: any, v) => (v < 2 ? { ...old, trackingEnabled: false } : old),
    },
  ),
);


