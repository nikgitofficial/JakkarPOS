'use client';
import { useApi } from '@/lib/api';
import { Badge } from './ui';

export type Wh = { id: string; name: string; code: string | null; address?: string | null; isDefault: boolean; isActive: boolean };

/** The sub-admin's warehouses (active first, default first). */
export function useWarehouses() {
  const st = useApi<{ items: Wh[] }>('warehouses');
  const all = st.data?.items ?? [];
  return { ...st, all, active: all.filter((w) => w.isActive), def: all.find((w) => w.isDefault && w.isActive) ?? all.find((w) => w.isActive) ?? null };
}

export const whLabel = (w: { name: string; code?: string | null }) => (w.code ? `${w.name} (${w.code})` : w.name);

/** Warehouse dropdown. Inactive warehouses are hidden unless they are the current value. */
export function WarehouseSelect({ list, value, onChange, disabled, required, placeholder, exclude, className }: {
  list: Wh[]; value: string; onChange: (id: string) => void; disabled?: boolean; required?: boolean; placeholder?: string; exclude?: string; className?: string;
}) {
  const shown = list.filter((w) => (w.isActive || w.id === value) && w.id !== exclude);
  return (
    <select className={`input ${className ?? ''}`} value={value} disabled={disabled} required={required} onChange={(e) => onChange(e.target.value)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {shown.map((w) => <option key={w.id} value={w.id}>{whLabel(w)}{w.isDefault ? ' · default' : ''}{!w.isActive ? ' · inactive' : ''}</option>)}
    </select>
  );
}

export const WhBadge = ({ w }: { w?: { name: string } | null }) => (w ? <Badge tone="violet">🏬 {w.name}</Badge> : <span className="text-xs text-ink-400">not tracked</span>);

export const MOVE_TONE: Record<string, string> = { RECEIVE: 'green', LOAD_TO_VAN: 'blue', UNLOAD_FROM_VAN: 'violet', TRANSFER_OUT: 'amber', TRANSFER_IN: 'amber', ADJUSTMENT: 'gray' };
export const MOVE_LABEL: Record<string, string> = { RECEIVE: 'Received', LOAD_TO_VAN: 'Loaded to van', UNLOAD_FROM_VAN: 'Unloaded from van', TRANSFER_OUT: 'Transfer out', TRANSFER_IN: 'Transfer in', ADJUSTMENT: 'Count / adjustment' };

/** Link to the document behind a movement. */
export function refHref(m: { reason: string; refId: string | null; reference: string | null }) {
  if (!m.refId || !m.reference) return null;
  if (m.reason === 'RECEIVE') return `/inventory/receipts/${m.refId}`;
  if (/^(PL|RT)-/.test(m.reference)) return `/picklists/${m.refId}`;
  if (/^RC-/.test(m.reference)) return `/reconciliation/${m.refId}`;
  return null;
}

