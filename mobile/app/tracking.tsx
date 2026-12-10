import { useFocusEffect } from 'expo-router';
import * as Location from 'expo-location';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Platform, Pressable, Text, View } from 'react-native';
import type { ApiError } from '../src/api/client';
import PulseDot from '../src/components/PulseDot';
import { Card, Row, Screen, SectionTitle } from '../src/components/ui';
import { ago, kmh } from '../src/lib/track';
import { startSharingNow, stopSharingNow, useTrackingState } from '../src/services/tracking-controller';
import { EMPTY_META, getMeta, queuedPingCount, type Meta } from '../src/services/tracking';
import { useData } from '../src/store/data';
import { useNet } from '../src/store/net';
import { useSettings } from '../src/store/settings';
import { C, R } from '../src/theme';

/** "Location sharing": the salesman starts sharing at the start of his route and stops at the end (DTMTS driver flow). */
export default function TrackingScreen() {
  const sharing = useSettings((s) => s.trackingEnabled);
  const { mode, busy } = useTrackingState();
  const online = useNet((s) => s.online);
  const van = useData((s) => s.boot?.van);
  const [meta, setMeta] = useState<Meta>(EMPTY_META);
  const [pending, setPending] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState('');
  const [locModal, setLocModal] = useState(false);
  const [locBusy, setLocBusy] = useState(false);

  // refresh the stats every 2 s while this screen is open
  const refresh = useCallback(async () => {
    setNow(Date.now());
    const [m, p] = await Promise.all([getMeta(), queuedPingCount()]);
    setMeta(m); setPending(p);
  }, []);
  useFocusEffect(useCallback(() => {
    refresh();
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [refresh]));
  useEffect(() => { if (!sharing) setError(''); }, [sharing]);

  async function start(foregroundOnly = false) {
    setError('');
    try {
      const r = await startSharingNow(foregroundOnly);
      if (r === 'services-off') setLocModal(true);
      else if (r === 'denied') Alert.alert('Location permission needed', 'Allow location access so your sub-admin can see where your van is.',
        [{ text: 'Not now', style: 'cancel' }, { text: 'Open settings', onPress: () => Linking.openSettings() }]);
      else if (r === 'background-denied') Alert.alert('Allow location all the time',
        'To keep sharing while the screen is off, set Location to "Allow all the time" for JMC POS in settings.',
        [{ text: 'Open settings', onPress: () => Linking.openSettings() }, { text: 'Only while app is open', onPress: () => start(true) }, { text: 'Cancel', style: 'cancel' }]);
      refresh();
    } catch (e) {
      setError((e as ApiError).message ?? 'Could not start sharing.');
    }
  }

  function stop() {
    Alert.alert('Stop sharing?', 'Your sub-admin will see your van as offline. Stop when your route is done.',
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Stop sharing', style: 'destructive', onPress: async () => { await stopSharingNow(); refresh(); } }]);
  }

  // Android: the system prompt turns location on, then sharing starts. iOS: apps can't do this, so open Settings.
  async function turnOnLocation() {
    if (Platform.OS !== 'android') { setLocModal(false); Linking.openSettings(); return; }
    setLocBusy(true);
    try {
      await Location.enableNetworkProviderAsync(); // rejects if the salesman taps "No thanks"
      setLocModal(false);
      await start();
    } catch {
      setLocModal(false);
      setError('Location is still off. Turn it on to start sharing.');
    } finally { setLocBusy(false); }
  }

  const denied = sharing && mode === 'denied';
  const sub = !sharing ? 'Start sharing when you begin your route. Stop when you are done.'
    : denied ? 'Location permission is blocked. Allow location for JMC POS in your phone settings.'
    : mode === 'background' ? 'Your sub-admin can see your van. Sharing continues with the screen off.'
    : 'Your sub-admin can see your van while JMC POS is open. Background sharing needs the installed app (not Expo Go) and "Allow all the time".';
  const speed = kmh(meta.last?.speed);

  return (
    <Screen onRefresh={refresh}>
      <Card style={{ padding: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {sharing && !denied ? <PulseDot color={C.good} /> : <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: denied ? C.warn : '#98A2B6', marginHorizontal: 3 }} />}
          <Text style={{ fontSize: 18, fontWeight: '800', color: C.text }}>{sharing ? (denied ? 'Location blocked' : 'Sharing live location') : 'Location sharing is off'}</Text>
        </View>
        <Text style={{ color: C.muted, marginTop: 6, marginBottom: 16, lineHeight: 20 }}>{sub}</Text>

        <Pressable onPress={() => (sharing ? stop() : start())} disabled={busy} accessibilityRole="button"
          style={({ pressed }) => ({ backgroundColor: sharing ? C.primary : C.good, borderRadius: R.md, paddingVertical: 16, alignItems: 'center', opacity: busy ? 0.6 : pressed ? 0.85 : 1 })}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>{sharing ? 'Stop sharing' : 'Start sharing location'}</Text>}
        </Pressable>

        {error ? <Text accessibilityRole="alert" style={{ marginTop: 12, backgroundColor: C.badSoft, color: C.bad, padding: 10, borderRadius: R.sm }}>{error}</Text> : null}

        {sharing ? (
          <>
            <View style={{ flexDirection: 'row', marginTop: 18, paddingTop: 16, borderTopWidth: 1, borderTopColor: C.border }}>
              <Stat value={ago(meta.lastSentAt, now)} label="Last sent" />
              <Stat value={meta.last?.accuracy != null ? `±${Math.round(meta.last.accuracy)} m` : 'Locating…'} label="GPS accuracy" />
              <Stat value={speed != null ? `${speed} km/h` : '—'} label="Speed" />
            </View>
            {pending > 0 ? <Text style={{ marginTop: 14, textAlign: 'center', color: C.warn }}>{pending} update{pending === 1 ? '' : 's'} waiting to send{online ? '' : ' (offline)'}</Text> : null}
            {meta.error ? <Text style={{ marginTop: 8, textAlign: 'center', color: C.warn }}>{meta.error}</Text> : null}
          </>
        ) : null}
      </Card>

      <SectionTitle>My van</SectionTitle>
      <Card>
        <Row label="Van number" value={van?.vanNumber ?? '-'} /><Row label="Plate number" value={van?.plateNumber ?? '-'} />
        <Row label="Route" value={van?.route ?? '-'} /><Row label="Driver" value={van?.driverName ?? '-'} />
      </Card>
      <Text style={{ color: C.muted, fontSize: 12, lineHeight: 17 }}>
        While sharing, your position (about every 15 seconds) and the place of each sale are sent to your sub-admin for live tracking and the daily monitoring report.
        Updates made offline are saved on this phone and sent when you are back online. Logging out also stops sharing.
      </Text>

      <Modal visible={locModal} transparent animationType="fade" onRequestClose={() => setLocModal(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: R.lg, padding: 24 }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: C.text }}>Location is turned off</Text>
            <Text style={{ marginTop: 8, fontSize: 15, lineHeight: 22, color: C.muted }}>
              Your sub-admin needs your van's location.{' '}
              {Platform.OS === 'android' ? 'Tap the button and allow the prompt to turn location on.' : 'Turn on Location Services in Settings, then come back.'}
            </Text>
            <Pressable onPress={turnOnLocation} disabled={locBusy} style={{ marginTop: 20, backgroundColor: C.primary, borderRadius: R.md, paddingVertical: 14, alignItems: 'center', opacity: locBusy ? 0.6 : 1 }}>
              {locBusy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>{Platform.OS === 'android' ? 'Turn on location' : 'Open settings'}</Text>}
            </Pressable>
            <Pressable onPress={() => setLocModal(false)} disabled={locBusy} style={{ marginTop: 8, paddingVertical: 12, alignItems: 'center' }}>
              <Text style={{ fontSize: 15, fontWeight: '600', color: C.muted }}>Not now</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={{ fontSize: 15, fontWeight: '700', color: C.text }}>{value}</Text>
      <Text style={{ marginTop: 2, fontSize: 12, color: C.muted }}>{label}</Text>
    </View>
  );
}
