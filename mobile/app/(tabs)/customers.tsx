import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError } from '../../src/api/client';
import * as E from '../../src/api/endpoints';
import { Badge, Banner, Button, Empty, Field, SkeletonList } from '../../src/components/ui';
import { formatPeso } from '../../src/lib/money';
import { pendingCredit } from '../../src/lib/outbox';
import { syncNow } from '../../src/services/sync';
import { useAuth } from '../../src/store/auth';
import { useData } from '../../src/store/data';
import { useNet } from '../../src/store/net';
import { useOutbox } from '../../src/store/outbox';
import { C } from '../../src/theme';

export default function Customers() {
  const router = useRouter(); const boot = useData((s) => s.boot); const entries = useOutbox((s) => s.entries); const uid = useAuth((s) => s.account?.id) ?? '';
  const syncing = useNet((s) => s.syncing); const online = useNet((s) => s.online); const syncError = useNet((s) => s.lastError);
  const [q, setQ] = useState(''); const [adding, setAdding] = useState(false); const [onlyUtang, setOnlyUtang] = useState(false);
  const [f, setF] = useState({ name: '', phone: '', address: '', tin: '' }); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (boot?.customers ?? []).filter((c) => (!t || c.name.toLowerCase().includes(t) || (c.phone ?? '').includes(t)) && (!onlyUtang || c.balanceCents > 0));
  }, [boot, q, onlyUtang]);

  const save = async () => {
    if (f.name.trim().length < 2) return setErr('Enter the customer name.');
    setBusy(true); setErr(null);
    try {
      const c = await E.createCustomer({ name: f.name.trim(), phone: f.phone.trim() || undefined, address: f.address.trim() || undefined, tin: f.tin.trim() || undefined });
      useData.getState().addCustomer(c); setAdding(false); setF({ name: '', phone: '', address: '', tin: '' });
    } catch (e) { setErr((e as ApiError).network ? 'Adding a customer needs an internet connection.' : (e as ApiError).message); } finally { setBusy(false); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ padding: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TextInput value={q} onChangeText={setQ} placeholder="Search name or phone" placeholderTextColor="#98A2B6" style={{ flex: 1, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: C.border, minHeight: 48, paddingHorizontal: 12, fontSize: 16 }} />
        <Button title="Add" icon="person-add" small onPress={() => setAdding(true)} />
      </View>
      <View style={{ paddingHorizontal: 12, flexDirection: 'row' }}>
        <Pressable onPress={() => setOnlyUtang(!onlyUtang)} style={{ paddingHorizontal: 14, minHeight: 36, borderRadius: 20, backgroundColor: onlyUtang ? C.warn : '#fff', borderWidth: 1, borderColor: C.border, justifyContent: 'center' }}>
          <Text style={{ color: onlyUtang ? '#fff' : C.text, fontWeight: '700' }}>With utang only</Text></Pressable>
      </View>
      <FlatList data={list} keyExtractor={(c) => c.id} contentContainerStyle={{ padding: 12 }} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={syncing} onRefresh={() => { syncNow().catch(() => {}); }} colors={[C.primary]} />}
        ListEmptyComponent={!boot && online && (syncing || !syncError)
          ? <SkeletonList count={4} lines={1} text="Loading customers…" />
          : <Empty icon="people-outline" title="No customers" text="Tap Add to register a store or buyer." />}
        renderItem={({ item: c }) => {
          const bal = c.balanceCents + pendingCredit(entries, uid, c.id);
          return (
            <Pressable onPress={() => router.push({ pathname: '/customer/[id]', params: { id: c.id } })} style={{ backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: C.text }}>{c.name}</Text>
                <Text style={{ color: C.muted }}>{c.phone ?? 'no phone'}{c.address ? ` · ${c.address}` : ''}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                {bal > 0 ? <Text style={{ fontWeight: '800', color: C.bad }}>{formatPeso(bal)}</Text> : <Badge text="No utang" tone="good" />}
                <Text style={{ color: C.muted, fontSize: 12 }}>limit {formatPeso(c.creditLimitCents)}</Text>
              </View>
            </Pressable>);
        }} />
      <Modal visible={adding} animationType="slide" onRequestClose={() => setAdding(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, padding: 16 }}>
          <Text style={{ fontSize: 20, fontWeight: '800', color: C.text, marginBottom: 12 }}>New customer</Text>
          {err ? <Banner tone="bad" text={err} /> : null}
          <Field label="Name / store" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} />
          <Field label="Phone" value={f.phone} onChangeText={(v) => setF({ ...f, phone: v })} keyboardType="phone-pad" />
          <Field label="Address" value={f.address} onChangeText={(v) => setF({ ...f, address: v })} />
          <Field label="TIN (optional)" value={f.tin} onChangeText={(v) => setF({ ...f, tin: v })} hint="Credit limit starts at ₱0.00 until your sub-admin raises it." />
          <Button title="Save customer" onPress={save} loading={busy} />
          <Button title="Cancel" kind="ghost" onPress={() => setAdding(false)} style={{ marginTop: 6 }} />
        </SafeAreaView>
      </Modal>
    </View>
  );
}
