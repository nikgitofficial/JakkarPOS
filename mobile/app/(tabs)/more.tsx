import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, Row, Screen, SectionTitle } from '../../src/components/ui';
import { PrinterModal } from '../../src/components/PrinterModal';
import { API_URL } from '../../src/config';
import { formatDateTime } from '../../src/lib/dates';
import { usePendingCount } from '../../src/components/StatusPills';
import { syncNow } from '../../src/services/sync';
import { useTrackingState } from '../../src/services/tracking-controller';
import { useAuth } from '../../src/store/auth';
import { useData } from '../../src/store/data';
import { useNet } from '../../src/store/net';
import { usePrinter } from '../../src/store/printer';
import { useSettings } from '../../src/store/settings';
import { C } from '../../src/theme';

export default function More() {
  const router = useRouter();
  const acc = useAuth((s) => s.account); const sub = useAuth((s) => s.subscription);
  const boot = useData((s) => s.boot); const van = boot?.van;
  const { pending, attention } = usePendingCount();
  const net = useNet(); const tracking = useSettings((s) => s.trackingEnabled); const mode = useTrackingState((s) => s.mode);
  const [printerOpen, setPrinterOpen] = useState(false); const printerName = usePrinter((s) => s.name);

  const logout = () => {
    const n = pending + attention;
    Alert.alert('Log out?', n ? `${n} sale(s) are not uploaded yet. They stay on this phone and upload next time you log in with this account.` : 'You will need internet to log in again.',
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Log out', style: 'destructive', onPress: () => useAuth.getState().logout() }]);
  };
  const days = sub?.daysLeft ?? 0;
  const trackText = !tracking ? 'Off. Tap to start sharing when you begin your route.'
    : mode === 'background' ? 'Sharing live, also with the screen off.'
    : mode === 'foreground' ? 'Sharing while the app is open.'
    : mode === 'denied' ? 'Location permission is blocked. Tap to fix.' : 'Starting…';

  return (
    <Screen>
      <Card>
        <Text style={{ fontSize: 20, fontWeight: '800', color: C.text }}>{van?.salesmanName ?? acc?.name}</Text>
        <Text style={{ color: C.muted }}>{acc?.email}{acc?.phone ? ` · ${acc.phone}` : ''}</Text>
        {boot?.business ? <Text style={{ color: C.muted, marginTop: 2 }}>Distributor: {boot.business.name}</Text> : null}
      </Card>

      <SectionTitle>My van</SectionTitle>
      <Card>
        <Row label="Van number" value={van?.vanNumber ?? '-'} /><Row label="Plate number" value={van?.plateNumber ?? '-'} /><Row label="Route" value={van?.route ?? '-'} />
        <Row label="Driver" value={van?.driverName ?? '-'} /><Row label="Helper" value={van?.helperName ?? '-'} />
        <Row label="Price list" value={boot?.items.length ? 'Applied to your prices' : '-'} />
        <Row label="Invoice prefix" value={van?.invoicePrefix ?? '-'} />
        <Text style={{ color: C.muted, fontSize: 12, marginTop: 4 }}>Prices are set by your sub-admin (your van's price list). Tax mode: {boot?.tax?.taxType === 'VAT' ? 'VAT-registered' : 'NON-VAT'}.</Text>
      </Card>

      <Button title="My picklists (stock loaded to my van)" kind="secondary" icon="clipboard-outline" onPress={() => router.push('/picklists')} style={{ marginTop: 10 }} />
      <Button title="Stock card (IN / OUT per item)" kind="secondary" icon="list-outline" onPress={() => router.push('/stock-card')} style={{ marginTop: 10 }} />
      <Button title="Remittance & van count" kind="secondary" icon="swap-vertical-outline" onPress={() => router.push('/reconcile')} style={{ marginTop: 10 }} />

      <SectionTitle>Receipt printer</SectionTitle>
      <Card>
        <Text style={{ fontSize: 16, fontWeight: '700', color: C.text }}>{printerName ?? 'Not set up'}</Text>
        <Text style={{ color: C.muted, marginTop: 2, marginBottom: 10 }}>58mm Bluetooth thermal printer. Invoices print here after each sale.</Text>
        <Button title={printerName ? 'Change printer' : 'Set up printer'} kind="secondary" icon="print-outline" onPress={() => setPrinterOpen(true)} />
      </Card>

      <SectionTitle>Subscription</SectionTitle>
      <Pressable onPress={() => router.push('/subscription')}><Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View><Text style={{ fontSize: 18, fontWeight: '800', color: C.text }}>{sub?.hasAccess ? `${days} day${days === 1 ? '' : 's'} left` : 'No active subscription'}</Text>
            <Text style={{ color: C.muted }}>{sub?.plan ?? '—'}{sub?.endsAt ? ` · until ${formatDateTime(sub.endsAt).replace(/ \d+:\d+ [AP]M$/, '')}` : ''}</Text></View>
          <Badge text={sub?.status ?? 'UNKNOWN'} tone={sub?.status === 'ACTIVE' ? 'good' : sub?.status === 'EXPIRING_SOON' ? 'warn' : 'bad'} />
        </View><Text style={{ color: C.primary, fontWeight: '700', marginTop: 8 }}>Prices &amp; how to renew ›</Text>
      </Card></Pressable>

      <SectionTitle>Sync</SectionTitle>
      <Card>
        <Row label="Connection" value={net.online ? 'Online' : 'Offline'} tone={net.online ? 'good' : 'bad'} />
        <Row label="Waiting to upload" value={String(pending)} /><Row label="Needs attention" value={String(attention)} tone={attention ? 'bad' : undefined} />
        <Row label="Last sync" value={net.lastSyncAt ? formatDateTime(net.lastSyncAt) : 'never'} />
        {net.lastError ? <Text style={{ color: C.bad, fontSize: 12 }}>{net.lastError}</Text> : null}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
          <Button title="Sync now" icon="sync" loading={net.syncing} onPress={() => syncNow()} style={{ flex: 1 }} />
          <Button title="Outbox" kind="secondary" onPress={() => router.push('/outbox')} style={{ flex: 1 }} />
        </View>
      </Card>

      <SectionTitle>Location sharing</SectionTitle>
      <Pressable onPress={() => router.push('/tracking')} accessibilityRole="button">
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, marginRight: 10, backgroundColor: tracking && mode !== 'denied' ? C.good : tracking ? C.warn : '#98A2B6' }} />
            <Text style={{ fontSize: 16, fontWeight: '700', color: C.text, flex: 1 }}>{tracking ? 'Sharing my van location' : 'Location sharing is off'}</Text>
            <Ionicons name="chevron-forward" size={20} color={C.muted} />
          </View>
          <Text style={{ color: C.muted, marginTop: 6, lineHeight: 19 }}>{trackText}</Text>
        </Card>
      </Pressable>

      <SectionTitle>Account</SectionTitle>
      <Button title="Change password" kind="secondary" onPress={() => router.push('/change-password')} />
      <Button title="Log out" kind="danger" onPress={logout} style={{ marginTop: 10 }} />
      <Text style={{ color: C.muted, textAlign: 'center', marginTop: 16, fontSize: 11 }}>JMC POS 1.1 · {API_URL}</Text>
      {printerOpen ? <PrinterModal onClose={() => setPrinterOpen(false)} /> : null}
    </Screen>
  );
}


