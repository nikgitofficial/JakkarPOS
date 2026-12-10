'use client';
import { fmtDateTime } from '@/lib/format';
import { whLabel, type Wh } from './Warehouse';

/** A place that holds stock: one van or one warehouse. The picker value is "v:<userId>" or "w:<warehouseId>". */
export const parseLocation = (v: string) => ({ userId: v.startsWith('v:') ? v.slice(2) : '', warehouseId: v.startsWith('w:') ? v.slice(2) : '' });
export const initialLocation = (sp: { get(k: string): string | null }) => (sp.get('warehouseId') ? `w:${sp.get('warehouseId')}` : sp.get('userId') ? `v:${sp.get('userId')}` : '');

export function LocationSelect({ vans, warehouses, value, onChange }: { vans: any[]; warehouses: Wh[]; value: string; onChange: (v: string) => void }) {
  return (
    <select className="input !w-auto" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Van or warehouse">
      <option value="">Select a van or warehouse…</option>
      <optgroup label="Vans">{vans.map((u) => <option key={u.id} value={`v:${u.id}`}>🚐 {u.van.vanNumber} · {u.van.salesmanName}</option>)}</optgroup>
      <optgroup label="Warehouses">{warehouses.map((w) => <option key={w.id} value={`w:${w.id}`}>🏬 {whLabel(w)}{w.isActive ? '' : ' · inactive'}</option>)}</optgroup>
    </select>
  );
}

export const vanLabel = (v?: { vanNumber: string | null; salesman: string | null } | null) => (v ? [v.vanNumber, v.salesman].filter(Boolean).join(' · ') || 'Van' : '—');

/** Heading of a stock card / stock on hand: which van or warehouse, and the date and time of the figures. */
export function LocationHeading({ title, van, warehouse, asOf }: { title: string; van?: any; warehouse?: any; asOf?: string }) {
  const info: [string, string | null | undefined][] = van
    ? [['Van no.', van.vanNumber], ['Plate no.', van.plateNumber], ['Salesman', van.salesman], ['Route', van.route]]
    : [['Warehouse', warehouse?.name], ['Code', warehouse?.code], ['Address', warehouse?.address]];
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="text-xs uppercase tracking-wide text-ink-500">{title} · {van ? 'Van' : 'Warehouse'}</div>
        <div className="text-xl font-semibold">{van ? `🚐 ${vanLabel(van)}` : `🏬 ${warehouse?.name ?? ''}`}</div>
        <div className="text-sm text-ink-500">As of {fmtDateTime(asOf)}</div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
        {info.filter(([, v]) => v).map(([l, v]) => <div key={l} className="contents"><dt className="text-ink-500">{l}</dt><dd>{v}</dd></div>)}
      </dl>
    </div>
  );
}
