import { useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { ApiError } from '../../src/api/client';
import * as E from '../../src/api/endpoints';
import type { Customer, LedgerEntry } from '../../src/api/types';
import { Banner, Button, Card, Chip, Field, Row, Screen, SectionTitle, SkeletonList } from '../../src/components/ui';
import { formatDateTime } from '../../src/lib/dates';
import { PAY_LABEL } from '../../src/lib/invoice';
import { formatPeso, parsePesoToCents } from '../../src/lib/money';
import { pendingCredit } from '../../src/lib/outbox';
import { useAuth } from '../../src/store/auth';
import { useData } from '../../src/store/data';
import { useOutbox } from '../../src/store/outbox';
import { C } from '../../src/theme';

const METHODS = ['CASH', 'GCASH', 'MAYA', 'CARD'] as const;

export default function CustomerDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const local = useData((s) => s.boot?.customers.find((c) => c.id === id)) ?? null;
  const entries = useOutbox((s) => s.entries); const uid = useAuth((s) => s.account?.id) ?? '';
  const [cust, setCust] = useState<Customer | null>(local); const [entriesL, setEntries] = useState<LedgerEntry[]>([]);
  const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  const [amt, setAmt] = useState(''); const [method, setMethod] = useState<typeof METHODS[number]>('CASH'); const [ref, setRef] = useState(''); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try { const r = await E.getLedger(id); setCust(r.customer); setEntries(r.entries); useData.getState().patchCustomerBalance(id, r.customer.balanceCents); }
    catch (e) { setErr((e as ApiError).network ? 'Offline: the ledger needs a connection.' : (e as ApiError).message); } finally { setLoading(false); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const pending = pendingCredit(entries, uid, id);
  const balance = (cust?.balanceCents ?? 0);
  const cents = parsePesoToCents(amt);
  const collect = async () => {
    if (!cents) return setErr('Enter the amount collected.');
    if (cents > balance) return setErr('Payment is more than the balance owed.');
    setBusy(true); setErr(null); setMsg(null);
    try { const r = await E.collectPayment(id, { amountCents: cents, method, reference: ref.trim() || undefined }); useData.getState().patchCustomerBalance(id, r.balanceCents); setAmt(''); setRef(''); setMsg(`Payment of ${formatPeso(cents)} recorded.`); await load(); }
    catch (e) { setErr((e as ApiError).network ? 'Collecting a payment needs an internet connection.' : (e as ApiError).message); } finally { setBusy(false); }
  };

  if (!cust) return <Screen>{err ? <Banner tone="bad" text={err} /> : <SkeletonList count={3} lines={3} />}</Screen>;
  return (
    <Screen onRefresh={load} refreshing={loading}>
      <Card>
        <Text style={{ fontSize: 20, fontWeight: '800', color: C.text }}>{cust.name}</Text>
        <Text style={{ color: C.muted }}>{[cust.phone, cust.address].filter(Boolean).join(' · ') || 'No contact details'}</Text>
        <View style={{ marginTop: 8 }}>
          <Row label="Utang balance" value={formatPeso(balance)} bold tone={balance > 0 ? 'bad' : 'good'} />
          {pending > 0 ? <Row label="+ queued (not synced yet)" value={formatPeso(pending)} tone="muted" /> : null}
          <Row label="Credit limit" value={formatPeso(cust.creditLimitCents)} />
          <Row label="Available" value={formatPeso(Math.max(0, cust.creditLimitCents - balance - pending))} />
        </View>
      </Card>
      {err ? <Banner tone="bad" text={err} /> : null}{msg ? <Banner tone="good" text={msg} /> : null}
      {balance > 0 ? (
        <Card>
          <Text style={{ fontWeight: '800', fontSize: 16, color: C.text, marginBottom: 8 }}>Collect payment</Text>
          <Field label="Amount (₱)" value={amt} onChangeText={setAmt} keyboardType="decimal-pad" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{METHODS.map((m) => <Chip key={m} label={PAY_LABEL[m]} active={method === m} onPress={() => setMethod(m)} />)}
            <Chip label="Full balance" onPress={() => setAmt((balance / 100).toFixed(2))} /></View>
          {method !== 'CASH' ? <Field label="Reference no." value={ref} onChangeText={setRef} autoCapitalize="characters" /> : null}
          <Button title="Collect" icon="cash-outline" onPress={collect} loading={busy} />
        </Card>) : null}
      <SectionTitle>Ledger</SectionTitle>
      {entriesL.length === 0 ? loading ? <SkeletonList count={2} lines={2} /> : <Text style={{ color: C.muted }}>No entries yet.</Text> : null}
      {entriesL.map((e) => (
        <Card key={e.id} style={{ paddingVertical: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700', color: C.text }}>{e.type === 'CHARGE' ? 'Utang' : e.type === 'PAYMENT' ? `Payment${e.method ? ` (${e.method})` : ''}` : 'Adjustment'}{e.invoice ? ` · ${e.invoice}` : ''}</Text>
            <Text style={{ fontWeight: '800', color: e.amountCents > 0 ? C.bad : C.good }}>{formatPeso(e.amountCents, { sign: true })}</Text>
          </View>
          <Text style={{ color: C.muted, fontSize: 12 }}>{formatDateTime(e.createdAt)} · balance {formatPeso(e.balanceAfterCents)}{e.note ? ` · ${e.note}` : ''}</Text>
        </Card>))}
    </Screen>
  );
}
