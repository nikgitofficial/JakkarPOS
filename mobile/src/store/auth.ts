import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ApiError, hooks } from '../api/client';
import * as E from '../api/endpoints';
import type { Account, Subscription } from '../api/types';
import { jsonStorage } from '../lib/storage';
import { loadTokens, saveTokens } from '../services/tokens';

/** Why the user cannot use the app right now (drives the friendly status screens). */
export type Blocked = 'APPROVAL_PENDING' | 'APPROVAL_REJECTED' | 'ACCESS_DISABLED' | 'WRONG_APP' | 'ACCESS_REVOKED' | 'ACCESS_EXPIRED' | 'ACCESS_NONE';

interface AuthState {
  ready: boolean;            // tokens + persisted state loaded
  hydrated: boolean;
  signedIn: boolean;
  account: Account | null;
  subscription: Subscription | null;
  blocked: Blocked | null;
  blockedMessage: string | null;
  sessionNote: string | null; // e.g. "Session expired"
  init: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setBlocked: (b: Blocked | null, msg?: string | null) => void;
  setSubscription: (s: Subscription | null) => void;
  markHydrated: () => void;
}

const BLOCK_CODES = ['APPROVAL_PENDING', 'APPROVAL_REJECTED', 'ACCESS_DISABLED', 'WRONG_APP', 'ACCESS_REVOKED', 'ACCESS_EXPIRED', 'ACCESS_NONE'];

/** Set by other modules (avoids an import cycle): runs before the session is cleared. */
export const authHooks: { beforeLogout: () => Promise<void> } = { beforeLogout: async () => {} };

export const useAuth = create<AuthState>()(
  persist(
    (set, get) => ({
      ready: false, hydrated: false, signedIn: false, account: null, subscription: null, blocked: null, blockedMessage: null, sessionNote: null,
      init: async () => {
        const t = await loadTokens();
        set({ ready: true, signedIn: !!t && !!get().account });
        if (t && !get().account) await saveTokens(null);
      },
      login: async (email, password) => {
        try {
          const r = await E.login(email, password);
          await saveTokens({ accessToken: r.accessToken, refreshToken: r.refreshToken });
          set({ signedIn: true, account: r.account, subscription: r.subscription, blocked: null, blockedMessage: null, sessionNote: null });
        } catch (e) {
          const err = e as ApiError;
          if (BLOCK_CODES.includes(err.code)) { set({ blocked: err.code as Blocked, blockedMessage: err.message, signedIn: false }); }
          throw e;
        }
      },
      logout: async () => {
        await authHooks.beforeLogout().catch(() => {}); // e.g. stop location sharing while the token still works
        const t = await loadTokens();
        await saveTokens(null);
        set({ signedIn: false, blocked: null, blockedMessage: null, sessionNote: null, subscription: null });
        if (t) E.logoutRemote(t.refreshToken).catch(() => {});
      },
      setBlocked: (b, msg = null) => set({ blocked: b, blockedMessage: msg }),
      setSubscription: (s) => set({ subscription: s }),
      markHydrated: () => set({ hydrated: true }),
    }),
    {
      name: 'routevan.auth', storage: jsonStorage,
      partialize: (s) => ({ account: s.account, subscription: s.subscription }),
      onRehydrateStorage: () => (state) => { state?.markHydrated(); },
    },
  ),
);

hooks.onAuthLost = () => {
  // keep local data (outbox!) — only the session ends
  useAuth.setState({ signedIn: false, sessionNote: 'Your session expired. Please log in again.' });
};
hooks.onBlocked = (code, message) => {
  if (code === 'ACCESS_PENDING') code = 'APPROVAL_PENDING';
  if (code === 'ACCESS_REJECTED') code = 'APPROVAL_REJECTED';
  if (BLOCK_CODES.includes(code)) useAuth.setState({ blocked: code as Blocked, blockedMessage: message });
};
hooks.onTokens = (account, subscription) => useAuth.setState({ account: account ?? useAuth.getState().account, subscription: subscription ?? useAuth.getState().subscription });


