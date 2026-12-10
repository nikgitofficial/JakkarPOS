import { Redirect, Stack, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import '../src/services/tracking'; // defines the background location task at load time
import { startSyncWorker, syncNow } from '../src/services/sync';
import { Logo, LogoLoader } from '../src/components/ui';
import { applyTracking } from '../src/services/tracking-controller';
import { useAuth } from '../src/store/auth';
import { C } from '../src/theme';

function Gate() {
  const { ready, hydrated, signedIn, blocked } = useAuth();
  const segments = useSegments();
  const { bottom } = useSafeAreaInsets();

  useEffect(() => { useAuth.getState().init(); }, []);

  // sync worker + tracking only while a session is active
  useEffect(() => {
    if (!signedIn || blocked) return;
    const stop = startSyncWorker();
    return stop;
  }, [signedIn, blocked]);

  useEffect(() => {
    // sharing starts only when the salesman taps "Start sharing"; here it is resumed after a restart or stopped when the session ends
    if (!ready) return;
    applyTracking();
  }, [signedIn, ready, blocked]);

  if (!ready || !hydrated) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' }}><StatusBar style="dark" /><Logo full size={200} /><LogoLoader size={56} text="Starting…" style={{ marginTop: 16 }} /></View>;

  const top = segments[0] as string | undefined;
  const inAuth = top === '(auth)';
  let target: string | null = null;
  if (blocked) {
    if (signedIn && (blocked === 'ACCESS_EXPIRED' || blocked === 'ACCESS_NONE')) target = top === 'subscription' ? null : '/subscription';
    else target = segments.join('/') === '(auth)/status' ? null : '/(auth)/status';
  } else if (!signedIn) target = inAuth ? null : '/(auth)/login';
  else if (inAuth || !top) target = '/(tabs)';
  if (target) return <Redirect href={target as any} />;

  return (
    <Stack screenOptions={{ headerStyle: { backgroundColor: C.primary }, headerTintColor: '#fff', headerTitleStyle: { fontWeight: '700' }, contentStyle: { backgroundColor: C.bg, paddingBottom: bottom } }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }} />
      <Stack.Screen name="(auth)" options={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }} />
      <Stack.Screen name="cart" options={{ title: 'Cart' }} />
      <Stack.Screen name="pay" options={{ title: 'Payment' }} />
      <Stack.Screen name="invoice/[id]" options={{ title: 'Sales Invoice' }} />
      <Stack.Screen name="customer/[id]" options={{ title: 'Customer' }} />
      <Stack.Screen name="picklists" options={{ title: 'My picklists' }} />
      <Stack.Screen name="stock-card" options={{ title: 'Stock card' }} />
      <Stack.Screen name="stock-count" options={{ title: 'Stock on hand' }} />
      <Stack.Screen name="reconcile" options={{ title: 'Remittance & count' }} />
      <Stack.Screen name="outbox" options={{ title: 'Sync status' }} />
      <Stack.Screen name="change-password" options={{ title: 'Change password' }} />
      <Stack.Screen name="subscription" options={{ title: 'Subscription' }} />
      <Stack.Screen name="tracking" options={{ title: 'Location sharing' }} />
    </Stack>
  );
}

export default function Root() {
  return (<SafeAreaProvider><StatusBar style="light" /><Gate /></SafeAreaProvider>);
}
