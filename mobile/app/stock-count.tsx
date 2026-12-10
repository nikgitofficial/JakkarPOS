import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { ApiError } from '../src/api/client';
import * as S from '../src/api/stockcount';
import type { StockCount, StockOnHand } from '../src/api/stockcount';
import { usePendingCount } from '../src/components/StatusPills';
import { Badge, Banner, Button, Card, Empty, Row, Screen, SectionTitle, SkeletonList } from '../src/components/ui';
import { formatDateTime } from '../src/lib/dates';
import { formatPeso } from '../src/lib/money';
import { formatStock } from '../src/lib/qty';
import { countTotals, MAX_PCS, toCountedPcs, variancePcs, varianceLabel } from '../src/lib/stock-count';
import { syncNow } from '../src/services/sync';
import { useNet } from '../src/store/net';
import { vanLine } from '../src/lib/van';
import { C } from '../src/theme';

type Entry = { counted: number; touched: boolean };

/** Number box that selects its text on focus, so a count can be typed over quickly. */
function NumBox({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <TextInput value={String(value)} onChangeText={(t) => onChange(Math.max(0, Math.min(MAX_PCS, parseInt(t.replace(/[^0-9]/g, ''), 10) || 0)))}
        keyboardType="number-pad" selectTextOnFocus accessibilityLabel={label}
        style={{ width: 72, minHeight: 48, borderWidth: 1, borderColor: C.border, borderRadius: 12, backgroundColor: '#fff', textAlign: 'center', fontSize: 18, fontWeight: '800', color: C.text }} />
      <Text style={{ fontSize: 11, color: C.muted, marginTop: 2, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

/** Physical count of the van. What you count becomes the stock on hand right away; the difference is recorded as short / over. */
export default function StockCountScreen() {
  const online = useNet((s) => s.online);
  const { pending, attention } = usePendingCount();
  const [soh, setSoh] = useState<StockOnHand | null>(null); const [hist, setHist] = useState<StockCount[] | null>(null);
  const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  const [counting, setCounting] = useState(false); const [entries, setEntries] = useState<Record<string, Entry>>({}); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null); const [detail, setDetail] = useState<Record<string, StockCount>>({});

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try { const [s, h] = await Promise.all([S.getStockOnHand(), S.listStockCounts()]); setSoh(s); setHist(h.items); }
    catch (e) { setErr((e as ApiError).network ? 'Offline: the stock count needs a connection.' : (e as ApiError).message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { syncNow().catch(() => {}); load(); }, [load]);

  const items = soh?.items ?? [];
  const unsent = pending + attention;
  const start = () => { setEntries(Object.fromEntries(items.map((i) => [i.itemId, { counted: i.qtyPcs, touched: false }]))); setNote(''); setCounting(true); };
  const setEntry = (id: string, p: Partial<Entry>) => setEntries((m) => ({ ...m, [id]: { ...m[id]!, ...p } }));

  const touched = useMemo(() => items.filter((i) => entries[i.itemId]?.touched), [items, entries]);
  const tot = useMemo(() => countTotals(touched.map((i) => ({ systemPcs: i.qtyPcs, countedPcs: entries[i.itemId]!.counted }))), [touched, entries]);

  async function send() {
    setBusy(true);
    try {
      const r = await S.submitStockCount({ note: note.trim() || undefined, lines: touched.map((i) => ({ itemId: i.itemId, countedPcs: entries[i.itemId]!.counted })) });
      setCounting(false); setHist((h) => [r, ...(h ?? [])]);
      await syncNow().catch(() => {}); await load();
      Alert.alert('Stock on hand updated', `${r.number} saved. ${r.shortagePcs || r.overagePcs ? `${r.shortagePcs} pcs short, ${r.overagePcs} pcs over.` : 'Everything matched.'}`);
    } catch (e) { const a = e as ApiError; Alert.alert('Could not save', a.network ? 'No internet connection. Connect and try again.' : a.message); } finally { setBusy(false); }
  }
  const confirmSend = () => Alert.alert('Save this count?',
    `${touched.length} item(s) counted. Your stock on hand becomes the number you counted.${tot.short || tot.over ? `\n\nDifference from the system: ${tot.short} pcs short, ${tot.over} pcs over.` : ''}`,
    [{ text: 'Back', style: 'cancel' }, { text: 'Save count', onPress: send }]);

  async function toggle(c: StockCount) {
    if (open === c.id) return setOpen(null);
    setOpen(c.id);
    if (!detail[c.id]) { try { const d = await S.getStockCount(c.id); setDetail((m) => ({ ...m, [c.id]: d })); } catch (e) { Alert.alert('Could not open', (e as ApiError).message); } }
  }

  if (counting) {
    return (
      <Screen bottom={40}>
        <Banner tone="info" text="Count what is physically in your van. Type the boxes and pieces you really have. Items you do not touch are left as they are. Your count becomes the stock on hand." />
        {items.map((i) => {
          const v = entries[i.itemId]; if (!v) return null;
          const d = variancePcs(i.qtyPcs, v.counted); const boxes = i.pcsPerBox > 1 ? Math.floor(v.counted / i.pcsPerBox) : 0; const loose = i.pcsPerBox > 1 ? v.counted % i.pcsPerBox : v.counted;
          return (
            <Card key={i.itemId} style={v.touched && d !== 0 ? { borderColor: d < 0 ? C.bad : C.good } : undefined}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>{i.name}</Text>
              <Text style={{ color: C.muted, marginBottom: 10 }}>System: {formatStock(i.qtyPcs, i.pcsPerBox)}{i.pcsPerBox > 1 ? ` (${i.qtyPcs} pcs)` : ''}{i.warehouse ? ` · Warehouse: ${i.warehouse.name}` : ''}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  {i.pcsPerBox > 1 ? <NumBox label="BOXES" value={boxes} onChange={(n) => setEntry(i.itemId, { counted: toCountedPcs(n, loose, i.pcsPerBox), touched: true })} /> : null}
                  <NumBox label="PCS" value={loose} onChange={(n) => setEntry(i.itemId, { counted: toCountedPcs(boxes, n, i.pcsPerBox), touched: true })} />
                </View>
                {v.touched
                  ? <Text style={{ fontWeight: '800', color: d < 0 ? C.bad : d > 0 ? C.good : C.muted, textAlign: 'right' }}>{varianceLabel(d)}</Text>
                  : <Button title="Same as system" small kind="secondary" onPress={() => setEntry(i.itemId, { counted: i.qtyPcs, touched: true })} />}
              </View>
              {!v.touched ? <Text style={{ color: C.warn, fontSize: 12, marginTop: 6 }}>Not counted yet</Text> : null}
            </Card>
          );
        })}
        <Card>
          <Row label="Items counted" value={`${touched.length} of ${items.length}`} /><Row label="Counted" value={`${tot.counted} pcs`} />
          <Row label="Short / over" value={`−${tot.short} / +${tot.over}`} tone={tot.short ? 'bad' : undefined} />
          <TextInput value={note} onChangeText={setNote} placeholder="Note (optional)" placeholderTextColor="#98A2B6" maxLength={300}
            style={{ marginTop: 8, minHeight: 48, borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingHorizontal: 12, fontSize: 15, color: C.text, backgroundColor: '#fff' }} />
        </Card>
        <Button title="Save count" icon="checkmark-circle" onPress={confirmSend} loading={busy} disabled={!online || touched.length === 0} />
        <Button title="Back" kind="ghost" onPress={() => setCounting(false)} style={{ marginTop: 6 }} />
        {!online ? <Text style={{ color: C.warn, textAlign: 'center', marginTop: 6 }}>You are offline. Connect to save.</Text> : null}
      </Screen>
    );
  }

  return (
    <Screen onRefresh={() => { syncNow().catch(() => {}); load(); }} refreshing={loading}>
      {err ? <Banner tone="warn" text={err} action="Retry" onPress={load} /> : null}
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Ionicons name="clipboard" size={26} color={C.primary} />
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: C.text }}>Stock on hand</Text>
            <Text style={{ color: C.muted }}>{soh ? `${items.length} product${items.length === 1 ? '' : 's'} · ${soh.totalPcs} pcs` : 'Loading…'}</Text>
          </View>
        </View>
        {soh?.van ? <Text style={{ color: C.text, fontWeight: '700', marginTop: 8 }}>Van {vanLine(soh.van)}</Text> : null}
        {soh?.asOf ? <Text style={{ color: C.muted }}>As of {formatDateTime(soh.asOf)}</Text> : null}
        <Text style={{ color: C.muted, marginVertical: 10, lineHeight: 19 }}>{soh?.lastCountedAt ? `Last physical count: ${formatDateTime(soh.lastCountedAt)}.` : 'No physical count yet.'} The number you count is your real stock on hand; any difference from the system is recorded as short or over.</Text>
        {unsent > 0 ? <Banner tone="warn" text={`Upload your ${unsent} unsent sale${unsent === 1 ? '' : 's'} first (More › Sync now), so the count is compared with the right stock.`} /> : null}
        <Button title="Count stock now" icon="create-outline" onPress={start} disabled={!items.length || unsent > 0 || !online} />
        {soh && !items.length ? <Text style={{ color: C.muted, marginTop: 8, textAlign: 'center' }}>Your van is empty, so there is nothing to count.</Text> : null}
      </Card>

      <SectionTitle>Count history</SectionTitle>
      {!hist && !err ? <SkeletonList count={3} lines={2} /> : null}
      {hist && hist.length === 0 ? <Empty icon="clipboard-outline" title="No counts yet" text="Counts you save show here." /> : null}
      {(hist ?? []).map((c) => {
        const d = detail[c.id]; const isOpen = open === c.id; const diff = c.shortagePcs || c.overagePcs;
        return (
          <Card key={c.id}>
            <Pressable onPress={() => toggle(c)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>{c.number}{c.countedByRole === 'SUB_ADMIN' ? ' · by sub-admin' : ''}</Text>
                <Text style={{ color: C.muted }}>{formatDateTime(c.createdAt)} · {c.lineCount} item{c.lineCount === 1 ? '' : 's'} · {c.countedPcs} pcs</Text>
              </View>
              <Badge text={diff ? `${c.shortagePcs ? `${c.shortagePcs} short` : ''}${c.shortagePcs && c.overagePcs ? ' · ' : ''}${c.overagePcs ? `${c.overagePcs} over` : ''}` : 'Matched'} tone={c.shortagePcs ? 'bad' : c.overagePcs ? 'warn' : 'good'} />
            </Pressable>
            {c.shortageCents > 0 ? <Text style={{ color: C.bad, marginTop: 4, fontWeight: '700' }}>Shortage value {formatPeso(c.shortageCents)}</Text> : null}
            {isOpen ? (
              <View style={{ marginTop: 10 }}>
                {c.note ? <Text style={{ color: C.text, marginBottom: 6 }}>Note: {c.note}</Text> : null}
                {d?.lines ? d.lines.map((l) => <Row key={l.itemId} label={`${l.name} · system ${l.systemPcs}`} value={`${formatStock(l.countedPcs, l.pcsPerBox)}${l.variancePcs ? ` (${l.variancePcs > 0 ? '+' : '−'}${Math.abs(l.variancePcs)})` : ''}`} tone={l.variancePcs < 0 ? 'bad' : undefined} />) : <SkeletonList count={1} lines={3} />}
              </View>
            ) : <Text style={{ color: C.primary, fontWeight: '700', marginTop: 6 }}>View items ›</Text>}
          </Card>
        );
      })}
    </Screen>
  );
}
