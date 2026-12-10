'use client';
import { peso } from '@/lib/format';

export function BarChart({ data, height = 160 }: { data: { label: string; value: number; sub?: string }[]; height?: number }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return null;
  const dense = data.length > 14;
  return (
    <div>
      <div className="flex items-end gap-1" style={{ height }}>
        {data.map((d) => (
          <div key={d.label} className="group relative flex h-full flex-1 flex-col justify-end" title={`${d.label}: ${peso(d.value)}${d.sub ? ` · ${d.sub}` : ''}`}>
            <div className="w-full rounded-t bg-brand-500/80 transition group-hover:bg-brand-600" style={{ height: `${Math.max(2, (d.value / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1 text-[10px] text-ink-400">
        {data.map((d, i) => <div key={d.label} className="flex-1 truncate text-center">{dense && i % Math.ceil(data.length / 10) ? '' : d.label.slice(5)}</div>)}
      </div>
    </div>
  );
}

export function HBars({ rows }: { rows: { label: string; value: number; right?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="mb-0.5 flex justify-between gap-2 text-sm"><span className="truncate text-ink-700">{r.label}</span><span className="tabular-nums text-ink-900">{r.right ?? peso(r.value)}</span></div>
          <div className="h-1.5 rounded bg-ink-100"><div className="h-1.5 rounded bg-brand-500" style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}
