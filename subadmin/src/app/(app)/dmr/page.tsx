'use client';
import { Pcs } from '@/components/Unit';
import { useState } from 'react';
import { saveBlob, useApi } from '@/lib/api';
import { fmtDate, fmtTime, num, peso, PAY_LABEL, todayYmd } from '@/lib/format';
import { Async, Card, Empty, Notice, PageHeader } from '@/components/ui';

const METHODS = ['CASH', 'GCASH', 'MAYA', 'CARD', 'CREDIT'];
const pay = (v: any, m: string) => v.byPayment.find((p: any) => p.method === m)?.totalCents ?? 0;

function toCsv(d: any) {
  const head = ['Van', 'Salesman', 'Plate', 'Route', 'Driver', 'Helper', 'First ping', 'Last ping', 'Hours on road', 'Distance km', 'Invoices', 'Voided', 'Total sales', ...METHODS.map((m) => PAY_LABEL[m]), 'Beginning', 'Loaded', 'Returned', 'Sold', 'Ending'];
  const cell = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = d.vans.map((v: any) => [v.vanNumber, v.salesman, v.plateNumber, v.route, v.driverName, v.helperName, fmtTime(v.firstPingAt), fmtTime(v.lastPingAt), v.hoursOnRoad, v.distanceKm, v.invoiceCount, v.voidedCount, (v.totalSalesCents / 100).toFixed(2), ...METHODS.map((m) => (pay(v, m) / 100).toFixed(2)), v.inventory.beginning, v.inventory.loaded, v.inventory.returned, v.inventory.sold, v.inventory.ending]);
  return '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

export default function Dmr() {
  const [date, setDate] = useState(todayYmd());
  const st = useApi<any>('dmr', { date });
  return (
    <>
      <PageHeader title="Daily Monitoring Report (DMR)" sub={`One row per van for ${fmtDate(date + 'T12:00:00+08:00')}`}>
        <input type="date" className="input !w-auto" value={date} max={todayYmd()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" />
        <button className="btn-secondary" disabled={!st.data?.vans.length} onClick={() => saveBlob(new Blob([toCsv(st.data)], { type: 'text/csv;charset=utf-8' }), `dmr_${date}.csv`)}>Download CSV</button>
        <button className="btn-primary" onClick={() => window.print()}>Print</button>
      </PageHeader>
      <Async state={st}>{(d) => d.vans.length === 0 ? <Card><Empty title="No approved vans" hint="The DMR lists approved vans only." /></Card> : (
        <Card className="print-area" pad={false}>
          <div className="hidden border-b border-ink-200 p-3 text-sm print:block"><b>Daily Monitoring Report</b> — {date}</div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-max border-collapse text-sm">
              <thead>
                <tr><th className="th" rowSpan={2}>Van / salesman</th><th className="th" colSpan={4}>Road</th><th className="th" colSpan={3}>Sales</th><th className="th" colSpan={5}>By payment</th><th className="th" colSpan={4}>Inventory (pcs)</th></tr>
                <tr>{['First ping', 'Last ping', 'Hours', 'Km', 'Invoices', 'Voided', 'Total', ...METHODS.map((m) => PAY_LABEL[m]!.split(' ')[0]), 'Begin', 'Loaded', 'Sold', 'End'].map((h) => <th key={h} className="th !normal-case">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {d.vans.map((v: any) => (
                  <tr key={v.userId}>
                    <td className="td"><b>{v.vanNumber}</b> <span className="text-ink-500">{v.plateNumber}</span><div className="text-xs text-ink-500">{v.salesman}{v.route ? ` · ${v.route}` : ''}</div></td>
                    <td className="td">{fmtTime(v.firstPingAt)}</td><td className="td">{fmtTime(v.lastPingAt)}</td><td className="td num">{v.hoursOnRoad}</td><td className="td num">{v.distanceKm}</td>
                    <td className="td num">{v.invoiceCount}</td><td className="td num">{v.voidedCount}</td><td className="td num font-semibold">{peso(v.totalSalesCents)}</td>
                    {METHODS.map((m) => <td key={m} className="td num">{pay(v, m) ? peso(pay(v, m)) : '—'}</td>)}
                    <td className="td num"><Pcs>{num(v.inventory.beginning)}</Pcs></td><td className="td num"><Pcs>{num(v.inventory.loaded)}</Pcs></td><td className="td num"><Pcs>{num(v.inventory.sold)}</Pcs></td><td className="td num"><Pcs>{num(v.inventory.ending)}</Pcs></td>
                  </tr>))}
                <tr className="bg-ink-50 font-semibold"><td className="td">Total</td><td className="td" colSpan={3} /><td className="td num">{num(d.vans.reduce((s: number, v: any) => s + v.distanceKm, 0))}</td><td className="td num">{d.vans.reduce((s: number, v: any) => s + v.invoiceCount, 0)}</td><td className="td num">{d.vans.reduce((s: number, v: any) => s + v.voidedCount, 0)}</td><td className="td num">{peso(d.vans.reduce((s: number, v: any) => s + v.totalSalesCents, 0))}</td>{METHODS.map((m) => <td key={m} className="td num">{peso(d.vans.reduce((s: number, v: any) => s + pay(v, m), 0))}</td>)}<td className="td" colSpan={4} /></tr>
              </tbody>
            </table>
          </div>
        </Card>)}</Async>
      <div className="no-print mt-3"><Notice>Distance and hours on road come from the GPS pings the mobile app sends. Short GPS jitter and impossible jumps are ignored.</Notice></div>
    </>
  );
}
