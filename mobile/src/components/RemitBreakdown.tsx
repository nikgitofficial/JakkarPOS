import React from 'react';
import { Text, View } from 'react-native';
import type { RemitMoney } from '../api/types';
import { formatPeso } from '../lib/money';
import { formatStock } from '../lib/qty';
import { C } from '../theme';
import { Card, Row } from './ui';

export const cashDiffText = (cents: number) => (cents === 0 ? 'Exact amount' : cents < 0 ? `Short ${formatPeso(-cents)}` : `Over ${formatPeso(cents)}`);

const LABEL = { CASH: 'Cash', GCASH: 'GCash', MAYA: 'Maya', CARD: 'Card', CREDIT: 'Utang (credit)' } as const;
const Head = ({ children }: { children: React.ReactNode }) => <Text style={{ fontWeight: '800', color: C.text, marginBottom: 4 }}>{children}</Text>;

/** Items sold, how they were paid, and the cash that must be handed over. */
export function RemitBreakdown({ money }: { money: RemitMoney }) {
  const methods = (Object.keys(LABEL) as (keyof typeof LABEL)[]).filter((k) => k === 'CASH' || money.byMethod[k] > 0);
  return (
    <View>
      <Card>
        <Head>Items sold</Head>
        {money.soldItems.length ? money.soldItems.map((i) => <Row key={i.itemId} label={`${i.name} · ${formatStock(i.qtyPcs, i.pcsPerBox)}`} value={formatPeso(i.amountCents)} />) : <Text style={{ color: C.muted }}>No sales.</Text>}
        {money.discountCents > 0 ? <Row label="Discounts given" value={`-${formatPeso(money.discountCents)}`} /> : null}
        <Row label={`Total sales (${money.salesCount})`} value={formatPeso(money.totalCents)} bold />
      </Card>
      <Card>
        <Head>Money</Head>
        {methods.map((k) => <Row key={k} label={`${LABEL[k]} sales`} value={formatPeso(money.byMethod[k])} />)}
        {money.collections.list.map((c, n) => <Row key={n} label={`Utang paid: ${c.customer} (${LABEL[c.method]})`} value={formatPeso(c.amountCents)} />)}
        <Row label="Cash to remit" value={formatPeso(money.expectedCashCents)} bold />
      </Card>
    </View>
  );
}
