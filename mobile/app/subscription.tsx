import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { ApiError } from '../src/api/client';
import * as E from '../src/api/endpoints';
import type { SubscriptionInfo } from '../src/api/types';
import { Badge, Banner, Button, Card, Row, Screen, SectionTitle, SkeletonList } from '../src/components/ui';
import { formatDateTime } from '../src/lib/dates';
import { formatPeso } from '../src/lib/money';
import { useAuth } from '../src/store/auth';
import { C } from '../src/theme';

export default function SubscriptionScreen() {
  const router = useRouter(); const blocked = useAuth((s) => s.blocked);
  const [info, setInfo] = useState<SubscriptionInfo | null>(null); const [err, setErr] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const i = await E.getSubscription(); setInfo(i); useAuth.getState().setSubscription(i);
      if (i.hasAccess && useAuth.getState().blocked) { useAuth.getState().setBlocked(null); router.replace('/(tabs)'); }
    } catch (e) { setErr((e as ApiError).network ? 'You are offline. Connect to the internet to check your subscription.' : (e as ApiError).message); } finally { setLoading(false); }
  }, [router]);
  useEffect(() => { load(); }, [load]);

  const expired = blocked === 'ACCESS_EXPIRED' || blocked === 'ACCESS_NONE' || (info && !info.hasAccess);
  return (
    <Screen onRefresh={load} refreshing={loading}>
      {blocked ? <Banner tone="bad" text={blocked === 'ACCESS_NONE' ? 'You have no active subscription.' : 'Your subscription has expired. Sales already saved on this phone are kept and will upload after you renew.'} /> : null}
      {err ? <Banner tone="warn" text={err} /> : null}
      {!info && loading ? <SkeletonList count={2} lines={3} text="Checking your subscription…" /> : null}
      {info ? (<>
        <Card style={{ alignItems: 'center' }}>
          <Badge text={info.status} tone={info.hasAccess ? 'good' : 'bad'} />
          <Text style={{ fontSize: 40, fontWeight: '900', color: expired ? C.bad : C.primary, marginTop: 6 }}>{info.daysLeft}</Text>
          <Text style={{ color: C.muted, fontWeight: '700' }}>DAYS LEFT</Text>
          {info.endsAt ? <Text style={{ color: C.muted, marginTop: 4 }}>{info.hasAccess ? 'Renews / ends' : 'Ended'}: {formatDateTime(info.endsAt)}</Text> : null}
        </Card>
        <SectionTitle>Plans</SectionTitle>
        <Card><Row label="Monthly (30 days)" value={formatPeso(info.prices.MONTHLY)} /><Row label="Yearly (365 days)" value={formatPeso(info.prices.YEARLY)} /></Card>
        <SectionTitle>How to pay</SectionTitle>
        <Card><Text style={{ color: C.text, lineHeight: 21 }}>{info.paymentInstructions}</Text>
          {info.supportContact ? <Text style={{ marginTop: 8, fontWeight: '700', color: C.primary }}>Contact: {info.supportContact}</Text> : null}</Card>
      </>) : null}
      <Button title="I have paid — check again" icon="refresh" onPress={load} loading={loading} />
      {blocked ? <Button title="Log out" kind="ghost" onPress={() => useAuth.getState().logout().then(() => useAuth.getState().setBlocked(null))} style={{ marginTop: 8 }} /> : null}
    </Screen>
  );
}
