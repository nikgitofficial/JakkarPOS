import { create } from 'zustand';
import { authHooks, useAuth } from '../store/auth';
import { useSettings } from '../store/settings';
import { resumeSharing, startSharing, stopLocalOnly, stopSharing, type StartResult, type TrackingMode } from './tracking';

export const useTrackingState = create<{ mode: TrackingMode; busy: boolean }>(() => ({ mode: 'off', busy: false }));

/**
 * Runs on app start, login and account changes. Sharing only starts when the salesman taps "Start sharing";
 * here we only resume it (after a restart) or stop GPS on this phone when the session is gone.
 */
export async function applyTracking() {
  const { signedIn, blocked } = useAuth.getState();
  if (signedIn && !blocked && useSettings.getState().trackingEnabled) {
    const mode = await resumeSharing();
    if (mode === 'off') useSettings.getState().setTracking(false); // stopped elsewhere (e.g. older build)
    useTrackingState.setState({ mode });
  } else {
    await stopLocalOnly();
    useTrackingState.setState({ mode: 'off' });
  }
}

/** "Start sharing" button. Throws when the server refuses (message is user-facing). */
export async function startSharingNow(foregroundOnly = false): Promise<StartResult> {
  useTrackingState.setState({ busy: true });
  try {
    const { result, mode } = await startSharing(foregroundOnly);
    if (result === 'ok') useSettings.getState().setTracking(true);
    useTrackingState.setState({ mode });
    return result;
  } finally { useTrackingState.setState({ busy: false }); }
}

/** "Stop sharing" button. */
export async function stopSharingNow() {
  useTrackingState.setState({ busy: true });
  try {
    useSettings.getState().setTracking(false);
    await stopSharing('driver');
    useTrackingState.setState({ mode: 'off' });
  } finally { useTrackingState.setState({ busy: false }); }
}

// Logging out ends the sharing session before the tokens are cleared (DTMTS: never leave a van broadcasting).
authHooks.beforeLogout = async () => {
  if (!useSettings.getState().trackingEnabled) return;
  useSettings.getState().setTracking(false);
  await Promise.race([stopSharing('logout'), new Promise((r) => setTimeout(r, 8000))]).catch(() => {});
  useTrackingState.setState({ mode: 'off' });
};
