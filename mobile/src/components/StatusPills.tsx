import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { forUser } from '../lib/outbox';
import { useTrackingState } from '../services/tracking-controller';
import { syncNow } from '../services/sync';
import { useAuth } from '../store/auth';
import { useNet } from '../store/net';
import { useOutbox } from '../store/outbox';
import { useSettings } from '../store/settings';
import { C } from '../theme';

export function usePendingCount() {
  const uid = useAuth((s) => s.account?.id) ?? '';
  const entries = useOutbox((s) => s.entries);
  const mine = forUser(entries, uid);
  return { pending: mine.filter((e) => e.status === 'pending').length, attention: mine.filter((e) => e.status === 'attention').length };
}

/** Header badge: offline / N pending sync / needs attention. Tap = sync now. */
export function SyncBadge() {
  const router = useRouter();
  const { pending, attention } = usePendingCount();
  const online = useNet((s) => s.online); const syncing = useNet((s) => s.syncing);
  const total = pending + attention;
  if (online && !total && !syncing) return null;
  const bad = attention > 0; const color = bad ? C.bad : !online ? C.warn : C.primary;
  return (
    <Pressable onPress={() => (total ? router.push('/outbox') : syncNow())} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 16, paddingHorizontal: 10, height: 32, marginRight: 6 }}>
      <Ionicons name={!online ? 'cloud-offline' : syncing ? 'sync' : 'cloud-upload'} size={16} color={color} />
      <Text style={{ color, fontWeight: '800', fontSize: 12, marginLeft: 4 }}>{!online && !total ? 'Offline' : total ? `${total} to sync` : 'Syncing'}</Text>
    </Pressable>
  );
}

/** Always-visible "Location sharing" indicator (the app reports the salesman's position to his sub-admin). */
export function LocationPill() {
  const router = useRouter();
  const enabled = useSettings((s) => s.trackingEnabled);
  const mode = useTrackingState((s) => s.mode);
  const live = enabled && (mode === 'foreground' || mode === 'background');
  const label = !enabled ? 'Not sharing' : mode === 'denied' ? 'Location blocked' : 'Sharing live';
  const color = live ? C.good : enabled ? C.warn : '#E8ECF4';
  return (
    <Pressable onPress={() => router.push('/tracking')} accessibilityLabel={label} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 16, paddingHorizontal: 10, height: 32, marginRight: 8 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: live ? C.good : enabled ? C.warn : '#98A2B6', marginRight: 6 }} />
      <Text style={{ fontSize: 12, fontWeight: '700', color: live ? C.good : enabled ? C.warn : C.muted }}>{label}</Text>
    </Pressable>
  );
}

export const HeaderRight = () => <View style={{ flexDirection: 'row', alignItems: 'center' }}><SyncBadge /><LocationPill /></View>;


