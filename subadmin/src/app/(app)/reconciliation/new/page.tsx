'use client';
import { Pcs } from '@/components/Unit';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { peso } from '@/lib/format';
import { Card, Empty, Field, Loading, Notice, PageHeader, Spinner } from '@/components/ui';
import { ReconcileCount, countLines, countTotals, initialCount, type CountRow, type CountState } from '@/components/ReconcileCount';
import { CashReceived, RemitBreakdown } from '@/components/Remittance';
import { WarehouseSelect, useWarehouses } from '@/components/Warehouse';

export default function NewReconciliation() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }

function Inner() {
  const router = useRouter(); const sp = useSearchParams();
  const users = useApi<any>('users', { pageSize: 200, approval: 'APPROVED' });
  const [userId, setUserId] = useState(sp.get('userId') ?? '');
  const prev = useApi<any>(userId ? 'reconciliations/preview' : null, { userId });
  const [state, setState] = useState<CountState>({}); const [note, setNote] = useState('');
  const [collect, setCollect] = useState(true); const [cash, setCash] = useState<number | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const whs = useWarehouses(); const [warehouseId, setWarehouseId] = useState('');
  useEffect(() => { if (!warehouseId && whs.def) setWarehouseId(whs.def.id); }, [whs.def, warehouseId]);
  const rows: CountRow[] = (prev.data?.stock ?? []).map((r: any) => ({ itemId: r.itemId, name: r.name, pcsPerBox: r.pcsPerBox, expectedPcs: r.qtyPcs }));
  useEffect(() => { setState(initialCount(rows)); setCash(null); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [prev.data]);
  const money = prev.data?.money;
  const hasMoney = !!money && (money.salesCount > 0 || money.collections.count > 0);
  const remit = hasMoney && collect;
  const counted = rows.every((r) => state[r.itemId]);
  const ready = !!money && !prev.loading && counted && (rows.length > 0 || hasMoney);
  const t = ready ? countTotals(rows, state) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    if (remit && cash === null) return setErr('Enter the cash you actually received (0 if none).');
    setBusy(true);
    try { const r = await api('reconciliations', { method: 'POST', body: { userId, note: note.trim() || undefined, lines: rows.length ? countLines(state) : [], cashReceivedCents: remit ? cash : undefined, warehouseId: warehouseId || undefined } }); router.push(`/reconciliation/${r.id}`); }
    catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (
    <>
      <PageHeader title="Remit & count a van" sub="What you complete here updates the van stock straight away."><Link href="/reconciliation" className="btn-secondary">← All remittances</Link></PageHeader>
      <form onSubmit={submit} className="max-w-5xl space-y-5">
        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Van / salesman *"><select className="input" required value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">Select…</option>{(users.data?.items ?? []).map((u: any) => <option key={u.id} value={u.id}>{u.van.vanNumber} · {u.van.salesmanName}</option>)}</select></Field>
            <Field label="Note"><input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></Field>
          </div>
        </Card>
        {userId && prev.loading && <Loading />}
        {userId && prev.error && <Notice tone="red">{prev.error}</Notice>}
        {userId && !prev.loading && money && rows.length === 0 && !hasMoney && <Card><Empty title="Nothing to remit or count" hint="This van has no stock and no sales waiting to be remitted." /></Card>}
        {ready && hasMoney && (
          <Card title="1. Remittance">
            <RemitBreakdown m={money} />
            <label className="mt-4 flex items-center gap-2 border-t border-ink-100 pt-4 text-sm"><input type="checkbox" checked={collect} onChange={(e) => setCollect(e.target.checked)} />Collect this money now (untick to count stock only)</label>
            {collect && <div className="mt-3"><CashReceived value={cash} onChange={setCash} expected={money.expectedCashCents} /></div>}
          </Card>
        )}
        {ready && rows.length > 0 && (
          <Card title={`${hasMoney ? '2. ' : ''}Stock left (system value ${peso(prev.data.stockValueCents)})`} pad={false}>
            <ReconcileCount rows={rows} state={state} onChange={setState} />
            {t && t.ret > 0 && <div className="flex flex-wrap items-center gap-3 border-t border-ink-100 p-3 text-sm"><span>Unload <b><Pcs>{t.ret}</Pcs></b> into</span><WarehouseSelect list={whs.all} value={warehouseId} onChange={setWarehouseId} className="!w-auto" /></div>}
          </Card>
        )}
        {t && (t.short > 0 || t.over > 0) && <Notice tone="amber">Counted quantities differ from the system by {t.short ? `${t.short} pcs short` : ''}{t.short && t.over ? ' and ' : ''}{t.over ? `${t.over} pcs over` : ''}. The van stock will be corrected to your count and the difference is recorded.</Notice>}
        {err && <Notice tone="red">{err}</Notice>}
        {ready && (
          <div className="flex gap-2">
            <button className="btn-primary" disabled={busy}>{busy && <Spinner />}{remit ? 'Complete remittance' : 'Complete count'}</button>
            <Link href="/reconciliation" className="btn-secondary">Cancel</Link>
          </div>
        )}
      </form>
    </>
  );
}
