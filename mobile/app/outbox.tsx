import React from 'react';
import { Alert, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badge, Banner, Button, Card, Empty, Screen, SectionTitle } from '../src/components/ui';
import { formatDateTime } from '../src/lib/dates';
import { formatPeso } from '../src/lib/money';
import { forUser } from '../src/lib/outbox';
import { syncNow } from '../src/services/sync';
import { useAuth } from '../src/store/auth';
import { useNet } from '../src/store/net';
import { useOutbox } from '../src/store/outbox';
import { C } from '../src/theme';

export default function OutboxScreen() {
  const router = useRouter(); const uid = useAuth((s) => s.account?.id) ?? '';
  const entries = forUser(useOutbox((s) => s.entries), uid); const net = useNet();
  const att = entries.filter((e) => e.status === 'attention'); const pend = entries.filter((e) => e.status === 'pending');
  const discard = (id: string) => Alert.alert('Discard this sale?', 'It was never recorded on the server. The stock held for it goes back to your van count, but make sure the goods were not actually handed over.', [
    { text: 'Keep', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: () => useOutbox.getState().remove(id) }]);
  const retry = (id: string) => { useOutbox.getState().retry(id); syncNow().catch(() => {}); };
  return (
    <Screen onRefresh={() => syncNow()} refreshing={net.syncing}>
      <Banner tone={net.online ? 'info' : 'warn'} text={net.online ? (net.syncing ? 'Syncing…' : 'Online. Pull down or tap Sync now.') : 'Offline. Sales upload automatically when the internet is back.'} />
      <Button title="Sync now" icon="sync" onPress={() => syncNow()} loading={net.syncing} />
      {!entries.length ? <Empty icon="checkmark-done-circle-outline" title="Everything is uploaded" /> : null}
      {att.length ? <SectionTitle>Needs attention ({att.length})</SectionTitle> : null}
      {att.map((e) => (
        <Card key={e.clientId} style={{ borderColor: C.bad }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ fontWeight: '700' }}>{e.preview.customerName ?? 'Walk-in'}</Text><Text style={{ fontWeight: '800' }}>{formatPeso(e.preview.totals.totalCents)}</Text></View>
          <Text style={{ color: C.muted }}>{formatDateTime(e.createdAt)}</Text>
          <Text style={{ color: C.bad, fontWeight: '600', marginVertical: 6 }}>{e.error?.code}: {e.error?.message}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Retry" small onPress={() => retry(e.clientId)} style={{ flex: 1 }} />
            <Button title="View" small kind="secondary" onPress={() => router.push({ pathname: '/invoice/[id]', params: { id: e.clientId } })} style={{ flex: 1 }} />
            <Button title="Discard" small kind="danger" onPress={() => discard(e.clientId)} style={{ flex: 1 }} />
          </View>
        </Card>))}
      {pend.length ? <SectionTitle>Waiting to upload ({pend.length})</SectionTitle> : null}
      {pend.map((e) => (
        <Card key={e.clientId}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ fontWeight: '700' }}>{e.preview.customerName ?? 'Walk-in'}</Text><Text style={{ fontWeight: '800' }}>{formatPeso(e.preview.totals.totalCents)}</Text></View>
          <Text style={{ color: C.muted, marginBottom: 6 }}>{formatDateTime(e.createdAt)}{e.attempts ? ` · ${e.attempts} attempt(s)` : ''}</Text>
          <Badge text="Queued" tone="warn" />
        </Card>))}
    </Screen>
  );
}
