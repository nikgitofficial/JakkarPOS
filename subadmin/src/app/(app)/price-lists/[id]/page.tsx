'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { peso } from '@/lib/format';
import { Async, Card, Notice, PageHeader, Spinner, Table, useToast } from '@/components/ui';
import { MoneyInput } from '@/components/MoneyInput';

type Row = { priceCents: number | null; boxPriceCents: number | null };

function Editor({ d, onSaved }: { d: any; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState<string>(d.name);
  const init = useMemo(() => Object.fromEntries(d.items.map((i: any) => [i.itemId, { priceCents: i.priceCents, boxPriceCents: i.boxPriceCents }])) as Record<string, Row>, [d]);
  const [rows, setRows] = useState<Record<string, Row>>(init);
  const [q, setQ] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => setRows(init), [init]);
  const set = (id: string, patch: Partial<Row>) => setRows((r) => ({ ...r, [id]: { ...r[id]!, ...patch } }));
  async function save() {
    setBusy(true); setErr('');
    const items = d.items.filter((i: any) => { const a = rows[i.itemId]!, b = init[i.itemId]!; return a.priceCents !== b.priceCents || a.boxPriceCents !== b.boxPriceCents; })
      .map((i: any) => { const r = rows[i.itemId]!; return r.priceCents === null ? { itemId: i.itemId, priceCents: null } : { itemId: i.itemId, priceCents: r.priceCents, boxPriceCents: r.boxPriceCents }; });
    try { await api(`price-lists/${d.id}`, { method: 'PUT', body: { name: name !== d.name ? name : undefined, items } }); toast.ok('Price list saved'); onSaved(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  const list = d.items.filter((i: any) => i.name.toLowerCase().includes(q.toLowerCase()));
  const overrides = Object.values(rows).filter((r) => r.priceCents !== null).length;
  return (
    <>
      <PageHeader title={d.name} sub={`${overrides} override${overrides === 1 ? '' : 's'}`}><Link href="/price-lists" className="btn-secondary">← Back</Link><button className="btn-primary" disabled={busy} onClick={save}>{busy && <Spinner />}Save changes</button></PageHeader>
      <div className="mb-4"><Notice>Enter a price per piece to override the catalog price for vans on this list. <b>Clear the price</b> to go back to the catalog price. A blank box price uses the catalog box price.</Notice></div>
      {err && <div className="mb-4"><Notice tone="red">{err}</Notice></div>}
      <Card pad={false}>
        <div className="flex flex-wrap gap-2 border-b border-ink-100 p-3">
          <input className="input max-w-xs" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
          <input className="input max-w-xs" value={name} onChange={(e) => setName(e.target.value)} aria-label="List name" />
        </div>
        <Table head={['Item', 'Pcs/box', 'Catalog / pc', 'Override / pc', 'Catalog box', 'Override box']}>
          {list.map((i: any) => { const r = rows[i.itemId] ?? { priceCents: null, boxPriceCents: null }; const on = r.priceCents !== null; return (
            <tr key={i.itemId} className={on ? 'bg-brand-50/40' : ''}>
              <td className="td font-medium">{i.name}</td><td className="td num">{i.pcsPerBox}</td>
              <td className="td num text-ink-500">{peso(i.catalogPriceCents)}</td>
              <td className="td w-40"><MoneyInput value={r.priceCents} onChange={(c) => set(i.itemId, c === null ? { priceCents: null, boxPriceCents: null } : { priceCents: c })} placeholder="catalog" /></td>
              <td className="td num text-ink-500">{i.pcsPerBox > 1 ? peso(i.catalogBoxPriceCents) : '—'}</td>
              <td className="td w-40">{i.pcsPerBox > 1 ? <MoneyInput value={r.boxPriceCents} disabled={!on} onChange={(c) => set(i.itemId, { boxPriceCents: c })} placeholder="catalog" /> : '—'}</td>
            </tr>); })}
        </Table>
        {list.length === 0 && <div className="p-8 text-center text-sm text-ink-500">No items.</div>}
      </Card>
    </>
  );
}

export default function PriceListPage() {
  const { id } = useParams<{ id: string }>();
  const st = useApi<any>(`price-lists/${id}`);
  return <Async state={st}>{(d) => <Editor d={d} onSaved={st.reload} />}</Async>;
}
