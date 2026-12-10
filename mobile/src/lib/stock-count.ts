/** Pure helpers for the physical stock count (stock on hand). */
export const MAX_PCS = 1_000_000;

export interface CountLine { systemPcs: number; countedPcs: number }

/** boxes + loose pcs typed by the salesman -> total pcs (boxes only count when the item is sold by the box). */
export const toCountedPcs = (boxes: number, loose: number, pcsPerBox: number) =>
  Math.min(MAX_PCS, Math.max(0, boxes) * (pcsPerBox > 1 ? pcsPerBox : 0) + Math.max(0, loose));

/** counted - system (negative = shortage) */
export const variancePcs = (systemPcs: number, countedPcs: number) => countedPcs - systemPcs;

export function varianceLabel(d: number) {
  return d === 0 ? 'Matches' : d < 0 ? `${-d} pcs short` : `${d} pcs over`;
}

export function countTotals(lines: CountLine[]) {
  let system = 0, counted = 0, short = 0, over = 0;
  for (const l of lines) {
    system += l.systemPcs; counted += l.countedPcs;
    const d = variancePcs(l.systemPcs, l.countedPcs);
    if (d < 0) short -= d; else over += d;
  }
  return { system, counted, short, over };
}
