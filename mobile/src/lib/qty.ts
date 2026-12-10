export type Uom = 'PC' | 'BOX';

export const toPcs = (uom: Uom, qty: number, pcsPerBox: number) => (uom === 'BOX' ? qty * pcsPerBox : qty);
export const canSellByBox = (pcsPerBox: number) => pcsPerBox > 1;

/** pcs -> { boxes, pcs } (loose) */
export function splitPcs(totalPcs: number, pcsPerBox: number) {
  if (pcsPerBox <= 1) return { boxes: 0, pcs: totalPcs };
  return { boxes: Math.floor(totalPcs / pcsPerBox), pcs: totalPcs % pcsPerBox };
}
/** "2 boxes + 5 pcs" / "12 pcs" */
export function formatStock(totalPcs: number, pcsPerBox: number) {
  const { boxes, pcs } = splitPcs(totalPcs, pcsPerBox);
  const b = `${boxes} ${boxes === 1 ? 'box' : 'boxes'}`;
  const p = `${pcs} ${pcs === 1 ? 'pc' : 'pcs'}`;
  if (pcsPerBox <= 1) return p;
  if (boxes === 0) return p;
  return pcs === 0 ? b : `${b} + ${p}`;
}
/** Max qty of the given uom that fits in the pcs still available. */
export const maxQty = (uom: Uom, availablePcs: number, pcsPerBox: number) =>
  Math.max(0, Math.floor(Math.max(0, availablePcs) / (uom === 'BOX' ? Math.max(1, pcsPerBox) : 1)));
export const isLowStock = (qtyPcs: number, threshold: number) => threshold > 0 && qtyPcs <= threshold;
