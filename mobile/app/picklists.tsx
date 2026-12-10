import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { ApiError } from '../src/api/client';
import * as E from '../src/api/endpoints';
import type { Picklist } from '../src/api/types';
import { Badge, Banner, Button, Card, Empty, Row, Screen, SkeletonList } from '../src/components/ui';
import { formatDateTime } from '../src/lib/dates';
import { formatStock } from '../src/lib/qty';
import { syncNow } from '../src/services/sync';
import { C } from '../src/theme';

const statusOf = (p: Picklist): { text: string; tone: 'warn' | 'info' | 'good' } =>
  p.status === 'FOR_DELIVERY' ? { text: 'For delivery', tone: 'warn' }
  : p.receivedAt ? { text: p.kind === 'LOAD' ? 'Loaded · received' : 'Returned · confirmed', tone: 'good' }
  : { text: p.kind === 'LOAD' ? 'Loaded to van' : 'Returned from van', tone: 'info' };

/** Picklists from the sub-admin: what is on its way, what was loaded to the van, and a "received" confirmation. */
export default function Picklists() {
  const [list, setList] = useState<Picklist[] | null>(null); const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<string | null>(null); const [detail, setDetail] = useState<Record<string, Picklist>>({}); const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try { setList((await E.listPicklists()).items); } catch (e) { setErr((e as ApiError).network ? 'Offline: picklists need a connection.' : (e as ApiError).message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function toggle(p: Picklist) {
    if (open === p.id) return setOpen(null);
    setOpen(p.id);
    if (!detail[p.id] || detail[p.id].revision !== p.revision) {
      try { const d = await E.getPicklist(p.id); setDetail((m) => ({ ...m, [p.id]: d })); } catch (e) { Alert.alert('Could not open picklist', (e as ApiError).message); }
    }
  }
  async function receive(p: Picklist) {
    setBusy(p.id);
    try {
      const d = await E.receivePicklist(p.id);
      setDetail((m) => ({ ...m, [p.id]: d })); setList((l) => (l ?? []).map((x) => (x.id === p.id ? { ...x, receivedAt: d.receivedAt } : x)));
      syncNow().catch(() => {}); // refresh van stock on the Sell / Van Stock screens
    } catch (e) { Alert.alert('Could not confirm', (e as ApiError).message); } finally { setBusy(null); }
  }

  const toConfirm = (list ?? []).filter((p) => p.status === 'ISSUED' && !p.receivedAt).length;
  return (
    <Screen onRefresh={load} refreshing={loading}>
      {err ? <Banner tone="warn" text={err} /> : null}
      {toConfirm > 0 ? <Banner tone="info" text={`${toConfirm} picklist${toConfirm === 1 ? '' : 's'} loaded to your van. Check the items and tap “I received this”.`} /> : null}
      {!list && !err ? <SkeletonList count={3} lines={2} /> : null}
      {list && list.length === 0 && !err ? <Empty icon="clipboard-outline" title="No picklists yet" text="When your sub-admin prepares stock for your van, it shows here." /> : null}
      {(list ?? []).map((p) => {
        const st = statusOf(p); const d = detail[p.id]; const isOpen = open === p.id;
        return (
          <Card key={p.id}>
            <Pressable style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }} onPress={() => toggle(p)}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: '800', color: C.text }}>{p.number}{p.revision > 0 ? `  · rev ${p.revision}` : ''}</Text>
                <Text style={{ color: C.muted }}>{p.kind === 'LOAD' ? 'Load' : 'Return'} · {p.lineCount} item{p.lineCount === 1 ? '' : 's'} · {p.totalPcs} pcs · {formatDateTime(p.issuedAt ?? p.forDeliveryAt ?? p.createdAt)}</Text>
              </View>
              <Badge text={st.text} tone={st.tone} />
            </Pressable>
            {isOpen ? (
              <View style={{ marginTop: 10 }}>
                {p.note ? <Text style={{ color: C.text, marginBottom: 6 }}>Note: {p.note}</Text> : null}
                {d?.lines ? d.lines.map((l) => <Row key={l.itemId} label={l.name} value={formatStock(l.qtyPcs, l.pcsPerBox)} />) : <SkeletonList count={1} lines={3} />}
                {p.revision > 0 && p.status === 'ISSUED' ? <Text style={{ color: C.warn, marginTop: 6, fontSize: 12 }}>Your sub-admin corrected this picklist. Please check the quantities again.</Text> : null}
                {p.receivedAt ? <Text style={{ color: C.good, marginTop: 8, fontWeight: '700' }}>Confirmed {formatDateTime(p.receivedAt)}</Text> : null}
                {p.status === 'FOR_DELIVERY' ? <Text style={{ color: C.muted, marginTop: 8 }}>On its way. The stock is added to your van once your sub-admin marks it as loaded.</Text> : null}
                {p.status === 'ISSUED' && !p.receivedAt ? <Button title="I received this" icon="checkmark-circle" loading={busy === p.id} onPress={() => receive(p)} style={{ marginTop: 10 }} /> : null}
              </View>
            ) : <Text style={{ color: C.primary, fontWeight: '700', marginTop: 6 }}>View items ›</Text>}
          </Card>
        );
      })}
    </Screen>
  );
}
