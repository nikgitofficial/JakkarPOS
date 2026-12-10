import { fmtDate } from '@/lib/format';
import { Badge } from '@/components/ui';

/** Who created the customer record: a van salesman, the sub-admin, or unknown (customers from before this was tracked). */
export function AddedBy({ c }: { c: any }) {
  const a = c.addedBy;
  if (!a) return <span className="text-ink-400" title="Added before this was tracked">Unknown</span>;
  return (
    <div className="leading-tight">
      <div className="font-medium">{a.role === 'USER' ? a.name : 'You (sub-admin)'}</div>
      <div className="text-xs text-ink-500">{a.role === 'USER' ? `${a.vanNumber ?? 'Van'} salesman` : 'Office'}{c.createdAt ? ` · ${fmtDate(c.createdAt)}` : ''}</div>
    </div>
  );
}

/** "Suki" = regular buyer: the van salesmen who have sold to this customer, most sales first. */
export function Suki({ c }: { c: any }) {
  const s: any[] = c.suki ?? [];
  if (!s.length) return <span className="text-ink-400">No sales yet</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {s.slice(0, 3).map((v) => <Badge key={v.userId} tone="blue">{v.vanNumber ? `${v.vanNumber} · ` : ''}{v.name} · {v.salesCount}×</Badge>)}
      {s.length > 3 && <Badge tone="gray">+{s.length - 3} more</Badge>}
    </div>
  );
}
