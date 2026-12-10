'use client';
import { presets, type Range } from '@/lib/format';

export function DateRange({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return (
    <div className="no-print flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-1">
        {presets.map((p) => {
          const r = p.get(); const on = r.from === value.from && r.to === value.to;
          return <button key={p.label} onClick={() => onChange(r)} className={on ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}>{p.label}</button>;
        })}
      </div>
      <div className="flex items-center gap-1.5">
        <input type="date" aria-label="From" className="input !w-auto !py-1.5" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} />
        <span className="text-ink-400">to</span>
        <input type="date" aria-label="To" className="input !w-auto !py-1.5" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} />
      </div>
    </div>
  );
}
