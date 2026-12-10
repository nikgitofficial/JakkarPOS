'use client';
import { Unit, Pcs } from '@/components/Unit';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, fetchAll, useApi } from '@/lib/api';
import { num } from '@/lib/format';
import { Card, Field, Loading, Notice, Spinner, cx } from '@/components/ui';
import { WarehouseSelect, useWarehouses } from '@/components/Warehouse';

type Line = { itemId: string; boxes: string; pcs: string };
/** shared by the header and every item row, so the columns always line up */
const COLS = 'gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_6rem_2.5rem]';

/** Create (no `picklist`) or revise (with `picklist`) a picklist. Van and kind are fixed once created. */
export function PicklistForm({ picklist }: { picklist?: any }) {
  const editing = !!picklist; const sp = useSearchParams(); const router = useRouter();
  const users = useApi<any>('users', { pageSize: 200, approval: 'APPROVED' });
  const [items, setItems] = useState<any[] | null>(null); const [loadErr, setLoadErr] = useState('');
  useEffect(() => { fetchAll('items', { active: 'true' }).then(setItems).catch((e) => setLoadErr(e.message)); }, []);
  const [userId, setUserId] = useState(picklist?.userId ?? sp.get('userId') ?? '');
  const [kind, setKind] = useState<'LOAD' | 'RETURN'>(picklist?.kind ?? 'LOAD');
  const whs = useWarehouses();
  const [warehouseId, setWarehouseId] = useState<string>(picklist?.warehouseId ?? '');
  useEffect(() => { if (!warehouseId && whs.def && !(picklist?.status === 'ISSUED')) setWarehouseId(whs.def.id); }, [whs.def, warehouseId, picklist]);
  const whStock = useApi<any>(warehouseId ? `warehouses/${warehouseId}/stock` : null);
  const inWh: Record<string, number> = Object.fromEntries((whStock.data?.items ?? []).map((i: any) => [i.itemId, i.qtyPcs]));
  const [note, setNote] = useState(picklist?.note ?? '');
  const [loadNow, setLoadNow] = useState(false);
  const [lines, setLines] = useState<Line[]>(picklist ? picklist.lines.map((l: any) => ({ itemId: l.itemId, boxes: l.boxes ? String(l.boxes) : '', pcs: l.pcs ? String(l.pcs) : '' })) : [{ itemId: '', boxes: '', pcs: '' }]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const byId = new Map((items ?? []).map((i) => [i.id, i]));
  const total = (l: Line) => { const it = byId.get(l.itemId); return (Number(l.boxes || 0) * (it?.pcsPerBox ?? 1)) + Number(l.pcs || 0); };
  const grand = lines.reduce((s, l) => s + total(l), 0);
  const upd = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const loaded = editing && picklist.status === 'ISSUED';
  const valid = userId && (warehouseId || loaded) && lines.length > 0 && lines.every((l) => l.itemId && total(l) > 0);
  // LOAD: pcs asked per item vs what the warehouse holds (for a loaded picklist only the increase must be covered)
  const asked = new Map<string, number>();
  for (const l of lines) if (l.itemId) asked.set(l.itemId, (asked.get(l.itemId) ?? 0) + total(l));
  const already = new Map<string, number>(loaded && picklist.kind === 'LOAD' ? picklist.lines.map((l: any) => [l.itemId, l.qtyPcs]) : []);
  const short = (id: string) => kind === 'LOAD' && !!warehouseId && !!whStock.data && (asked.get(id) ?? 0) - (already.get(id) ?? 0) > (inWh[id] ?? 0);
  const payloadLines = () => lines.map((l) => ({ itemId: l.itemId, boxes: Number(l.boxes || 0), pcs: Number(l.pcs || 0) }));

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      if (editing) {
        await api(`picklists/${picklist.id}`, { method: 'PATCH', body: { note: note.trim() ? note.trim() : null, lines: payloadLines(), ...(!loaded && warehouseId && warehouseId !== picklist.warehouseId ? { warehouseId } : {}) } });
        router.push(`/picklists/${picklist.id}`);
      } else {
        const r = await api('picklists', { method: 'POST', body: { userId, kind, warehouseId: warehouseId || undefined, note: note || undefined, issue: loadNow, lines: payloadLines() } });
        router.push(`/picklists/${r.id}`);
      }
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  if (loadErr) return <Notice tone="red">{loadErr}</Notice>;
  if (!items || !users.data || !whs.data) return <Loading />;
  const approved = users.data.items;
  const cancelHref = editing ? `/picklists/${picklist.id}` : '/picklists';
  return (
    <form onSubmit={submit} className="space-y-5">
      {!editing && approved.length === 0 && <Notice tone="amber">You have no approved users yet. Users must be approved by the super admin before their van can be loaded.</Notice>}
      {loaded && <Notice tone="amber">This picklist is already loaded to the van. Saving moves only the <b>difference</b> in or out of the van inventory. If the van no longer has enough stock to take back a reduction, the change is refused.</Notice>}
      <Card>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Van / user *"><select className="input" required disabled={editing} value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">Select…</option>{approved.map((u: any) => <option key={u.id} value={u.id}>{u.van.vanNumber} · {u.van.salesmanName}</option>)}</select></Field>
          <Field label="Kind"><select className="input" disabled={editing} value={kind} onChange={(e) => setKind(e.target.value as any)}><option value="LOAD">LOAD (stock onto van)</option><option value="RETURN">RETURN (stock back from van)</option></select></Field>
          <Field label={kind === 'LOAD' ? 'From warehouse *' : 'Back to warehouse *'} hint={loaded ? 'Fixed: the stock already moved.' : undefined}>
            {loaded && !picklist.warehouseId
              ? <input className="input" disabled value="Not tracked (loaded before warehouses)" />
              : <WarehouseSelect list={whs.all} value={warehouseId} onChange={setWarehouseId} disabled={loaded} required placeholder="Select…" />}
          </Field>
          <Field label="Note"><input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
      </Card>
      <Card title="Items" pad={false}>
        {/* one column header on wide screens; phones label each field instead */}
        <div className={cx(COLS, 'hidden border-b border-ink-100 bg-ink-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink-500 sm:grid')} aria-hidden>
          <span>Item</span><span><Unit u="box" /></span><span>+ <Unit u="pc" /></span><span className="text-right">Total pcs</span><span />
        </div>
        <div className="divide-y divide-ink-100">
          {lines.map((l, i) => { const it = byId.get(l.itemId); return (
            <div key={i} className={cx(COLS, 'grid grid-cols-2 items-start px-4 py-3')}>
              <label className="col-span-2 block sm:col-span-1"><span className="label sm:sr-only">Item</span><select className="input h-10" value={l.itemId} onChange={(e) => upd(i, { itemId: e.target.value })}><option value="">Select item…</option>{items.map((x) => <option key={x.id} value={x.id}>{x.name}{kind === 'LOAD' && whStock.data ? ` (${num(inWh[x.id] ?? 0)} in warehouse)` : ''}</option>)}</select>
                {l.itemId && kind === 'LOAD' && whStock.data && <span className={cx('mt-1 block text-xs', short(l.itemId) ? 'font-medium text-red-600' : 'text-ink-500')}>In warehouse: <Pcs>{num(inWh[l.itemId] ?? 0)}</Pcs>{short(l.itemId) ? ' — not enough' : ''}</span>}</label>
              <label className="block"><span className="label sm:sr-only"><Unit u="box" /></span><input className="input h-10 text-right tabular-nums" type="number" min={0} placeholder="0" disabled={!!it && it.pcsPerBox < 2} value={l.boxes} onChange={(e) => upd(i, { boxes: e.target.value })} />{it && <span className="mt-1 block text-right text-xs text-ink-500">{it.pcsPerBox} pcs/box</span>}</label>
              <label className="block"><span className="label sm:sr-only">+ <Unit u="pc" /></span><input className="input h-10 text-right tabular-nums" type="number" min={0} placeholder="0" value={l.pcs} onChange={(e) => upd(i, { pcs: e.target.value })} /></label>
              <div className="flex h-10 items-center justify-between gap-2 text-sm sm:justify-end"><span className="text-xs uppercase tracking-wide text-ink-500 sm:sr-only">Total pcs</span><b className="tabular-nums">{num(total(l))}</b></div>
              <button type="button" className="btn-ghost h-10 justify-self-end !px-2 text-red-600" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</button>
            </div>); })}
        </div>
        <div className="flex items-center justify-between border-t border-ink-100 px-4 py-3"><button type="button" className="btn-secondary btn-sm" onClick={() => setLines([...lines, { itemId: '', boxes: '', pcs: '' }])}>+ Add item</button><div className="text-sm">Total: <b className="tabular-nums"><Pcs>{num(grand)}</Pcs></b></div></div>
      </Card>
      {!editing && (
        <Card>
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-1 h-4 w-4" checked={loadNow} onChange={(e) => setLoadNow(e.target.checked)} />
            <span className="text-sm"><b>Load to van immediately</b> ({kind === 'LOAD' ? 'takes the stock out of the warehouse and adds it to' : 'takes the stock off the van and puts it back into the warehouse from'} the van inventory right away)<br /><span className="text-ink-500">Leave unticked to save the picklist first. You can then edit it, print it, mark it <b>For delivery</b>, and press <b>Loaded to van</b> when the stock is on the truck.</span></span>
          </label>
        </Card>
      )}
      {kind === 'LOAD' && [...asked.keys()].some(short) && <Notice tone="amber">The warehouse does not have enough of some items. You can still save the picklist, but it can only be loaded once the stock is there. <Link className="link" href={`/inventory/receive?warehouseId=${warehouseId}`}>Receive stock</Link> or pick another warehouse.</Notice>}
      {err && <Notice tone="red">{err}</Notice>}
      <div className="flex gap-2"><button className="btn-primary" disabled={busy || !valid}>{busy && <Spinner />}{editing ? 'Save changes' : loadNow ? 'Save and load to van' : 'Save picklist'}</button><Link href={cancelHref} className="btn-secondary">Cancel</Link></div>
    </form>
  );
}
