import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { ApiError } from '../../src/api/client';
import * as E from '../../src/api/endpoints';
import * as S from '../../src/api/stockcount';
import type { StockOnHand } from '../../src/api/stockcount';
import type { Summary } from '../../src/api/types';
import { RangePicker, type Range } from '../../src/components/RangePicker';
import { Badge, Banner, Button, Card, Empty, Row, Screen, SectionTitle, Skeleton, SkeletonList, LogoLoader } from '../../src/components/ui';
import { PAY_LABEL } from '../../src/lib/invoice';
import { formatDateTime, presetRange, type RangePreset } from '../../src/lib/dates';
import { formatPeso } from '../../src/lib/money';
import { formatStock, isLowStock } from '../../src/lib/qty';
import { syncNow } from '../../src/services/sync';
import { useData } from '../../src/store/data';
import { useNet } from '../../src/store/net';
import { useLocalItems } from '../../src/store/useCartCalc';
import { vanLine } from '../../src/lib/van';
import { C } from '../../src/theme';

const Cell = ({ l, v, bold }: { l: string; v: string; bold?: boolean }) => (
  <View style={{ minWidth: '30%', flexGrow: 1, paddingVertical: 4 }}><Text style={{ fontSize: 11, color: C.muted, fontWeight: '700' }}>{l}</Text><Text style={{ fontSize: bold ? 16 : 14, fontWeight: bold ? '800' : '600', color: C.text }}>{v}</Text></View>
);

export default function VanStock() {
  const router = useRouter();
  const items = useLocalItems(); const boot = useData((s) => s.boot); const syncing = useNet((s) => s.syncing); const online = useNet((s) => s.online); const syncError = useNet((s) => s.lastError);
  const downloading = !boot && online && (syncing || !syncError); // first download: don't claim the van is empty yet
  const [preset, setPreset] = useState<RangePreset>('TODAY'); const [range, setRange] = useState<Range>(presetRange('TODAY'));
  const [sum, setSum] = useState<Summary | null>(null); const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  const [soh, setSoh] = useState<StockOnHand | null>(null); // last physical count per item (stock on hand = the real count)
  const pcsPer = new Map((boot?.items ?? []).map((i) => [i.id, i.pcsPerBox]));
  const counted = new Map((soh?.items ?? []).map((i) => [i.itemId, i]));

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try { setSum(await E.getSummary(range.from, range.to)); } catch (e) { setErr((e as ApiError).network ? 'Offline: the "My day" report needs a connection.' : (e as ApiError).message); } finally { setLoading(false); }
  }, [range.from, range.to]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { S.getStockOnHand().then(setSoh).catch(() => {}); }, [syncing]); // refresh after every sync
  const refresh = () => { syncNow().catch(() => {}); load(); };

  const t = sum?.inventory.totals;
  const totalPcs = items.reduce((s, i) => s + i.qtyPcs, 0);
  if (downloading) return <Screen><SkeletonList count={4} lines={3} text="Loading your van stock…" /></Screen>;
  return (
    <Screen onRefresh={refresh} refreshing={syncing || loading}>
      <SectionTitle>My day</SectionTitle>
      <Card>
        <RangePicker preset={preset} range={range} onChange={(p, r) => { setPreset(p); setRange(r); }} />
        {err ? <View style={{ marginTop: 10 }}><Banner tone="warn" text={err} /></View> : null}
        {sum ? (<View style={{ marginTop: 12 }}>
          <Text style={{ fontSize: 30, fontWeight: '900', color: C.primary }}>{formatPeso(sum.sales.totalCents)}</Text>
          <Text style={{ color: C.muted, marginBottom: 6 }}>{sum.sales.count} {sum.sales.count === 1 ? 'invoice' : 'invoices'}{sum.sales.voidedCount ? ` · ${sum.sales.voidedCount} voided` : ''}{sum.sales.discountCents ? ` · discounts ${formatPeso(sum.sales.discountCents)}` : ''}</Text>
          {sum.byPayment.length ? <><Text style={{ fontWeight: '800', marginTop: 6, color: C.text }}>By payment</Text>{sum.byPayment.map((p) => <Row key={p.method} label={`${PAY_LABEL[p.method]} (${p.count})`} value={formatPeso(p.totalCents)} />)}</> : null}
          {t ? (<>
            <Text style={{ fontWeight: '800', marginTop: 10, color: C.text }}>Inventory (pcs)</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              <Cell l="BEGINNING" v={String(t.beginning)} /><Cell l="LOADED (PICKLIST)" v={String(t.loaded)} /><Cell l="RETURNED" v={String(t.returned)} />
              <Cell l="SOLD" v={String(t.sold)} /><Cell l="ADJUSTMENTS" v={String(t.adjustments)} /><Cell l="ENDING" v={String(t.ending)} bold />
            </View>
          </>) : null}
        </View>) : loading ? <View style={{ marginTop: 12 }}><LogoLoader size={52} text="Loading your day…" style={{ paddingTop: 0 }} /><Skeleton width="45%" height={32} /><Skeleton width="70%" height={12} style={{ marginTop: 10 }} /><Skeleton height={12} style={{ marginTop: 16 }} /><Skeleton height={12} style={{ marginTop: 8 }} /></View> : null}
      </Card>

      {sum && sum.inventory.items.length ? (<>
        <SectionTitle>Inventory per product (boxes + pcs)</SectionTitle>
        {sum.inventory.items.map((r) => (
          <Card key={r.itemId}>
            <Text style={{ fontWeight: '700', color: C.text, fontSize: 15 }}>{r.name}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 }}>
              <Cell l="BEGINNING" v={formatStock(r.beginning, r.pcsPerBox)} /><Cell l="LOADED" v={formatStock(r.loaded, r.pcsPerBox)} /><Cell l="RETURNED" v={formatStock(r.returned, r.pcsPerBox)} />
              <Cell l="SOLD" v={formatStock(r.sold, r.pcsPerBox)} /><Cell l="ENDING" v={formatStock(r.ending, r.pcsPerBox)} bold />
            </View>
          </Card>))}
      </>) : null}
      {sum && sum.products.length ? (<>
        <SectionTitle>Products sold</SectionTitle>
        <Card>{sum.products.map((p) => <Row key={p.itemId} label={`${p.name} · ${formatStock(p.qtyPcs, pcsPer.get(p.itemId) ?? (p.boxes > 0 ? Math.round(p.qtyPcs / Math.max(1, p.boxes)) : 1))}`} value={formatPeso(p.salesCents)} />)}</Card>
      </>) : null}

      <SectionTitle>Stock on hand</SectionTitle>
      <Card>
        <Text style={{ fontSize: 26, fontWeight: '900', color: C.primary }}>{totalPcs} pcs</Text>
        {soh?.van ? <Text style={{ color: C.text, fontWeight: '700' }}>Van {vanLine(soh.van)}</Text> : null}
        {soh?.asOf ? <Text style={{ color: C.muted }}>As of {formatDateTime(soh.asOf)}</Text> : null}
        <Text style={{ color: C.muted, marginBottom: 10 }}>{soh?.lastCountedAt ? `Last physical count: ${formatDateTime(soh.lastCountedAt)}` : 'No physical count yet. Count your van to confirm the real stock.'}</Text>
        <Button title="Count stock now" icon="create-outline" onPress={() => router.push('/stock-count')} />
      </Card>
      {items.length > 0 ? <Button title="Stock card: IN / OUT per item" kind="secondary" icon="list-outline" onPress={() => router.push('/stock-card')} style={{ marginBottom: 8 }} /> : null}
      {items.length > 0 ? <Button title="End of route? Remit & count" kind="secondary" icon="swap-vertical-outline" onPress={() => router.push('/reconcile')} style={{ marginBottom: 12 }} /> : null}
      {items.length === 0 ? <Empty icon="cube-outline" title="Van is empty" text="Stock appears here after your sub-admin issues a picklist." /> : null}
      {items.map((i) => {
        const c = counted.get(i.id);
        return (
          <Card key={i.id} style={{ paddingVertical: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ fontWeight: '700', color: C.text, fontSize: 15 }}>{i.name}</Text>
                <Text style={{ color: C.muted }}>{i.qtyPcs} pcs total{i.pcsPerBox > 1 ? ` · ${i.pcsPerBox}/box` : ''} · {formatPeso(i.pricePcCents)}/pc</Text>
                {c?.lastMovementAt ? <Text style={{ color: C.muted, fontSize: 12 }}>Last movement {formatDateTime(c.lastMovementAt)}</Text> : null}
                {c?.warehouse ? <Text style={{ color: C.muted, fontSize: 12 }}>Warehouse: {c.warehouse.name}</Text> : null}
                {c?.lastCountedAt ? <Text style={{ color: C.muted, fontSize: 12 }}>Counted {c.lastCountedPcs} pcs · {formatDateTime(c.lastCountedAt)}{c.movementSinceCountPcs ? ` · ${c.movementSinceCountPcs > 0 ? '+' : '−'}${Math.abs(c.movementSinceCountPcs)} since` : ''}</Text> : null}
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ fontWeight: '800', color: C.text }}>{formatStock(i.qtyPcs, i.pcsPerBox)}</Text>
                {i.qtyPcs <= 0 ? <Badge text="SOLD OUT" tone="bad" /> : isLowStock(i.qtyPcs, i.lowStockThreshold) ? <Badge text="LOW" tone="warn" /> : null}
              </View>
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}
