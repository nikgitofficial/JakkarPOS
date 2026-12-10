'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { saveBlob, useApi } from '@/lib/api';
import { fmtDate, fmtDateTime, peso, presets, todayYmd, PAY_LABEL, type Range } from '@/lib/format';
import { Async, Card, PageHeader, Table } from '@/components/ui';
import { DateRange } from '@/components/DateRange';
import { Logo } from '@/components/Logo';

const day = (ymd: string) => fmtDate(`${ymd}T12:00:00+08:00`);
const period = (s: any) => (s.from ? `${day(s.from)} to ${day(s.to)}` : `All transactions up to ${day(s.to)}`);

function describe(e: any) {
  const what = e.type === 'CHARGE' ? 'Sale on credit' : e.type === 'PAYMENT' ? `Payment${e.method ? ` (${PAY_LABEL[e.method] ?? e.method})` : ''}` : 'Adjustment';
  return [what, e.reference, e.note].filter(Boolean).join(' · ');
}

function toCsv(s: any) {
  const money = (c: number) => (c / 100).toFixed(2);
  const cell = (v: unknown) => { let t = String(v ?? ''); if (/^[=+\-@]/.test(t) && isNaN(Number(t))) t = `'${t}`; return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const rows = [
    ['Statement of account', s.customer.name], ['Period', period(s)], [],
    ['Date', 'Invoice', 'Description', 'Charges', 'Credits', 'Balance'],
    ['', '', 'Balance brought forward', '', '', money(s.openingCents)],
    ...s.entries.map((e: any) => [fmtDateTime(e.createdAt), e.invoice ?? '', describe(e), e.amountCents > 0 ? money(e.amountCents) : '', e.amountCents < 0 ? money(-e.amountCents) : '', money(e.balanceCents)]),
    ['', '', 'Amount due', '', '', money(s.closingCents)],
  ];
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

/** Printable statement of account for one customer. */
export default function Statement() {
  const { id } = useParams<{ id: string }>();
  const [all, setAll] = useState(false);
  const [range, setRange] = useState<Range>(() => presets.find((p) => p.label === 'This month')!.get());
  const st = useApi<any>(`customers/${id}/statement`, all ? { to: range.to } : range);
  const s = st.data;
  return (
    <>
      <div className="no-print"><PageHeader title="Statement of account" sub={s?.customer.name}>
        <Link href={`/customers/${id}`} className="btn-secondary">← Customer</Link>
        <button className="btn-secondary" disabled={!s || st.loading} onClick={() => saveBlob(new Blob([toCsv(s)], { type: 'text/csv;charset=utf-8' }), `soa_${s.customer.name.replace(/[^\w-]+/g, '_')}_${s.to}.csv`)}>Download CSV</button>
        <button className="btn-primary" disabled={!s || st.loading} onClick={() => window.print()}>Print / Save PDF</button>
      </PageHeader></div>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <button className={all ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'} onClick={() => { setAll(true); setRange({ ...range, to: todayYmd() }); }}>All time</button>
        <DateRange value={all ? { from: '', to: range.to } : range} onChange={(r) => {
          if (all && !r.from) return setRange({ ...range, to: r.to }); // still "all time", new end date
          setAll(false); setRange(r);
        }} />
      </div>
      <Async state={st}>{(d) => (
        <Card className="print-area">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b-2 border-brand-600 pb-4">
            <div className="flex items-center gap-3">
              <Logo size={56} />
              <div>
                <div className="text-lg font-bold text-ink-900">{d.business.name}</div>
                {d.business.tradeName && d.business.tradeName !== d.business.name && <div className="text-sm">{d.business.tradeName}</div>}
                {d.business.address && <div className="text-sm text-ink-500">{d.business.address}</div>}
                {d.business.tin && <div className="text-sm text-ink-500">TIN {d.business.tin}{d.business.branchCode ? `-${d.business.branchCode}` : ''}</div>}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xl font-extrabold uppercase tracking-wide text-brand-600">Statement of account</div>
              <div className="text-sm text-ink-500">{period(d)}</div>
              <div className="text-sm text-ink-500">Date issued: {day(todayYmd())}</div>
            </div>
          </div>

          <div className="mb-5 flex flex-wrap justify-between gap-4">
            <div>
              <div className="label">Statement for</div>
              <div className="font-semibold text-ink-900">{d.customer.name}</div>
              {d.customer.address && <div className="text-sm">{d.customer.address}</div>}
              {d.customer.phone && <div className="text-sm">{d.customer.phone}</div>}
              {d.customer.tin && <div className="text-sm">TIN {d.customer.tin}</div>}
            </div>
            <div className="rounded-lg border border-ink-200 px-5 py-3 text-right">
              <div className="label">{d.closingCents < 0 ? 'Credit in your favor' : 'Amount due'}</div>
              <div className="text-2xl font-bold tabular-nums text-ink-900">{peso(Math.abs(d.closingCents))}</div>
            </div>
          </div>

          <Table head={['Date', 'Invoice', 'Description', 'Charges', 'Credits', 'Balance']}>
            <tr><td className="td" /><td className="td" /><td className="td font-medium">Balance brought forward</td><td className="td" /><td className="td" /><td className="td num font-medium">{peso(d.openingCents)}</td></tr>
            {d.entries.map((e: any) => (
              <tr key={e.id}>
                <td className="td">{fmtDate(e.createdAt)}</td><td className="td">{e.invoice ?? '—'}</td><td className="td">{describe(e)}</td>
                <td className="td num">{e.amountCents > 0 ? peso(e.amountCents) : ''}</td><td className="td num">{e.amountCents < 0 ? peso(-e.amountCents) : ''}</td><td className="td num">{peso(e.balanceCents)}</td>
              </tr>
            ))}
            {d.entries.length === 0 && <tr><td className="td text-ink-500" colSpan={6}>No transactions in this period.</td></tr>}
          </Table>

          <div className="mt-4 ml-auto max-w-xs space-y-1 text-sm">
            {([['Balance brought forward', d.openingCents], ['Add: sales on credit', d.chargesCents], ['Less: payments', -d.paymentsCents], ['Adjustments', d.adjustmentsCents]] as [string, number][]).map(([l, v]) => (
              <div key={l} className="flex justify-between gap-4"><span className="text-ink-500">{l}</span><span className="tabular-nums">{peso(v)}</span></div>
            ))}
            <div className="flex justify-between gap-4 border-t border-ink-400 pt-1 text-base font-bold"><span>Balance</span><span className="tabular-nums">{peso(d.closingCents)}</span></div>
          </div>

          <div className="mt-6">
            <div className="label">Aging of unpaid balance (days since the sale)</div>
            <Table head={['0 – 30 days', '31 – 60 days', '61 – 90 days', 'Over 90 days']}>
              <tr>{[d.aging.current, d.aging.d31to60, d.aging.d61to90, d.aging.over90].map((v: number, i: number) => <td key={i} className="td num">{peso(v)}</td>)}</tr>
            </Table>
          </div>

          <p className="mt-5 text-sm text-ink-500">Please check this statement and tell us of any difference. This is not an official receipt or sales invoice.</p>
          <div className="mt-10 grid grid-cols-2 gap-10 text-sm text-ink-500"><div className="border-t border-ink-400 pt-1">Prepared by</div><div className="border-t border-ink-400 pt-1">Received by (customer) / date</div></div>
        </Card>
      )}</Async>
    </>
  );
}
