'use client';
import { Pcs } from '@/components/Unit';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { api, fetchAll, useApi } from '@/lib/api';
import { num } from '@/lib/format';
import { Card, Field, Loading, Notice, PageHeader, Spinner, useToast } from '@/components/ui';
import { ItemLines, blankLine, linesPayload, linesValid, overAvailable, type QtyLine } from '@/components/ItemLines';
import { WarehouseSelect, useWarehouses } from '@/components/Warehouse';

export default function TransferPage() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }

/** Move stock from one warehouse to another (TR-…). */
function Inner() {
  const sp = useSearchParams(); const toast = useToast();
  const whs = useWarehouses();
  const [items, setItems] = useState<any[] | null>(null); const [loadErr, setLoadErr] = useState('');
  useEffect(() => { fetchAll('items', { active: 'true' }).then(setItems).catch((e) => setLoadErr(e.message)); }, []);
  const [from, setFrom] = useState(sp.get('from') ?? ''); const [to, setTo] = useState('');
  const [note, setNote] = useState(''); const [lines, setLines] = useState<QtyLine[]>([blankLine()]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState<any>(null);
  const src = useApi<any>(from ? `warehouses/${from}/stock` : null);
  const available = src.data ? Object.fromEntries(src.data.items.map((i: any) => [i.itemId, i.qtyPcs])) : null;
  if (loadErr) return <Notice tone="red">{loadErr}</Notice>;
  if (!items || !whs.data) return <Loading />;
  const byId = new Map(items.map((i) => [i.id, i]));
  // only offer items the source warehouse actually has
  const offer = available ? items.filter((i) => available[i.id] > 0 || lines.some((l) => l.itemId === i.id)) : items;
  const valid = !!from && !!to && from !== to && linesValid(lines, byId) && !overAvailable(lines, items, available);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const r = await api('warehouse-transfers', { method: 'POST', body: { fromWarehouseId: from, toWarehouseId: to, note, lines: linesPayload(lines) } });
      setDone(r); setLines([blankLine()]); setNote(''); src.reload(); toast.ok(`${r.number} done`);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <>
      <PageHeader title="Transfer stock" sub="Move stock from one warehouse to another."><Link href="/inventory" className="btn-secondary">← Inventory</Link></PageHeader>
      {whs.active.length < 2 && <div className="mb-4"><Notice tone="amber">You need at least two active warehouses to transfer. <Link href="/warehouses" className="link">Add a warehouse</Link>.</Notice></div>}
      {done && <div className="mb-4"><Notice tone="green"><b>{done.number}</b>: <Pcs>{num(done.totalPcs)}</Pcs> moved from <b>{done.from.name}</b> to <b>{done.to.name}</b>. <Link className="link" href={`/inventory/movements?warehouseId=${done.to.id}`}>See movements</Link></Notice></div>}
      <form onSubmit={submit} className="max-w-5xl space-y-5">
        <Card>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="From warehouse *"><WarehouseSelect list={whs.all} value={from} onChange={(v) => { setFrom(v); if (v === to) setTo(''); }} required placeholder="Select…" /></Field>
            <Field label="To warehouse *"><WarehouseSelect list={whs.all} value={to} onChange={setTo} required placeholder="Select…" exclude={from} /></Field>
            <Field label="Note"><input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></Field>
          </div>
        </Card>
        <Card title="Items" pad={false}>
          <ItemLines items={offer} lines={lines} onChange={setLines} available={available} availableLabel="In source warehouse" />
        </Card>
        {err && <Notice tone="red">{err}</Notice>}
        <div className="flex gap-2"><button className="btn-primary" disabled={busy || !valid}>{busy && <Spinner />}Transfer</button><Link href="/inventory" className="btn-secondary">Cancel</Link></div>
      </form>
    </>
  );
}
