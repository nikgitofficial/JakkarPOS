import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ApiError } from '../../src/api/client';
import * as E from '../../src/api/endpoints';
import type { Sale } from '../../src/api/types';
import { RangePicker, type Range } from '../../src/components/RangePicker';
import { Badge, Banner, Button, Card, Empty, Screen, SectionTitle, SkeletonList } from '../../src/components/ui';
import { formatDateTime, presetRange, type RangePreset } from '../../src/lib/dates';
import { formatPeso } from '../../src/lib/money';
import { forUser } from '../../src/lib/outbox';
import { syncNow } from '../../src/services/sync';
import { useAuth } from '../../src/store/auth';
import { useNet } from '../../src/store/net';
import { useOutbox } from '../../src/store/outbox';
import { C } from '../../src/theme';

export default function Sales() {
  const router = useRouter(); const uid = useAuth((s) => s.account?.id) ?? '';
  const entries = useOutbox((s) => s.entries); const syncing = useNet((s) => s.syncing);
  const queued = forUser(entries, uid).slice().reverse();
  const [preset, setPreset] = useState<RangePreset>('TODAY'); const [range, setRange] = useState<Range>(presetRange('TODAY'));
  const [rows, setRows] = useState<Sale[]>([]); const [page, setPage] = useState(1); const [pages, setPages] = useState(1); const [total, setTotal] = useState(0);
  const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(false);

  const load = useCallback(async (p = 1) => {
    setLoading(true); setErr(null);
    try {
      const r = await E.listSales(range.from, range.to, p);
      setRows((prev) => (p === 1 ? r.items : [...prev, ...r.items])); setPage(r.page); setPages(r.totalPages); setTotal(r.totalCents);
    } catch (e) { setErr((e as ApiError).network ? 'Offline: showing only the sales still queued on this phone.' : (e as ApiError).message); if (p === 1) setRows([]); }
    finally { setLoading(false); }
  }, [range.from, range.to]);
  useEffect(() => { load(1); }, [load, entries.length]);

  return (
    <Screen onRefresh={() => { syncNow().catch(() => {}); load(1); }} refreshing={loading || syncing}>
      {queued.length ? (<>
        <SectionTitle>Not yet uploaded ({queued.length})</SectionTitle>
        {queued.map((e) => (
          <Pressable key={e.clientId} onPress={() => router.push({ pathname: '/invoice/[id]', params: { id: e.clientId } })}>
            <Card style={{ borderColor: e.status === 'attention' ? C.bad : C.border }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '700', color: C.text }}>{e.preview.customerName ?? 'Walk-in'}</Text>
                <Text style={{ fontWeight: '800', color: C.text }}>{formatPeso(e.preview.totals.totalCents)}</Text>
              </View>
              <Text style={{ color: C.muted, marginVertical: 3 }}>{formatDateTime(e.createdAt)} · {e.payload.lines.length} line(s)</Text>
              {e.status === 'attention' ? <Badge text={`Needs attention: ${e.error?.message ?? ''}`} tone="bad" /> : <Badge text="Pending sync — invoice no. assigned on sync" tone="warn" />}
            </Card>
          </Pressable>))}
      </>) : null}

      <SectionTitle>Sales</SectionTitle>
      <Card><RangePicker preset={preset} range={range} onChange={(p, r) => { setPreset(p); setRange(r); }} /></Card>
      {err ? <Banner tone="warn" text={err} action="Retry" onPress={() => load(1)} /> : null}
      {!err ? <Text style={{ color: C.muted, marginBottom: 8 }}>{rows.length ? `Total (completed) ${formatPeso(total)}` : ''}</Text> : null}
      {!err && loading && !rows.length ? <SkeletonList count={3} lines={2} text="Loading sales…" /> : null}
      {!err && !loading && !rows.length ? <Empty icon="receipt-outline" title="No sales in this period" text="Sales you make will show here." /> : null}
      {rows.map((s) => (
        <Pressable key={s.id} onPress={() => router.push({ pathname: '/invoice/[id]', params: { id: s.id } })}>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '800', color: C.text }}>{s.invoiceLabel}</Text>
              <Text style={{ fontWeight: '800', color: s.status === 'VOIDED' ? C.muted : C.text, textDecorationLine: s.status === 'VOIDED' ? 'line-through' : 'none' }}>{formatPeso(s.totalCents)}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 3 }}>
              <Text style={{ color: C.muted }}>{s.customerName ?? 'Walk-in'} · {formatDateTime(s.soldAt)}</Text>
              {s.status === 'VOIDED' ? <Badge text="VOID" tone="bad" /> : s.discountType !== 'NONE' ? <Badge text={s.discountType} tone="info" /> : <Ionicons name="chevron-forward" size={18} color="#A8B2C5" />}
            </View>
          </Card>
        </Pressable>))}
      {page < pages ? <Button title="Load more" kind="secondary" loading={loading} onPress={() => load(page + 1)} /> : null}
    </Screen>
  );
}
