import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { ApiError } from '../src/api/client';
import * as E from '../src/api/endpoints';
import type { StockCardDetail, StockCardSummary, StockVan } from '../src/api/types';
import { RangePicker, type Range } from '../src/components/RangePicker';
import { Badge, Banner, Card, Empty, Screen, SectionTitle, SkeletonList } from '../src/components/ui';
import { formatDateTime, presetRange, type RangePreset } from '../src/lib/dates';
import { formatStock } from '../src/lib/qty';
import { vanLine } from '../src/lib/van';
import { C } from '../src/theme';

const TONE = { PICKLIST: 'info', RETURN: 'muted', SALE: 'warn', VOID: 'good', ADJUSTMENT: 'muted' } as const;

/** Stock card: every IN / OUT of each item in the van, with time and the quantity left after each movement. */
export default function StockCard() {
  const [preset, setPreset] = useState<RangePreset>('TODAY'); const [range, setRange] = useState<Range>(presetRange('TODAY'));
  const [list, setList] = useState<StockCardSummary[] | null>(null); const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  const [van, setVan] = useState<StockVan | null>(null); const [asOf, setAsOf] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null); const [detail, setDetail] = useState<Record<string, StockCardDetail>>({});

  const load = useCallback(async () => {
    setLoading(true); setErr(null); setDetail({}); setOpen(null);
    try { const r = await E.getStockCardSummary(range.from, range.to); setList(r.items); setVan(r.van ?? null); setAsOf(r.asOf ?? null); } catch (e) { setList(null); setErr((e as ApiError).network ? 'Offline: the stock card needs a connection.' : (e as ApiError).message); } finally { setLoading(false); }
  }, [range.from, range.to]);
  useEffect(() => { load(); }, [load]);

  async function toggle(it: StockCardSummary) {
    if (open === it.itemId) return setOpen(null);
    setOpen(it.itemId);
    if (!detail[it.itemId]) {
      try { const d = await E.getStockCard(it.itemId, range.from, range.to); setDetail((m) => ({ ...m, [it.itemId]: d })); } catch (e) { Alert.alert('Could not open', (e as ApiError).message); }
    }
  }

  return (
    <Screen onRefresh={load} refreshing={loading}>
      <Card><RangePicker preset={preset} range={range} onChange={(p, r) => { setPreset(p); setRange(r); }} /></Card>
      {van && !err ? (
        <Card>
          <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>Van {vanLine(van)}</Text>
          {asOf ? <Text style={{ color: C.muted }}>As of {formatDateTime(asOf)}</Text> : null}
        </Card>
      ) : null}
      {err ? <Banner tone="warn" text={err} action="Retry" onPress={load} /> : null}
      {!list && !err ? <SkeletonList count={3} lines={2} /> : null}
      {list && list.length === 0 ? <Empty icon="list-outline" title="No stock movement" text="Loads, sales and returns of your items show here." /> : null}
      {list && list.length ? <SectionTitle>Tap an item to see its card</SectionTitle> : null}
      {(list ?? []).map((it) => {
        const d = detail[it.itemId]; const isOpen = open === it.itemId;
        return (
          <Card key={it.itemId}>
            <Pressable onPress={() => toggle(it)}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ flex: 1, fontSize: 16, fontWeight: '800', color: C.text, paddingRight: 8 }}>{it.name}</Text>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontSize: 11, color: C.muted, fontWeight: '700' }}>LEFT</Text>
                  <Text style={{ fontSize: 17, fontWeight: '800', color: C.text }}>{it.closingPcs} pcs</Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', marginTop: 6, gap: 14 }}>
                <Text style={{ color: C.muted }}>Opening {it.openingPcs}</Text>
                <Text style={{ color: C.good, fontWeight: '700' }}>IN +{it.inPcs}</Text>
                <Text style={{ color: C.bad, fontWeight: '700' }}>OUT −{it.outPcs}</Text>
              </View>
              {it.lastMovementAt ? <Text style={{ color: C.muted, marginTop: 4, fontSize: 12 }}>Last movement {formatDateTime(it.lastMovementAt)}{it.warehouse ? ` · Warehouse: ${it.warehouse.name}` : ''}</Text> : null}
              {!isOpen ? <Text style={{ color: C.primary, fontWeight: '700', marginTop: 6 }}>View movements ›</Text> : null}
            </Pressable>
            {isOpen ? (
              <View style={{ marginTop: 10 }}>
                {it.pcsPerBox > 1 ? <Text style={{ color: C.muted, marginBottom: 6 }}>Now: {formatStock(it.closingPcs, it.pcsPerBox)}</Text> : null}
                {!d ? <SkeletonList count={1} lines={3} /> : (
                  <>
                    <Line a="Opening balance" b="" c="" d={String(d.openingPcs)} muted />
                    {d.entries.map((e) => (
                      <View key={e.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.border }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Badge text={e.label} tone={TONE[e.reason]} />
                          <Text style={{ fontWeight: '800', color: e.inPcs ? C.good : C.bad, fontSize: 16 }}>{e.inPcs ? `+${e.inPcs}` : `−${e.outPcs}`}</Text>
                        </View>
                        {e.warehouse ? <Text style={{ color: C.text, marginTop: 4 }}>{e.reason === 'RETURN' ? 'Into' : 'From'} warehouse: {e.warehouse.name}</Text> : null}
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                          <Text style={{ color: C.muted, flex: 1 }}>{formatDateTime(e.at)}{e.reference ? ` · ${e.reference}` : ''}</Text>
                          <Text style={{ color: C.text, fontWeight: '700' }}>Left {e.balancePcs}</Text>
                        </View>
                      </View>
                    ))}
                    {d.entries.length === 0 ? <Text style={{ color: C.muted }}>No movement in this period.</Text> : null}
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
                      <Ionicons name="checkmark-circle" size={18} color={C.good} /><Text style={{ marginLeft: 6, color: C.text, fontWeight: '800' }}>Left in van: {d.closingPcs} pcs</Text>
                    </View>
                  </>
                )}
              </View>
            ) : null}
          </Card>
        );
      })}
    </Screen>
  );
}

const Line = ({ a, d, muted }: { a: string; b: string; c: string; d: string; muted?: boolean }) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 6 }}><Text style={{ color: muted ? C.muted : C.text }}>{a}</Text><Text style={{ fontWeight: '700', color: C.text }}>Left {d}</Text></View>
);
