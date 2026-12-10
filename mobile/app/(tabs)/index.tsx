import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import type { Item } from '../../src/api/types';
import { Badge, Banner, Empty, SkeletonList } from '../../src/components/ui';
import { cartPcs } from '../../src/lib/cart';
import { formatPeso } from '../../src/lib/money';
import { formatStock, isLowStock } from '../../src/lib/qty';
import { syncNow } from '../../src/services/sync';
import { useCart } from '../../src/store/cart';
import { useData } from '../../src/store/data';
import { useNet } from '../../src/store/net';
import { useSettings } from '../../src/store/settings';
import { useLocalItems } from '../../src/store/useCartCalc';
import { C } from '../../src/theme';

export default function Sell() {
  const router = useRouter();
  const items = useLocalItems(); const boot = useData((s) => s.boot);
  const sharing = useSettings((s) => s.trackingEnabled);
  const lines = useCart((s) => s.lines); const add = useCart((s) => s.add);
  const syncing = useNet((s) => s.syncing); const online = useNet((s) => s.online); const syncError = useNet((s) => s.lastError);
  const [q, setQ] = useState('');

  const searching = q.trim().length > 0;
  // No product list until the salesman searches (or scans a barcode).
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return items.filter((i) => i.name.toLowerCase().includes(t) || (i.sku ?? '').toLowerCase().includes(t) || (i.barcode ?? '').includes(t) || (i.category ?? '').toLowerCase().includes(t));
  }, [items, q]);

  const tapAdd = (i: Item) => { const avail = i.qtyPcs - cartPcs(lines, i.id, i.pcsPerBox); if (avail > 0) add(i, i.qtyPcs); };
  const onSubmit = () => { // barcode scanner (keyboard wedge) / typed barcode: exact match adds the item
    const t = q.trim(); const hit = t ? items.find((i) => i.barcode === t || i.sku?.toLowerCase() === t.toLowerCase()) : null;
    if (hit) { tapAdd(hit); setQ(''); }
  };
  const cartTotalPcs = lines.reduce((s, l) => s + l.qty, 0);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ padding: 12, paddingBottom: 4, flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: C.border, paddingHorizontal: 10 }}>
          <Ionicons name="search" size={20} color={C.muted} />
          <TextInput value={q} onChangeText={setQ} onSubmitEditing={onSubmit} placeholder="Search name / SKU / scan barcode" placeholderTextColor="#98A2B6" returnKeyType="search" autoCorrect={false}
            style={{ flex: 1, minHeight: 48, paddingHorizontal: 8, fontSize: 16, color: C.text }} />
          {q ? <Pressable onPress={() => setQ('')} hitSlop={10}><Ionicons name="close-circle" size={20} color="#98A2B6" /></Pressable> : null}
        </View>
      </View>
      {!sharing && boot?.linkedToSubAdmin ? <View style={{ paddingHorizontal: 12 }}><Banner tone="info" text="Location sharing is off. Start sharing when you begin your route." action="Start" onPress={() => router.push('/tracking')} /></View> : null}
      {boot && !boot.linkedToSubAdmin ? <View style={{ paddingHorizontal: 12 }}><Banner tone="warn" text="Your account is not linked to a sub-admin yet, so you cannot sell. Ask your distributor for their code." /></View> : null}
      <FlatList
        data={filtered} keyExtractor={(i) => i.id} contentContainerStyle={{ padding: 12, paddingBottom: 100 }} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={syncing} onRefresh={() => { syncNow().catch(() => {}); }} colors={[C.primary]} />}
        ListEmptyComponent={!boot
          ? online && (syncing || !syncError)
            ? <SkeletonList count={3} lines={2} text="Loading your van stock…" />
            : <Empty icon="cloud-offline-outline" title="Van stock not downloaded yet" text={online ? 'Pull down to try again.' : 'Connect to the internet once to download your stock.'} />
          : searching ? <Empty icon="search-outline" title="No product matches" text="Try another name, SKU or barcode." />
          : items.length === 0 ? <Empty icon="cube-outline" title="No stock in your van" text="Your sub-admin loads stock with a picklist. Pull down to refresh." />
          : <Empty icon="search-outline" title="Search for a product" text={`Type a name or SKU, or scan a barcode, to add it to the cart.\n${items.length} product${items.length === 1 ? '' : 's'} in your van.`} />}
        renderItem={({ item: i }) => {
          const inCart = cartPcs(lines, i.id, i.pcsPerBox); const left = i.qtyPcs - inCart; const low = isLowStock(i.qtyPcs, i.lowStockThreshold);
          return (
            <Pressable onPress={() => tapAdd(i)} disabled={left <= 0} style={({ pressed }) => ({ backgroundColor: '#fff', borderRadius: 14, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: inCart ? C.primary : C.border, opacity: left <= 0 ? 0.5 : pressed ? 0.85 : 1 })}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: C.text }}>{i.name}</Text>
                  <Text style={{ color: C.muted, marginTop: 2 }}>{i.pcsPerBox > 1 ? `${i.pcsPerBox} pcs / box` : 'sold per piece'}{i.category ? ` · ${i.category}` : ''}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontSize: 17, fontWeight: '800', color: C.primary }}>{formatPeso(i.pricePcCents)}<Text style={{ fontSize: 12, fontWeight: '600', color: C.muted }}> /pc</Text></Text>
                  {i.pcsPerBox > 1 ? <Text style={{ fontWeight: '700', color: C.text }}>{formatPeso(i.priceBoxCents)}<Text style={{ fontSize: 12, color: C.muted }}> /box</Text></Text> : null}
                </View>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8, justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={{ color: C.text, fontWeight: '600' }}>Stock: {formatStock(i.qtyPcs, i.pcsPerBox)}</Text>
                  {i.qtyPcs <= 0 ? <Badge text="SOLD OUT" tone="bad" /> : low ? <Badge text="LOW STOCK" tone="warn" /> : null}
                </View>
                {inCart > 0 ? <Badge text={`In cart: ${lines.find((l) => l.itemId === i.id)!.qty} ${lines.find((l) => l.itemId === i.id)!.uom.toLowerCase()}`} tone="info" /> : <Ionicons name="add-circle" size={28} color={C.primary} />}
              </View>
            </Pressable>
          );
        }}
      />
      {lines.length > 0 ? (
        <Pressable onPress={() => router.push('/cart')} style={{ position: 'absolute', left: 12, right: 12, bottom: 12, backgroundColor: C.primary, borderRadius: 16, minHeight: 58, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', elevation: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}><Ionicons name="cart" size={24} color="#fff" /><Text style={{ color: '#fff', fontWeight: '800', fontSize: 16, marginLeft: 10 }}>View cart · {cartTotalPcs} {cartTotalPcs === 1 ? 'item' : 'items'}</Text></View>
          <Ionicons name="chevron-forward" size={22} color="#fff" />
        </Pressable>
      ) : null}
    </View>
  );
}
