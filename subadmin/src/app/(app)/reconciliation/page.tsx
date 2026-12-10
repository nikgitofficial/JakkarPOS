'use client';
import { Pcs } from '@/components/Unit';
import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { defaultRange, fmtDateTime, num, peso } from '@/lib/format';
import { CashDiff } from '@/components/Remittance';
import { Async, Card, Empty, Notice, PageHeader, Pagination, Table } from '@/components/ui';
import { DateRange } from '@/components/DateRange';
import { ReconBadge } from '@/components/ReconcileCount';

export default function Reconciliations() {
  const [range, setRange] = useState(defaultRange()); const [page, setPage] = useState(1); const [status, setStatus] = useState(''); const [userId, setUserId] = useState('');
  const users = useApi<any>('users', { pageSize: 200 });
  const st = useApi<any>('reconciliations', { ...range, page, pageSize: 25, status, userId }, { refreshMs: 30000 });
  const pending = st.data?.pendingCount ?? 0;
  return (
    <>
      <PageHeader title="Remittance & reconciliation" sub="The money for what each van sold, and the stock left on it.">
        <Link href="/reconciliation/new" className="btn-primary">+ Remit / count a van</Link>
      </PageHeader>
      {pending > 0 && (
        <div className="mb-4"><Notice tone="amber"><b>{pending} submission{pending === 1 ? '' : 's'} waiting for your approval.</b> Salesmen send these from the mobile app. Count the cash and the stock, then approve. <button className="link ml-1" onClick={() => { setStatus('PENDING'); setPage(1); }}>Show them</button></Notice></div>
      )}
      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <DateRange value={range} onChange={(r) => { setRange(r); setPage(1); }} />
          <select className="input !w-auto" value={userId} onChange={(e) => { setUserId(e.target.value); setPage(1); }}><option value="">All vans</option>{(users.data?.items ?? []).map((u: any) => <option key={u.id} value={u.id}>{u.van.vanNumber} · {u.van.salesmanName}</option>)}</select>
          <select className="input !w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Any status</option><option value="PENDING">Awaiting approval</option><option value="COMPLETED">Completed</option><option value="REJECTED">Rejected</option><option value="CANCELLED">Cancelled</option></select>
        </div>
        <Async state={st}>{(d) => d.items.length === 0 ? <Empty title="Nothing in this period" hint="Use “Remit / count a van” or wait for a salesman to send one." /> : (
          <>
            <Table head={['Number', 'Van', 'Counted by', 'Status', 'Cash expected', 'Cash handed over', 'Cash short / over', 'Items', 'Counted pcs', 'Unloaded', 'Short / over', 'Date']}>
              {d.items.map((r: any) => (
                <tr key={r.id} className="hover:bg-ink-50">
                  <td className="td"><Link className="link" href={`/reconciliation/${r.id}`}>{r.number}</Link></td>
                  <td className="td">{r.vanNumber} · {r.salesman}</td>
                  <td className="td text-ink-600">{r.submittedBy === 'USER' ? 'Salesman' : 'Sub-admin'}</td>
                  <td className="td"><ReconBadge s={r.status} /></td>
                  <td className="td num">{r.remittance ? peso(r.remittance.expectedCashCents) : '—'}</td>
                  <td className="td num">{r.remittance ? <>{peso(r.remittance.receivedCashCents ?? r.remittance.declaredCashCents)}{r.remittance.receivedCashCents == null && <div className="text-xs text-ink-500">declared</div>}</> : '—'}</td>
                  <td className="td num"><CashDiff cents={r.status === 'PENDING' || r.status === 'COMPLETED' ? r.remittance?.differenceCents : null} /></td>
                  <td className="td num">{r.lineCount}</td>
                  <td className="td num"><Pcs>{num(r.countedPcs)}</Pcs></td>
                  <td className="td num">{r.status === 'COMPLETED' ? num(r.returnPcs) : '—'}</td>
                  <td className="td num"><span className={r.shortagePcs ? 'text-red-600' : 'text-ink-400'}><Pcs>−{num(r.shortagePcs)}</Pcs></span> / <span className={r.overagePcs ? 'text-emerald-700' : 'text-ink-400'}><Pcs>+{num(r.overagePcs)}</Pcs></span></td>
                  <td className="td text-ink-500">{fmtDateTime(r.createdAt)}</td>
                </tr>))}
            </Table>
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={setPage} />
          </>
        )}</Async>
      </Card>
    </>
  );
}
