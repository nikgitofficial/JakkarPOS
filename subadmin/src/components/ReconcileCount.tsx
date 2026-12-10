'use client';
import { Unit, Pcs, BoxPcs } from '@/components/Unit';
import { num } from '@/lib/format';
import { Table } from '@/components/ui';

export type CountRow = { itemId: string; name: string; pcsPerBox: number; expectedPcs: number };
export type CountState = Record<string, { counted: number; action: 'RETURN' | 'KEEP' }>;

export const initialCount = (rows: CountRow[]): CountState =>
  Object.fromEntries(rows.map((r) => [r.itemId, { counted: r.expectedPcs, action: 'RETURN' as const }]));

export const countLines = (s: CountState) => Object.entries(s).map(([itemId, v]) => ({ itemId, countedPcs: v.counted, action: v.action }));

export function countTotals(rows: CountRow[], s: CountState) {
  let expected = 0, counted = 0, ret = 0, keep = 0, short = 0, over = 0;
  for (const r of rows) {
    const v = s[r.itemId]; if (!v) continue;
    expected += r.expectedPcs; counted += v.counted;
    if (v.action === 'RETURN') ret += v.counted; else keep += v.counted;
    const d = v.counted - r.expectedPcs; if (d < 0) short += -d; else over += d;
  }
  return { expected, counted, ret, keep, short, over };
}

function Qty({ row, value, onChange }: { row: CountRow; value: number; onChange: (n: number) => void }) {
  const ppb = row.pcsPerBox; const boxes = ppb > 1 ? Math.floor(value / ppb) : 0; const loose = ppb > 1 ? value % ppb : value;
  const set = (b: number, p: number) => onChange(Math.max(0, Math.min(1_000_000, Math.floor(b) * (ppb > 1 ? ppb : 0) + Math.floor(p))));
  const cls = 'input !w-20 text-right tabular-nums';
  return (
    <span className="inline-flex items-center gap-1.5">
      {ppb > 1 && <><input className={cls} type="number" min={0} inputMode="numeric" aria-label={`${row.name} boxes`} value={boxes} onChange={(e) => set(Number(e.target.value) || 0, loose)} /><Unit u="box" /></>}
      <input className={cls} type="number" min={0} inputMode="numeric" aria-label={`${row.name} pcs`} value={loose} onChange={(e) => set(boxes, Number(e.target.value) || 0)} /><Unit u="pc" />
    </span>
  );
}

/** Count sheet: system quantity vs counted quantity per item, with what to do with it (unload to warehouse / keep on van). */
export function ReconcileCount({ rows, state, onChange }: { rows: CountRow[]; state: CountState; onChange: (s: CountState) => void }) {
  const set = (id: string, p: Partial<CountState[string]>) => onChange({ ...state, [id]: { ...state[id]!, ...p } });
  const t = countTotals(rows, state);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
        <button type="button" className="btn-secondary btn-sm" onClick={() => onChange(initialCount(rows))}>Counted = system</button>
        <button type="button" className="btn-secondary btn-sm" onClick={() => onChange(Object.fromEntries(rows.map((r) => [r.itemId, { ...state[r.itemId]!, action: 'RETURN' as const }])))}>Unload all</button>
        <button type="button" className="btn-secondary btn-sm" onClick={() => onChange(Object.fromEntries(rows.map((r) => [r.itemId, { ...state[r.itemId]!, action: 'KEEP' as const }])))}>Keep all on van</button>
        <span className="ml-auto text-xs text-ink-500">Enter what is physically in the van. Differences are recorded as shortage / overage.</span>
      </div>
      <Table head={['Item', 'In system', 'Counted', 'Difference', 'Left stock']}>
        {rows.map((r) => {
          const v = state[r.itemId]!; const d = v.counted - r.expectedPcs;
          return (
            <tr key={r.itemId} className={d !== 0 ? 'bg-amber-50/50' : ''}>
              <td className="td font-medium">{r.name}<div className="text-xs font-normal text-ink-500">{r.pcsPerBox > 1 ? `${r.pcsPerBox} pcs / box` : 'per piece'}</div></td>
              <td className="td num"><BoxPcs pcs={r.expectedPcs} per={r.pcsPerBox} /><div className="text-xs text-ink-500"><Pcs>{num(r.expectedPcs)}</Pcs></div></td>
              <td className="td"><Qty row={r} value={v.counted} onChange={(n) => set(r.itemId, { counted: n })} /></td>
              <td className={`td num font-medium ${d < 0 ? 'text-red-600' : d > 0 ? 'text-emerald-700' : 'text-ink-400'}`}>{d === 0 ? 'OK' : <Pcs>{d > 0 ? '+' : '−'}{num(Math.abs(d))}</Pcs>}<div className="text-xs font-normal">{d < 0 ? 'shortage' : d > 0 ? 'overage' : ''}</div></td>
              <td className="td">
                <select className="input !w-auto" value={v.action} onChange={(e) => set(r.itemId, { action: e.target.value as 'RETURN' | 'KEEP' })} aria-label={`${r.name} action`}>
                  <option value="RETURN">Unload to warehouse</option><option value="KEEP">Keep on van</option>
                </select>
              </td>
            </tr>
          );
        })}
      </Table>
      <dl className="grid grid-cols-2 gap-3 border-t border-ink-100 p-3 text-sm sm:grid-cols-4">
        <div><dt className="label">Counted</dt><dd className="font-semibold tabular-nums"><Pcs>{num(t.counted)}</Pcs></dd></div>
        <div><dt className="label">Unload to warehouse</dt><dd className="font-semibold tabular-nums"><Pcs>{num(t.ret)}</Pcs></dd></div>
        <div><dt className="label">Stays on van</dt><dd className="font-semibold tabular-nums"><Pcs>{num(t.keep)}</Pcs></dd></div>
        <div><dt className="label">Shortage / overage</dt><dd className="font-semibold tabular-nums"><span className={t.short ? 'text-red-600' : ''}>−{num(t.short)}</span> / <span className={t.over ? 'text-emerald-700' : ''}>+{num(t.over)}</span></dd></div>
      </dl>
    </div>
  );
}

export function ReconBadge({ s }: { s: string }) {
  const m: Record<string, [string, string]> = { PENDING: ['bg-amber-50 text-amber-800 ring-amber-600/20', 'AWAITING APPROVAL'], COMPLETED: ['bg-emerald-50 text-emerald-700 ring-emerald-600/20', 'COMPLETED'], REJECTED: ['bg-red-50 text-red-700 ring-red-600/20', 'REJECTED'], CANCELLED: ['bg-ink-100 text-ink-600 ring-ink-400/20', 'CANCELLED'] };
  const [c, l] = m[s] ?? m.CANCELLED!;
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${c}`}>{l}</span>;
}
