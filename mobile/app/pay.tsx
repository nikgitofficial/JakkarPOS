import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PayMethod } from '../src/api/types';
import { useInvoiceContext } from '../src/components/InvoiceView';
import { Banner, Button, Card, Chip, Field, Row, Screen, SectionTitle } from '../src/components/ui';
import { buildPayload, validatePayments, type PaymentInput } from '../src/lib/cart';
import { newClientId } from '../src/lib/id';
import { fromOutbox, PAY_LABEL } from '../src/lib/invoice';
import { centsToInput, formatPeso, parsePesoToCents } from '../src/lib/money';
import type { OutboxEntry } from '../src/lib/outbox';
import { printInvoice } from '../src/lib/printer';
import { syncNow } from '../src/services/sync';
import { currentCoords } from '../src/services/tracking';
import { useAuth } from '../src/store/auth';
import { useCart } from '../src/store/cart';
import { useOutbox } from '../src/store/outbox';
import { usePrinter } from '../src/store/printer';
import { useCartCalc } from '../src/store/useCartCalc';
import { C } from '../src/theme';

const METHODS: PayMethod[] = ['CASH', 'GCASH', 'MAYA', 'CARD', 'CREDIT'];
const SHORT: Record<PayMethod, string> = { CASH: 'Cash', GCASH: 'GCash', MAYA: 'Maya', CARD: 'Card', CREDIT: 'Utang' };
interface Row_ { method: PayMethod; amount: string; reference: string }

export default function Pay() {
  const router = useRouter(); const insets = useSafeAreaInsets(); const ctx = useInvoiceContext();
  const cart = useCartCalc(); const uid = useAuth((s) => s.account?.id) ?? '';
  const total = cart.totals.totalCents;
  const [split, setSplit] = useState(false);
  const [method, setMethod] = useState<PayMethod>('CASH');
  const [tender, setTender] = useState(''); const [ref, setRef] = useState('');
  const [rows, setRows] = useState<Row_[]>([{ method: 'CASH', amount: centsToInput(total), reference: '' }]);
  const [busy, setBusy] = useState(false);

  const tenderCents = parsePesoToCents(tender) ?? 0;
  const singleCash = !split && method === 'CASH';
  const payments: PaymentInput[] = useMemo(() => split
    ? rows.map((r) => ({ method: r.method, amountCents: parsePesoToCents(r.amount) ?? 0, reference: r.reference }))
    : [{ method, amountCents: total, reference: ref }], [split, rows, method, total, ref]);

  // ── what has been paid so far (live): total minus everything entered ──
  const parts: { label: string; cents: number }[] = singleCash
    ? [{ label: SHORT.CASH, cents: tenderCents }]
    : split
      ? payments.filter((p) => p.amountCents > 0).map((p) => ({ label: SHORT[p.method], cents: p.amountCents }))
      : [{ label: SHORT[method], cents: total }];
  const paid = parts.reduce((s, p) => s + p.cents, 0);
  const remaining = total - paid;                       // > 0 still to pay, 0 covered, < 0 over
  const change = singleCash && remaining < 0 ? -remaining : 0;
  const overBy = !singleCash && remaining < 0 ? -remaining : 0;
  const tone = remaining > 0 ? C.warn : remaining === 0 ? C.good : singleCash ? C.good : C.bad;
  const statusLabel = remaining > 0 ? 'Remaining' : remaining === 0 ? 'Fully covered ✔' : singleCash ? 'Change' : 'Over by';
  const statusValue = remaining > 0 ? remaining : Math.abs(remaining);

  /** null = payment is complete and the Charge button is enabled. */
  let error = validatePayments(total, payments, cart.customer, cart.pendingCreditCents);
  if (singleCash) {
    if (tenderCents <= 0) error = 'Enter the cash received.';
    else if (tenderCents < total) error = `Cash received is short by ${formatPeso(total - tenderCents)}.`;
  }

  const setRow = (i: number, p: Partial<Row_>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const quick = [total, Math.ceil(total / 10000) * 10000, Math.ceil(total / 50000) * 50000, Math.ceil(total / 100000) * 100000].filter((v, i, a) => v >= total && a.indexOf(v) === i).slice(0, 4);

  const charge = async () => {
    if (error || busy || !cart.priced.length) return;
    setBusy(true);
    try {
      const clientId = newClientId(); const soldAt = new Date().toISOString();
      const coords = await currentCoords();
      const payload = buildPayload({ clientId, lines: cart.lines, customerId: cart.customer?.id, payments, discount: cart.discount, note: cart.note, soldAt, coords });
      const entry = {
        clientId, userId: uid, createdAt: soldAt, payload,
        preview: {
          lines: cart.priced, totals: cart.totals, taxType: cart.tax?.taxType ?? 'NON_VAT', vatRateBps: cart.tax?.taxType === 'VAT' ? cart.tax.vatRateBps : 0,
          customerName: cart.customer?.name ?? null, customerTin: cart.customer?.tin ?? null, soldAt,
          ...(singleCash && tenderCents ? { tenderedCents: tenderCents, changeCents: change } : {}),
        },
      };
      useOutbox.getState().enqueue(entry as Omit<OutboxEntry, 'seq' | 'status' | 'attempts'>);

      // print the invoice right after the sale is saved (Bluetooth printer, same as Suki Store POS)
      const pr = usePrinter.getState();
      if (pr.autoPrint && pr.address) {
        printInvoice(fromOutbox({ ...(entry as Omit<OutboxEntry, 'seq' | 'status' | 'attempts'>), seq: 0, status: 'pending', attempts: 0 }, ctx))
          .catch((e) => Alert.alert('Sale saved, but printing failed', e instanceof Error ? e.message : 'Check the printer. You can reprint from the invoice.'));
      }

      useCart.getState().clear();   // local stock drops immediately: stock = server qty minus queued sales
      syncNow().catch(() => {});
      router.replace({ pathname: '/invoice/[id]', params: { id: clientId, fresh: '1' } });
    } catch (e: any) { Alert.alert('Could not save the sale', e?.message ?? 'Try again.'); setBusy(false); }
  };

  if (!cart.priced.length && !busy) return <Screen><Banner tone="info" text="Cart is empty." /></Screen>;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior="padding">
      <Screen bottom={24}>
        <Card style={{ alignItems: 'center' }}>
          <Text style={{ color: C.muted, fontWeight: '700' }}>AMOUNT DUE</Text>
          <Text style={{ fontSize: 38, fontWeight: '900', color: C.primary }}>{formatPeso(total)}</Text>
          {cart.customer ? <Text style={{ color: C.muted }}>{cart.customer.name}</Text> : null}
        </Card>

        <View style={{ flexDirection: 'row', marginBottom: 4 }}>
          <Chip label="Single payment" active={!split} onPress={() => setSplit(false)} />
          <Chip label="Split payment" active={split} onPress={() => { setSplit(true); setRows([{ method: 'CASH', amount: centsToInput(total), reference: '' }]); }} />
        </View>

        {!split ? (
          <Card>
            <SectionTitle>Pay with</SectionTitle>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{METHODS.map((m) => <Chip key={m} label={PAY_LABEL[m]} active={method === m} onPress={() => setMethod(m)} />)}</View>
            {method === 'CASH' ? (<>
              <Field label="Cash received (₱)" value={tender} onChangeText={setTender} keyboardType="decimal-pad" placeholder={centsToInput(total)} autoFocus />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{quick.map((q) => <Chip key={q} label={q === total ? 'Exact' : formatPeso(q)} onPress={() => setTender(centsToInput(q))} />)}</View>
              <Row label="Change" value={formatPeso(change)} bold tone={change > 0 ? 'good' : undefined} />
            </>) : method === 'CREDIT' ? (
              cart.customer ? (<>
                <Text style={{ color: C.text, marginTop: 4 }}>{cart.customer.name} will owe {formatPeso(total)}.</Text>
                <Text style={{ color: C.muted }}>Utang now {formatPeso(cart.customer.balanceCents + cart.pendingCreditCents)} · limit {formatPeso(cart.customer.creditLimitCents)}</Text>
              </>) : <Banner tone="warn" text="Go back and choose a customer to give utang (credit)." />
            ) : <Field label={`${PAY_LABEL[method]} reference no. (optional)`} value={ref} onChangeText={setRef} autoCapitalize="characters" maxLength={64} />}
          </Card>
        ) : (
          <View>
            {rows.map((r, i) => (
              <Card key={i}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{METHODS.map((m) => <Chip key={m} label={PAY_LABEL[m]} active={r.method === m} onPress={() => setRow(i, { method: m })} />)}</View>
                <Field label="Amount (₱)" value={r.amount} onChangeText={(v) => setRow(i, { amount: v })} keyboardType="decimal-pad" />
                {r.method !== 'CASH' && r.method !== 'CREDIT' ? <Field label="Reference no. (optional)" value={r.reference} onChangeText={(v) => setRow(i, { reference: v })} autoCapitalize="characters" /> : null}
                {rows.length > 1 ? <Button title="Remove" kind="ghost" small onPress={() => setRows((x) => x.filter((_, k) => k !== i))} /> : null}
              </Card>
            ))}
            {rows.length < 5 ? <Button title="Add another payment" kind="secondary" small onPress={() => setRows((x) => [...x, { method: 'GCASH', amount: remaining > 0 ? centsToInput(remaining) : '', reference: '' }])} /> : null}
          </View>
        )}
        <Text style={{ color: C.muted, textAlign: 'center', marginTop: 10, fontSize: 12 }}>Works offline: the sale is saved on this phone and uploads automatically.</Text>
      </Screen>

      {/* Fixed bar: live total minus what was paid, and the Charge button (disabled until fully paid) */}
      <View style={{ padding: 12, paddingBottom: Math.max(insets.bottom, 12), borderTopWidth: 1, borderColor: C.border, backgroundColor: C.card }}>
        <Text style={{ color: C.muted, fontSize: 12 }} numberOfLines={2}>
          Total {formatPeso(total)}{parts.map((p) => `  −  ${p.label} ${formatPeso(p.cents)}`).join('')}
        </Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 2, marginBottom: 6 }}>
          <Text style={{ fontWeight: '700', color: tone }}>{statusLabel}</Text>
          <Text style={{ fontSize: 22, fontWeight: '800', color: tone }}>{formatPeso(statusValue)}</Text>
        </View>
        {overBy > 0 ? <Text style={{ color: C.bad, fontWeight: '600', marginBottom: 6 }}>Payments are {formatPeso(overBy)} more than the total.</Text> : null}
        {error && overBy === 0 ? <Text style={{ color: C.warn, fontWeight: '600', marginBottom: 6 }}>{error}</Text> : null}
        <Button title={`Charge ${formatPeso(total)}`} icon="checkmark-circle" disabled={!!error} loading={busy} onPress={charge} />
      </View>
    </KeyboardAvoidingView>
  );
}
