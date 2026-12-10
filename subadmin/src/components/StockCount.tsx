'use client';
import { Unit, Pcs, BoxPcs } from '@/components/Unit';
import { num } from '@/lib/format';
import { Table } from '@/components/ui';

export const MAX_PCS = 1_000_000;

/** One line of the count sheet. systemPcs = what the system says is on the van right now. */
export type StockRow = { itemId: string; name: string; pcsPerBox: number; systemPcs: number; extra?: boolean };
/** touched = the person typed a number (or pressed "Same as system"). Only touched lines are sent. */
export type StockEntry = { counted: number; touched: boolean };
export type StockState = Record<string, StockEntry>;

/** boxes + loose pcs -> total pcs (boxes only count when the item is sold by the box). */
export const toCountedPcs = (boxes: number, loose: number, pcsPerBox: number) =>
  Math.min(MAX_PCS, Math.max(0, Math.floor(boxes)) * (pcsPerBox > 1 ? pcsPerBox : 0) + Math.max(0, Math.floor(loose)));

export const initialStock = (rows: StockRow[]): StockState =>
  Object.fromEntries(rows.map((r) => [r.itemId, { counted: r.systemPcs, touched: false }]));

export const stockLines = (rows: StockRow[], s: StockState) =>
  rows.filter((r) => s[r.itemId]?.touched).map((r) => ({ itemId: r.itemId, countedPcs: s[r.itemId]!.counted }));

export function stockTotals(rows: StockRow[], s: StockState) {
  let items = 0, system = 0, counted = 0, short = 0, over = 0;
  for (const r of rows) {
    const v = s[r.itemId];
    if (!v?.touched) continue;
    items++; system += r.systemPcs; counted += v.counted;
    const d = v.counted - r.systemPcs;
    if (d < 0) short -= d; else over += d;
  }
  return { items, system, counted, short, over };
}

function Qty({ row, value, onChange }: { row: StockRow; value: number; onChange: (n: number) => void }) {
  const ppb = row.pcsPerBox; const boxes = ppb > 1 ? Math.floor(value / ppb) : 0; const loose = ppb > 1 ? value % ppb : value;
  const cls = 'input !w-20 text-right tabular-nums';
  return (
    <span className="inline-flex items-center gap-1.5">
      {ppb > 1 && <><input className={cls} type="number" min={0} inputMode="numeric" aria-label={`${row.name} boxes`} value={boxes} onChange={(e) => onChange(toCountedPcs(Number(e.target.value) || 0, loose, ppb))} /><Unit u="box" /></>}
      <input className={cls} type="number" min={0} inputMode="numeric" aria-label={`${row.name} pcs`} value={loose} onChange={(e) => onChange(toCountedPcs(boxes, Number(e.target.value) || 0, ppb))} /><Unit u="pc" />
    </span>
  );
}

/** Physical count sheet: system quantity vs what was really counted. Lines nobody touched are left alone. */
export function StockCountSheet({ rows, state, onChange }: { rows: StockRow[]; state: StockState; onChange: (s: StockState) => void }) {
  const set = (id: string, p: Partial<StockEntry>) => onChange({ ...state, [id]: { ...state[id]!, ...p } });
  const t = stockTotals(rows, state);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
        <button type="button" className="btn-secondary btn-sm" onClick={() => onChange(Object.fromEntries(rows.map((r) => [r.itemId, { counted: r.systemPcs, touched: true }])))}>Everything matches the system</button>
        <button type="button" className="btn-secondary btn-sm" onClick={() => onChange(initialStock(rows))}>Clear all</button>
        <span className="ml-auto text-xs text-ink-500">Type the boxes and pieces you really see on the van. Lines you do not touch are not changed.</span>
      </div>
      <Table head={['Item', 'In system', 'Counted', 'Difference', '']}>
        {rows.map((r) => {
          const v = state[r.itemId]; if (!v) return null;
          const d = v.counted - r.systemPcs;
          return (
            <tr key={r.itemId} className={v.touched && d !== 0 ? 'bg-amber-50/50' : ''}>
              <td className="td font-medium">{r.name}{r.extra && <span className="ml-2 text-xs font-normal text-sky-700">not on the van list</span>}<div className="text-xs font-normal text-ink-500">{r.pcsPerBox > 1 ? `${r.pcsPerBox} pcs / box` : 'per piece'}</div></td>
              <td className="td num"><BoxPcs pcs={r.systemPcs} per={r.pcsPerBox} /><div className="text-xs text-ink-500"><Pcs>{num(r.systemPcs)}</Pcs></div></td>
              <td className="td"><Qty row={r} value={v.counted} onChange={(n) => set(r.itemId, { counted: n, touched: true })} /></td>
              <td className={`td num font-medium ${!v.touched ? 'text-ink-300' : d < 0 ? 'text-red-600' : d > 0 ? 'text-emerald-700' : 'text-ink-400'}`}>
                {!v.touched ? 'not counted' : d === 0 ? 'OK' : <Pcs>{d > 0 ? '+' : '−'}{num(Math.abs(d))}</Pcs>}
                {v.touched && d !== 0 && <div className="text-xs font-normal">{d < 0 ? 'shortage' : 'overage'}</div>}
              </td>
              <td className="td text-right">
                {v.touched
                  ? <button type="button" className="btn-ghost btn-sm" onClick={() => set(r.itemId, { counted: r.systemPcs, touched: false })}>Undo</button>
                  : <button type="button" className="btn-secondary btn-sm" onClick={() => set(r.itemId, { counted: r.systemPcs, touched: true })}>Same as system</button>}
              </td>
            </tr>
          );
        })}
      </Table>
      <dl className="grid grid-cols-2 gap-3 border-t border-ink-100 p-3 text-sm sm:grid-cols-4">
        <div><dt className="label">Items counted</dt><dd className="font-semibold tabular-nums">{t.items} of {rows.length}</dd></div>
        <div><dt className="label">Counted</dt><dd className="font-semibold tabular-nums"><Pcs>{num(t.counted)}</Pcs></dd></div>
        <div><dt className="label">In system (same items)</dt><dd className="font-semibold tabular-nums"><Pcs>{num(t.system)}</Pcs></dd></div>
        <div><dt className="label">Shortage / overage</dt><dd className="font-semibold tabular-nums"><span className={t.short ? 'text-red-600' : ''}>−{num(t.short)}</span> / <span className={t.over ? 'text-emerald-700' : ''}>+{num(t.over)}</span></dd></div>
      </dl>
    </div>
  );
}
