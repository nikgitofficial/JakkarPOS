import type { ReactNode } from 'react';

/** Badge saying whether the number beside it counts pieces or boxes. Blue = pieces, amber = boxes. */
export function Unit({ u }: { u: 'pc' | 'box' }) {
  return <span className={`inline-block rounded px-1 py-px align-middle text-[10px] font-bold leading-4 ring-1 ring-inset ${u === 'box' ? 'bg-amber-100 text-amber-800 ring-amber-300' : 'bg-sky-100 text-sky-800 ring-sky-300'}`}>{u === 'box' ? 'BOXES' : 'PCS'}</span>;
}
export const Pcs = ({ children }: { children: ReactNode }) => <span className="whitespace-nowrap">{children} <Unit u="pc" /></span>;
export const Boxes = ({ children }: { children: ReactNode }) => <span className="whitespace-nowrap">{children} <Unit u="box" /></span>;
export function BoxPcs({ pcs, per }: { pcs: number; per: number }) {
  const b = per > 1 ? Math.floor(pcs / per) : 0;
  const r = per > 1 ? pcs % per : pcs;
  return <span className="whitespace-nowrap">{b > 0 && <Boxes>{b}</Boxes>}{b > 0 && r !== 0 && ' + '}{(r !== 0 || b === 0) && <Pcs>{r}</Pcs>}</span>;
}
