import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Customer } from '../api/types';
import { formatPeso } from '../lib/money';
import { C } from '../theme';

export function CustomerPicker({ visible, customers, onPick, onClose }: { visible: boolean; customers: Customer[]; onPick: (c: Customer | null) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? customers.filter((c) => c.name.toLowerCase().includes(t) || (c.phone ?? '').includes(t)) : customers;
  }, [q, customers]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', padding: 12 }}>
          <TextInput autoFocus value={q} onChangeText={setQ} placeholder="Search customer (name / phone)" placeholderTextColor="#98A2B6"
            style={{ flex: 1, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: C.border, minHeight: 48, paddingHorizontal: 12, fontSize: 16 }} />
          <Pressable onPress={onClose} style={{ padding: 12 }}><Text style={{ color: C.primary, fontWeight: '700' }}>Close</Text></Pressable>
        </View>
        <Pressable onPress={() => onPick(null)} style={{ padding: 16, backgroundColor: '#fff', borderBottomWidth: 1, borderColor: C.border, flexDirection: 'row', alignItems: 'center' }}>
          <Ionicons name="walk-outline" size={22} color={C.muted} /><Text style={{ marginLeft: 10, fontSize: 16, fontWeight: '600' }}>Walk-in (no customer)</Text>
        </Pressable>
        <FlatList data={list} keyExtractor={(c) => c.id} keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={{ textAlign: 'center', color: C.muted, padding: 24 }}>No customers found.</Text>}
          renderItem={({ item: c }) => (
            <Pressable onPress={() => onPick(c)} style={{ padding: 14, backgroundColor: '#fff', borderBottomWidth: 1, borderColor: C.border }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: C.text }}>{c.name}</Text>
              <Text style={{ color: C.muted, marginTop: 2 }}>{c.phone ?? 'no phone'} · Utang {formatPeso(c.balanceCents)} / limit {formatPeso(c.creditLimitCents)}</Text>
            </Pressable>
          )} />
      </SafeAreaView>
    </Modal>
  );
}
