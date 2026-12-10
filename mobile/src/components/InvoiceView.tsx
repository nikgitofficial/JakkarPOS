import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { formatDateTime } from '../lib/dates';
import { PAY_LABEL, PENDING_NO_TEXT, type InvoiceContext, type InvoiceData } from '../lib/invoice';
import { invoiceHtml, invoicePageHeight } from '../lib/invoice-html';
import { formatPeso } from '../lib/money';
import { printInvoice } from '../lib/printer';
import { useAuth } from '../store/auth';
import { useData } from '../store/data';
import { C } from '../theme';
import { Button } from './ui';

export function useInvoiceContext(): InvoiceContext {
  const boot = useData((s) => s.boot); const acc = useAuth((s) => s.account);
  return { business: boot?.business ?? null, tax: boot?.tax ?? null, van: boot?.van ?? null, salesman: boot?.van?.salesmanName ?? acc?.name ?? null };
}

const Line = ({ l, v, b, c }: { l: string; v: string; b?: boolean; c?: string }) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 }}>
    <Text style={{ fontSize: b ? 17 : 14, fontWeight: b ? '800' : '400', color: c ?? C.text, flexShrink: 1, paddingRight: 8 }}>{l}</Text>
    <Text style={{ fontSize: b ? 17 : 14, fontWeight: b ? '800' : '500', color: c ?? C.text }}>{v}</Text>
  </View>
);
const Rule = () => <View style={{ borderTopWidth: 1, borderStyle: 'dashed', borderColor: '#9AA5B8', marginVertical: 8 }} />;

export function InvoicePaper({ d }: { d: InvoiceData }) {
  const vat = d.taxType === 'VAT'; const scpwd = d.discountType === 'SENIOR' || d.discountType === 'PWD';
  return (
    <View style={{ backgroundColor: '#fff', borderRadius: 8, padding: 16, borderWidth: 1, borderColor: C.border }}>
      <Text style={{ textAlign: 'center', fontSize: 17, fontWeight: '800', color: C.text }}>{d.business.name}</Text>
      {d.business.address ? <Text style={{ textAlign: 'center', color: C.muted }}>{d.business.address}</Text> : null}
      {d.business.tin ? <Text style={{ textAlign: 'center', color: C.muted }}>{vat ? 'VAT REG' : 'NON-VAT REG'} TIN: {d.business.tin}</Text> : null}
      <Text style={{ textAlign: 'center', fontSize: 16, fontWeight: '800', letterSpacing: 1.5, marginTop: 8 }}>SALES INVOICE</Text>
      {d.voided ? <Text style={{ textAlign: 'center', color: C.bad, fontWeight: '900', fontSize: 20, marginTop: 4 }}>VOID{d.voidReason ? ` — ${d.voidReason}` : ''}</Text> : null}
      <Rule />
      <Line l="Invoice No." v={d.invoiceLabel ?? PENDING_NO_TEXT} c={d.pending ? C.warn : undefined} />
      <Line l="Date" v={formatDateTime(d.soldAt)} />
      <Line l="Van" v={[d.vanNumber, d.plate].filter(Boolean).join(' / ') || '-'} />
      <Line l="Salesman" v={d.salesman ?? '-'} />
      <Line l="Customer" v={d.customerName ?? 'Walk-in'} />
      {d.customerTin ? <Line l="Customer TIN" v={d.customerTin} /> : null}
      <Rule />
      {d.lines.map((l, i) => (
        <View key={i} style={{ marginBottom: 6 }}>
          <Text style={{ fontWeight: '600', color: C.text }}>{l.name}</Text>
          <Line l={`${l.qty} ${l.uom === 'BOX' ? 'box' : 'pc'} × ${formatPeso(l.unitPriceCents)}`} v={formatPeso(l.totalCents)} />
        </View>
      ))}
      <Rule />
      <Line l="Gross amount" v={formatPeso(d.grossCents)} />
      {d.discountCents > 0 ? <Line l={scpwd ? `Less: ${d.discountType === 'SENIOR' ? 'SC' : 'PWD'} Discount (20%)` : 'Less: Discount'} v={`-${formatPeso(d.discountCents)}`} /> : null}
      <Line l="TOTAL AMOUNT DUE" v={formatPeso(d.totalCents)} b />
      {scpwd ? <Text style={{ color: C.muted, marginTop: 4 }}>{d.discountType === 'SENIOR' ? 'Senior Citizen' : 'PWD'} ID: {d.discountIdNo}{'\n'}Name: {d.discountHolder}</Text> : null}
      <Rule />
      {vat ? (<>
        <Line l="VATABLE SALES" v={formatPeso(d.vatableSalesCents)} />
        <Line l={`VAT ${d.vatRateBps / 100}%`} v={formatPeso(d.vatCents)} />
        <Line l="VAT-EXEMPT SALES" v={formatPeso(d.vatExemptSalesCents)} />
        <Line l="ZERO-RATED SALES" v={formatPeso(d.zeroRatedSalesCents)} />
      </>) : <Line l="NON-VAT SALES" v={formatPeso(d.nonVatSalesCents)} />}
      <Rule />
      {d.payments.map((p, i) => <Line key={i} l={`${PAY_LABEL[p.method]}${p.reference ? ` (${p.reference})` : ''}`} v={formatPeso(p.amountCents)} />)}
      {d.tenderedCents ? (<><Line l="Cash tendered" v={formatPeso(d.tenderedCents)} /><Line l="Change" v={formatPeso(d.changeCents ?? 0)} /></>) : null}
      {d.note ? <Text style={{ color: C.muted, marginTop: 4 }}>Note: {d.note}</Text> : null}
      <Rule />
      {!vat ? (<View style={{ alignItems: 'center', marginBottom: 6 }}>
        <Text style={{ fontWeight: '800' }}>NON-VAT</Text>
        <Text style={{ color: C.muted, textAlign: 'center', fontSize: 12 }}>THIS DOCUMENT IS NOT VALID FOR CLAIMING INPUT TAX.</Text></View>) : null}
      <View style={{ alignItems: 'center' }}>
        {d.atpNo ? <Text style={{ color: C.muted, fontSize: 12 }}>ATP No.: {d.atpNo}{d.atpDate ? ` (${d.atpDate})` : ''}</Text> : null}
        {d.ptuNo ? <Text style={{ color: C.muted, fontSize: 12 }}>PTU No.: {d.ptuNo}</Text> : null}
        {d.accreditationNo ? <Text style={{ color: C.muted, fontSize: 12 }}>Accreditation No.: {d.accreditationNo}</Text> : null}
        {d.footer ? <Text style={{ color: C.muted, fontSize: 12, textAlign: 'center' }}>{d.footer}</Text> : null}
        {d.pending ? <Text style={{ color: C.warn, fontSize: 12, textAlign: 'center', marginTop: 4 }}>Not yet synced — the official invoice number is assigned when this phone goes online.</Text> : null}
        <Text style={{ marginTop: 6, fontWeight: '600' }}>Salamat po!</Text>
      </View>
    </View>
  );
}

export function InvoiceActions({ d }: { d: InvoiceData }) {
  const [busy, setBusy] = useState(false); const [printing, setPrinting] = useState(false);

  /** Bluetooth thermal printer: the same flow as Suki Store POS. */
  const receipt = async () => {
    setPrinting(true);
    try { await printInvoice(d); }
    catch (e: any) { Alert.alert('Print failed', e?.message ?? 'Check that the printer is on and in range.'); }
    finally { setPrinting(false); }
  };
  const share = async () => {
    setBusy(true);
    try {
      const { uri } = await Print.printToFileAsync({ html: invoiceHtml(d), width: 300, height: invoicePageHeight(d) });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Sales invoice', UTI: 'com.adobe.pdf' });
      else Alert.alert('Saved', 'PDF saved at ' + uri);
    } catch (e: any) { Alert.alert('Could not create PDF', e?.message ?? 'Try again.'); } finally { setBusy(false); }
  };
  const print = async () => {
    try { await Print.printAsync({ html: invoiceHtml(d) }); } catch (e: any) { if (!/cancel/i.test(e?.message ?? '')) Alert.alert('Could not print', e?.message ?? 'Try again.'); }
  };
  return (
    <View style={{ marginTop: 12 }}>
      <Button title="Print receipt" icon="print-outline" loading={printing} onPress={receipt} />
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        <Button title="Print page" icon="document-outline" kind="secondary" onPress={print} style={{ flex: 1 }} />
        <Button title="Share PDF" icon="share-outline" kind="secondary" loading={busy} onPress={share} style={{ flex: 1 }} />
      </View>
    </View>
  );
}
