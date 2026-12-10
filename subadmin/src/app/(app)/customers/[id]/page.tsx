'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { fmtDateTime, peso } from '@/lib/format';
import { Async, Badge, Card, Empty, Field, Modal, Notice, PageHeader, Spinner, Stat, Table, useToast } from '@/components/ui';
import { MoneyInput } from '@/components/MoneyInput';
import { AddedBy, Suki } from '@/components/CustomerOrigin';

export default function Ledger() {
  const { id } = useParams<{ id: string }>();
  const st = useApi<any>(`customers/${id}/ledger`); const toast = useToast();
  const [mode, setMode] = useState<'adjust' | 'payment' | null>(null);
  return (
    <Async state={st}>{(d) => (
      <>
        <PageHeader title={d.customer.name} sub={[d.customer.phone, d.customer.address].filter(Boolean).join(' · ')}>
          <Link href="/customers" className="btn-secondary">← Customers</Link>
          <Link href={`/customers/${id}/statement`} className="btn-secondary">Statement of account</Link>
          <button className="btn-secondary" onClick={() => setMode('payment')} disabled={d.customer.balanceCents <= 0}>Record payment</button>
          <button className="btn-primary" onClick={() => setMode('adjust')}>Adjustment</button>
        </PageHeader>
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3"><Stat label="Balance (utang)" value={peso(d.customer.balanceCents)} tone={d.customer.balanceCents > 0 ? 'red' : undefined} /><Stat label="Credit limit" value={peso(d.customer.creditLimitCents)} /><Stat label="Available credit" value={peso(Math.max(0, d.customer.creditLimitCents - d.customer.balanceCents))} /></div>
        <Card title="Who this customer belongs to" className="mb-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div><div className="label">Added by</div><AddedBy c={d.customer} /></div>
            <div><div className="label">Suki of (van salesmen who sold to this customer)</div><Suki c={d.customer} /></div>
          </div>
        </Card>
        <Card title="Ledger (latest 200)" pad={false}>
          {d.entries.length === 0 ? <Empty title="No ledger entries yet" /> : (
            <Table head={['Date', 'Type', 'Invoice', 'Note / ref', 'Amount', 'Balance after']}>{d.entries.map((e: any) => (
              <tr key={e.id}><td className="td">{fmtDateTime(e.createdAt)}</td><td className="td"><Badge tone={e.type === 'CHARGE' ? 'red' : e.type === 'PAYMENT' ? 'green' : 'amber'}>{e.type}</Badge>{e.method && <span className="ml-1 text-xs text-ink-500">{e.method}</span>}</td><td className="td">{e.invoice ?? '—'}</td><td className="td text-ink-600">{[e.note, e.reference].filter(Boolean).join(' · ') || '—'}</td><td className={`td num ${e.amountCents < 0 ? 'text-emerald-700' : ''}`}>{peso(e.amountCents)}</td><td className="td num">{peso(e.balanceAfterCents)}</td></tr>))}</Table>)}
        </Card>
        {mode && <Entry mode={mode} id={id} onClose={() => setMode(null)} onSaved={() => { setMode(null); st.reload(); toast.ok('Saved'); }} />}
      </>
    )}</Async>
  );
}

function Entry({ mode, id, onClose, onSaved }: { mode: 'adjust' | 'payment'; id: string; onClose: () => void; onSaved: () => void }) {
  const [amt, setAmt] = useState<number | null>(null); const [sign, setSign] = useState<1 | -1>(1); const [note, setNote] = useState(''); const [method, setMethod] = useState('CASH');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  async function go() {
    setBusy(true); setErr('');
    try {
      if (mode === 'payment') await api(`customers/${id}/payments`, { method: 'POST', body: { amountCents: amt, method, note: note || undefined } });
      else await api(`customers/${id}/adjust`, { method: 'POST', body: { deltaCents: sign * (amt ?? 0), note } });
      onSaved();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={mode === 'payment' ? 'Record payment' : 'Balance adjustment'} footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || !amt || (mode === 'adjust' && note.trim().length < 3)} onClick={go}>{busy && <Spinner />}Save</button></>}>
      <div className="space-y-3">
        {mode === 'adjust' && <Field label="Direction"><select className="input" value={sign} onChange={(e) => setSign(Number(e.target.value) as 1 | -1)}><option value={1}>Increase balance (customer owes more)</option><option value={-1}>Decrease balance (write-off / correction)</option></select></Field>}
        <Field label="Amount"><MoneyInput value={amt} onChange={setAmt} /></Field>
        {mode === 'payment' && <Field label="Method"><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}><option>CASH</option><option>GCASH</option><option>MAYA</option><option>CARD</option></select></Field>}
        <Field label={mode === 'adjust' ? 'Reason *' : 'Note'}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {err && <Notice tone="red">{err}</Notice>}
      </div>
    </Modal>
  );
}
