'use client';
import { Unit, Pcs } from '@/components/Unit';
import { num } from '@/lib/format';
import { cx } from './ui';
import { MoneyInput } from './MoneyInput';

/** unitCostCents = cost per piece (what is saved). boxCostCents = what the user typed per box (kept so it doesn't change by rounding). */
export type QtyLine = { itemId: string; boxes: string; pcs: string; unitCostCents?: number | null; boxCostCents?: number | null };
export const blankLine = (): QtyLine => ({ itemId: '', boxes: '', pcs: '' });
export const lineTotal = (l: QtyLine, byId: Map<string, any>) => Number(l.boxes || 0) * (byId.get(l.itemId)?.pcsPerBox ?? 1) + Number(l.pcs || 0);
export const linesValid = (lines: QtyLine[], byId: Map<string, any>) => lines.length > 0 && lines.every((l) => l.itemId && lineTotal(l, byId) > 0);
export const linesPayload = (lines: QtyLine[], withCost = false) => lines.map((l) => ({
  itemId: l.itemId, boxes: Number(l.boxes || 0), pcs: Number(l.pcs || 0), ...(withCost ? { unitCostCents: l.unitCostCents ?? null } : {}),
}));

/**
 * Editable item lines in boxes + pieces. `available` (pcs per item) shows how many the source has and flags lines asking for more;
 * `withCost` adds a unit cost (per piece) column.
 */
export function ItemLines({ items, lines, onChange, available, availableLabel = 'Available', withCost, footer }: {
  items: any[]; lines: QtyLine[]; onChange: (l: QtyLine[]) => void;
  available?: Record<string, number> | null; availableLabel?: string; withCost?: boolean; footer?: React.ReactNode;
}) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const upd = (i: number, p: Partial<QtyLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const cols = withCost ? 'sm:grid-cols-[minmax(0,1fr)_6rem_6rem_8rem_8rem_6rem_2.5rem]' : 'sm:grid-cols-[minmax(0,1fr)_7rem_7rem_6rem_2.5rem]';
  // how many pcs of an item all lines ask for together (an item can appear twice)
  const asked = new Map<string, number>();
  for (const l of lines) if (l.itemId) asked.set(l.itemId, (asked.get(l.itemId) ?? 0) + lineTotal(l, byId));
  const grand = lines.reduce((s, l) => s + lineTotal(l, byId), 0);
  return (
    <div>
      <div className={cx('gap-3', cols, 'hidden border-b border-ink-100 bg-ink-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink-500 sm:grid')} aria-hidden>
        <span>Item</span><span><Unit u="box" /></span><span>+ <Unit u="pc" /></span>{withCost && <span>Cost / box</span>}{withCost && <span>Cost / pc</span>}<span className="text-right">Total pcs</span><span />
      </div>
      <div className="divide-y divide-ink-100">
        {lines.map((l, i) => {
          const it = byId.get(l.itemId);
          const have = available && l.itemId ? (available[l.itemId] ?? 0) : null;
          const short = have !== null && (asked.get(l.itemId) ?? 0) > have;
          return (
            <div key={i} className={cx('grid grid-cols-2 items-start gap-3 px-4 py-3', cols, short && 'bg-red-50/60')}>
              <label className="col-span-2 block sm:col-span-1">
                <span className="label sm:sr-only">Item</span>
                <select className="input h-10" value={l.itemId} onChange={(e) => upd(i, { itemId: e.target.value })}>
                  <option value="">Select item…</option>
                  {items.map((x) => <option key={x.id} value={x.id}>{x.name}{x.sku ? ` · ${x.sku}` : ''}</option>)}
                </select>
                {have !== null && <span className={cx('mt-1 block text-xs', short ? 'font-medium text-red-600' : 'text-ink-500')}>{availableLabel}: <Pcs>{num(have)}</Pcs>{short ? ' — not enough' : ''}</span>}
              </label>
              <label className="block"><span className="label sm:sr-only"><Unit u="box" /></span><input className="input h-10 text-right tabular-nums" type="number" min={0} placeholder="0" disabled={!!it && it.pcsPerBox < 2} value={l.boxes} onChange={(e) => upd(i, { boxes: e.target.value })} />{it && <span className="mt-1 block text-right text-xs text-ink-500">{it.pcsPerBox} pcs/box</span>}</label>
              <label className="block"><span className="label sm:sr-only">+ <Unit u="pc" /></span><input className="input h-10 text-right tabular-nums" type="number" min={0} placeholder="0" value={l.pcs} onChange={(e) => upd(i, { pcs: e.target.value })} /></label>
              {withCost && (() => {
                const ppb = it?.pcsPerBox ?? 1;
                const boxVal = l.boxCostCents ?? (l.unitCostCents != null ? l.unitCostCents * ppb : null);
                return <>
                  <label className="block"><span className="label sm:sr-only">Cost / box</span><MoneyInput value={ppb > 1 ? boxVal : null} disabled={ppb < 2} onChange={(c) => upd(i, { boxCostCents: c, unitCostCents: c === null ? null : Math.round(c / ppb) })} placeholder={it && ppb > 1 ? (it.costCents * ppb / 100).toFixed(2) : '—'} className="h-10" /></label>
                  <label className="block"><span className="label sm:sr-only">Cost / pc</span><MoneyInput value={l.unitCostCents ?? null} onChange={(c) => upd(i, { unitCostCents: c, boxCostCents: null })} placeholder={it ? (it.costCents / 100).toFixed(2) : '0.00'} className="h-10" /></label>
                </>;
              })()}
              <div className="flex h-10 items-center justify-between gap-2 text-sm sm:justify-end"><span className="text-xs uppercase tracking-wide text-ink-500 sm:sr-only">Total pcs</span><b className="tabular-nums">{num(lineTotal(l, byId))}</b></div>
              <button type="button" className="btn-ghost h-10 justify-self-end !px-2 text-red-600" aria-label="Remove line" disabled={lines.length === 1} onClick={() => onChange(lines.filter((_, j) => j !== i))}>✕</button>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 px-4 py-3">
        <div className="flex flex-wrap gap-2"><button type="button" className="btn-secondary btn-sm" onClick={() => onChange([...lines, blankLine()])}>+ Add item</button>{footer}</div>
        <div className="text-sm">Total: <b className="tabular-nums"><Pcs>{num(grand)}</Pcs></b></div>
      </div>
    </div>
  );
}

/** true when any item is asked for more than `available` has */
export function overAvailable(lines: QtyLine[], items: any[], available?: Record<string, number> | null) {
  if (!available) return false;
  const byId = new Map(items.map((i) => [i.id, i]));
  const asked = new Map<string, number>();
  for (const l of lines) if (l.itemId) asked.set(l.itemId, (asked.get(l.itemId) ?? 0) + lineTotal(l, byId));
  return [...asked].some(([id, n]) => n > (available[id] ?? 0));
}
