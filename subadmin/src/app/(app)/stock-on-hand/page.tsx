'use client';
import { Pcs, BoxPcs } from '@/components/Unit';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { api, fetchAll, useApi } from '@/lib/api';
import { defaultRange, fmtDateTime, num, peso } from '@/lib/format';
import { Async, Badge, Card, Confirm, Empty, Field, Loading, Notice, PageHeader, Pagination, Spinner, Stat, Table, useToast } from '@/components/ui';
import { DateRange } from '@/components/DateRange';
import { LocationHeading, LocationSelect, initialLocation, parseLocation } from '@/components/Location';
import { useWarehouses } from '@/components/Warehouse';
import { WarehouseOnHand } from '@/components/WarehouseOnHand';
import { StockCountSheet, initialStock, stockLines, stockTotals, type StockRow, type StockState } from '@/components/StockCount';

export default function StockOnHandPage() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }

function Inner() {
  const sp = useSearchParams(); const toast = useToast();
  const users = useApi<any>('users', { pageSize: 200, approval: 'APPROVED' });
  const warehouses = useWarehouses();
  const [loc, setLoc] = useState(initialLocation(sp));
  const { userId, warehouseId } = parseLocation(loc);
  useEffect(() => { if (!loc && users.data?.items?.length) setLoc(`v:${users.data.items[0].id}`); }, [loc, users.data]);
  const van = (users.data?.items ?? []).find((u: any) => u.id === userId);

  const soh = useApi<any>(userId ? `users/${userId}/stock-on-hand` : null);
  const [range, setRange] = useState(defaultRange()); const [page, setPage] = useState(1);
  const hist = useApi<any>(userId ? 'stock-counts' : null, { ...range, userId, page, pageSize: 10 });

  const [counting, setCounting] = useState(false);
  const [extras, setExtras] = useState<StockRow[]>([]);
  const [state, setState] = useState<StockState>({});
  const [note, setNote] = useState(''); const [ask, setAsk] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [catalog, setCatalog] = useState<any[] | null>(null); const [pick, setPick] = useState('');

  const base: StockRow[] = (soh.data?.items ?? []).map((i: any) => ({ itemId: i.itemId, name: i.name, pcsPerBox: i.pcsPerBox, systemPcs: i.qtyPcs }));
  const rows = [...base, ...extras];
  const t = stockTotals(rows, state);
  const canSave = t.items > 0 && rows.every((r) => state[r.itemId]);

  // changing van closes any count in progress
  useEffect(() => { setCounting(false); setExtras([]); setState({}); setErr(''); setPage(1); }, [userId]);
  // the catalog is only needed to count an item that is not on the van list yet
  useEffect(() => { if (counting && !catalog) fetchAll('items', { active: 'true' }).then(setCatalog).catch(() => setCatalog([])); }, [counting, catalog]);

  function start() { setExtras([]); setState(initialStock(base)); setNote(''); setErr(''); setCounting(true); }
  function addExtra() {
    const it = (catalog ?? []).find((c) => c.id === pick); if (!it) return;
    const row: StockRow = { itemId: it.id, name: it.name, pcsPerBox: it.pcsPerBox, systemPcs: 0, extra: true };
    setExtras((x) => [...x, row]); setState((s) => ({ ...s, [row.itemId]: { counted: 0, touched: false } })); setPick('');
  }
  const addable = (catalog ?? []).filter((c) => !rows.some((r) => r.itemId === c.id));

  async function save() {
    setBusy(true); setErr('');
    try {
      const r = await api('stock-counts', { method: 'POST', body: { userId, note: note.trim() || undefined, lines: stockLines(rows, state) } });
      setCounting(false); setAsk(false); soh.reload(); hist.reload();
      toast.ok(`${r.number} saved. ${r.shortagePcs || r.overagePcs ? `${r.shortagePcs} pcs short, ${r.overagePcs} pcs over.` : 'Everything matched.'}`);
    } catch (e: any) { setErr(e.message); setAsk(false); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title="Stock on hand" sub="What is on each van and in each warehouse, with date and time. A saved physical count becomes the real stock right away, and the difference is recorded as shortage / overage.">
        <LocationSelect vans={users.data?.items ?? []} warehouses={warehouses.all} value={loc} onChange={setLoc} />
        {userId && !counting && <button className="btn-primary" onClick={start} disabled={!soh.data}>Count stock now</button>}
        {loc && !counting && <button className="btn-secondary" onClick={() => window.print()}>Print</button>}
        <Link href={warehouseId ? `/stock-card?warehouseId=${warehouseId}` : userId ? `/stock-card?userId=${userId}` : '/stock-card'} className="btn-secondary">Stock card</Link>
      </PageHeader>

      {!loc && users.data && <Card><Empty title="Choose a van or warehouse" hint={users.data.items.length ? 'Pick one to see its stock on hand and count it.' : 'No approved vans yet. You can still pick a warehouse.'} /></Card>}
      {warehouseId && <WarehouseOnHand key={warehouseId} warehouseId={warehouseId} />}

      {userId && !counting && (
        <Async state={soh}>{(d) => (
          <div className="space-y-5">
            <div className="no-print grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Products on van" value={num(d.items.filter((i: any) => i.qtyPcs > 0).length)} />
              <Stat label="Total pieces" value={<Pcs>{num(d.totalPcs)}</Pcs>} />
              <Stat label="Stock value" value={peso(d.valueCents)} sub="at catalog price" />
              <Stat label="Last physical count" value={d.lastCountedAt ? fmtDateTime(d.lastCountedAt) : 'Never'} sub={van ? `${van.van.vanNumber} · ${van.van.salesmanName}` : undefined} tone={d.lastCountedAt ? undefined : 'amber'} />
            </div>
            <Card className="print-area" pad={false}>
              <div className="p-4"><LocationHeading title="Stock on hand" van={d.van} asOf={d.asOf} /></div>
              {d.items.length === 0 ? <Empty title="No stock on this van" hint="Load it with a picklist, or count items in if you found stock on the van." /> : (
                <Table head={['Item', 'On hand', 'Pcs', 'Warehouse', 'Last movement (date & time)', 'Last physical count', 'Moved since', 'Value', '']}>
                  {d.items.map((i: any) => (
                    <tr key={i.itemId} className="hover:bg-ink-50">
                      <td className="td font-medium">{i.name}<div className="text-xs font-normal text-ink-500">{[i.sku, i.pcsPerBox > 1 ? `${i.pcsPerBox} pcs / box` : 'per piece'].filter(Boolean).join(' · ')}</div></td>
                      <td className="td"><BoxPcs pcs={i.qtyPcs} per={i.pcsPerBox} /></td>
                      <td className="td num font-semibold"><Pcs>{num(i.qtyPcs)}</Pcs></td>
                      <td className="td">{i.warehouse ? `🏬 ${i.warehouse.name}` : '—'}</td>
                      <td className="td whitespace-nowrap">{fmtDateTime(i.lastMovementAt)}</td>
                      <td className="td">{i.lastCountedAt ? <><Pcs>{num(i.lastCountedPcs)}</Pcs><div className="text-xs text-ink-500">{fmtDateTime(i.lastCountedAt)}</div></> : <span className="text-ink-400">never counted</span>}</td>
                      <td className={`td num ${i.movementSinceCountPcs < 0 ? 'text-red-600' : i.movementSinceCountPcs > 0 ? 'text-emerald-700' : 'text-ink-400'}`}>{i.lastCountedAt ? (i.movementSinceCountPcs === 0 ? '—' : `${i.movementSinceCountPcs > 0 ? '+' : '−'}${num(Math.abs(i.movementSinceCountPcs))}`) : ''}</td>
                      <td className="td num">{peso(i.qtyPcs * i.priceCents)}</td>
                      <td className="td">{i.qtyPcs <= 0 ? <Badge tone="red">Sold out</Badge> : i.low ? <Badge tone="amber">Low</Badge> : null}</td>
                    </tr>))}
                </Table>)}
            </Card>
          </div>
        )}</Async>
      )}

      {userId && counting && (
        <div className="max-w-5xl space-y-5">
          <Notice tone="blue">Count what is physically on <b>{van ? `${van.van.vanNumber} · ${van.van.salesmanName}` : 'the van'}</b>. Your count becomes the stock on hand. If the salesman sells something while you are counting, the count still wins, so count while the van is stopped.</Notice>
          <Card title="Count sheet" pad={false}>
            {rows.length === 0 ? <Empty title="Nothing to count yet" hint="Add an item below if you found stock on the van." /> : <StockCountSheet rows={rows} state={state} onChange={setState} />}
            <div className="flex flex-wrap items-end gap-2 border-t border-ink-100 p-3">
              <Field label="Found an item that is not listed?" className="min-w-[14rem] flex-1">
                <select className="input" value={pick} onChange={(e) => setPick(e.target.value)} disabled={!catalog}><option value="">{catalog ? 'Select item to count in…' : 'Loading items…'}</option>{addable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              </Field>
              <button type="button" className="btn-secondary mb-0.5" disabled={!pick} onClick={addExtra}>+ Add to count</button>
            </div>
          </Card>
          <Card><Field label="Note"><input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional, e.g. Monday morning count" /></Field></Card>
          {(t.short > 0 || t.over > 0) && <Notice tone="amber">Your count differs from the system by {t.short ? `${num(t.short)} pcs short` : ''}{t.short && t.over ? ' and ' : ''}{t.over ? `${num(t.over)} pcs over` : ''}. The van stock will be set to your count and the difference recorded.</Notice>}
          {err && <Notice tone="red">{err}</Notice>}
          <div className="flex gap-2">
            <button className="btn-primary" disabled={!canSave || busy} onClick={() => setAsk(true)}>{busy && <Spinner />}Save count</button>
            <button className="btn-secondary" onClick={() => setCounting(false)} disabled={busy}>Cancel</button>
          </div>
          <Confirm open={ask} busy={busy} title="Save this count?" confirmLabel="Save & update stock" onConfirm={save} onClose={() => setAsk(false)}
            text={`${t.items} item${t.items === 1 ? '' : 's'} counted. The stock on hand of those items becomes the number you counted: ${num(t.short)} pcs short and ${num(t.over)} pcs over will be recorded. Items you did not touch stay as they are.`} />
        </div>
      )}

      {userId && !counting && (
        <Card title="Count history" className="no-print mt-5" pad={false}>
          <div className="border-b border-ink-100 p-3"><DateRange value={range} onChange={(r) => { setRange(r); setPage(1); }} /></div>
          <Async state={hist}>{(d) => d.items.length === 0 ? <Empty title="No counts in this period" hint="Counts made here or by the salesman on the phone are listed." /> : (
            <>
              <Table head={['Number', 'Counted by', 'Items', 'Counted pcs', 'Short / over', 'Shortage value', 'Date']}>
                {d.items.map((c: any) => (
                  <tr key={c.id} className="hover:bg-ink-50">
                    <td className="td"><Link className="link" href={`/stock-on-hand/${c.id}`}>{c.number}</Link></td>
                    <td className="td text-ink-600">{c.countedByRole === 'USER' ? 'Salesman' : 'Sub-admin'}</td>
                    <td className="td num">{c.lineCount}</td>
                    <td className="td num"><Pcs>{num(c.countedPcs)}</Pcs></td>
                    <td className="td num"><span className={c.shortagePcs ? 'text-red-600' : 'text-ink-400'}><Pcs>−{num(c.shortagePcs)}</Pcs></span> / <span className={c.overagePcs ? 'text-emerald-700' : 'text-ink-400'}><Pcs>+{num(c.overagePcs)}</Pcs></span></td>
                    <td className="td num">{c.shortageCents ? <span className="text-red-600">{peso(c.shortageCents)}</span> : <span className="text-ink-400">—</span>}</td>
                    <td className="td text-ink-500">{fmtDateTime(c.createdAt)}</td>
                  </tr>))}
              </Table>
              <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={setPage} />
            </>
          )}</Async>
        </Card>
      )}
    </>
  );
}
