import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Text, View } from 'react-native';
import { ApiError } from '../../src/api/client';
import * as E from '../../src/api/endpoints';
import type { Sale } from '../../src/api/types';
import { InvoiceActions, InvoicePaper, useInvoiceContext } from '../../src/components/InvoiceView';
import { Banner, Button, Field, Screen, SkeletonList } from '../../src/components/ui';
import { fromOutbox, fromSale } from '../../src/lib/invoice';
import { syncNow } from '../../src/services/sync';
import { useData } from '../../src/store/data';
import { useNet } from '../../src/store/net';
import { useOutbox } from '../../src/store/outbox';
import { C } from '../../src/theme';

/** id = clientId of a sale on this phone (queued or recently synced) OR a server sale id (from the Sales list). */
export default function InvoiceScreen() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const router = useRouter(); const ctx = useInvoiceContext();
  const entry = useOutbox((s) => s.entries.find((e) => e.clientId === id));
  const cached = useData((s) => s.syncedSales[id]);
  const online = useNet((s) => s.online);
  const [remote, setRemote] = useState<Sale | null>(null); const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  const [voiding, setVoiding] = useState(false); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [verr, setVerr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try { setRemote(await E.getSale(id)); } catch (e) { setErr((e as ApiError).network ? 'You are offline. Open this invoice again when you have a connection.' : (e as ApiError).message); } finally { setLoading(false); }
  }, [id]);
  useEffect(() => { if (!entry && !cached) load(); }, [entry, cached, load]);

  const sale = remote ?? cached ?? null;           // server copy wins (it may be voided)
  const data = entry ? fromOutbox(entry, ctx) : sale ? fromSale(sale, ctx) : null;

  const doVoid = async () => {
    if (reason.trim().length < 3) return setVerr('Enter a reason (at least 3 characters).');
    if (!sale) return;
    setBusy(true); setVerr(null);
    try { const v = await E.voidSale(sale.id, reason.trim()); setRemote({ ...v, clientId: sale.clientId }); useData.getState().cacheSale({ ...v }); setVoiding(false); setReason(''); syncNow().catch(() => {}); }
    catch (e) { setVerr((e as ApiError).network ? 'Voiding needs an internet connection.' : (e as ApiError).message); } finally { setBusy(false); }
  };

  if (!data) return <Screen>{loading ? <SkeletonList count={3} lines={4} /> : <Banner tone="bad" text={err ?? 'Invoice not found.'} action="Retry" onPress={load} />}</Screen>;
  return (
    <Screen>
      {fresh ? <Banner tone="good" text={entry ? 'Sale saved on this phone. It will upload when online.' : 'Sale recorded.'} /> : null}
      {entry?.status === 'attention' ? <Banner tone="bad" text={`Needs attention: ${entry.error?.message}`} onPress={() => router.push('/outbox')} action="Fix" /> : null}
      <InvoicePaper d={data} />
      <InvoiceActions d={data} />
      {fresh ? <Button title="New sale" icon="add-circle-outline" onPress={() => router.replace('/(tabs)')} style={{ marginTop: 10 }} /> : null}
      {sale && sale.status === 'COMPLETED' && !entry ? <Button title="Void this sale" kind="danger" small onPress={() => { if (!online) setErr('Voiding needs an internet connection.'); else setVoiding(true); }} style={{ marginTop: 16 }} /> : null}
      {err && sale ? <Text style={{ color: C.bad, marginTop: 8 }}>{err}</Text> : null}
      <Modal visible={voiding} transparent animationType="fade" onRequestClose={() => setVoiding(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 20 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 18 }}>
            <Text style={{ fontSize: 18, fontWeight: '800', marginBottom: 4 }}>Void {sale?.invoiceLabel}?</Text>
            <Text style={{ color: C.muted, marginBottom: 12 }}>Stock goes back to your van and any utang is reversed. The invoice number stays used.</Text>
            <Field label="Reason" value={reason} onChangeText={setReason} maxLength={200} placeholder="e.g. wrong item / customer cancelled" error={verr} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title="Cancel" kind="secondary" onPress={() => setVoiding(false)} style={{ flex: 1 }} />
              <Button title="Void sale" kind="danger" loading={busy} onPress={doVoid} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}
