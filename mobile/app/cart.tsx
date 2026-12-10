import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { CustomerPicker } from '../src/components/CustomerPicker';
import { Banner, Button, Card, Empty, Field, Row, Screen, SectionTitle, Segmented, Stepper } from '../src/components/ui';
import { centsToInput, formatPeso, parsePesoToCents } from '../src/lib/money';
import { canSellByBox, formatStock, maxQty } from '../src/lib/qty';
import { useCart } from '../src/store/cart';
import { useData } from '../src/store/data';
import { useCartCalc } from '../src/store/useCartCalc';
import { C } from '../src/theme';
import type { DiscountType } from '../src/lib/tax';

export default function CartScreen() {
  const router = useRouter();
  const cart = useCartCalc(); const store = useCart(); const boot = useData((s) => s.boot);
  const [pick, setPick] = useState(false); const [manualTxt, setManualTxt] = useState(centsToInput(cart.discount.manualCents || 0) === '0' ? '' : centsToInput(cart.discount.manualCents));
  const vat = (cart.tax?.taxType ?? 'NON_VAT') === 'VAT'; const d = cart.discount; const t = cart.totals;

  if (!cart.priced.length) return <Empty icon="cart-outline" title="Your cart is empty" text="Go back and tap products to add them." />;
  const ok = !cart.discountError && t.totalCents > 0;

  return (
    <Screen>
      {cart.priced.map((l) => {
        const it = cart.byId.get(l.itemId)!; const max = maxQty(l.uom, it.qtyPcs, it.pcsPerBox);
        return (
          <Card key={l.itemId}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: C.text }}>{l.name}</Text>
              <Pressable onPress={() => store.qty(it, it.qtyPcs, 0)} hitSlop={10}><Ionicons name="trash-outline" size={22} color={C.bad} /></Pressable>
            </View>
            <Text style={{ color: C.muted, marginTop: 2 }}>{formatPeso(l.unitPriceCents)} per {l.uom === 'BOX' ? 'box' : 'pc'} · {formatStock(it.qtyPcs, it.pcsPerBox)} in van</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
              <Segmented value={l.uom} onChange={(u) => store.uom(it, it.qtyPcs, u)} options={[{ value: 'PC', label: 'PC' }, { value: 'BOX', label: 'BOX', disabled: !canSellByBox(it.pcsPerBox) || maxQty('BOX', it.qtyPcs, it.pcsPerBox) < 1 }]} />
              <Stepper value={l.qty} max={max} min={0} onChange={(n) => store.qty(it, it.qtyPcs, n)} />
            </View>
            <Row label={l.uom === 'BOX' ? `${l.qty} box = ${l.qtyPcs} pcs` : 'Line total'} value={formatPeso(l.grossCents)} bold />
          </Card>
        );
      })}

      <SectionTitle>Customer</SectionTitle>
      <Pressable onPress={() => setPick(true)} style={{ backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 14, flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
        <Ionicons name="person-circle-outline" size={26} color={C.primary} />
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={{ fontWeight: '700', fontSize: 16, color: C.text }}>{cart.customer?.name ?? 'Walk-in (optional)'}</Text>
          {cart.customer ? <Text style={{ color: C.muted }}>Utang {formatPeso(cart.customer.balanceCents + cart.pendingCreditCents)} / limit {formatPeso(cart.customer.creditLimitCents)}</Text> : <Text style={{ color: C.muted }}>Required only for utang (credit)</Text>}
        </View>
        <Text style={{ color: C.primary, fontWeight: '700' }}>{cart.customer ? 'Change' : 'Choose'}</Text>
      </Pressable>

      <SectionTitle>Discount</SectionTitle>
      <Card>
        <Segmented<DiscountType> value={d.type} onChange={(v) => store.setDiscount({ type: v })} options={[{ value: 'NONE', label: 'None' }, { value: 'SENIOR', label: 'Senior' }, { value: 'PWD', label: 'PWD' }, { value: 'MANUAL', label: '₱ Manual' }]} />
        {d.type === 'SENIOR' || d.type === 'PWD' ? (
          <View style={{ marginTop: 12 }}>
            <Field label={`${d.type === 'SENIOR' ? 'Senior Citizen' : 'PWD'} ID number`} value={d.idNo} onChangeText={(v) => store.setDiscount({ idNo: v })} autoCapitalize="characters" />
            <Field label="Name on the ID" value={d.holderName} onChangeText={(v) => store.setDiscount({ holderName: v })} hint="20% off the VAT-exclusive price; the sale becomes VAT-exempt." />
          </View>
        ) : null}
        {d.type === 'MANUAL' ? (
          <View style={{ marginTop: 12 }}>
            <Field label="Discount amount (₱)" value={manualTxt} keyboardType="decimal-pad" placeholder="0.00"
              onChangeText={(v) => { setManualTxt(v); store.setDiscount({ manualCents: parsePesoToCents(v) ?? 0 }); }} />
          </View>
        ) : null}
        {cart.discountError ? <Text style={{ color: C.bad, marginTop: 6 }}>{cart.discountError}</Text> : null}
      </Card>

      <SectionTitle>Totals</SectionTitle>
      <Card>
        <Row label="Gross" value={formatPeso(t.grossCents)} />
        {t.discountCents > 0 ? <Row label={d.type === 'MANUAL' ? 'Discount' : `${d.type === 'SENIOR' ? 'Senior' : 'PWD'} discount 20%`} value={`-${formatPeso(t.discountCents)}`} tone="bad" /> : null}
        {vat ? (<>
          <Row label="VATable sales" value={formatPeso(t.vatableSalesCents)} tone="muted" />
          <Row label={`VAT ${(cart.tax?.vatRateBps ?? 1200) / 100}%`} value={formatPeso(t.vatCents)} tone="muted" />
          <Row label="VAT-exempt" value={formatPeso(t.vatExemptSalesCents)} tone="muted" />
          <Row label="Zero-rated" value={formatPeso(t.zeroRatedSalesCents)} tone="muted" />
        </>) : <Row label="Non-VAT sales" value={formatPeso(t.nonVatSalesCents)} tone="muted" />}
        <View style={{ borderTopWidth: 1, borderColor: C.border, marginTop: 6, paddingTop: 6 }}><Row label="TOTAL" value={formatPeso(t.totalCents)} bold /></View>
        <Text style={{ color: C.muted, fontSize: 12, marginTop: 4 }}>Final amounts are confirmed by the server when the sale syncs.</Text>
      </Card>

      <Field label="Note (optional)" value={cart.note} onChangeText={store.setNote} maxLength={300} />
      {!boot?.linkedToSubAdmin ? <Banner tone="bad" text="Not linked to a sub-admin: the server will reject sales." /> : null}
      <Button title={`Continue to payment · ${formatPeso(t.totalCents)}`} disabled={!ok} onPress={() => router.push('/pay')} />
      <Button title="Clear cart" kind="ghost" onPress={() => { store.clear(); router.back(); }} style={{ marginTop: 6 }} />
      <CustomerPicker visible={pick} customers={boot?.customers ?? []} onClose={() => setPick(false)} onPick={(c) => { store.setCustomer(c?.id ?? null); setPick(false); }} />
    </Screen>
  );
}
