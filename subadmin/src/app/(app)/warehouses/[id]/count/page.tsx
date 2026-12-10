'use client';
import { Unit, Pcs, BoxPcs } from '@/components/Unit';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { num } from '@/lib/format';
import { Async, Card, Field, Notice, PageHeader, Spinner, Table, useDebounced, useToast } from '@/components/ui';

/** Physical count of a warehouse: what you count becomes the stock on hand; the difference is recorded as shortage / overage. */
export default function CountWarehouse() {
  const { id } = useParams<{ id: string }>();
  const st = useApi<any>(`warehouses/${id}/stock`, { all: 'true' });
  const [counted, setCounted] = useState<Record<string, number>>({});
  const [search, setSearch] = useState(''); const s = useDebounced(search, 150).toLowerCase();
  const [note, setNote] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState<any>(null);
  const toast = useToast();
  const rows: any[] = useMemo(() => (st.data?.items ?? []).filter((i: any) => !s || `${i.name} ${i.sku ?? ''} ${i.barcode ?? ''}`.toLowerCase().includes(s)), [st.data, s]);
  const entered = Object.keys(counted);
  const diff = entered.reduce((a, k) => { const sys = st.data.items.find((i: any) => i.itemId === k)?.qtyPcs ?? 0; const d = counted[k]! - sys; return { short: a.short + Math.max(0, -d), over: a.over + Math.max(0, d) }; }, { short: 0, over: 0 });
  async function save() {
    setBusy(true); setErr('');
    try {
      const r = await api(`warehouses/${id}/count`, { method: 'POST', body: { note: note.trim() || undefined, lines: entered.map((itemId) => ({ itemId, countedPcs: counted[itemId] })) } });
      setDone(r); setCounted({}); st.reload(); toast.ok(`${r.number} saved`);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Async state={st}>{(d) => (
      <>
        <PageHeader title={`Count stock · ${d.warehouse.name}`} sub="Enter what is physically on the shelves. Only the items you enter are changed.">
          <Link href={`/warehouses/${id}`} className="btn-secondary">← Back</Link>
        </PageHeader>
        {done && <div className="mb-4"><Notice tone="green"><b>{done.number}</b> saved: {done.lines.length} item(s) counted, <Pcs>{num(done.shortagePcs)}</Pcs> short, <Pcs>{num(done.overagePcs)}</Pcs> over. The warehouse stock now equals your count.</Notice></div>}
        <Card pad={false} className="mb-4">
          <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
            <input className="input max-w-xs" placeholder="Search item" value={search} onChange={(e) => setSearch(e.target.value)} />
            <button className="btn-secondary btn-sm" onClick={() => setCounted({ ...counted, ...Object.fromEntries(rows.map((r) => [r.itemId, r.qtyPcs])) })}>Counted = system (shown items)</button>
            <button className="btn-ghost btn-sm" onClick={() => setCounted({})}>Clear</button>
            <span className="ml-auto text-xs text-ink-500">{entered.length} item(s) entered</span>
          </div>
          <Table head={['Item', 'In system', 'Counted (boxes + pcs)', 'Difference']}>
            {rows.map((r) => {
              const v = counted[r.itemId]; const has = v !== undefined; const dlt = has ? v - r.qtyPcs : 0; const ppb = r.pcsPerBox;
              const set = (b: number, p: number) => setCounted({ ...counted, [r.itemId]: Math.max(0, Math.floor(b) * (ppb > 1 ? ppb : 0) + Math.floor(p)) });
              const bx = has && ppb > 1 ? Math.floor(v / ppb) : ''; const lp = has ? (ppb > 1 ? v % ppb : v) : '';
              return (
                <tr key={r.itemId} className={has && dlt !== 0 ? 'bg-amber-50/50' : ''}>
                  <td className="td font-medium">{r.name}<div className="text-xs font-normal text-ink-500">{ppb > 1 ? `${ppb} pcs / box` : 'per piece'}{r.sku ? ` · ${r.sku}` : ''}</div></td>
                  <td className="td num"><Pcs>{num(r.qtyPcs)}</Pcs><div className="text-xs text-ink-500"><BoxPcs pcs={r.qtyPcs} per={ppb} /></div></td>
                  <td className="td"><span className="inline-flex items-center gap-1.5">
                    {ppb > 1 && <><input className="input !w-20 text-right tabular-nums" type="number" min={0} placeholder="—" value={bx} onChange={(e) => set(Number(e.target.value) || 0, Number(lp) || 0)} aria-label={`${r.name} boxes`} /><Unit u="box" /></>}
                    <input className="input !w-20 text-right tabular-nums" type="number" min={0} placeholder="—" value={lp} onChange={(e) => set(Number(bx) || 0, Number(e.target.value) || 0)} aria-label={`${r.name} pcs`} /><Unit u="pc" />
                    {has && <button className="btn-ghost btn-sm" onClick={() => { const c = { ...counted }; delete c[r.itemId]; setCounted(c); }} aria-label="Not counted">✕</button>}
                  </span></td>
                  <td className={`td num font-medium ${dlt < 0 ? 'text-red-600' : dlt > 0 ? 'text-emerald-700' : 'text-ink-400'}`}>{!has ? '' : dlt === 0 ? 'OK' : `${dlt > 0 ? '+' : '−'}${num(Math.abs(dlt))}`}</td>
                </tr>
              );
            })}
          </Table>
        </Card>
        <Card>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Note" className="min-w-[16rem] flex-1"><input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Month-end count" /></Field>
            <div className="text-sm">Shortage <b className="text-red-600">{num(diff.short)}</b> · Overage <b className="text-emerald-700">{num(diff.over)}</b> pcs</div>
            <button className="btn-primary" disabled={busy || entered.length === 0} onClick={save}>{busy && <Spinner />}Save count ({entered.length})</button>
          </div>
          {err && <div className="mt-3"><Notice tone="red">{err}</Notice></div>}
        </Card>
      </>
    )}</Async>
  );
}
