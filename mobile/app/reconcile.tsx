import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { ApiError } from '../src/api/client';
import * as E from '../src/api/endpoints';
import type { Reconciliation, RemitPreview } from '../src/api/types';
import { RemitBreakdown, cashDiffText } from '../src/components/RemitBreakdown';
import { usePendingCount } from '../src/components/StatusPills';
import { Badge, Banner, Button, Card, Empty, Row, Screen, SectionTitle, Segmented, SkeletonList } from '../src/components/ui';
import { formatDateTime } from '../src/lib/dates';
import { formatPeso, parsePesoToCents } from '../src/lib/money';
import { stockValue } from '../src/lib/remit';
import { formatStock } from '../src/lib/qty';
import { syncNow } from '../src/services/sync';
import { useNet } from '../src/store/net';
import { C } from '../src/theme';

type Action = 'RETURN' | 'KEEP';
type Count = Record<string, { counted: number; action: Action }>;

const STATUS: Record<Reconciliation['status'], { text: string; tone: 'warn' | 'good' | 'bad' | 'muted' }> = {
  PENDING: { text: 'Waiting for approval', tone: 'warn' }, COMPLETED: { text: 'Completed', tone: 'good' }, REJECTED: { text: 'Rejected', tone: 'bad' }, CANCELLED: { text: 'Cancelled', tone: 'muted' },
};

/** Number box that selects its text on focus, so a count can be typed over quickly. */
function NumBox({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <TextInput value={String(value)} onChangeText={(t) => onChange(Math.max(0, Math.min(1_000_000, parseInt(t.replace(/[^0-9]/g, ''), 10) || 0)))}
        keyboardType="number-pad" selectTextOnFocus accessibilityLabel={label}
        style={{ width: 72, minHeight: 48, borderWidth: 1, borderColor: C.border, borderRadius: 12, backgroundColor: '#fff', textAlign: 'center', fontSize: 18, fontWeight: '800', color: C.text }} />
      <Text style={{ fontSize: 11, color: C.muted, marginTop: 2, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

/** End of route: remit the money for what was sold, count what is left in the van, send both to the sub-admin. */
export default function Reconcile() {
  const online = useNet((s) => s.online);
  const { pending, attention } = usePendingCount();
  const [list, setList] = useState<Reconciliation[] | null>(null); const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  const [counting, setCounting] = useState(false); const [count, setCount] = useState<Count>({}); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<RemitPreview | null>(null); const [cashText, setCashText] = useState('');
  const [open, setOpen] = useState<string | null>(null); const [detail, setDetail] = useState<Record<string, Reconciliation>>({});

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const [l, p] = await Promise.all([E.listReconciliations(), E.getRemitPreview()]);
      setList(l.items); setPreview(p);
    } catch (e) { setErr((e as ApiError).network ? 'Offline: remittance needs a connection.' : (e as ApiError).message); } finally { setLoading(false); }
  }, []);
  // upload waiting sales first, so they are part of this remittance
  useEffect(() => { syncNow().catch(() => {}).then(load); }, [load]);

  const stock = useMemo(() => preview?.stock ?? [], [preview]);
  const money = preview?.money;
  const hasMoney = !!money && (money.salesCount > 0 || money.collections.count > 0);
  const cash = parsePesoToCents(cashText);
  const hasPending = (list ?? []).some((r) => r.status === 'PENDING');
  const unsent = pending + attention;

  const start = async () => {
    setBusy(true);
    try {
      await syncNow().catch(() => {});
      const p = await E.getRemitPreview(); setPreview(p); // fresh numbers
      setCount(Object.fromEntries(p.stock.map((i) => [i.itemId, { counted: i.qtyPcs, action: 'RETURN' as Action }]))); setNote(''); setCashText(''); setCounting(true);
    } catch (e) { const a = e as ApiError; Alert.alert('Could not start', a.network ? 'No internet connection. Connect and try again.' : a.message); } finally { setBusy(false); }
  };
  const setLine = (id: string, p: Partial<Count[string]>) => setCount((c) => ({ ...c, [id]: { ...c[id]!, ...p } }));
  const setQty = (i: (typeof stock)[number], boxes: number, pcs: number) => setLine(i.itemId, { counted: Math.min(1_000_000, boxes * (i.pcsPerBox > 1 ? i.pcsPerBox : 0) + pcs) });

  const tot = useMemo(() => {
    let counted = 0, ret = 0, keep = 0, short = 0, over = 0, value = 0, shortValue = 0;
    for (const i of stock) {
      const v = count[i.itemId]; if (!v) continue;
      counted += v.counted; if (v.action === 'RETURN') ret += v.counted; else keep += v.counted;
      const val = stockValue(v.counted, i.pcsPerBox, i.priceCents, i.boxPriceCents); value += val;
      const d = v.counted - i.qtyPcs; if (d < 0) { short -= d; shortValue += Math.max(0, i.valueCents - val); } else over += d;
    }
    return { counted, ret, keep, short, over, value, shortValue };
  }, [count, stock]);

  async function send() {
    setBusy(true);
    try {
      const r = await E.submitReconciliation({ cashCents: hasMoney ? cash! : undefined, note: note.trim() || undefined, lines: stock.filter((i) => count[i.itemId]).map((i) => ({ itemId: i.itemId, countedPcs: count[i.itemId]!.counted, action: count[i.itemId]!.action })) });
      setCounting(false); setList((l) => [r, ...(l ?? [])]); load();
      Alert.alert('Sent to your sub-admin', `${r.number} is waiting for approval. ${hasMoney ? 'Hand over the cash. ' : ''}Your van stock changes once it is approved.`);
    } catch (e) { const a = e as ApiError; Alert.alert('Could not send', a.network ? 'No internet connection. Connect and try again.' : a.message); } finally { setBusy(false); }
  }
  const confirmSend = () => {
    if (hasMoney && cash === null) return Alert.alert('Enter your cash', 'Type the cash you are handing over (0 if none).');
    const cashLine = hasMoney ? `Cash: ${formatPeso(cash!)} of ${formatPeso(money!.expectedCashCents)} (${cashDiffText(cash! - money!.expectedCashCents)}).\n` : '';
    const diff = tot.short || tot.over ? `\n\nYour count differs from the system: ${tot.short} pcs short, ${tot.over} pcs over.` : '';
    Alert.alert(hasMoney ? 'Send remittance?' : 'Send count?', `${cashLine}${tot.ret} pcs to unload, ${tot.keep} pcs to keep on the van.${diff}`, [{ text: 'Back', style: 'cancel' }, { text: 'Send', onPress: send }]);
  };

  async function toggle(r: Reconciliation) {
    if (open === r.id) return setOpen(null);
    setOpen(r.id);
    if (!detail[r.id] || detail[r.id].status !== r.status) {
      try { const d = await E.getReconciliation(r.id); setDetail((m) => ({ ...m, [r.id]: d })); } catch (e) { Alert.alert('Could not open', (e as ApiError).message); }
    }
  }
  function cancel(r: Reconciliation) {
    Alert.alert('Cancel this count?', 'Nothing has changed on your van. You can count again afterwards.', [{ text: 'Keep it', style: 'cancel' }, { text: 'Cancel count', style: 'destructive', onPress: async () => {
      try { const d = await E.cancelReconciliation(r.id); setList((l) => (l ?? []).map((x) => (x.id === r.id ? { ...x, status: d.status } : x))); setDetail((m) => ({ ...m, [r.id]: d })); }
      catch (e) { Alert.alert('Could not cancel', (e as ApiError).message); }
    } }]);
  }

  if (counting) {
    return (
      <Screen bottom={40}>
        {hasMoney ? (
          <>
            <SectionTitle>1. What you sold</SectionTitle>
            <RemitBreakdown money={money!} />
            <Card>
              <Text style={{ fontSize: 13, fontWeight: '700', color: C.muted, marginBottom: 4 }}>Cash you are handing over (₱)</Text>
              <TextInput value={cashText} onChangeText={setCashText} keyboardType="decimal-pad" placeholder="Count your cash, then type it" placeholderTextColor="#98A2B6" accessibilityLabel="Cash handed over"
                style={{ minHeight: 52, borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingHorizontal: 12, fontSize: 20, fontWeight: '800', color: C.text, backgroundColor: '#fff' }} />
              {cash !== null ? <Text style={{ marginTop: 6, fontWeight: '800', color: cash === money!.expectedCashCents ? C.good : cash < money!.expectedCashCents ? C.bad : C.warn }}>{cashDiffText(cash - money!.expectedCashCents)}</Text> : null}
            </Card>
            <SectionTitle>2. What is left in the van</SectionTitle>
          </>
        ) : null}
        {stock.length ? <Banner tone="info" text="Count what is physically in your van. Choose “Unload” for stock you are returning to the warehouse, or “Keep” for stock staying on the van." /> : <Banner tone="info" text="Your van is empty: you are remitting the money only." />}
        {stock.map((i) => {
          const v = count[i.itemId]; if (!v) return null;
          const d = v.counted - i.qtyPcs; const boxes = i.pcsPerBox > 1 ? Math.floor(v.counted / i.pcsPerBox) : 0; const loose = i.pcsPerBox > 1 ? v.counted % i.pcsPerBox : v.counted;
          return (
            <Card key={i.itemId} style={d !== 0 ? { borderColor: d < 0 ? C.bad : C.good } : undefined}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>{i.name}</Text>
              <Text style={{ color: C.muted }}>System: {formatStock(i.qtyPcs, i.pcsPerBox)}{i.pcsPerBox > 1 ? ` (${i.qtyPcs} pcs)` : ''}</Text>
              <Text style={{ color: C.muted, marginBottom: 10 }}>{formatPeso(i.priceCents)}/pc{i.pcsPerBox > 1 ? ` · ${formatPeso(i.boxPriceCents)}/box` : ''} · left: <Text style={{ fontWeight: '800', color: C.text }}>{formatPeso(stockValue(v.counted, i.pcsPerBox, i.priceCents, i.boxPriceCents))}</Text></Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  {i.pcsPerBox > 1 ? <NumBox label="BOXES" value={boxes} onChange={(n) => setQty(i, n, loose)} /> : null}
                  <NumBox label="PCS" value={loose} onChange={(n) => setQty(i, boxes, n)} />
                </View>
                <Text style={{ fontWeight: '800', color: d < 0 ? C.bad : d > 0 ? C.good : C.muted, textAlign: 'right' }}>{d === 0 ? 'Matches' : d < 0 ? `${-d} pcs short` : `${d} pcs over`}</Text>
              </View>
              <View style={{ marginTop: 10 }}>
                <Segmented<Action> value={v.action} onChange={(a) => setLine(i.itemId, { action: a })} options={[{ value: 'RETURN', label: 'Unload to warehouse' }, { value: 'KEEP', label: 'Keep on van' }]} />
              </View>
            </Card>
          );
        })}
        <Card>
          {hasMoney ? <><Row label="Cash to remit" value={formatPeso(money!.expectedCashCents)} /><Row label="Cash handed over" value={cash === null ? '—' : formatPeso(cash)} /></> : null}
          <Row label="Value of stock left" value={formatPeso(tot.value)} bold />
          {tot.shortValue ? <Row label="Value of stock short" value={formatPeso(tot.shortValue)} tone="bad" /> : null}
          <Row label="Counted" value={`${tot.counted} pcs`} /><Row label="To unload" value={`${tot.ret} pcs`} /><Row label="Stays on van" value={`${tot.keep} pcs`} />
          <Row label="Short / over" value={`−${tot.short} / +${tot.over}`} tone={tot.short ? 'bad' : undefined} />
          <TextInput value={note} onChangeText={setNote} placeholder="Note for your sub-admin (optional)" placeholderTextColor="#98A2B6" maxLength={300}
            style={{ marginTop: 8, minHeight: 48, borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingHorizontal: 12, fontSize: 15, color: C.text, backgroundColor: '#fff' }} />
        </Card>
        <Button title={hasMoney ? 'Send remittance' : 'Send for approval'} icon="paper-plane" onPress={confirmSend} loading={busy} disabled={!online} />
        <Button title="Back" kind="ghost" onPress={() => setCounting(false)} style={{ marginTop: 6 }} />
        {!online ? <Text style={{ color: C.warn, textAlign: 'center', marginTop: 6 }}>You are offline. Connect to send.</Text> : null}
      </Screen>
    );
  }

  return (
    <Screen onRefresh={() => { syncNow().catch(() => {}); load(); }} refreshing={loading}>
      {err ? <Banner tone="warn" text={err} action="Retry" onPress={load} /> : null}
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Ionicons name="swap-vertical" size={26} color={C.primary} />
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: C.text }}>End of route</Text>
            <Text style={{ color: C.muted }}>{preview ? `${stock.length} product${stock.length === 1 ? '' : 's'} in your van` : 'Loading…'}</Text>
          </View>
        </View>
        <Text style={{ color: C.muted, marginVertical: 10, lineHeight: 19 }}>Remit the money for what you sold and count what is left. Your sub-admin checks both and approves.</Text>
        {preview ? (
          <View style={{ marginBottom: 12 }}>
            <Row label="Cash to remit" value={formatPeso(money!.expectedCashCents)} bold />
            <Row label={`Sales not yet remitted (${money!.salesCount})`} value={formatPeso(money!.totalCents)} />
            <Row label="Value of stock left" value={formatPeso(preview.stockValueCents)} />
          </View>
        ) : null}
        {unsent > 0 ? <Banner tone="warn" text={`Upload your ${unsent} unsent sale${unsent === 1 ? '' : 's'} first (More › Sync now), so the count matches your stock.`} /> : null}
        {hasPending ? <Banner tone="info" text="You already have a count waiting for your sub-admin." /> : null}
        <Button title={hasMoney ? 'Start remittance' : 'Start counting'} icon="clipboard" onPress={start} loading={busy} disabled={!preview || (!stock.length && !hasMoney) || unsent > 0 || hasPending || !online} />
        {preview && !stock.length && !hasMoney ? <Text style={{ color: C.muted, marginTop: 8, textAlign: 'center' }}>Nothing to remit or count.</Text> : null}
      </Card>

      <SectionTitle>History</SectionTitle>
      {!list && !err ? <SkeletonList count={3} lines={2} /> : null}
      {list && list.length === 0 ? <Empty icon="swap-vertical-outline" title="Nothing sent yet" text="Remittances and counts you send show here with their status." /> : null}
      {(list ?? []).map((r) => {
        const st = STATUS[r.status]; const d = detail[r.id]; const isOpen = open === r.id;
        return (
          <Card key={r.id}>
            <Pressable onPress={() => toggle(r)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>{r.number}</Text>
                <Text style={{ color: C.muted }}>{formatDateTime(r.createdAt)} · {r.lineCount} item{r.lineCount === 1 ? '' : 's'} · {r.countedPcs} pcs</Text>
              </View>
              <Badge text={st.text} tone={st.tone} />
            </Pressable>
            {r.status === 'REJECTED' && r.reviewNote ? <Text style={{ color: C.bad, marginTop: 6 }}>Reason: {r.reviewNote}</Text> : null}
            {r.status === 'COMPLETED' ? <Text style={{ color: C.good, marginTop: 6, fontWeight: '700' }}>Unloaded {r.returnPcs} pcs{r.shortagePcs ? ` · ${r.shortagePcs} pcs short` : ''}{r.overagePcs ? ` · ${r.overagePcs} pcs over` : ''}</Text> : null}
            {r.remittance ? (
              <View style={{ marginTop: 6 }}>
                <Row label="Cash to remit" value={formatPeso(r.remittance.expectedCashCents)} />
                {r.remittance.receivedCashCents != null ? <Row label="Cash received" value={formatPeso(r.remittance.receivedCashCents)} /> : r.remittance.declaredCashCents != null ? <Row label="Cash you declared" value={formatPeso(r.remittance.declaredCashCents)} /> : null}
                {(r.status === 'PENDING' || r.status === 'COMPLETED') && r.remittance.differenceCents ? <Row label="Difference" value={cashDiffText(r.remittance.differenceCents)} tone={r.remittance.differenceCents < 0 ? 'bad' : undefined} /> : null}
              </View>
            ) : null}
            {isOpen ? (
              <View style={{ marginTop: 10 }}>
                {d?.remittance?.soldItems ? <RemitBreakdown money={d.remittance as any} /> : null}
                {d?.stockValue && d.lines?.length ? <Row label="Value of stock left" value={formatPeso(d.stockValue.countedCents)} bold /> : null}
                {r.note ? <Text style={{ color: C.text, marginBottom: 6 }}>Note: {r.note}</Text> : null}
                {d?.lines ? d.lines.map((l) => (
                  <Row key={l.itemId} label={`${l.name} · ${l.action === 'RETURN' ? 'unload' : 'keep'}`} value={`${formatStock(l.countedPcs, l.pcsPerBox)}${l.valueCents == null ? '' : ` · ${formatPeso(l.valueCents)}`}`} tone={l.variancePcs < 0 ? 'bad' : undefined} />
                )) : <SkeletonList count={1} lines={3} />}
                {r.status === 'PENDING' ? <Button title="Cancel this count" kind="danger" small onPress={() => cancel(r)} style={{ marginTop: 10 }} /> : null}
              </View>
            ) : <Text style={{ color: C.primary, fontWeight: '700', marginTop: 6 }}>View items ›</Text>}
          </Card>
        );
      })}
    </Screen>
  );
}
